/**
 * Coins Routes - virtual currency system
 *
 * Endpoints:
 *   GET  /api/coins/balance     - current balance
 *   POST /api/coins/earn        - earn coins for an action
 *   POST /api/coins/spend       - spend coins for a feature unlock
 *   GET  /api/coins/history     - paginated ledger
 */

const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { validate } = require('../middleware/validate');
const { rescoreCallBillingTimer } = require('../services/cleanupService');
const { withTransaction } = require('../services/idempotencyService');
const { createHash } = require('node:crypto');

let pgPool, redisClient, io;
router.setDependencies = (pool, redis, socketIo) => { pgPool = pool; redisClient = redis; io = socketIo; };

const { authenticate } = require('../middleware/authMiddleware');
const { guestGuard } = require('../middleware/guestGuard');

// -- Earn caps per reason (prevents abuse) --
const EARN_LIMITS = {
  profile_complete: { amount: 20, dailyMax: 1 },
  refer_friend:     { amount: 50, dailyMax: 5 },
  comeback_reward:  { amount: 20, dailyMax: 1 }, // inactive >= 30 days
};

// -- Aggregate daily free-earn cap --
const DAILY_FREE_EARN_CAP = 150;

// -- Profile fields that must all be filled for profile_complete (mirrors the frontend
// -- COMPLETENESS_FIELDS in ProfileCompletenessCard.jsx).
const PROFILE_COMPLETE_FIELDS = ['profile_picture', 'voice_intro_url', 'name', 'age', 'gender', 'bio', 'location', 'inte...'];

function isFilled(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === 'object') return Object.keys(v).length > 0;
  if (typeof v === 'number') return v > 0;
  return v != null && String(v).trim() !== '';
}

// -- Server-side eligibility for POST /earn, run inside the credit transaction with the user row
// -- locked so concurrent claims serialize. Returns null when eligible, else the denial reason.
// -- Anything that can't be positively established is denied.
async function earnIneligibility(client, userId, reason) {
  const { rows: [u] } = await client.query(
    `SELECT account_type, is_guest, ${PROFILE_COMPLETE_FIELDS.join(', ')}
     FROM users WHERE uuid = $1 FOR UPDATE`,
    [userId]
  );
  if (!u || u.is_guest || u.account_type === 'guest') return 'Not eligible for this reward';

  if (reason === 'profile_complete') {
    // One-time reward, only once every completeness field is actually filled.
    const { rows: prior } = await client.query(
      `SELECT 1 FROM coin_ledger WHERE user_uuid = $1 AND reason = 'profile_complete' LIMIT 1`,
      [userId]
    );
    if (prior.length) return 'Profile reward already claimed';
    if (!PROFILE_COMPLETE_FIELDS.every(f => isFilled(u[f]))) return 'Complete every profile field first';
    return null;
  }

  if (reason === 'comeback_reward') {
    // churnService records churned_30d once last_active_at is 30+ days old; one reward per episode.
    const { rows } = await client.query(
      `SELECT 1 FROM churn_events ce
       WHERE ce.user_uuid = $1 AND ce.event_type = 'churned_30d'
         AND NOT EXISTS (
           SELECT 1 FROM coin_ledger cl
           WHERE cl.user_uuid = $1 AND cl.reason = 'comeback_reward' AND cl.created_at >= ce.created_at
         )
       LIMIT 1`,
      [userId]
    );
    return rows.length ? null : 'No qualifying inactivity period';
  }

  // refer_friend: the referrer is already credited automatically at the friend's signup
  // (authRoutes 'referral_bonus'), so a client-claimed credit would double-pay. Never claimable here.
  return 'Referral rewards are credited automatically when a friend signs up';
}

// -- Seconds until the next midnight in India (IST, UTC+5:30) - daily claim/earn caps reset on the user's calendar day.
function secsUntilMidnightUTC() {
  const IST_MS = 5.5 * 3600 * 1000;
  const nowIst = Date.now() + IST_MS;
  const nextMidnightIst = (Math.floor(nowIst / 86_400_000) + 1) * 86_400_000;
  return Math.max(1, Math.floor((nextMidnightIst - nowIst) / 1000));
}

