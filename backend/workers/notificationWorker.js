'use strict';

// notificationWorker.js - BullMQ worker that processes scheduled push notification jobs.
//
// Run as a SEPARATE process (not inside the API server) for reliability:
//   node workers/notificationWorker.js
//
// Jobs are queued to Redis by the scheduler (see scheduleNotificationJobs below).
// The worker picks them up, applies suppression rules, and calls pushService.

const { Worker, Queue } = require('bullmq');
const push = require('../services/pushService');

const QUEUE_NAME = 'notifications';

// - Connection config

function redisConnection() {
  return {
    host:     process.env.REDIS_HOST     || 'localhost',
    port:     parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
  };
}

// - Queue instance (used by the API server to enqueue jobs)

let notifQueue = null;

function getQueue() {
  if (!notifQueue) {
    notifQueue = new Queue(QUEUE_NAME, { connection: redisConnection() });
  }
  return notifQueue;
}

// - Job processor

async function processJob(job) {
  const { type, userId, payload } = job.data;

  switch (type) {
    case 'favorite_online':
      // earnerId lets pushService skip the push when payer and earner are blocked
      await push.notifyFavoriteOnline(userId, payload.name, payload.earnerName, payload.earnerId || null);
      break;

    case 'coins_expiry':
      await push.notifyCoinsExpiringSoon(userId, payload.name, payload.daysLeft);
      break;

    default:
      // Generic push with explicit title/body
      if (payload.title && payload.body) {
        await push.sendPush(userId, type, payload.title, payload.body, payload.data || {});
      }
  }
}

// - Worker startup

function startWorker() {
  const connection = redisConnection();

  // BullMQ v5 has no QueueScheduler (delayed/retried jobs are handled by the Worker);
  // constructing one threw and crashed the standalone worker on startup.
  const worker = new Worker(QUEUE_NAME, processJob, {
    connection,
    concurrency: 5, // process up to 5 notifications in parallel
  });

  worker.on('completed', job => {
    console.log(`[notif-worker] Job ${job.id} (${job.data.type}) completed for user ${job.data.userId}`);
  });

  worker.on('failed', (job, err) => {
    console.error(`[notif-worker] Job ${job?.id} failed:`, err.message);
  });

  console.log('[notif-worker] Notification worker started');
  return { worker };
}

// - Scheduler: enqueue daily coin notifications
//
// Call this once per hour from a cron or setInterval in the API server.
// It queries users who haven't claimed today and whose preferred notification
// hour matches the current hour (in their local timezone), then enqueues a job.

// - Coin-expiry push (run from cleanup service context)

async function scheduleCoinExpiryJobs(pgPool) {
  if (!pgPool) return;
  try {
    const queue = getQueue();
    // Users whose coins expire within 7 days and have a push token.
    // device_tokens is keyed by user_uuid (notificationsRoutes writes only that column),
    // and pushService looks tokens up by uuid - so the job's userId must be the uuid.
    const { rows } = await pgPool.query(`
      SELECT u.uuid AS id, u.name,
             EXTRACT(DAY FROM u.coins_expire_at - NOW())::int AS days_left
      FROM users u
      WHERE EXISTS (SELECT 1 FROM device_tokens dt WHERE dt.user_uuid = u.uuid)
        AND u.coin_balance > 0
        AND u.coins_expire_at IS NOT NULL
        AND u.coins_expire_at > NOW()
        AND u.coins_expire_at <= NOW() + INTERVAL '7 days'
    `);

    const today = new Date().toISOString().slice(0, 10);
    // One addBulk round trip instead of a sequential add per user. Finished jobs are
    // pruned after 2 days (still long enough for the per-day jobId to dedupe re-runs)
    // so completed/failed job hashes don't accumulate in Redis forever.
    if (rows.length) await queue.addBulk(rows.map(user => ({
      name: 'coins_expiry',
      data: {
        type: 'coins_expiry',
        userId: user.id,
        payload: { name: user.name, daysLeft: user.days_left },
      },
      opts: {
        jobId: `coins_expiry:${user.id}:${today}`,
        attempts: 2,
        backoff: { type: 'fixed', delay: 300_000 },
        removeOnComplete: { age: 2 * 24 * 3600 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    })));
  } catch (err) {
    console.error('[notif-scheduler] scheduleCoinExpiryJobs error:', err.message);
  }

  // Promo-coin expiry: warn 2 days before promo_expires_at
  try {
    const queue = getQueue();
    const { rows: promoRows } = await pgPool.query(`
      SELECT u.uuid AS id, u.name,
             EXTRACT(DAY FROM u.promo_expires_at - NOW())::int AS days_left,
             u.promotional_coin_balance AS promo_balance
      FROM users u
      WHERE EXISTS (SELECT 1 FROM device_tokens dt WHERE dt.user_uuid = u.uuid)
        AND u.promotional_coin_balance > 0
        AND u.promo_expires_at IS NOT NULL
        AND u.promo_expires_at > NOW()
        AND u.promo_expires_at <= NOW() + INTERVAL '2 days'
    `);
    const today = new Date().toISOString().slice(0, 10);
    if (promoRows.length) await queue.addBulk(promoRows.map(user => ({
      name: 'promo_expiry',
      data: {
        type: 'promo_expiry',
        userId: user.id,
        payload: { name: user.name, daysLeft: user.days_left, promoBalance: user.promo_balance },
      },
      opts: {
        jobId: `promo_expiry:${user.id}:${today}`,
        attempts: 2,
        backoff: { type: 'fixed', delay: 300_000 },
        removeOnComplete: { age: 2 * 24 * 3600 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    })));
  } catch (err) {
    console.error('[notif-scheduler] promo-expiry error:', err.message);
  }
}

module.exports = {
  startWorker,
  getQueue,
  scheduleCoinExpiryJobs,
};

// Start the worker when this file is run directly: node workers/notificationWorker.js
if (require.main === module) {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
  // pushService needs a DB pool; sendPush() returns early without one (tokens, daily cap
  // and suppression all live in Postgres), so a null pool silently dropped every job.
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: parseInt(process.env.PG_POOL_MAX_WORKER || '5', 10),
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
  });
  pool.on('error', (err) => console.error('[notif-worker:pg-pool-error]', err.message));
  push.setDependencies(pool);
  startWorker();
}
