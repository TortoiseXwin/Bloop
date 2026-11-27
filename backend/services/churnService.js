const CHURN_WINDOWS = [
  { days: 3, label: 'at_risk', eventType: 'went_quiet_3d' },
  { days: 7, label: 'churned', eventType: 'churned_7d' },
  { days: 30, label: 'lost', eventType: 'churned_30d' },
];

let pgPool;
function setDependencies(pool) { pgPool = pool; }

async function detectChurn() {
  if (!pgPool) return;
  for (const { days, eventType } of CHURN_WINDOWS) {
    let client;
    try {
      client = await pgPool.connect();
      await client.query('BEGIN');
      // One instance at a time per window (churn_events has no unique key to absorb duplicates).
      const { rows: [lock] } = await client.query(`SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok`, [`churn_detect:${eventType}`]);
      if (!lock.ok) { await client.query('ROLLBACK'); continue; }

      // One event per inactivity episode: skip users already flagged since they were last active
      // (the old "last N+1 days" test re-flagged the same inactive user every N+1 days, and every
      // flag restarts the comeback reward eligibility window). Inactive accounts that can no longer
      // log in are not churn candidates. Single set-based insert instead of one INSERT per user.
      const { rowCount } = await client.query(`
        INSERT INTO churn_events(user_uuid, event_type, days_inactive, last_action, created_at)
        SELECT u.uuid, $1::text,
          FLOOR(EXTRACT(EPOCH FROM (NOW() - u.last_active_at))/86400)::int,
          (SELECT ce2.event_type FROM churn_events ce2 WHERE ce2.user_uuid = u.uuid ORDER BY ce2.created_at DESC LIMIT 1),
          NOW()
        FROM users u
        WHERE u.last_active_at IS NOT NULL
          AND u.last_active_at < NOW() - $2::float * INTERVAL '1 day'
          AND u.account_status = 'active'
          AND NOT EXISTS (
            SELECT 1 FROM churn_events ce
            WHERE ce.user_uuid = u.uuid AND ce.event_type = $1::text
              AND ce.created_at >= u.last_active_at
          )
        `, [eventType, days]);
      await client.query('COMMIT');
      if (rowCount) console.log(`[churn] flagged ${rowCount} user(s) as ${eventType}`);
    } catch (err) {
      if (client) await client.query('ROLLBACK').catch(rbErr => console.error('[churn] rollback failed:', rbErr.message));
      console.error(`[churn] detectChurn error for ${eventType}:`, err.message);
    } finally {
      if (client) client.release();
    }
  }
}

// Run once on startup, then every 6 hours
function startChurnDetection(pool) {
  setDependencies(pool);
  detectChurn().catch(err => console.error('[churn] startup run failed:', err.message));
  setInterval(() => detectChurn().catch(err => console.error('[churn] run failed:', err.message)), 6 * 60 * 60 * 1000);
}

module.exports = { startChurnDetection, detectChurn };

