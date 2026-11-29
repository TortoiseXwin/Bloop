'use strict';

// Commission Service
//
// Runs a nightly batch that processes new coin purchases and wallet earnings
// by referred users, credits commission to referrers, and sends notifications
// for large events.

// earner_wallet_ledger.change stores PAISE (since add_economy_v2.sql migration).
// Divide by 100 to convert paise -> INR. Never multiply - that was the pre-migration unit.
const PAISE_PER_INR = 100;

const { withTransaction } = require('./idempotencyService');
const { runLocked }      = require('./redisLock');
const runtimeConfig      = require('./runtimeConfig');
const { COMMISSION_TIERS, REFEREE_REWARD, COMMISSION_POLICY } = runtimeConfig;

// Joins a coin_ledger purchase row (alias cl) to the real captured Razorpay payment that
// created it and yields paid.amount_inr - what the buyer actually paid, not today's pack price.
// New rows carry reference_id = payment id (coinPurchaseService); older rows are matched on
// the same-transaction timestamp + pack + coins. No matching payment ? no commission.
const PAID_PURCHASE_JOIN = `
  JOIN LATERAL (
    SELECT rt.amount_inr
    FROM coin_purchases cp
    JOIN razorpay_transactions rt
      ON rt.razorpay_payment_id = cp.razorpay_payment_id
     AND rt.user_uuid = cp.user_uuid
     AND rt.status = 'captured'
    WHERE cp.user_uuid = cl.user_uuid
      AND cp.pack_id = split_part(cl.reason, ':', 2)
      AND cp.coins_added = cl.change
      AND (cp.razorpay_payment_id = cl.reference_id
           OR (cl.reference_id IS NULL AND cp.created_at = cl.created_at))
    LIMIT 1
  ) paid ON TRUE`;

// Withdrawal auto-approval, notification threshold and the chargeback hold are admin settings
// (Referral Rewards > commission policy), read live from COMMISSION_POLICY.

// Complexity is 4.1 Everything is cool!
function getCurrentTier(referralCount, totalGrossINR) {
  let current = COMMISSION_TIERS[0];
  for (const t of COMMISSION_TIERS) {
    if (referralCount >= t.minReferrals && totalGrossINR >= t.minINR) current = t;
  }
  return current;
}

// Exported so referralRoutes and adminRoutes can reuse the same tier table.
module.exports.COMMISSION_TIERS = COMMISSION_TIERS;
module.exports.getCurrentTier    = getCurrentTier;
Object.defineProperty(module.exports, 'AUTO_APPROVE_THRESHOLD', { enumerable: true, get: () => COMMISSION_POLICY.AUTO_APPROVE_INR });

let pgPool;
let io;
let redisDb;

function setDependencies(pool, socketIo, redisClient) {
  pgPool  = pool;
  io      = socketIo || null;
  redisDb = redisClient || null;
}

// Complexity is 5 Everything is cool!
function initCommissionService(pool, socketIo, redisClient) {
  setDependencies(pool, socketIo, redisClient);

  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  // Lock TTL: 23 h - long enough to prevent double-runs on adjacent instances,
  // short enough to allow retries after a crash before the next 24 h tick.
  const LOCK_TTL_SECS = 23 * 60 * 60;
  console.log('[commission] service initialized - nightly batch every 24 h');

  // Complexity is 4 Everything is cool!
  const run = () => {
    if (redisDb) {
      runLocked(redisDb, 'lock:commission:daily', LOCK_TTL_SECS, runDailyCommission)
        .catch(err => console.error('[commission] scheduled run failed:', err.message));
    } else {
      runDailyCommission().catch(err =>
        console.error('[commission] scheduled run failed:', err.message));
    }
  };

  // Run once at startup (catches any transactions missed during downtime),
  // then repeat every 24 h.
  run();
  setInterval(run, TWENTY_FOUR_HOURS);
}

// -- Main batch entry-point --------------------------------------------------

