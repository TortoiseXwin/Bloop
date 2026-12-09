'use strict';

/**
 * Block service - single source of truth for blocking (mutual invisibility).
 *
 * Storage: blocked_users (blocker_uuid, blocked_uuid), unique per pair.
 * A block in EITHER direction hides the two users from each other everywhere and
 * stops all contact. Blocking is separate from reporting (no flag/ban strike).
 *
 * Cache: blocks:{uuid} SET of uuids blocked in either direction, TTL 1h.
 * Contains BLOCK_CACHE_EMPTY when the user has no blocks, so an empty result is
 * cached too. Invalidated for both users on every block/unblock.
 * blocks:{uuid}:gen generation counter, bumped on every invalidate. A refill only
 * writes if the generation it read before querying the DB is still current, so a
 * refill that raced a block can't re-cache the pre-block set.
 */

const BLOCK_CACHE_TTL_S = 3600;
const BLOCK_GEN_TTL_S = 86400;
const BLOCK_CACHE_EMPTY = '__none__';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// KEYS[1] cache set, KEYS[2] gen key; ARGV[1] gen seen before the DB read, ARGV[2] TTL, ARGV[3..] members
const REFILL_IF_CURRENT_LUA = `
if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('SADD', KEYS[1], unpack(ARGV, 3))
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
return 1`;

function cacheKey(userId) {
  return `blocks:${userId}`;
}

function genKey(userId) {
  return `blocks:${userId}:gen`;
}

function isValidUserId(id) {
  return typeof id === 'string' && UUID_RE.test(id);
}

/** Set<string> of uuids this user blocked or was blocked by. */
async function getBlockedIds(pg, redis, userId) {
  const uid = String(userId);
  const key = cacheKey(uid);
  // No Redis client at all behaves like a Redis outage: read straight from Postgres, skip the cache refill.
  const [cached, gen] = redis ? await Promise.all([
    redis.sMembers(key).catch(() => null),
    redis.get(genKey(uid)).catch(() => undefined),
  ]) : [null, undefined];
  if (cached && cached.length) {
    return new Set(cached.filter(v => v !== BLOCK_CACHE_EMPTY));
  }
  const { rows } = await pg.query(
    `SELECT blocked_uuid AS id FROM blocked_users WHERE blocker_uuid = $1
     UNION
     SELECT blocker_uuid AS id FROM blocked_users WHERE blocked_uuid = $1`,
    [uid]
  );
  const ids = rows.map(r => String(r.id));
  // gen === undefined: Redis read failed, so skip the refill rather than risk a stale write.
  if (gen !== undefined) {
    redis.eval(REFILL_IF_CURRENT_LUA, {
      keys: [key, genKey(uid)],
      arguments: [gen ?? '0', String(BLOCK_CACHE_TTL_S), ...(ids.length ? ids : [BLOCK_CACHE_EMPTY])],
    }).catch(() => {});
  }
  return new Set(ids);
}

/** True when either user has blocked the other. */
async function isBlockedEitherWay(pg, redis, a, b) {
  if (!a || !b || String(a) === String(b)) return false;
  const blocked = await getBlockedIds(pg, redis, a);
  return blocked.has(String(b));
}

/** Drop items whose user id (via getId) is blocked either way with userId. */
async function filterBlocked(pg, redis, userId, items, getId = x => x) {
  if (!items.length) return items;
  const blocked = await getBlockedIds(pg, redis, userId);
  if (!blocked.size) return items;
  return items.filter(item => !blocked.has(String(getId(item))));
}

// Bumps both generations (so in-flight refills drop their result) and clears the block sets
// plus both users' cached Discover/Browse lists (profileRoutes /matches/suggestions).
// A failed invalidation would leave the old (pre-block) set cached for up to an hour, so a blocked user could
// keep messaging. It is retried once and then thrown: the block row is already committed and block/unblock are
// idempotent, so the caller's 500 makes the client retry the whole call.
async function invalidate(redis, a, b) {
  if (!redis) return; // no cache exists; reads go straight to Postgres
  const run = () => redis.multi()
    .incr(genKey(a)).expire(genKey(a), BLOCK_GEN_TTL_S)
    .incr(genKey(b)).expire(genKey(b), BLOCK_GEN_TTL_S)
    .del([cacheKey(a), cacheKey(b), `matches:${a}`, `matches:${a}:room`, `matches:${b}`, `matches:${b}:room`])
    .exec();
  try {
    await run();
  } catch (firstErr) {
    console.error('[blockService] cache invalidation failed, retrying:', firstErr.message);
    try {
      await run();
    } catch (retryErr) {
      console.error(`[blockService] cache invalidation FAILED for ${a}/${b}:`, retryErr.message);
      throw retryErr;
    }
  }
}

// Both users' tabs hear about it so open chats/calls between them end. `userId` is always the
// OTHER person from the receiving user's side (what existing listeners read).
function emitBlockChanged(io, blockerId, blockedId, blocked) {
  const base = { blockerId, blockedId, blocked };
  io.to(`user:${blockerId}`).emit('block:changed', { ...base, userId: blockedId });
  io.to(`user:${blockedId}`).emit('block:changed', { ...base, userId: blockerId });
}

module.exports = {
  isValidUserId,
  getBlockedIds,
  getBlockedUuids: getBlockedIds,
  isBlockedEitherWay,
  filterBlocked,
  invalidate,
  emitBlockChanged,
};
