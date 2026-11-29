// Runs fn on one instance only: SET NX with a TTL. The lock is left to expire (not released), so with
// ttlSecs just under the interval each tick runs once across all PM2 workers / pods.
// Without Redis there is only one process, so fn just runs.
async function runLocked(redis, key, ttlSecs, fn) {
  try {
    if (redis) {
      const got = await redis.set(key, '1', { NX: true, EX: ttlSecs });
      if (!got) return;
    }
    await fn();
  } catch (err) {
    console.error(`[lock:${key}]`, err.message);
  }
}

module.exports = { runLocked };