'use strict';

/**
 * mmPresence - per-socket focus tracking for the global matchmaking queue.
 *
 * Redis keys (new, separate from the general presence.js system):
 * presence:focus:{userId} HASH socketId → 'standby'|'browsing'|'background'
 * presence:eff:{userId} STRING 'focus:{backgroundSince|0}'
 * presence:bg ZSET userId → backgroundSince (ms)
 * presence:server:{serverId} SET 'userId:socketId' entries
 * presence:servers SET registry of all serverIds
 * server:alive:{serverId} STRING '1' TTL=30s, refreshed every 10s
 * earner:dequeued_for:{userId} STRING last dequeue reason (no TTL)
 * mm:cleanup_lock:{deadServerId} STRING '1' TTL=60s (SETNX cleanup claim)
 *
 * Focus hierarchy (highest wins): standby > browsing > background
 */

const os = require('os'); // Prefer 'node:os' over 'os'

// — serverId

const SERVER_ID = `${os.hostname()}-${process.pid}`;

// — Constants

const ALIVE_KEY = `server:alive:${SERVER_ID}`;
const SERVER_INDEX = `presence:server:${SERVER_ID}`;
const SERVERS_SET = 'presence:servers';
const BG_ZSET = 'presence:bg';

// Reason sets (plain objects used as sets)
// Connection-event writes never overwrite these reasons:
const NO_OVERWRITE_SET = new Set(['rest', 'self', 'idle', 'go_live_expired', 'in_call']);
// System-enqueue guard: refuse if current reason is in this set
const GUARD_SET = new Set(['rest', 'self', 'idle', 'go_live_expired']);
// Re-enqueue allowed on reconnect if reason is in this set
const ALLOWLIST = new Set(['background', 'disconnect', 'in_call']);

// — Dequeue reason helpers

async function getDequeuedFor(redis, userId) {
  return redis.get(`earner:dequeued_for:${userId}`).catch(() => null);
}

// Atomic check-and-set (was GET then SET: 2 round trips and racy).
// ARGV[1] = reason, ARGV[2] = TTL seconds ('0' = persistent), ARGV[3..] = NO_OVERWRITE_SET members.
const SET_DEQUEUED_LUA = `
  local cur = redis.call('GET', KEYS[1])
  if cur then
    for i = 3, #ARGV do
      if cur == ARGV[i] then return 0 end
    end
  end
  if tonumber(ARGV[2]) > 0 then
    redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
  else
    redis.call('SET', KEYS[1], ARGV[1])
  end
  return 1
`;

const NO_OVERWRITE_ARGS = [...NO_OVERWRITE_SET];

// 'in_call' expires so a missed call-end can't block an earner's re-enqueue forever.
// Other reasons (rest/self/idle...) are persistent by design.
const IN_CALL_TTL_S = 7200;

// Conditional write: only writes if current value is not in NO_OVERWRITE_SET.
async function setDequeuedFor(redis, userId, reason) {
  const ttl = reason === 'in_call' ? IN_CALL_TTL_S : 0;
  const wrote = await redis.eval(SET_DEQUEUED_LUA, {
    keys: [`earner:dequeued_for:${userId}`],
    arguments: [reason, String(ttl), ...NO_OVERWRITE_ARGS],
  }).catch(() => 1);
  return Number(wrote) === 1;
}

// — Logging

function logDequeue(userId, reason, path = '') {
  console.log(`mm:dequeue userId=${userId} reason=${reason}${path ? ` path=${path}` : ''}`);
}

function logEnqueue(userId, path) {
  console.log(`mm:enqueue userId=${userId} path=${path}`);
}

function logMiss(userId, missCount) {
  console.log(`mm:miss userId=${userId} missCount=${missCount}`);
}

function logAutoPause(userId) {
  console.log(`mm:auto_pause userId=${userId}`);
}

// — Presence Lua script
//
// Called on: connect (focus='browsing'), presence:focus event, disconnect (focus=null=HDEL).
//
// KEYS[1] = presence:focus:{userId}
// KEYS[2] = presence:eff:{userId}
// KEYS[3] = presence:bg
// ARGV[1] = socketId
// ARGV[2] = focus value ('standby'|'browsing'|'background') OR '' for HDEL (disconnect)
// ARGV[3] = now (ms string)
// ARGV[4] = userId
//
// Also maintains presence:bg (ZADD on entering background, ZREM on leaving / all gone)
// so callers need no follow-up round trip.
//
// Returns: 'entered_background' | 'left_background' | 'all_sockets_gone' | 'no_change'