async function runDailyCommission() {
  console.log('[commission] batch starting...');
  const t0 = Date.now();
  const [coins, released] = await Promise.all([
    processCoinPurchases(),
    releaseHeldCommissions(),
  ]);
  console.log(
    `[commission] batch done in ${Date.now() - t0} ms - ` +
    `coin events: ${coins}, held commissions released: ${released}`
  );
}

// Public so POST /api/admin/commission/settle can call it directly.
module.exports.runDailyCommission = runDailyCommission;

// -- Coin purchase processing ------------------------------------------------
// Only reasons that start with 'purchase:' represent real money spent.
// Referral bonus, login rewards, gifts, etc. are excluded automatically.

// Complexity is 7.1 It's time to do something.
async function processCoinPurchases() {
  // Pull every coin-ledger purchase row whose buyer was referred by someone,
  // and that hasn't already been credited (ON CONFLICT handles idempotency).
  const { rows } = await pgPool.query(`
    SELECT
      cl.id                  AS txn_id,
      cl.user_uuid           AS referred_user_uuid,
      cl.reason              AS reason,
      cl.created_at          AS purchase_at,
      paid.amount_inr        AS paid_inr,
      rc.owner_uuid          AS referrer_uuid,
      rc.code,
      rc.uses,
      referrer.is_earner     AS referrer_is_earner
    FROM coin_ledger cl
    JOIN users u ON u.uuid = cl.user_uuid
    JOIN referral_codes rc
      ON rc.code = u.referred_by_code
     AND rc.is_active = TRUE
    JOIN users referrer ON referrer.uuid = rc.owner_uuid
    ${PAID_PURCHASE_JOIN}
    WHERE cl.reason LIKE 'purchase:%'
      AND cl.change > 0
      AND u.is_earner = FALSE
      AND NOT EXISTS (
        SELECT 1 FROM commission_ledger
        WHERE source_type = 'coin_purchase'
          AND source_transaction_id = cl.id
      )
  `);

  let credited = 0;
  for (const row of rows) {
    const grossINR = Number(row.paid_inr);
    if (!Number.isFinite(grossINR) || grossINR <= 0) {
      console.error(`[commission] skipping coin txn ${row.txn_id}: invalid paid amount`, row.paid_inr);
      continue;
    }
    // One bad row (e.g. deleted referrer) must not block every row behind it on each run.
    try {
      await creditCommission({
        referrerId:     row.referrer_uuid,
        referredUserId: row.referred_user_uuid,
        sourceType:     'coin_purchase',
        txnId:          row.txn_id,
        grossINR,
        referralCount:  row.uses,
        referrerIsEarner: row.referrer_is_earner === true,
        holdUntil:      new Date(new Date(row.purchase_at).getTime() + holdMs()),
      });
      credited++;
    } catch (err) {
      console.error(`[commission] coin txn ${row.txn_id} failed (will retry next run):`, err.message);
    }
  }
  return credited;
}

// -- Core credit logic -------------------------------------------------------

