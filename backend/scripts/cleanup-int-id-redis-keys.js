/**
 * cleanupIntIdRedisKeys.js - one-time cleanup after the 2026-11-01 uuid unification.
 *
 * Matchmaking now keys every earner by users.uuid. Entries written earlier with the
 * integer users.id are orphaned; most expire on their own, these never do:
 *   - Integer members in matchmaking:{surface}:{lang} and matchmaking:flexible:{surface}
 *     ('{id}' / '{id}:{lang}') - inflate /card, /stats and queue-depth inputs
 *   - earner:rest:{int}, earner:dequeued_for:{int} - no TTL
 *
 * Usage:
 *   DRY_RUN=1 node scripts/cleanupIntIdRedisKeys.js   (report only)
 *   node scripts/cleanupIntIdRedisKeys.js
 *
 * Uses the same REDIS_HOST as the server. Safe to run while the server is live:
 * nothing current is written with integer ids.
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { createClient } = require('redis');

const DRY_RUN = process.env.DRY_RUN === '1';
const SURFACES = ['audio', 'video', 'chat'];
const INT_RE = /^\d+$/;

async function main() {
  const redis = createClient({ url: `redis://${process.env.REDIS_HOST}:6379` });
  await redis.connect();

  let members = 0, keys = 0;

  // 1. Queue zsets
  for (const surface of SURFACES) {
    const langs = await redis.sMembers(`matchmaking:languages:${surface}`);
    const queueKeys = langs.map(l => `matchmaking:${surface}:${l}`);
    for (const key of queueKeys) {
      const stale = (await redis.zRange(key, 0, -1)).filter(m => INT_RE.test(m));
      if (stale.length) {
        members += stale.length;
        console.log(`  ${key}: ${stale.length} integer member(s)`);
        if (!DRY_RUN) await redis.zRem(key, stale);
      }
    }
    const flexKey = `matchmaking:flexible:${surface}`;
    const flexStale = (await redis.zRange(flexKey, 0, -1)).filter(m => INT_RE.test(m.split(':')[0]));
    if (flexStale.length) {
      members += flexStale.length;
      console.log(`  ${flexKey}: ${flexStale.length} integer member(s)`);
      if (!DRY_RUN) await redis.zRem(flexKey, flexStale);
    }
  }

  // 2. Persistent per-earner keys
  for (const prefix of ['earner:rest:', 'earner:dequeued_for:']) {
    const batch = [];
    for await (const k of redis.scanIterator({ MATCH: `${prefix}*`, COUNT: 500 })) {
      if (INT_RE.test(k.slice(prefix.length))) batch.push(k);
    }
    if (batch.length) {
      keys += batch.length;
      console.log(`  ${prefix}*: ${batch.length} integer-keyed key(s)`);
      if (!DRY_RUN) await redis.del(batch);
    }
  }

  console.log(`[cleanupIntIdRedisKeys] ${DRY_RUN ? 'DRY RUN - would remove' : 'removed'} ${members} queue member(s), ${keys} key(s)`);
  await redis.disconnect();
}

main().catch(err => { console.error('[cleanupIntIdRedisKeys] fatal:', err.message); process.exit(1); });