// -- GET /api/coins/balance --
router.get('/balance', authenticate, async (req, res) => {
  try {
    const result = await pgPool.query(
      `SELECT coin_balance, COALESCE(promotional_coin_balance, 0) AS promotional_coin_balance, promo_expires_at FROM users WHERE uuid = $1`,
      [req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
    const { coin_balance, promotional_coin_balance, promo_expires_at } = result.rows[0];
    res.json({ balance: coin_balance || 0, promotional_balance: promotional_coin_balance || 0, promo_expires_at: promo_expires_at || null });
  } catch (err) {
    console.error(`[coins/balance] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch balance' });
  }
});

// -- GET /api/coins/earn/daily/status --
router.get('/earn/daily/status', authenticate, guestGuard, async (req, res) => {
  const dailyKey = `coins_daily:${req.user.id}:daily_claim`;
  try {
    const count = await redisClient.get(dailyKey);
    res.json({ claimed: parseInt(count || '0', 10) > 0 });
  } catch {
    res.json({ claimed: false });
  }
});

// -- POST /api/coins/earn/daily --
// -- 75-coin daily reward - gated by explicit claim (not automatic on login).
router.post('/earn/daily', authenticate, guestGuard, async (req, res) => {
  const userId = req.user.id;
  const dailyKey = `coins_daily:${userId}:daily_claim`;
  const capKey = `coins_daily:${userId}:total`;
  let reserved = false;
  let committed = false;
  try {
    // Free coins require a verified phone number - email alone is not enough because
    // phone numbers map 1-to-1 with real identities (SIM requires ID in India).
    const { rows: [u] = [] } = await pgPool.query('SELECT phone_verified FROM users WHERE uuid = $1', [userId]);
    if (!u || !u.phone_verified) {
      return res.status(403).json({ error: 'Verify your phone number to claim free coins', code: 'PHONE_VERIFICATION_REQUIRED' });
    }

    // INCR + EXPIRE in one MULTI so the key can never be left without a TTL
    // (a TTL-less key would block the user's daily claim forever).
    const [claimCount] = await redisClient.multi()
      .incr(dailyKey)
      .expire(dailyKey, secsUntilMidnightUTC())
      .exec();
    if (claimCount > 1) {
      return res.status(429).json({ error: 'Daily reward already claimed', alreadyClaimed: true });
    }
    reserved = true;

    const totalEarnedStr = await redisClient.get(capKey).catch(() => null);
    if (parseInt(totalEarnedStr || '0', 10) >= DAILY_FREE_EARN_CAP) {
      await redisClient.decr(dailyKey);
      return res.status(429).json({ error: 'Daily earn cap reached', capReached: true });
    }

    const AMOUNT = 75;
    const result = await withTransaction(pgPool, async (client) => {
      // Durable once-per-IST-day guard under the user row lock: the Redis counter above is lost on a
      // Redis flush/restart, which would otherwise let the same day be claimed again.
      const locked = await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [userId]);
      if (!locked.rows.length) throw Object.assign(new Error('User not found'), { status: 404 });
      const { rows: prior } = await client.query(
        `SELECT 1 FROM coin_ledger
         WHERE user_uuid = $1 AND reason = 'promo_daily_claim'
           AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')
         LIMIT 1`,
        [userId]
      );
      if (prior.length) throw Object.assign(new Error('Daily reward already claimed'), { status: 429 });
      const balance = await client.query(
        `UPDATE users
         SET promotional_coin_balance = COALESCE(promotional_coin_balance, 0) + $1,
             promo_expires_at = NOW() + INTERVAL '7 days'
         WHERE uuid = $2
         RETURNING coin_balance, promotional_coin_balance, promo_expires_at`,
        [AMOUNT, userId]
      );
      await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
         VALUES ($1, $2, 'promo_daily_claim', $3, $4)`,
        [userId, AMOUNT, balance.rows[0].promotional_coin_balance, `daily:${userId}:${new Date().toISOString().slice(0, 10)}`]
      );
      return balance;
    });
    committed = true;

    rescoreCallBillingTimer(userId, result.rows[0].coin_balance).catch(() => {});
    await redisClient.multi()
      .incrBy(capKey, AMOUNT)
      .expire(capKey, secsUntilMidnightUTC())
      .exec().catch(() => {});

    res.json({ earned: AMOUNT, balance: result.rows[0].coin_balance, promotional_balance: result.rows[0].promotional_coin_balance, promo_expires_at: result.rows[0].promo_expires_at });
  } catch (err) {
    if (err.status === 429) return res.status(429).json({ error: err.message, alreadyClaimed: true });
    if (reserved && !committed) await redisClient.decr(dailyKey).catch(() => {});
    console.error(`[coins/earn/daily] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to claim daily reward' });
  }
});

// -- POST /api/coins/earn --
// -- Uses Redis INCR for an atomic daily-cap check, preventing the race condition
// -- where two concurrent requests both read count < dailyMax and both credit coins.
// -- Also enforces the aggregate DAILY_FREE_EARN_CAP across all earn reasons, and the
// -- per-reason eligibility rules above. Rewards are credited to promotional_coin_balance;
// -- call billing never pays earners for promo coins, so free coins can't become payouts.
router.post('/earn', authenticate, guestGuard, async (req, res) => {
  const userId = req.user.id;
  const { reason } = req.body;
  const limit = typeof reason === 'string' && Object.hasOwn(EARN_LIMITS, reason) ? EARN_LIMITS[reason] : null;
  if (!limit) return res.status(400).json({ error: 'Unknown earn reason' });

  const dailyKey = `coins_daily:${userId}:${reason}`;
  let reserved = false;
  let committed = false;
  try {
    const { rows: [u] = [] } = await pgPool.query('SELECT phone_verified FROM users WHERE uuid = $1', [userId]);
    if (!u || !u.phone_verified) {
      return res.status(403).json({ error: 'Verify your phone number to claim free coins', code: 'PHONE_VERIFICATION_REQUIRED' });
    }

    // Check aggregate daily cap first (fast, no side effect)

    // Check aggregate daily cap first (fast, no side effect)
    const capKey = `coins_daily:${userId}:total`;
    const totalEarnedStr = await redisClient.get(capKey).catch(() => null);
    if (parseInt(totalEarnedStr || '0', 10) >= DAILY_FREE_EARN_CAP) {
      return res.status(429).json({ error: 'Daily earn cap reached', capReached: true });
    }

    // Atomically increment + set TTL to midnight in one MULTI (re-setting the same
    // midnight deadline is idempotent, and the key can never be left without a TTL).
    const [newCount] = await redisClient.multi()
      .incr(dailyKey)
      .expire(dailyKey, secsUntilMidnightUTC())
      .exec();
    if (newCount > limit.dailyMax) {
      await redisClient.decr(dailyKey);
      return res.status(429).json({ error: `Daily limit reached for ${reason}` });
    }
    reserved = true;

    const amount = limit.amount;
    const result = await withTransaction(pgPool, async (client) => {
      const denied = await earnIneligibility(client, userId, reason);
      if (denied) {
        const error = new Error(denied);
        error.status = 403;
        throw error;
      }
      const balance = await client.query(
        // promo_expires_at must be set, or promo coins credited to a user with no expiry never expire
        // (promoExpiryService only expires rows with a non-null deadline). Same 7-day window as every other promo grant.
        `UPDATE users SET promotional_coin_balance = COALESCE(promotional_coin_balance, 0) + $1,
             promo_expires_at = GREATEST(COALESCE(promo_expires_at, NOW()), NOW()) + INTERVAL '7 days'
         WHERE uuid = $2
         RETURNING coin_balance, promotional_coin_balance`,
        [amount, userId]
      );
      // balance_after is the promo balance this change applied to (as call promo debits do).
      await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after)
         VALUES ($1,$2,$3,$4)`,
        [userId, amount, reason, balance.rows[0].promotional_coin_balance]
      );
      return balance;
    });
    committed = true;

    // If this user topped up mid-call, extend their billing window
    rescoreCallBillingTimer(userId, result.rows[0].coin_balance).catch(() => {});

    // Update aggregate daily cap
    await redisClient.multi()
      .incrBy(capKey, amount)
      .expire(capKey, secsUntilMidnightUTC())
      .exec().catch(() => {});

    res.json({ earned: amount, balance: result.rows[0].coin_balance, promotional_balance: result.rows[0].promotional_coin_balance });
  } catch (err) {
    if (reserved && !committed) await redisClient.decr(dailyKey).catch(() => {});
    if (err.status === 403) return res.status(403).json({ error: err.message, notEligible: true });
    console.error(`[coins/earn] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to earn coins' });
  }
});

// Feature unlocks the frontend spends coins on via /spend (PayPerUse.jsx ids + coin price).
// Calls, premium chat, gifts, VIP DMs and photo unlocks are billed by their own endpoints.
const SPEND_REASONS = {
  profile_boost:    20,
  see_who_liked:    15,
  super_like:        5,
  read_receipt:     10,
  incognito_browse: 25,
};

// -- POST /api/coins/spend --
// Atomic single-UPDATE: the WHERE (coin_balance - coin_hold) >= $1 guard makes the balance
// check and deduction a single round-trip, eliminating the TOCTOU race.
router.post('/spend', authenticate, validate([
  body('amount').isInt({ min: 1, max: 100_000 }).withMessage('amount must be a positive integer (max 100000)'),
  body('reason').isString().trim().isIn(Object.keys(SPEND_REASONS)).withMessage('Unknown spend reason'),
]), async (req, res) => {
  const userId = req.user.id;
  const { reason, operationId } = req.body;
  const amount = Number(req.body.amount);
  if (amount !== SPEND_REASONS[reason]) {
    return res.status(400).json({ error: `amount for ${reason} must be ${SPEND_REASONS[reason]}` });
  }
  if (operationId !== undefined && (typeof operationId !== 'string' || !operationId.length || operationId.length > 128)) {
    return res.status(400).json({ error: 'Invalid spend operationId' });
  }
  const referenceId = operationId
    ? `spend:${createHash('sha256').update(userId + ':' + operationId).digest('hex')}`
    : null;
  try {
    const result = await withTransaction(pgPool, async (client) => {
      if (referenceId) {
        await client.query('SELECT id FROM users WHERE uuid = $1 FOR UPDATE', [userId]);
        const existing = await client.query(
          `SELECT change, reason, balance_after FROM coin_ledger WHERE user_uuid = $1 AND reference_id = $2`,
          [userId, referenceId]
        );
        if (existing.rows.length) {
          if (Number(existing.rows[0].change) !== -Number(amount) || existing.rows[0].reason !== reason) {
            const error = new Error('Spend operationId was used for a different request');
            error.status = 409;
            throw error;
          }
          const current = await client.query('SELECT coin_balance FROM users WHERE uuid = $1', [userId]);
          return { rows: current.rows, duplicate: true };
        }
      }
      // Coins held for a live call aren't spendable (and would trip CHECK coin_hold <= coin_balance).
      const balance = await client.query(
        `UPDATE users
         SET coin_balance = coin_balance - $1
         WHERE uuid = $2 AND coin_balance - coin_hold >= $1
         RETURNING coin_balance`,
        [amount, userId]
      );
      if (!balance.rows.length) return balance;
      await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, -amount, reason, balance.rows[0].coin_balance, referenceId]
      );
      return balance;
    });
    if (!result.rows.length) {
      // Either user not found or insufficient balance - distinguish the two
      const check = await pgPool.query('SELECT coin_balance FROM users WHERE uuid = $1', [userId]);
      if (!check.rows.length) return res.status(404).json({ error: 'User not found' });
      return res.status(402).json({ error: 'Insufficient coins', balance: check.rows[0].coin_balance || 0 });
    }
    res.json({ spent: amount, balance: result.rows[0].coin_balance, ...(result.duplicate ? { already_processed: true } : {}) });
  } catch (err) {
    console.error(`[coins/spend] [reqId:${req.requestId}]`, err.message);
    res.status(err.status || 500).json({ error: err.status === 409 ? err.message : 'Failed to spend coins' });
  }
});

// -- GET /api/coins/history --
router.get('/history', authenticate, async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  try {
    const [result, countResult] = await Promise.all([
      pgPool.query(
        `SELECT id, change, reason, balance_after, from_user_uuid, created_at
         FROM coin_ledger
         WHERE user_uuid = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [req.user.id, limit, offset]
      ),
      pgPool.query(
        `SELECT COUNT(*)::int AS total FROM coin_ledger WHERE user_uuid = $1`,
        [req.user.id]
      ),
    ]);
    res.json({ history: result.rows, total: countResult.rows[0].total });
  } catch (err) {
    console.error(`[coins/history] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

module.exports = router;