// holdUntil: Date - if set, commission is stored but wallet credit deferred until that date.
// Pass null (default) for immediate credit (earner-side call earnings, already settled).
// Pass a future Date for payer-side coin purchases (7-day chargeback window).
// Complexity is 11.2 You must be kidding
async function creditCommission({ referrerId, referredUserId, sourceType, txnId, grossINR, referralCount, referrerIsEarner, holdUntil = null }) {
  // Complexity is 8.2 It's time to do something.
  const commissionINR = await withTransaction(pgPool, async client => {
    const referrer = await client.query('SELECT id FROM users WHERE uuid = $1 FOR UPDATE', [referrerId]);
    if (!referrer.rows.length) throw new Error('Commission recipient not found');
    const { rows: totRows } = await client.query(
      `SELECT COALESCE(SUM(gross_inr), 0) AS total_gross_inr
       FROM commission_ledger
       WHERE referrer_uuid = $1`,
      [referrerId]
    );
    const historicalINR = parseFloat(totRows[0].total_gross_inr);
    const tier          = getCurrentTier(referralCount, historicalINR + grossINR);
    const bonusINR      = runtimeConfig.BONUS_COMMISSION_INR || 0;
    const commissionINR = Math.round((grossINR * tier.rate + bonusINR) * 100) / 100;

    // released = FALSE when held; TRUE when credited immediately
    const isHeld  = holdUntil != null;
    const { rows: inserted } = await client.query(
      `INSERT INTO commission_ledger
         (referrer_uuid, referred_user_uuid, source_type, source_transaction_id,
          gross_inr, rate, commission_inr, tier_name, hold_until, released)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (source_type, source_transaction_id) DO NOTHING
       RETURNING id, commission_inr
      `, [referrerId, referredUserId, sourceType, txnId,
          grossINR, tier.rate, commissionINR, tier.name,
          holdUntil || null, !isHeld]);

    if (inserted.length === 0) return null;

    // Credit wallet immediately only when there is no hold
    if (!isHeld) {
      await _creditWallet(client, referrerId, referrerIsEarner, commissionINR);
    }
    return isHeld ? null : commissionINR;
  });
  if (commissionINR >= COMMISSION_POLICY.NOTIFY_THRESHOLD_INR) {
    await notifyReferrer(referrerId, commissionINR).catch(() => {});
  }
}

// Shared wallet credit - used by creditCommission (immediate) and releaseHeldCommissions.
// Role comes from users.is_earner (as in referralRoutes): earners accrue to
// referral_codes.commission_balance_inr, everyone else to users.payer_referral_inr_balance.
// Complexity is 6 It's time to do something.
async function _creditWallet(client, referrerId, referrerIsEarner, commissionINR) {
  if (referrerIsEarner) {
    const result = await client.query(
      `UPDATE referral_codes
       SET commission_balance_inr = commission_balance_inr + $1
       WHERE owner_uuid = $2`,
      [commissionINR, referrerId]
    );
    if (!result.rowCount) throw new Error('Referral wallet not found');
  } else {
    const result = await client.query(
      `UPDATE users SET payer_referral_inr_balance = payer_referral_inr_balance + $1 WHERE uuid = $2`,
      [commissionINR, referrerId]
    );
    if (!result.rowCount) throw new Error('Referral wallet not found');
  }
}

// -- Release held commissions (runs in daily batch) --------------------------
// Credits wallet for any commission rows whose hold_until has passed.
// Complexity is 11.3 You must be kidding
async function releaseHeldCommissions() {
  const { rows } = await pgPool.query(`
    SELECT cl.id, cl.referrer_uuid, cl.commission_inr, u.is_earner AS referrer_is_earner
    FROM commission_ledger cl
    JOIN users u ON u.uuid = cl.referrer_uuid
    WHERE cl.hold_until <= NOW()
      AND cl.released = FALSE
      AND cl.hold_until IS NOT NULL
      AND cl.reversed_at IS NULL
      AND cl.commission_inr > 0
  `);

  let released = 0;
  for (const row of rows) {
    let credited;
    try {
      credited = await withTransaction(pgPool, async client => {
        await client.query('SELECT id FROM users WHERE uuid = $1 FOR UPDATE', [row.referrer_uuid]);
        // Re-read the amount under the lock: a refund may have shrunk or reversed it since the SELECT above.
        const claim = await client.query(
          `SELECT id, commission_inr FROM commission_ledger
           WHERE id = $1 AND released = FALSE AND hold_until <= NOW() AND reversed_at IS NULL AND commission_inr > 0
           FOR UPDATE`, [row.id]
        );
        if (!claim.rows.length) return false;
        row.commission_inr = claim.rows[0].commission_inr;
        await _creditWallet(client, row.referrer_uuid, row.referrer_is_earner === true, parseFloat(row.commission_inr));
        await client.query('UPDATE commission_ledger SET released = TRUE WHERE id = $1', [row.id]);
        return true;
      });
    } catch (err) {
      console.error(`[commission] release of ledger ${row.id} failed (will retry next run):`, err.message);
      continue;
    }
    if (!credited) continue;
    if (parseFloat(row.commission_inr) >= COMMISSION_POLICY.NOTIFY_THRESHOLD_INR) {
      await notifyReferrer(row.referrer_uuid, parseFloat(row.commission_inr)).catch(() => {});
    }
    released++;
  }
  return released;
}

