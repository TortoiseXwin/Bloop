'use strict';

/**
 * Unified presence module - replaces the fragmented presence:online SET.
 *
 * Two Redis structures:
 *
 *   user:{userId}:sockets   ZSET   socketId -> timestamp
 *     - One entry per live socket connection (handles multi-tab/device).
 *     - TTL = SOCKET_SET_TTL_S so the whole key self-heals after a server crash.
 *     - Updated on every socket connect AND every ping (every 20s from client).
 *
 *   global:online           ZSET   userId -> timestamp (last seen)
 *     - Single discovery pool for all online users.
 *     - Score = Date.now() so callers can check freshness.
 *     - No per-member TTL (ZSET members don't support it); swept by sweepStale().
 *     - Replaces the old presence:online plain SET.
 *
 * Key rules:
 *   - markAlive()       - call on connect AND on each socket ping.
 *   - markSocketGone()  - call on socket disconnect.
 *   - isOnline()        - used by every endpoint that needs a presence check.
 *   - sweepStale()      - call every 30s to evict entries whose score is stale
 *                         (guards against crashes where markSocketGone never fired).
 *   - resetOnStartup()  - called once at server start to flush ghost entries.
 */

const SOCKET_SET_TTL_S = 90;                 // >3x the 25s engine heartbeat; tolerates one missed beat + throttled client pings
const STALE_MS         = SOCKET_SET_TTL_S * 1000;
const GLOBAL_ONLINE    = 'global:online';

function socketSetKey(userId) {
    return `user:${userId}:sockets`;
}

/**
 * Record a socket as alive. Call on every connect and on every ping.
 * Returns true when this is the first socket for the user (online transition).
 */
async function markAlive(redis, userId, socketId) {
    const uid    = String(userId);
    const sid    = String(socketId);
    const setKey = socketSetKey(uid);
    const now    = Date.now();

    // Single round trip: ZCARD runs inside the MULTI so the "was empty" check and
    // the upsert are atomic (runs on every ping, so this matters).
    const [prevCount] = await redis.multi()
        .zCard(setKey)                                              // sockets before this upsert
        .zAdd(setKey, [{ score: now, value: sid }])                 // upsert this socket
        .expire(setKey, SOCKET_SET_TTL_S)                           // self-healing TTL on the whole key
        .zAdd(GLOBAL_ONLINE, [{ score: now, value: uid }])          // refresh discovery score
        .exec();

    return Number(prevCount) === 0; // true = user just came online (first socket)
}

// Atomic socket removal: ZREM + ZCARD + conditional global ZREM in one round trip.
// Prevents a concurrent markAlive() on another socket being undone by a stale ZCARD.
const SOCKET_GONE_LUA = `
redis.call('ZREM', KEYS[1], ARGV[1])
local n = redis.call('ZCARD', KEYS[1])
if n == 0 then redis.call('ZREM', KEYS[2], ARGV[2]) end
return n
`;

/**
 * Remove a socket from the live set. Call on every socket disconnect.
 * Returns true when the user now has zero live sockets (offline transition).
 */
async function markSocketGone(redis, userId, socketId) {
    const uid    = String(userId);
    const sid    = String(socketId);
    const setKey = socketSetKey(uid);

    const remaining = await redis.eval(SOCKET_GONE_LUA, {
        keys:      [setKey, GLOBAL_ONLINE],
        arguments: [sid, uid],
    }).catch(() => 0);

    return Number(remaining) === 0; // true = user is now fully offline
}

/**
 * Force a user fully offline regardless of reference count.
 * Use on explicit logout where the session is destroyed before the socket tears down.
 */
async function forceOffline(redis, userId) {
    const uid    = String(userId);
    const setKey = socketSetKey(uid);
    await Promise.all([
        redis.del(setKey).catch(() => {}),
        redis.zRem(GLOBAL_ONLINE, uid).catch(() => {}),
    ]);
}

/**
 * Check if a user is currently online (has a fresh score in global:online).
 */
async function isOnline(redis, userId) {
    const score = await redis.zScore(GLOBAL_ONLINE, String(userId)).catch(() => null);
    if (score === null) return false;
    return score > Date.now() - STALE_MS;
}

/**
 * Batch online check - more efficient than calling isOnline() in a loop.
 * Returns a Map<string userId, boolean>.
 */
async function batchIsOnline(redis, userIds) {
    if (!userIds.length) return new Map();
    const cutoff  = Date.now() - STALE_MS;
    const members = userIds.map(String);
    // ZMSCORE returns an array of scores (null = not a member) in one round trip.
    // node-redis v4 names it `zmScore` (lowercase m) - the old `zMScore` call threw a TypeError
    // that callers swallowed into an empty Map, so EVERY user read as offline.
    let scores;
    try {
        scores = typeof redis.zmScore === 'function'
            ? await redis.zmScore(GLOBAL_ONLINE, members)
            : await Promise.all(members.map(m => redis.zScore(GLOBAL_ONLINE, m)));
    } catch {
        scores = members.map(() => null);
    }
    const result = new Map();
    userIds.forEach((id, i) => {
        const s = scores[i];
        result.set(String(id), s !== null && s !== undefined && s > cutoff);
    });
    return result;
}

/**
 * Count of users currently online (fresh score).
 * Used by admin/debug endpoints.
 */
async function getOnlineCount(redis) {
    const cutoff = Date.now() - STALE_MS;
    return redis.zCount(GLOBAL_ONLINE, cutoff, '+inf').catch(() => 0);
}

/**
 * Remove entries from global:online whose score is older than STALE_MS.
 * ZSET members have no per-entry TTL - this is the safety net for crashed servers.
 * Schedule every 30s (roughly SOCKET_SET_TTL_S / 2).
 */
async function sweepStale(redis) {
    const cutoff = Date.now() - STALE_MS;
    return redis.zRemRangeByScore(GLOBAL_ONLINE, '-inf', cutoff).catch(() => 0);
}

/**
 * Called once at server startup.
 * Flushes global:online so ghost entries from before the restart don't survive.
 * Individual user:{id}:sockets keys self-expire via their TTL.
 */
async function resetOnStartup(redis) {
    await redis.del(GLOBAL_ONLINE).catch(() => {});
}

async function listOnline(redis, limit = 2000) {
    return redis.zRangeByScore(GLOBAL_ONLINE, Date.now() - STALE_MS, '+inf', { LIMIT: { offset: 0, count: limit } })
        .then(ids => ids.map(String))
        .catch(() => []);
}

module.exports = {
    GLOBAL_ONLINE,
    listOnline,
    markAlive,
    markSocketGone,
    forceOffline,
    isOnline,
    batchIsOnline,
    getOnlineCount,
    sweepStale,
    resetOnStartup,
};
