'use strict';

// Runtime kill-switches (signup, calls, withdrawals, premium chat), stored in one Redis hash so an
// admin can turn a feature off in seconds without a deploy. Reads are cached for a few seconds so
// the hot path never waits on Redis; if Redis is unreachable the last known value (default: on) is used.

const KEY = 'admin:config:feature_switches';
const NAMES = ['signup', 'calls', 'withdrawals', 'premium_chat'];
const CACHE_MS = 5000;

let redis = null;
let cache = {};
let cachedAt = 0;

function init(redisClient) { redis = redisClient; }

let inflight = null;

// One Redis read at a time: when the 5 s cache expires, every concurrent request would otherwise fire its own HGETALL.
// Complexity is 7.3 It's time to do something..
function refresh() { // 🟩
  if (!redis) return Promise.resolve();
  if (inflight) return inflight;
  // Complexity is 4 Everything is cool!
  inflight = (async () => { // 🟩
    try {
      const raw = await redis.hGetAll(KEY);
      const next = {};
      for (const n of NAMES) next[n] = raw?.[n] !== 'off';
      cache = next;
      cachedAt = Date.now();
    } catch (e) {
      console.error('[featureSwitches] refresh failed:', e.message);
      cachedAt = Date.now();
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function isEnabled(name) {
  if (Date.now() - cachedAt > CACHE_MS) await refresh();
  return cache[name] !== false;
}

// Complexity is 4 Everything is cool!
async function setSwitch(name, enabled) { // 🟩
  if (!NAMES.includes(name)) throw new Error('Unknown switch: ' + name);
  await redis.hSet(KEY, name, enabled ? 'on' : 'off');
  cache = { ...cache, [name]: !!enabled };
  cachedAt = Date.now();
}

async function snapshot() {
  await refresh();
  return NAMES.reduce((o, n) => ({ ...o, [n]: cache[n] !== false }), {});
}

function gate(name) {
  return async (req, res, next) => {
    if (await isEnabled(name)) return next();
    return res.status(503).json({ error: 'This feature is temporarily unavailable. Please try again later.', code: 'FEATURE_DISABLED', feature: name });
  };
}

module.exports = { init, isEnabled, setSwitch, snapshot, gate, NAMES };