// -- Notification helper -----------------------------------------------------

async function notifyReferrer(referrerId, commissionINR) {
  const message = `Someone in your network made a big transaction - you earned ₹${commissionINR.toFixed(2)} in commission!`;

  await pgPool.query(
    `INSERT INTO notifications (user_uuid, type, message, created_at)
     VALUES ($1, 'commission_credit', $2, NOW())`,
    [referrerId, message]
  );

  // Real-time push if the referrer is online.
  if (io) {
    io.to(`user:${referrerId}`).emit('notification:new', {
      type:    'commission_credit',
      message,
    });
  }
}

// One-time welcome bonus to the REFEREE (the newly referred user), paid in
// promotional coins (never withdrawable - same convention as other /coins/earn rewards).
// Fires once, at whichever comes first: the referee's first coin purchase or their
// first call-earnings credit (D33). Idempotent via referee_reward_granted.
// Complexity is 8.3 It's time to do something.
async function grantRefereeRewardIfDue(refereeId) {
  if (!pgPool) return;
  // Complexity is 5.2 It's time to do something.
  await withTransaction(pgPool, async client => {
    const { rows } = await client.query(
      `SELECT referred_by_code, referee_reward_granted FROM users WHERE uuid = $1 FOR UPDATE`,
      [refereeId]
    );
    if (!rows.length || !rows[0].referred_by_code || rows[0].referee_reward_granted) return;
    const result = await client.query(
      `UPDATE users SET promotional_coin_balance = COALESCE(promotional_coin_balance, 0) + $1,
       referee_reward_granted = TRUE
       WHERE uuid = $2 AND referee_reward_granted = FALSE
       RETURNING promotional_coin_balance`,
      [REFEREE_REWARD.PROMO_COINS, refereeId]
    );
    if (!result.rowCount) return;
    await client.query(
      `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after) VALUES ($1,$2,$3,$4)`,
      [refereeId, REFEREE_REWARD.PROMO_COINS, 'referral_welcome_bonus', result.rows[0].promotional_coin_balance]
    );
  }).catch(err => console.error(`[commission] referee reward failed for ${refereeId}:`, err.message));
}

const holdMs = () => COMMISSION_POLICY.HOLD_DAYS * 24 * 60 * 60 * 1000;

// Fires immediately after a coin purchase is verified.
// Commission is held 7 days to cover chargeback window, then released by daily batch.
// Complexity is 5.3 It's time to do something.
async function creditCoinPurchaseNow({ txnId, userId }) {
  if (!pgPool) return;
  const { rows } = await pgPool.query(`
    SELECT rc.owner_uuid AS referrer_uuid, rc.uses, referrer.is_earner AS referrer_is_earner, cl.created_at AS purchase_at,
           paid.amount_inr AS paid_inr
    FROM users u
    JOIN coin_ledger cl ON cl.user_uuid = u.uuid AND cl.id = $2
                       AND cl.reason LIKE 'purchase:%' AND cl.change > 0
    JOIN referral_codes rc ON rc.code = u.referred_by_code AND rc.is_active = TRUE
    JOIN users referrer ON referrer.uuid = rc.owner_uuid
    ${PAID_PURCHASE_JOIN}
    WHERE u.uuid = $1
      AND u.is_earner = FALSE
  `, [userId, txnId]);
  if (!rows.length) return;
  const row      = rows[0];
  const paidINR = Number(row.paid_inr);
  if (!Number.isFinite(paidINR) || paidINR <= 0) {
    console.error(`[commission] skipping coin txn ${txnId}: invalid paid amount`, row.paid_inr);
    return;
  }
  const holdUntil = new Date(new Date(row.purchase_at).getTime() + holdMs());
  await creditCommission({
    referrerId:       row.referrer_uuid,
    referredUserId:   userId,
    sourceType:       'coin_purchase',
    txnId,
    grossINR:         paidINR,
    referralCount:    row.uses,
    referrerIsEarner: row.referrer_is_earner === true,
    holdUntil,
  });
  await grantRefereeRewardIfDue(userId);
}