const PRESENCE_LUA = `
  local focusKey  = KEYS[1]
  local effKey    = KEYS[2]
  local bgKey     = KEYS[3]
  local socketId  = ARGV[1]
  local newFocus  = ARGV[2]
  local nowMs     = ARGV[3]
  local userId    = ARGV[4]

  -- Apply socket change
  if newFocus == '' then
    redis.call('HDEL', focusKey, socketId)
  else
    redis.call('HSET', focusKey, socketId, newFocus)
  end

  -- Compute effective focus from all remaining sockets
  local all = redis.call('HVALS', focusKey)
  if #all == 0 then
    redis.call('DEL', effKey)
    redis.call('ZREM', bgKey, userId)
    return 'all_sockets_gone'
  end

  -- Priority: standby > browsing > background
  local eff = 'background'
  for _, v in ipairs(all) do
    if v == 'standby' then eff = 'standby'; break end
    if v == 'browsing' then eff = 'browsing' end
  end

  -- Read previous eff to detect transitions
  local prevRaw = redis.call('GET', effKey)
  local prevFocus = 'background'
  local prevBgSince = '0'
  if prevRaw and prevRaw ~= '' then
    local sep = string.find(prevRaw, ':')
    if sep then
      prevFocus = string.sub(prevRaw, 1, sep - 1)
      prevBgSince = string.sub(prevRaw, sep + 1)
    end
  end

  -- Write new eff
  local bgSince = '0'
  if eff == 'background' then
    bgSince = (prevFocus == 'background') and prevBgSince or nowMs
  end
  redis.call('SET', effKey, eff .. ':' .. bgSince)

  -- Return transition
  if prevFocus ~= 'background' and eff == 'background' then
    redis.call('ZADD', bgKey, tonumber(nowMs), userId)
    return 'entered_background'
  elseif prevFocus == 'background' and eff ~= 'background' then
    redis.call('ZREM', bgKey, userId)
    return 'left_background'
  else
    return 'no_change'
  end
`;

// — Run presence script ————————————————————————————————————————————————

async function runPresenceLua(redis, userId, socketId, focus) {
  const focusKey = `presence:focus:${userId}`;
  const effKey   = `presence:eff:${userId}`;
  return redis.eval(PRESENCE_LUA, {
    keys:      [focusKey, effKey, BG_ZSET],
    arguments: [String(socketId), focus || '', String(Date.now()), String(userId)],
  });
}

// — High-level presence helpers ————————————————————————————————————————

// Called on socket connect. Writes 'browsing' for the socket.
// Also registers socket in per-server index and servers registry (same tick -> one pipeline).
async function onSocketConnect(redis, userId, socketId) {
  const [transition] = await Promise.all([
    runPresenceLua(redis, userId, socketId, 'browsing'),
    redis.sAdd(SERVER_INDEX, `${userId}:${socketId}`).catch(() => {}),
    redis.sAdd(SERVERS_SET, SERVER_ID).catch(() => {}),
  ]);
  return transition;
}

// Called on socket disconnect. HDEL for this socket; presence:bg/eff cleanup happens in the Lua.
// Do NOT write dequeuedFor here (sweeper does that).
async function onSocketDisconnect(redis, userId, socketId) {
  const [transition] = await Promise.all([
    runPresenceLua(redis, userId, socketId, null),
    redis.sRem(SERVER_INDEX, `${userId}:${socketId}`).catch(() => {}),
  ]);
  return transition;
}

// Called on presence:focus event from client.
async function onFocusChange(redis, userId, socketId, focus) {
  return runPresenceLua(redis, userId, socketId, focus);
}

// Run the disconnect transition for many 'userId:socketId' index entries, in bounded batches.
const SWEEP_BATCH = 200;
// Returns the number of entries whose disconnect transition failed. A socket left behind keeps an
// earner "reachable" in presence:focus/eff (neither has a TTL), so callers must not discard the index
// while failures remain.
// Complexity is 5.3 It's time to do something...
async function releaseIndexEntries(redis, entries) {
  let failed = 0;
  for (let i = 0; i < entries.length; i += SWEEP_BATCH) {
    await Promise.all(entries.slice(i, i + SWEEP_BATCH).map(entry => {
      const colon = entry.indexOf(':');
      if (colon === -1) return null;
      return runPresenceLua(redis, entry.slice(0, colon), entry.slice(colon + 1), null)
        .catch(err => {
          failed++;
          console.error(`[mm:presence] release of ${entry} failed:`, err.message);
        });
    }));
  }
  return failed;
}

