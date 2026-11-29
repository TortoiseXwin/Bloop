'use strict';

/**
 * Session store — single place that writes `session:{token}` and keeps a
 * per-user index so every session of a user can be revoked.
 *
 *   session:{token}        STRING  JSON user payload, TTL = session length
 *   user:{userId}:sessions SET     tokens issued to this user, TTL = INDEX_TTL_S
 *
 * Session JSON carries `session_ttl` (original length in seconds) so heartbeats
 * can slide the expiry back to that length without ever shortening it.
 * Index entries for expired tokens are harmless; they are pruned on revoke.
 */

const INDEX_TTL_S = 30 * 24 * 60 * 60; // >= longest session length
const DEFAULT_TTL_S = 86400;
const GUEST_DEFAULT_TTL_S = 3600;

function sessionKey(token) {
  return `session:${token}`;
}

function indexKey(userId) {
  return `user:${userId}:sessions`;
}

function userIdOf(user) {
  return String(user.id || user.uuid);
}

// Length a session should slide back to on activity.
function ttlOf(user) {
  const n = Number(user?.session_ttl);
  if (n > 0) return n;
  return user && (user.account_type === 'guest' || user.is_guest) ? GUEST_DEFAULT_TTL_S : DEFAULT_TTL_S;
}

/** Create a session and register it in the user's index. One round trip. */
async function createSession(redis, token, user, ttlSeconds) {
  const payload = { ...user, session_ttl: ttlSeconds };
  const uid = userIdOf(payload);
  await redis.multi()
    .set(sessionKey(token), JSON.stringify(payload), { EX: ttlSeconds })
    .sAdd(indexKey(uid), token)
    .expire(indexKey(uid), INDEX_TTL_S)
    .exec();
  return payload;
}

/** Rewrite session payload, keeping its remaining TTL. No-op if the session is gone. */
async function patchSession(redis, token, user) {
  return redis.set(sessionKey(token), JSON.stringify(user), { KEEPTTL: true, XX: true });
}

// Extend to ARGV[1] seconds only if the remaining TTL is shorter (EXPIRE GT needs Redis 7).
const TOUCH_LUA = `
local ttl = redis.call('TTL', KEYS[1])
if ttl == -2 then return 0 end
if ttl < tonumber(ARGV[1]) then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return 1
`;

/**
 * Sliding expiry: extend back to the session's original length, never shorten.
 * Also (re)registers the token in the user's index, so sessions created before the
 * index existed become revocable after their first heartbeat. Same tick = one pipeline.
 */
async function touchSession(redis, token, user) {
  const uid = userIdOf(user);
  const [alive] = await Promise.all([
    redis.eval(TOUCH_LUA, { keys: [sessionKey(token)], arguments: [String(ttlOf(user))] }),
    redis.sAdd(indexKey(uid), token).catch(() => {}),
    redis.expire(indexKey(uid), INDEX_TTL_S).catch(() => {}),
  ]);
  return alive;
}

/** Destroy one session (logout). */
async function destroySession(redis, token, userId) {
  const m = redis.multi().del(sessionKey(token));
  if (userId) m.sRem(indexKey(String(userId)), token);
  return m.exec();
}

/**
 * Revoke every session of a user except `exceptToken` (password change keeps the
 * current device). Live sockets holding a revoked token are told and disconnected,
 * across instances via the Socket.IO Redis adapter.
 */
async function revokeAllSessions(redis, userId, { exceptToken = null, io = null } = {}) {
  const uid = String(userId);
  const tokens = await redis.sMembers(indexKey(uid)).catch(() => []);
  const doomed = tokens.filter(t => t !== exceptToken);
  const m = redis.multi();
  if (doomed.length) m.del(doomed.map(sessionKey));
  if (exceptToken && tokens.includes(exceptToken)) {
    m.del(indexKey(uid)).sAdd(indexKey(uid), exceptToken).expire(indexKey(uid), INDEX_TTL_S);
  } else {
    m.del(indexKey(uid));
  }
  await m.exec();

  if (io) {
    const sockets = await io.in(`user:${uid}`).fetchSockets().catch(() => []);
    for (const s of sockets) {
      if (exceptToken && s.data?.token === exceptToken) continue;
      s.emit('auth:revoked');
      s.disconnect(true);
    }
  }
  return doomed.length;
}

module.exports = {
  INDEX_TTL_S,
  sessionKey,
  indexKey,
  ttlOf,
  createSession,
  patchSession,
  touchSession,
  destroySession,
  revokeAllSessions,
};
