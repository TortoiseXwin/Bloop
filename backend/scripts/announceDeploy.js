/**
 * announceDeploy.js - broadcast a push notification to all users at deploy time.
 *
 * Usage:
 *   node scripts/announceDeploy.js "Your custom message here"
 *   node scripts/announceDeploy.js   (uses default message)
 *
 * Requires the same DATABASE_URL and push env vars as the main server.
 * Run after the new server is live so deep links open the updated app.
 *
 * Safety: sendPush already applies each user's daily cap and notification
 * suppression preferences - no user is ever flooded.
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { Pool } = require('pg');
const { createClient } = require('redis');
const pushService = require('../services/pushService');

const CUSTOM_MESSAGE = process.argv[2] || null;
const BATCH_SIZE = 50; // concurrent sendPush calls
const DRY_RUN = process.env.DRY_RUN === '1';

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : false });
  const redis = createClient({ url: process.env.REDIS_URL });
  await redis.connect();

  pushService.setDependencies(pool, redis);

  const { rows: users } = await pool.query(`
    // device_tokens is keyed by user_uuid and sendPush locks tokens up by uuid.
    SELECT u.uuid AS id, u.name
    FROM users u
    WHERE EXISTS (SELECT 1 FROM device_tokens dt WHERE dt.user_uuid = u.uuid)
    ORDER BY u.uuid
  `);

  console.log(`[announceDeploy] ${DRY_RUN ? 'DRY RUN - ' : ''}broadcasting to ${users.length} users with device tokens`);

  let sent = 0, suppressed = 0, failed = 0;

  for (let i = 0; i < users.length; i += BATCH_SIZE) {
    const batch = users.slice(i, i + BATCH_SIZE);
    await Promise.all(batch.map(async (u) => {
      if (DRY_RUN) { console.log(`  [dry] would notify user ${u.id} (${u.name})`); return; }
      try {
        const result = await pushService.notifyAppUpdate(u.id, u.name, CUSTOM_MESSAGE);
        if (result.suppressed) suppressed++;
        else if (result.sent > 0) sent++;
        else failed++;
      } catch { failed++; }
    }));
    if (!DRY_RUN) console.log(`  progress: ${Math.min(i + BATCH_SIZE, users.length)}/${users.length}`);
  }

  if (!DRY_RUN) {
    console.log(`[announceDeploy] done - sent: ${sent}, suppressed: ${suppressed}, failed: ${failed}`);
  }

  await redis.disconnect();
  await pool.end();
}

main().catch(err => { console.error('[announceDeploy] fatal:', err.message); process.exit(1); });