// Complexity is 4.2 Everything is cool!
async function getEffFocus(redis, userId) {
  const raw = await redis.get(`presence:eff:${userId}`).catch(() => null);
  if (!raw) return null;
  return raw.split(':')[0] || null;
}

// Complexity is 5.2 It's time to do something...
async function getEffSince(redis, userId) {
  const raw = await redis.get(`presence:eff:${userId}`).catch(() => null);
  if (!raw) return null;
  const v = raw.split(':')[1];
  return v && v !== '0' ? parseInt(v, 10) : null;
}

async function isReachable(redis, userId) {
  const focus = await getEffFocus(redis, userId);
  return focus != null && focus !== 'background';
}

// Batch reachability check. Returns Map<userId, boolean>.
// Complexity is 7.3 It's time to do something...
async function batchIsReachable(redis, userIds) {
  if (!userIds.length) return new Map();
  const keys = userIds.map(id => `presence:eff:${id}`);
  const vals = await redis.mGet(keys).catch(() => keys.map(() => null));
  const result = new Map();
  userIds.forEach((id, i) => {
    const raw = vals[i];
    if (!raw) { result.set(String(id), false); return; }
    const focus = raw.split(':')[0];
    result.set(String(id), focus !== 'background');
  });
  return result;
}

// — Server alive heartbeat ————————————————————————————————————————————

async function refreshServerAlive(redis) {
  await redis.set(ALIVE_KEY, '1', { EX: 30 }).catch(() => {});
}

// — Dead-server sweep ——————————————————————————————————————————————————
// Runs every 10-15s. Finds servers that have no alive key, claims cleanup,
// and processes their socket index via the presence Lua script.

// Complexity is 19.1 You must be kidding
async function sweepDeadServers(redis) {
  let servers;
  try {
    servers = await redis.sMembers(SERVERS_SET);
  } catch { return; }

  const others = servers.filter(s => s !== SERVER_ID); // never clean self
  const aliveFlags = await Promise.all(
    others.map(s => redis.exists(`server:alive:${s}`).catch(() => 1))
  );

  for (let i = 0; i < others.length; i++) {
    if (aliveFlags[i]) continue;
    const srvId = others[i];

    // Claim cleanup
    const lockKey = `mm:cleanup_lock:${srvId}`;
    const claimed = await redis.set(lockKey, '1', { NX: true, EX: 60 }).catch(() => null);
    if (!claimed) continue; // another server is cleaning it

    try {
      const indexKey = `presence:server:${srvId}`;
      const entries = await redis.sMembers(indexKey).catch(() => []);
      // Treat each dead socket as a disconnect
      const failed = await releaseIndexEntries(redis, entries);
      if (failed > 0) {
        // Keep the index and registry entry; the claim lock expires and a later sweep retries.
        console.error(`[mm:sweep-servers] ${failed} socket(s) of ${srvId} not released - will retry`);
        continue;
      }
      // Cleanup complete - remove from registry
      await Promise.all([
        redis.sRem(SERVERS_SET, srvId).catch(() => {}),
        redis.del(indexKey).catch(() => {}),
      ]);
    } catch (err) {
      console.error(`[mm:sweep-servers] Failed cleaning ${srvId}:`, err.message);
      // Lock expires naturally; another server retries
    }
  }
}

// -- Graceful shutdown

// Complexity is 6 it's time to do something...
async function gracefulShutdown(redis) {
  // Clean own socket index via Lua so normal transitions fire
  let entries;
  try {
    entries = await redis.sMembers(SERVER_INDEX);
  } catch { entries = []; }

  // Batched - the 5s force-exit timer in server.js can't afford one round trip per socket.
  await releaseIndexEntries(redis, entries);

  await Promise.all([
    redis.sRem(SERVERS_SET, SERVER_ID).catch(() => { }),
    redis.del(ALIVE_KEY).catch(() => { }),
    redis.del(SERVER_INDEX).catch(() => { }),
  ]);
}

module.exports = {
  SERVER_ID,
  ALIVE_KEY,
  GUARD_SET,
  ALLOWLIST,
  NO_OVERWRITE_SET,
  getDequeuedFor,
  setDequeuedFor,
  logDequeue,
  logEnqueue,
  logMiss,
  logAutoPause,
  runPresenceLua,
  onSocketConnect,
  onSocketDisconnect,
  onFocusChange,
  batchIsReachable,
  refreshServerAlive,
  sweepDeadServers,
  gracefulShutdown,
};