// Reverses the referral commission earned on a refunded / charged-back coin purchase, inside the
// caller's (webhook) transaction. Runs once per refund id (the caller's reversal is idempotent on it).
// Held commission is shrunk or cancelled before it can be released; released commission is clawed back
// from the referrer's wallet, never below zero - any shortfall is returned for the caller to log.
// Lock order matches creditCommission/releaseHeldCommissions: referrer users row, then the ledger row.
// Complexity is 9.5 It's time to do something.
async function reverseCoinPurchaseCommission(client, { purchaseLedgerId, fraction = 1 }) {
  const { rows: [peek] } = await client.query(
    `SELECT referrer_uuid FROM commission_ledger WHERE source_type = 'coin_purchase' AND source_transaction_id = $1`,
    [purchaseLedgerId]
  );
  if (!peek) return null;
  await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [peek.referrer_uuid]);
  const { rows: [c] } = await client.query(
    `SELECT cl.id, cl.referrer_uuid, cl.commission_inr, cl.released, cl.reversed_at, u.is_earner
     FROM commission_ledger cl JOIN users u ON u.uuid = cl.referrer_uuid
     WHERE cl.source_type = 'coin_purchase' AND cl.source_transaction_id = $1
     FOR UPDATE OF cl`,
    [purchaseLedgerId]
  );
  if (!c || c.reversed_at) return null;
  const full = !(fraction < 1);
  const amount = Math.round(Number(c.commission_inr) * Math.min(1, Math.max(0, fraction)) * 100) / 100;
  if (!(amount > 0)) return null;

  if (!c.released) {
    await client.query(
      `UPDATE commission_ledger
       SET commission_inr = GREATEST(0, commission_inr - $2),
           reversed_inr   = reversed_inr + $2,
           reversed_at    = CASE WHEN $3::boolean OR commission_inr - $2 <= 0 THEN NOW() ELSE reversed_at END
       WHERE id = $1`,
      [c.id, amount, full]
    );
    return { held: true, reversed: amount, shortfall: 0 };
  }

  // Wallet the commission was credited to (same routing as _creditWallet).
  const wallet = c.is_earner === true
    ? { select: 'SELECT commission_balance_inr AS bal FROM referral_codes WHERE owner_uuid = $1 FOR UPDATE',
        update: 'UPDATE referral_codes SET commission_balance_inr = commission_balance_inr - $1 WHERE owner_uuid = $2' }
    : { select: 'SELECT payer_referral_inr_balance AS bal FROM users WHERE uuid = $1 FOR UPDATE',
        update: 'UPDATE users SET payer_referral_inr_balance = payer_referral_inr_balance - $1 WHERE uuid = $2' };
  const { rows: [w] } = await client.query(wallet.select, [c.referrer_uuid]);
  const clawed = Math.round(Math.max(0, Math.min(amount, Number(w?.bal) || 0)) * 100) / 100;
  if (clawed > 0) await client.query(wallet.update, [clawed, c.referrer_uuid]);
  await client.query(
    `UPDATE commission_ledger
     SET reversed_inr = reversed_inr + $2,
         reversed_at  = CASE WHEN $3::boolean THEN NOW() ELSE reversed_at END
     WHERE id = $1`,
    [c.id, amount, full]
  );
  return { held: false, reversed: amount, clawed, shortfall: Math.round((amount - clawed) * 100) / 100 };
}

module.exports.reverseCoinPurchaseCommission = reverseCoinPurchaseCommission;
module.exports.creditCoinPurchaseNow          = creditCoinPurchaseNow;
module.exports.initCommissionService          = initCommissionService;
module.exports.setDependencies                = setDependencies;