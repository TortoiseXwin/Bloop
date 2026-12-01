'use strict';

const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authMiddleware');
const ws = require('../services/withdrawalService');
const pushService = require('../services/pushService');
const emailService = require('../services/emailService');
const phoneVerify = require('../services/phone');
const fieldCrypto = require('../utils/fieldCrypto');
const crypto = require('crypto');
const { getTier, lowestTierKey, EARNER_TIERS } = require('../config/earnerTiers');
const tierService = require('../services/tierService');
const tierCycleConfig = require('../config/tierCycleConfig');
const { moveWithdrawalMinutes, restoreWithdrawal, dailyAccruedMinutes } = require('../services/earnerMinutesService');

// What a withdrawal right now would pay: unpaid minutes at the CURRENT tier (an inactive tier
// resolves to the lowest active one, and the snapshot records that resolved key) plus the
// fixed-value cash in earner_wallet_paise (premium messages, photo unlocks - not minute-based).
// Each minute subtotal is rounded once and the total is their sum, so preview == locked amount.
// Rates come from tierService.effectivePayRates (honours TIER_PAYOUT_ENABLED), the same source the
// dashboard estimate uses - the preview, the locked amount and the rate_snapshot always agree.
function payoutQuote(row) {
  const rates = tierService.effectivePayRates(row.earner_tier);
  const tierKey = rates.tierKey;
  const tier = { ...getTier(tierKey), audioPaisePerMin: rates.audioPaisePerMin, videoPaisePerMin: rates.videoPaisePerMin };
  const audioMinutes = Number(row.unpaid_audio_minutes || 0);
  const videoMinutes = Number(row.unpaid_video_minutes || 0);
  const audioPaise = Math.round(audioMinutes * tier.audioPaisePerMin);
  const videoPaise = Math.round(videoMinutes * tier.videoPaisePerMin);
  const cashPaise = Math.max(0, Number(row.earner_wallet_paise || 0));
  return { tierKey, tier, audioMinutes, videoMinutes, audioPaise, videoPaise, cashPaise, totalPaise: audioPaise + videoPaise + cashPaise };
}


let pgPool, redisClient;
// Per-user withdraw limiter is built in app.js and injected so it runs after authenticate.
let withdrawalLimiter = (_req, _res, next) => next();
router.setDependencies = (pool, redis, opts = {}) => {
  pgPool = pool; redisClient = redis;
  if (opts.withdrawalLimiter) withdrawalLimiter = opts.withdrawalLimiter;
};

// Withdrawal minimums (live, DB-backed) come from tierCycleConfig; the fee, daily cap, cooling-off and new-account
// window come from WITHDRAWAL_POLICY (admin: Payout & Safety Rules). These are fallback constants.
const { WITHDRAWAL_POLICY } = require('../services/runtimeConfig');
const MIN_WITHDRAWAL_DAILY_PAISE_DEFAULT   = 30_000;
const MIN_WITHDRAWAL_WEEKLY_PAISE_DEFAULT  = 5_000;

async function getWithdrawalLimits() {
  try {
    const cfg = await tierCycleConfig.getConfig(pgPool);
    return {
      dailyPaise:  Math.round((cfg.minWithdrawalDailyInr || 300) * 100),
      weeklyPaise: Math.round((cfg.minWithdrawalWeeklyInr || 50)  * 100),
    };
  } catch {
    return { dailyPaise: MIN_WITHDRAWAL_DAILY_PAISE_DEFAULT, weeklyPaise: MIN_WITHDRAWAL_WEEKLY_PAISE_DEFAULT };
  }
}

const UPI_RE    = /^[\w.\-]{3,256}@[a-zA-Z]{3,64}$/;
const IFSC_RE   = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const BANK_RE   = /^\d{9,18}$/;
const HOLDER_RE = /^[a-zA-Z\s.]{2,100}$/;
const PAN_RE    = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const REQUIRE_WITHDRAW_OTP = process.env.WITHDRAW_REQUIRE_OTP !== 'false';
const REAUTH_TTL_SECS      = 300;

// India midnight as a timestamptz, so "today" / "this week" match the earner's calendar day.
const IST_DAY = `(DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;

const ETA_TEXT = {
  daily:  'Sent within the hour by IMPS. Bank holidays or bank limits can add up to 1 working day.',
  weekly: 'Paid in the Monday batch. Bank holidays can delay arrival by 1 working day.',
};

// Per-user fixed-window limiter for routes the global limiters don't cover. Fails open if Redis is down.
function rl(name, max, windowSec) {
  return async (req, res, next) => {
    try {
      const key = `wallet_rl:${name}:${req.user?.id ?? req.ip}`;
      const [, hits] = await redisClient.multi().set(key, '0', { NX: true, EX: windowSec }).incr(key).exec();
      if (hits > max) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    } catch { /* limiter unavailable: don't block earners */ }
    next();
  };
}

// Balances of restricted accounts stay held (D38 default); an admin forfeit/refund action is separate.
function accountRestriction(u) {
  if ((u.account_status || 'active') !== 'active' || (u.banned_until && new Date(u.banned_until) > new Date())) {
    return 'Payouts are paused on this account while it is under review. Contact support.';
  }
  if (u.gender_suspended) return 'Payouts are paused while your account verification is under review. Contact support.';
  return null;
}

function coolingOffUntil(u) {
  if (!u.payout_method_changed_at) return null;
  const until = new Date(new Date(u.payout_method_changed_at).getTime() + WITHDRAWAL_POLICY.COOLING_OFF_HOURS * 3600 * 1000);
  return until > new Date() ? until : null;
}

const reauthKey = (uid) => `wallet:reauth:${uid}`;
async function hasReauth(uid) {
  try { return !!(await redisClient.get(reauthKey(uid))); } catch { return false; }
}

// Idempotency-Key (client UUID): a retried POST /withdraw returns the first response instead of paying twice.
async function beginIdempotency(req) {
  const noop = { replay: null, inflight: false, release() {}, done() {} };
  const raw = req.get('idempotency-key');
  if (!raw || !/^[\w-]{8,64}$/.test(raw)) return noop;
  const key = `wd:idem:${req.user.id}:${raw}`;
  try {
    if (await redisClient.set(key, 'inflight', { NX: true, EX: 86400 })) {
      return {
        replay: null, inflight: false,
        release: () => { redisClient.del(key).catch(() => {}); },
        done: (payload) => { redisClient.set(key, JSON.stringify(payload), { EX: 86400 }).catch(() => {}); },
      };
    }
    const prev = await redisClient.get(key);
    if (prev && prev !== 'inflight') return { ...noop, replay: { ...JSON.parse(prev), idempotent_replay: true } };
    return { ...noop, inflight: true };
  } catch { return noop; }
}

// -- Payout destination validation (shared by /payout-method) ------------------------
// Validates format and the anti-mule rule: a UPI ID / bank account may belong to one earner only
// - checked against other users' saved methods and past withdrawal requests, by plaintext and (when
// field encryption is on) by blind-index hash.
// Returns { method, hashes } (method null when the body carries no details) or { status, error }.
async function resolvePayoutDetails(db, userId, { upi_id, bank_account, ifsc_code, account_holder_name }, fallbackHolder) {
  const encOn = fieldCrypto.isEnabled();
  if (upi_id) {
    const upi = String(upi_id).trim();
    if (!UPI_RE.test(upi)) return { status: 400, error: 'Invalid UPI ID format' };
    const upiHash = encOn ? fieldCrypto.blindIndex(fieldCrypto.normUpi(upi)) : null;
    const { rows } = await db.query(
      `SELECT 1 FROM users WHERE (LOWER(saved_upi_id) = LOWER($1) OR ($3::text IS NOT NULL AND upi_hash = $3)) AND uuid <> $2
       UNION ALL
       SELECT 1 FROM withdrawal_requests WHERE (LOWER(upi_id) = LOWER($1) OR ($3::text IS NOT NULL AND upi_hash = $3)) AND user_uuid <> $2
       LIMIT 1`,
      [upi, userId, upiHash]
    );
    if (rows.length > 0) return { status: 409, error: 'This UPI ID is already registered to another earner account.' };
    return { method: { upi_id: upi }, hashes: { upi_hash: upiHash, bank_hash: null } };
  }

  if (bank_account || ifsc_code) {
    const acct = String(bank_account || '').trim();
    const ifsc = String(ifsc_code || '').trim().toUpperCase();
    if (!BANK_RE.test(acct)) return { status: 400, error: 'Invalid bank account number (9-18 digits)' };
    if (!IFSC_RE.test(ifsc)) return { status: 400, error: 'Invalid IFSC code' };
    const holder = String(account_holder_name || fallbackHolder || '').trim();
    if (!HOLDER_RE.test(holder)) {
      return { status: 400, error: 'account_holder_name is required for bank transfers (2-100 alpha chars)' };
    }
    const bankHash = encOn ? fieldCrypto.blindIndex(fieldCrypto.normBank(acct)) : null;
    const { rows } = await db.query(
      `SELECT 1 FROM users WHERE (saved_bank_account = $1 OR ($3::text IS NOT NULL AND bank_hash = $3)) AND uuid <> $2
       UNION ALL
       SELECT 1 FROM withdrawal_requests WHERE (bank_account = $1 OR ($3::text IS NOT NULL AND bank_hash = $3)) AND user_uuid <> $2
       LIMIT 1`,
      [acct, userId, bankHash]
    );
    if (rows.length > 0) return { status: 409, error: 'This bank account is already registered to another earner account.' };
    return { method: { bank_account: acct, ifsc_code: ifsc, account_holder_name: holder }, hashes: { upi_hash: null, bank_hash: bankHash } };
  }

  return { method: null };
}

// Another account already holds this PAN with KYC submitted or verified.
async function panHeldByOther(db, userId, pan) {
  const panHash = fieldCrypto.isEnabled() ? fieldCrypto.blindIndex(fieldCrypto.normPan(pan)) : null;
  const { rows } = await db.query(
    `SELECT 1 FROM users
      WHERE (UPPER(TRIM(pan_number)) = $1 OR ($3::text IS NOT NULL AND pan_hash = $3))
        AND uuid <> $2 AND kyc_status IN ('pending', 'verified')
      LIMIT 1`,
    [pan, userId, panHash]
  );
  return rows.length > 0;
}

const PAN_TAKEN_ERROR = 'This PAN is already linked to another account. Contact support if this is your PAN.';

// -- GET /api/wallet/balance ------------------------------------------------------
router.get('/balance', authenticate, async (req, res) => {
  try {
    const [result, held, commission] = await Promise.all([
      pgPool.query(
        `SELECT earner_tier, unpaid_audio_minutes, unpaid_video_minutes, earner_wallet_paise, premium_messages, payout_preference
           FROM users WHERE uuid = $1`,
        [req.user.id]
      ),
      pgPool.query(
        `SELECT COALESCE(SUM(amount_paise) FILTER (WHERE status IN ('pending', 'processing')), 0)::BIGINT AS on_hold,
                COALESCE(SUM(amount_paise) FILTER (WHERE status = 'paid'), 0)::BIGINT AS withdrawn
           FROM withdrawal_requests WHERE user_uuid = $1`,
        [req.user.id]
      ),
      pgPool.query(
        `SELECT COALESCE(commission_balance_inr, 0) AS commission_inr
           FROM referral_codes WHERE owner_uuid = $1 AND is_active = true LIMIT 1`,
        [req.user.id]
      ),
    ]);
    const row = result.rows[0];
    if (!row) return res.status(404).json({ error: 'User not found' });

    const { tierKey, audioMinutes, videoMinutes, cashPaise, totalPaise: estimatedPaise } = payoutQuote(row);
    const cfg = await tierCycleConfig.getConfig(pgPool);
    const penaltyPct = cfg.earlyWithdrawalPenaltyPct ?? 10;
    const minutesGrossPaise = estimatedPaise - cashPaise;
    const netMinutesPaise = Math.floor(minutesGrossPaise * (1 - penaltyPct / 100));
    const commissionPaise = Math.round((parseFloat(commission.rows[0]?.commission_inr) || 0) * 100);

    res.json({
      // balance_paise is the withdrawable wallet cash only (earner_wallet_paise).
      // Unconverted minutes are separate - they become withdrawable after conversion or season end.
      balance_paise: cashPaise,
      balance_inr:   (cashPaise / 100).toFixed(2),
      available_paise: cashPaise,
      unpaid_audio_minutes: audioMinutes,
      unpaid_video_minutes: videoMinutes,
      minutes_estimate_paise: minutesGrossPaise,
      net_minutes_paise: netMinutesPaise,
      penalty_pct: penaltyPct,
      commission_paise: commissionPaise,
      other_earnings_paise: cashPaise,
      estimate_is_live: true,
      on_hold_paise:        Number(held.rows[0].on_hold),
      total_withdrawn_paise: Number(held.rows[0].withdrawn),
      min_withdrawal_paise: { daily: MIN_WITHDRAWAL_DAILY_PAISE_DEFAULT, weekly: MIN_WITHDRAWAL_WEEKLY_PAISE_DEFAULT },
      expires_at:    null,
      earner_tier:   tierKey,
      premium_messages: row.premium_messages ?? false,
      payout_preference: row.payout_preference || 'weekly',
    });
  } catch (err) {
    console.error(`[wallet/balance] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// -- GET /api/wallet/summary ------------------------------------------------------

router.get('/summary', authenticate, async (req, res) => {
  try {
    const result = await pgPool.query(
      `WITH base AS (
         SELECT bl.change, bl.reason, bl.created_at,
                CASE WHEN bl.reason = 'call:audio' OR bl.reason LIKE 'call:audio:%' THEN 'audio'
                     WHEN bl.reason = 'call:video' OR bl.reason LIKE 'call:video:%' THEN 'video'
                     ELSE NULL END AS call_type
           FROM earner_wallet_ledger bl
          WHERE bl.user_uuid = $1 AND bl.change > 0
       )
       SELECT
         COALESCE(SUM(change) FILTER (WHERE created_at >= ${IST_DAY}), 0) AS today_total,
         COALESCE(SUM(change) FILTER (WHERE created_at >= ${IST_DAY} AND call_type = 'audio'), 0) AS today_audio,
         COALESCE(SUM(change) FILTER (WHERE created_at >= ${IST_DAY} AND call_type = 'video'), 0) AS today_video,
         COALESCE(SUM(change) FILTER (WHERE created_at >= ${IST_DAY} AND reason IN ('premium_message','premium_message_earned')), 0) AS today_messages,
         COALESCE(SUM(change) FILTER (WHERE created_at >= ${IST_DAY} - INTERVAL '6 days'), 0) AS week_total,
         COALESCE(SUM(change) FILTER (WHERE created_at >= ${IST_DAY} - INTERVAL '13 days'
                                        AND created_at <  ${IST_DAY} - INTERVAL '6 days'), 0) AS prev_week_total,
         COALESCE(SUM(change), 0) AS all_time_total,
         COALESCE(SUM(change) FILTER (WHERE call_type = 'audio'), 0) AS all_time_audio,
         COALESCE(SUM(change) FILTER (WHERE call_type = 'video'), 0) AS all_time_video,
         COALESCE(SUM(change) FILTER (WHERE reason IN ('premium_message','premium_message_earned')), 0) AS all_time_messages,
         COALESCE(SUM(change) FILTER (WHERE reason LIKE 'gift:%'), 0) AS all_time_gifts
       FROM base`,
      [req.user.id]
    );

    const r = result.rows[0];
    const toINR = (paise) => (Number(paise) / 100).toFixed(2);

    // Per-day breakdown (last 7 IST days) + call stats, computed server-side so the
    // dashboard never depends on a capped client-side call list.
    const [daily, callStats, me] = await Promise.all([
      pgPool.query(
        `SELECT to_char(DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
                COALESCE(SUM(change) FILTER (WHERE reason = 'call:audio' OR reason LIKE 'call:audio:%'), 0) AS audio,
                COALESCE(SUM(change) FILTER (WHERE reason = 'call:video' OR reason LIKE 'call:video:%'), 0) AS video,
                COALESCE(SUM(change) FILTER (WHERE reason IN ('premium_message','premium_message_earned')), 0) AS messages,
                COUNT(*) FILTER (WHERE reason IN ('premium_message','premium_message_earned')) AS messages_count
           FROM earner_wallet_ledger
          WHERE user_uuid = $1 AND change > 0
            AND created_at >= ${IST_DAY} - INTERVAL '1 day' * $2
          GROUP BY 1`,
        [req.user.id, Math.max(6, Math.min(parseInt(req.query.days) || 6, 60))]
      ),
      pgPool.query(
        `SELECT COUNT(*)::int AS all_calls,
                COALESCE(SUM(duration_seconds), 0)::int AS all_time_secs,
                COUNT(*) FILTER (WHERE ended_at >= ${IST_DAY})::int AS today_calls,
                COALESCE(SUM(duration_seconds) FILTER (WHERE ended_at >= ${IST_DAY}), 0)::int AS today_secs,
                COUNT(*) FILTER (WHERE ended_at >= ${IST_DAY} - INTERVAL '6 days')::int AS week_calls,
                COALESCE(SUM(duration_seconds) FILTER (WHERE ended_at >= ${IST_DAY} - INTERVAL '6 days'), 0)::int AS week_secs
           FROM call_sessions
          WHERE receiver_uuid = $1 AND status = 'ended' AND call_type <> 'chat'`,
        [req.user.id]
      ),
      pgPool.query(`SELECT avg_call_rating, earner_tier FROM users WHERE uuid = $1`, [req.user.id]),
    ]);
    const c = callStats.rows[0] || {};

    // Fold accrued minutes (valued at the earner's current tier rates) into the per-day totals.
    const lookbackDays = Math.max(6, Math.min(parseInt(req.query.days) || 6, 60));
    const rates = tierService.effectivePayRates(me.rows[0]?.earner_tier);
    const accrued = await dailyAccruedMinutes(pgPool, req.user.id, new Date(Date.now() - (lookbackDays + 2) * 86400000), new Date(Date.now() + 86400000));
    const dailyByDay = new Map(daily.rows.map(d => [d.day, {
      day: d.day, audio_paise: Number(d.audio), video_paise: Number(d.video), messages_paise: Number(d.messages), messages_count: Number(d.messages_count),
    }]));
    for (const a of accrued) {
      const row = dailyByDay.get(a.day) || { day: a.day, audio_paise: 0, video_paise: 0, messages_paise: 0, messages_count: 0 };
      row.audio_paise += Math.round(a.audio * rates.audioPaisePerMin);
      row.video_paise += Math.round(a.video * rates.videoPaisePerMin);
      dailyByDay.set(a.day, row);
    }

    res.json({
      daily: [...dailyByDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
      calls: {
        all_time: c.all_calls || 0,
        all_time_seconds: c.all_time_secs || 0,
        today: c.today_calls || 0, today_seconds: c.today_secs || 0,
        week: c.week_calls || 0,   week_seconds: c.week_secs || 0,
      },
      avg_rating: me.rows[0]?.avg_call_rating != null ? Number(me.rows[0].avg_call_rating) : null,
      today: {
        total_paise: Number(r.today_total),   total_inr: toINR(r.today_total),
        audio_paise: Number(r.today_audio),   audio_inr: toINR(r.today_audio),
        video_paise: Number(r.today_video),   video_inr: toINR(r.today_video),
        messages_paise: Number(r.today_messages), messages_inr: toINR(r.today_messages),
      },
      week:    { total_paise: Number(r.week_total), total_inr: toINR(r.week_total) },
      prevWeek:{ total_paise: Number(r.prev_week_total) },
      allTime: {
        total_paise:    Number(r.all_time_total),    total_inr: toINR(r.all_time_total),
        audio_paise:    Number(r.all_time_audio),
        video_paise:    Number(r.all_time_video),
        messages_paise: Number(r.all_time_messages),
        gifts_paise:    Number(r.all_time_gifts),
      },
    });
  } catch (err) {
    console.error(`[wallet/summary] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch earnings summary' });
  }
});

// -- GET /api/wallet/history ------------------------------------------------------
router.get('/history', authenticate, async (req, res) => {
  const limit  = Math.min(parseInt(req.query.limit)  || 20, 200);
  const offset = parseInt(req.query.offset) || 0;
  try {
    const [result, countResult] = await Promise.all([
      pgPool.query(
        `SELECT bl.*, u.name AS from_user_name,
                (bl.change::NUMERIC / 100) AS change_inr,
                (bl.balance_after::NUMERIC / 100) AS balance_after_inr
           FROM earner_wallet_ledger bl
           LEFT JOIN users u ON u.uuid = bl.from_user_uuid
          WHERE bl.user_uuid = $1
          ORDER BY bl.created_at DESC
          LIMIT $2 OFFSET $3`,
        [req.user.id, limit, offset]
      ),
      pgPool.query(
        'SELECT COUNT(*)::int AS total FROM earner_wallet_ledger WHERE user_uuid = $1',
        [req.user.id]
      ),
    ]);
    res.json({ history: result.rows, total: countResult.rows[0].total });
  } catch (err) {
    console.error(`[wallet/history] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// -- POST /api/wallet/convert-minutes ---------------------------------------------
// Convert unpaid minutes to earner_wallet_paise mid-season. A flat penalty % is
// deducted; minimum ₹50; max 3 conversions per season. No compliance gates needed -
// this is an internal balance move, not a bank transfer.
router.post('/convert-minutes', authenticate, rl('convert_minutes', 5, 60), async (req, res) => {
  try {
    const result = await tierService.convertMinutesToWallet(req.user.id, pgPool);
    return res.json({
      ok: true,
      convertedInr:        (result.netPaise / 100).toFixed(2),
      grossInr:            (result.grossPaise / 100).toFixed(2),
      penaltyPct:          result.penaltyPct,
      audioMinutes:        result.audioMinutes,
      videoMinutes:        result.videoMinutes,
      conversionsRemaining: result.conversionsRemaining,
    });
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({ code: err.code || 'ERROR', error: err.message });
  }
});

// -- POST /api/wallet/withdraw ----------------------------------------------------
// Compliance gates run in one transaction under a row lock before the balance is deducted.
// Withdrawal pulls ONLY from earner_wallet_paise (already-converted money); unpaid
// minutes must be converted first via POST /convert-minutes.
// The payout method is always the saved one (changed only via PUT /payout-method, which needs OTP).

router.post('/withdraw', authenticate, (req, res, next) => withdrawalLimiter(req, res, next), validate([
  body('payout_type').optional().isIn(['daily', 'weekly'])
    .withMessage("payout_type must be 'daily' or 'weekly'"),
]), async (req, res) => {
  // amount_paise is no longer client-supplied - it's derived below from the earner's unpaid
  // minutes valued at her CURRENT tier rate, locked at request time.
  const idem = await beginIdempotency(req);
  if (idem.replay) return res.json(idem.replay);
  if (idem.inflight) return res.status(409).json({ error: 'This request is already being processed.' });

  const client = await pgPool.connect();
  const reject = async (status, payload) => {
    await client.query('ROLLBACK');
    idem.release();
    return res.status(status).json(payload);
  };
  try {
    await client.query('BEGIN');

    // Load user with row lock - captures all fields needed for gate checks
    const { rows: userRows } = await client.query(
      `SELECT earner_tier, unpaid_audio_minutes, unpaid_video_minutes, earner_wallet_paise, kyc_status, payout_preference, pan_number,
              saved_upi_id, saved_bank_account, saved_ifsc_code, saved_account_holder_name,
              age, account_status, banned_until, gender_suspended, payout_method_changed_at, created_at
         FROM users WHERE uuid = $1 FOR UPDATE`,
      [req.user.id]
    );
    const user = userRows[0];
    if (!user) return reject(404, { error: 'User not found' });

    // Withdrawal is from earner_wallet_paise only. Unpaid minutes must be converted
    // first via POST /convert-minutes (or auto-converted at season end).
    const { tierKey, tier: tierCfg } = payoutQuote(user); // keep tierKey/tierCfg for snapshot
    const audioMinutes = 0;
    const videoMinutes = 0;
    const cashPaise = Math.max(0, Number(user.earner_wallet_paise || 0));
    let requestedPaise = cashPaise;
    if (!Number.isSafeInteger(requestedPaise)) {
      console.error(`[wallet/withdraw] non-integer wallet balance for user ${req.user.id}:`, requestedPaise);
      return reject(500, { error: 'Payout request failed' });
    }
    if (requestedPaise <= 0) {
      return reject(400, { code: 'NO_BALANCE', error: 'No converted earnings to withdraw. Convert your minutes first.' });
    }

    // -- Gate 0: account standing, age, live call, re-auth, cooling-off ----------
    const restricted = accountRestriction(user);
    if (restricted) return reject(403, { code: 'ACCOUNT_RESTRICTED', error: restricted });
    if (user.age != null && user.age < 18) {
      return reject(403, { code: 'UNDERAGE', error: 'Payouts are available to users aged 18 and over.' });
    }
    if (req.body.upi_id || req.body.bank_account || req.body.ifsc_code) {
      return reject(400, { code: 'SAVE_METHOD_FIRST', error: 'Save your payout method first, then request the payout.' });
    }
    const { rows: liveCall } = await client.query(
      `SELECT 1 FROM call_sessions WHERE (caller_uuid = $1 OR receiver_uuid = $1) AND status IN ('ringing', 'active') LIMIT 1`,
      [req.user.id]
    );
    if (liveCall.length > 0) {
      return reject(409, { code: 'ACTIVE_CALL', error: 'Finish your current call before requesting a payout.' });
    }
    if (REQUIRE_WITHDRAW_OTP && !(await hasReauth(req.user.id))) {
      return reject(403, { otp_required: true, error: 'Enter the verification code we send you to continue.' });
    }
    const coolingUntil = coolingOffUntil(user);
    if (coolingUntil) {
      return reject(403, {
        code: 'PAYOUT_METHOD_COOLING_OFF',
        cooling_off_until: coolingUntil,
        error: `You changed your payout method recently. Payouts reopen on ${coolingUntil.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
      });
    }

    // -- Gate 1: KYC ---------------------------------------------------------
    if (user.kyc_status !== 'verified') {
      return reject(403, { kyc_required: true, kyc_status: user.kyc_status });
    }

    // -- Gate 2: Resolve payout_type -----------------------------------------
    const payout_type = req.body.payout_type || user.payout_preference || 'weekly';

    // -- Gate 3: Saved payout method -----------------------------------------
    let method = null;
    if (user.saved_upi_id) {
      method = { upi_id: fieldCrypto.decryptField(user.saved_upi_id) };
    } else if (user.saved_bank_account) {
      method = {
        bank_account:        fieldCrypto.decryptField(user.saved_bank_account),
        ifsc_code:           user.saved_ifsc_code,
        account_holder_name: user.saved_account_holder_name,
      };
    } else {
      return reject(400, { error: 'No payout method saved. Save a UPI ID or bank account first.' });
    }

    // -- Gate 4: Daily cap, then minimum amount ------------------------------
    // Earnings above today's remaining allowance are converted partially (cash first, then a
    // proportional slice of minutes) instead of blocking the request outright - otherwise an
    // earner whose balance grew past the cap could never withdraw at all.
    const { rows: todayRows } = await client.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::BIGINT AS today_total
         FROM withdrawal_requests
        WHERE user_uuid = $1 AND status IN ('paid', 'pending', 'processing') AND created_at >= ${IST_DAY}`,
      [req.user.id]
    );
    const allowancePaise = WITHDRAWAL_POLICY.MAX_PAYOUT_PER_DAY_PAISE - parseInt(todayRows[0].today_total);
    if (allowancePaise <= 0) {
      return reject(400, {
        code: 'DAILY_LIMIT',
        error: `Daily payout limit is ₹${(WITHDRAWAL_POLICY.MAX_PAYOUT_PER_DAY_PAISE / 100).toLocaleString('en-IN')}. Try again tomorrow.`,
      });
    }
    if (requestedPaise > allowancePaise) {
      requestedPaise = allowancePaise;
    }

    const { dailyPaise, weeklyPaise } = await getWithdrawalLimits();
    const minPaise = payout_type === 'daily' ? dailyPaise : weeklyPaise;
    if (!Number.isSafeInteger(requestedPaise) || requestedPaise < minPaise) {
      return reject(400, {
        error: `Minimum withdrawal is ₹${(minPaise / 100).toFixed(0)}`,
        min_paise: minPaise,
      });
    }

    const feePaise = payout_type === 'daily' ? Math.round(requestedPaise * (WITHDRAWAL_POLICY.DAILY_PAYOUT_FEE_PCT / 100)) : 0;

    // -- Gate 5: TDS -----------------------------------------------------------
    const { tds_paise, tds_applies } = await ws.computeTds(req.user.id, requestedPaise, client);
    if (tds_applies && !user.pan_number) {
      return reject(403, {
        pan_required: true,
        message: 'PAN required for payouts above TDS threshold. Please submit your PAN first.',
      });
    }
    if (!Number.isSafeInteger(tds_paise) || tds_paise < 0 || requestedPaise - feePaise - tds_paise <= 0) {
      console.error(`[wallet/withdraw] invalid fee/TDS for user ${req.user.id}: fee=${feePaise} tds=${tds_paise} amount=${requestedPaise}`);
      return reject(500, { error: 'Payout request failed' });
    }

    // -- Gate 6: PMLA / velocity flags -----------------------------------------
    let shouldFlag   = false;
    let flaggedReason = null;

    if (requestedPaise > 5_000_000) {
      shouldFlag    = true;
      flaggedReason = 'single_request_exceeds_50k';
    }

    if (!shouldFlag && user.created_at
        && Date.now() - new Date(user.created_at).getTime() < WITHDRAWAL_POLICY.NEW_ACCOUNT_FLAG_HOURS * 3600 * 1000) {
      shouldFlag    = true;
      flaggedReason = 'new_account_withdrawal';
    }

    if (!shouldFlag) {
      const { rows: rollingRows } = await client.query(
        `SELECT COALESCE(SUM(amount_paise), 0)::BIGINT AS rolling_total
           FROM withdrawal_requests
          WHERE user_uuid = $1
            AND status IN ('paid','pending','processing')
            AND created_at >= NOW() - INTERVAL '30 days'`,
        [req.user.id]
      );
      const rolling = parseInt(rollingRows[0].rolling_total);
      if (rolling + requestedPaise > 20_000_000) {
        shouldFlag    = true;
        flaggedReason = 'rolling_30d_exceeds_2L';
      }
    }

    if (!shouldFlag) {
      const { rows: freqRows } = await client.query(
        `SELECT COUNT(*)::INT AS cnt
           FROM withdrawal_requests
          WHERE user_uuid = $1
            AND status IN ('paid','pending','processing')
            AND created_at >= NOW() - INTERVAL '7 days'`,
        [req.user.id]
      );
      if (parseInt(freqRows[0].cnt) >= 3) {
        shouldFlag    = true;
        flaggedReason = 'frequency_exceeds_3_in_7d';
      }
    }

    if (!shouldFlag) {
      const conc = await ws.computePayerConcentration(req.user.id, client);
      if (conc.flagged) {
        shouldFlag    = true;
        flaggedReason = conc.reason;
      }
    }

    // -- Gate 7: First-payout 7-day hold ---------------------------------------
    let holdUntil = null;
    const { rows: priorPaid } = await client.query(
      `SELECT 1 FROM withdrawal_requests WHERE user_uuid = $1 AND status = 'paid' LIMIT 1`,
      [req.user.id]
    );
    if (priorPaid.length === 0) {
      holdUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    // Minimum-amount gate (above) already validates requestedPaise; the old wallet-balance
    // gate is gone - requestedPaise IS the value of what's being converted, not a withdrawal
    // against a pre-existing cash balance.

    const rateSnapshot = { tier_key: tierKey, audio_rate_paise: tierCfg.audioPaisePerMin, video_rate_paise: tierCfg.videoPaisePerMin };
    const minutesSnapshot = { audio_minutes: audioMinutes, video_minutes: videoMinutes, wallet_paise: cashPaise };

    // Request row first so the ledger debit can carry reference_id = withdrawal:<id>.
    const cols = ['user_uuid', 'amount_paise', 'amount_inr', 'net_amount_inr', 'payout_type', 'fee_paise',
      'upi_id', 'bank_account', 'ifsc_code', 'account_holder_name', 'tds_deducted_paise',
      'hold_until', 'flagged_for_review', 'flagged_reason',
      'rate_snapshot', 'minutes_snapshot', 'tier_key_locked'];
    const vals = [
      req.user.id,
      requestedPaise,
      (requestedPaise / 100).toFixed(2),
      ((requestedPaise - feePaise - tds_paise) / 100).toFixed(2),
      payout_type,
      feePaise,
      fieldCrypto.storeField(method.upi_id || null),
      fieldCrypto.storeField(method.bank_account || null),
      method.ifsc_code     || null,
      method.account_holder_name || null,
      tds_paise,
      holdUntil,
      shouldFlag,
      flaggedReason,
      JSON.stringify(rateSnapshot),
      JSON.stringify(minutesSnapshot),
      tierKey,
    ];
    if (fieldCrypto.isEnabled()) {
      cols.push('upi_hash', 'bank_hash');
      vals.push(
        method.upi_id ? fieldCrypto.blindIndex(fieldCrypto.normUpi(method.upi_id)) : null,
        method.bank_account ? fieldCrypto.blindIndex(fieldCrypto.normBank(method.bank_account)) : null
      );
    }

    let insertedId;
    try {
      const { rows: wrRows } = await client.query(
        `INSERT INTO withdrawal_requests (${cols.join(', ')})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})
         RETURNING id`,
        vals
      );
      insertedId = wrRows[0].id;
    } catch (insertErr) {
      await client.query('ROLLBACK');
      idem.release();
      if (insertErr.code === '23505') {
        return res.status(409).json({
          error: 'A payout request is already pending or in progress. Wait for it to complete.',
        });
      }
      throw insertErr;
    }

    // No minutes to deduct - withdrawal is from earner_wallet_paise only now.
    // moveWithdrawalMinutes is skipped; minutes are zeroed at conversion time.

    // earner_wallet_ledger tracks only the cash balance it mirrors - minutes have their own ledger.
    if (cashPaise > 0) {
      const { rows: cashRows } = await client.query(
        `UPDATE users SET earner_wallet_paise = earner_wallet_paise - $1 WHERE uuid = $2 RETURNING earner_wallet_paise`,
        [cashPaise, req.user.id]
      );
      await client.query(
        `INSERT INTO earner_wallet_ledger(user_uuid, change, reason, balance_after, reference_id)
         VALUES($1, $2, 'withdrawal', $3, $4)`,
        [req.user.id, -cashPaise, cashRows[0].earner_wallet_paise, `withdrawal:${insertedId}`]
      );
    }

    await client.query('COMMIT');

    if (holdUntil) {
      setImmediate(() => {
        pushService.sendPush(
          req.user.id, 'withdrawal_hold',
          'Payout request received',
          `Your first payout is held for 7 days and releases on ${holdUntil.toISOString().slice(0, 10)}.`
        ).catch(() => {});
      });
    }

    const netTransferPaise = requestedPaise - feePaise - tds_paise;
    const payload = {
      success:             true,
      id:                  insertedId,
      requested_paise:     requestedPaise,
      fee_paise:           feePaise,
      tds_deducted_paise:  tds_paise,
      net_transfer_paise:  netTransferPaise,
      net_transfer_inr:    (netTransferPaise / 100).toFixed(2),
      payout_type,
      eta_text:            ETA_TEXT[payout_type],
      tier_key_locked:     tierKey,
      audio_minutes_converted: audioMinutes,
      video_minutes_converted: videoMinutes,
      other_earnings_converted_paise: cashPaise,
      new_unpaid_audio_minutes: 0,
      new_unpaid_video_minutes: 0,
      partial: false,
      hold_until:          holdUntil,
      flagged_for_review: shouldFlag,
    };
    idem.done(payload);
    res.json(payload);
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => console.error('[wallet/withdraw] rollback failed:', rbErr.message));
    idem.release();
    console.error(`[wallet/withdraw] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Payout request failed' });
  } finally {
    client.release();
  }
});

// -- GET /api/wallet/withdraw-preview ---------------------------------------------
// Everything the payout form shows before confirm: minimums, fee, TDS, net, ETA, holds.
router.get('/withdraw-preview', authenticate, rl('withdraw-preview', 60, 60), async (req, res) => {
  const payoutType = req.query.payout_type === 'daily' ? 'daily' : 'weekly';
  try {
    const { rows } = await pgPool.query(
      `SELECT payout_method_changed_at, earner_tier, unpaid_audio_minutes, unpaid_video_minutes, earner_wallet_paise
         FROM users WHERE uuid = $1`,
      [req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });

    const { tierKey, tier: tierCfg, audioMinutes, videoMinutes, audioPaise, videoPaise, cashPaise, totalPaise: amount } = payoutQuote(rows[0]);

    const [tds, prior] = await Promise.all([
      amount > 0 ? ws.computeTds(req.user.id, amount, pgPool) : { tds_paise: 0, tds_applies: false },
      pgPool.query(`SELECT 1 FROM withdrawal_requests WHERE user_uuid = $1 AND status = 'paid' LIMIT 1`, [req.user.id]),
    ]);
    const feePaise = payoutType === 'daily' ? Math.round(amount * (WITHDRAWAL_POLICY.DAILY_PAYOUT_FEE_PCT / 100)) : 0;
    res.json({
      payout_type:        payoutType,
      min_paise:          { daily: MIN_WITHDRAWAL_DAILY_PAISE_DEFAULT, weekly: MIN_WITHDRAWAL_WEEKLY_PAISE_DEFAULT },
      daily_fee_pct:      (WITHDRAWAL_POLICY.DAILY_PAYOUT_FEE_PCT / 100),
      max_per_day_paise:  WITHDRAWAL_POLICY.MAX_PAYOUT_PER_DAY_PAISE,
      tier_key:           tierKey,
      tier_display_name:  tierCfg.displayName,
      audio_minutes:      audioMinutes,
      video_minutes:      videoMinutes,
      audio_rate_paise_per_min: tierCfg.audioPaisePerMin,
      video_rate_paise_per_min: tierCfg.videoPaisePerMin,
      audio_subtotal_paise: audioPaise,
      video_subtotal_paise: videoPaise,
      other_earnings_paise: cashPaise,
      amount_paise:       amount,
      fee_paise:          feePaise,
      tds_paise:          tds.tds_paise,
      tds_applies:        tds.tds_applies,
      net_paise:          Math.max(0, amount - feePaise - tds.tds_paise),
      eta_text:           ETA_TEXT[payoutType],
      first_payout_hold_days: prior.rows.length === 0 ? 7 : 0,
      cooling_off_until:  coolingOffUntil(rows[0]),
      requires_otp:       REQUIRE_WITHDRAW_OTP,
      rate_lock_notice:   'This tier and these rates lock in the instant you submit the withdrawal request.',
    });
  } catch (err) {
    console.error(`[wallet/withdraw-preview] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to compute payout preview' });
  }
});

// -- POST /api/wallet/kyc ---------------------------------------------------------
// Body: { pan_number, aadhaar_last4 }

router.post('/kyc', authenticate, rl('kyc', 5, 3600), validate([
  body('pan_number').matches(PAN_RE).withMessage('Invalid PAN format (e.g. ABCDE1234F)'),
  body('aadhaar_last4').matches(/^\d{4}$/).withMessage('aadhaar_last4 must be exactly 4 digits'),
]), async (req, res) => {
  const { pan_number, aadhaar_last4 } = req.body;
  const encKey = process.env.AADHAAR_ENCRYPTION_KEY;
  if (!encKey) {
    console.error('[wallet/kyc] AADHAAR_ENCRYPTION_KEY not set');
    return res.status(503).json({ error: 'KYC is temporarily unavailable (server configuration). Please try again later.', code: 'KYC_NOT_CONFIGURED' });
  }

  const pan = pan_number.trim().toUpperCase();
  try {
    const { rows: ageRows } = await pgPool.query('SELECT age FROM users WHERE uuid = $1', [req.user.id]);
    if (ageRows[0]?.age != null && ageRows[0].age < 18) {
      return res.status(403).json({ code: 'UNDERAGE', error: 'KYC and payouts are available to users aged 18 and over.' });
    }
    if (await panHeldByOther(pgPool, req.user.id, pan)) {
      return res.status(409).json({ error: PAN_TAKEN_ERROR });
    }

    // Pending submissions are locked too, so details can't change under an admin's review.
    const encOn = fieldCrypto.isEnabled();
    const params = [fieldCrypto.storeField(pan), aadhaar_last4, encKey, req.user.id];
    if (encOn) params.push(fieldCrypto.blindIndex(fieldCrypto.normPan(pan)));
    const { rowCount } = await pgPool.query(
      `UPDATE users
          SET pan_number        = $1,
              aadhaar_last4     = pgp_sym_encrypt($2, $3),
              kyc_status        = 'pending',
              kyc_submitted_at  = NOW()${encOn ? ',\n              pan_hash          = $5' : ''}
        WHERE uuid = $4 AND kyc_status NOT IN ('verified', 'pending')
        RETURNING kyc_status`,
      params
    );
    if (rowCount === 0) {
      return res.status(409).json({ error: 'KYC is already under review or verified. Contact support if you need to update details.' });
    }

    setImmediate(() => {
      pushService.sendPush(
        req.user.id, 'kyc_submitted',
        'KYC submitted', 'Your identity documents are under review. This typically takes 24-48 hours.'
      ).catch(() => {});
    });

    res.json({ success: true, kyc_status: 'pending' });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: PAN_TAKEN_ERROR });
    console.error(`[wallet/kyc] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to submit KYC' });
  }
});

// -- Re-authentication for payout actions (OTP to the verified phone, else verified email) ----
// A verified code unlocks payout-method changes and withdrawals for REAUTH_TTL_SECS.

router.post('/reauth/send', authenticate, rl('reauth-send', 10, 3600), async (req, res) => {
  if (req.isGuest) return res.status(403).json({ error: 'Create an account to request payouts' });
  const uid = req.user.id;
  const cooldownKey = `wallet:reauth_cd:${uid}`;
  const otpKey = `wallet:reauth_otp:${uid}`;
  try {
    const { rows } = await pgPool.query(
      'SELECT name, email, email_verified, phone_number, phone_verified FROM users WHERE uuid = $1',
      [uid]
    );
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'User not found' });
    const viaPhone = !!(u.phone_verified && u.phone_number);
    const viaEmail = !viaPhone && !!(u.email && u.email_verified);
    if (!viaPhone && !viaEmail) {
      return res.status(403).json({ code: 'VERIFY_CONTACT_FIRST', error: 'Verify your phone number or email before requesting payouts.' });
    }

    if (!(await redisClient.set(cooldownKey, '1', { NX: true, EX: 60 }))) {
      const wait = Math.max(1, await redisClient.ttl(cooldownKey));
      return res.status(429).json({ error: `Please wait ${wait}s before resending`, retryAfter: wait });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    await redisClient.setEx(otpKey, 600, JSON.stringify({ code, attempts: 0 }));
    const maskedTo = viaPhone
      ? `${u.phone_number.slice(0, 3)}****${u.phone_number.slice(-3)}`
      : u.email.replace(/^(.{2}).*(@.*)$/, '$1****$2');
    const devOtp = process.env.NODE_ENV !== 'production' ? { devOtp: code } : {};

    try {
      if (viaPhone) await phoneVerify.sendPhoneOtp(u.phone_number, code);
      else await emailService.sendLoginOtpEmail(u.email, u.name, code);
    } catch (sendErr) {
      if (process.env.NODE_ENV !== 'production') return res.json({ success: true, maskedTo, smsDelivered: false, ...devOtp });
      await redisClient.del([otpKey, cooldownKey]);
      return res.status(502).json({ error: 'We could not send your code. Please try again in a moment.' });
    }
    res.json({ success: true, maskedTo, channel: viaPhone ? 'phone' : 'email', ...devOtp });
  } catch (err) {
    console.error(`[wallet/reauth/send] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to send code' });
  }
});

router.post('/reauth/verify', authenticate, rl('reauth-verify', 20, 3600), validate([
  body('otp').matches(/^\d{6}$/).withMessage('Code must be 6 digits'),
]), async (req, res) => {
  const uid = req.user.id;
  const otpKey = `wallet:reauth_otp:${uid}`;
  try {
    const raw = await redisClient.get(otpKey);
    if (!raw) return res.status(400).json({ error: 'Code expired or not found. Please resend.' });
    const stored = JSON.parse(raw);
    stored.attempts = (stored.attempts || 0) + 1;
    if (stored.attempts > 3) {
      await redisClient.del(otpKey);
      return res.status(429).json({ error: 'Too many attempts. Please request a new code.' });
    }
    const a = Buffer.from(String(req.body.otp));
    const b = Buffer.from(String(stored.code));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await redisClient.set(otpKey, JSON.stringify(stored), { KEEPTTL: true, XX: true });
      return res.status(400).json({ error: 'Incorrect code', attemptsLeft: 3 - stored.attempts });
    }
    await redisClient.del(otpKey);
    await redisClient.set(reauthKey(uid), '1', { EX: REAUTH_TTL_SECS });
    res.json({ success: true, valid_for_seconds: REAUTH_TTL_SECS });
  } catch (err) {
    console.error(`[wallet/reauth/verify] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to verify code' });
  }
});

// -- PUT /api/wallet/payout-method ------------------------------------------------
// Body: { upi_id } OR { bank_account, ifsc_code, account_holder_name }
// Needs a recent re-auth; replacing an existing method starts the payout cooling-off window.

router.put('/payout-method', authenticate, rl('payout-method', 10, 3600), async (req, res) => {
  try {
    if (!(await hasReauth(req.user.id))) {
      return res.status(403).json({ otp_required: true, error: 'Enter the verification code we send you to change payout details.' });
    }
    const { rows: curRows } = await pgPool.query(
      'SELECT age, saved_upi_id, saved_bank_account FROM users WHERE uuid = $1',
      [req.user.id]
    );
    const cur = curRows[0];
    if (!cur) return res.status(404).json({ error: 'User not found' });
    if (cur.age != null && cur.age < 18) {
      return res.status(403).json({ code: 'UNDERAGE', error: 'Payouts are available to users aged 18 and over.' });
    }

    const resolved = await resolvePayoutDetails(pgPool, req.user.id, req.body || {});
    if (resolved.error) return res.status(resolved.status).json({ error: resolved.error });
    const { method, hashes } = resolved;
    if (!method) {
      return res.status(400).json({ error: 'Provide upi_id or bank_account + ifsc_code + account_holder_name' });
    }

    const hadMethod = !!(cur.saved_upi_id || cur.saved_bank_account);
    const sameAsCurrent = method.upi_id
      ? fieldCrypto.decryptField(cur.saved_upi_id)?.toLowerCase() === method.upi_id.toLowerCase()
      : fieldCrypto.decryptField(cur.saved_bank_account) === method.bank_account;
    const changedExpr = sameAsCurrent ? 'payout_method_changed_at' : (hadMethod ? 'NOW()' : 'NULL');
    const encOn = fieldCrypto.isEnabled();

    if (method.upi_id) {
      const params = [fieldCrypto.storeField(method.upi_id), req.user.id];
      if (encOn) params.push(hashes.upi_hash);
      await pgPool.query(
        `UPDATE users
            SET saved_upi_id = $1, saved_bank_account = NULL, saved_ifsc_code = NULL,
                saved_account_holder_name = NULL, payout_method_changed_at = ${changedExpr}${encOn ? ', upi_hash = $3, bank_hash = NULL' : ''}
          WHERE uuid = $2`,
        params
      );
    } else {
      const params = [fieldCrypto.storeField(method.bank_account), method.ifsc_code, method.account_holder_name, req.user.id];
      if (encOn) params.push(hashes.bank_hash);
      await pgPool.query(
        `UPDATE users
            SET saved_bank_account = $1, saved_ifsc_code = $2,
                saved_account_holder_name = $3, saved_upi_id = NULL, payout_method_changed_at = ${changedExpr}${encOn ? ', bank_hash = $5, upi_hash = NULL' : ''}
          WHERE uuid = $4`,
        params
      );
    }

    if (!sameAsCurrent && hadMethod) {
      setImmediate(() => {
        pushService.sendPush(
          req.user.id, 'payout_method_changed',
          'Payout method changed',
          `Payouts are paused for ${WITHDRAWAL_POLICY.COOLING_OFF_HOURS} hours as a safety check. If this wasn't you, contact support now.`
        ).catch(() => {});
      });
    }
    res.json({
      success: true,
      method: method.upi_id ? 'upi' : 'bank',
      cooling_off_until: !sameAsCurrent && hadMethod ? new Date(Date.now() + WITHDRAWAL_POLICY.COOLING_OFF_HOURS * 3600 * 1000) : null,
    });
  } catch (err) {
    console.error(`[wallet/payout-method] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to save payout method' });
  }
});

// -- PATCH /api/wallet/payout-preference ------------------------------------------

router.patch('/payout-preference', authenticate, validate([
  body('payout_preference').isIn(['daily', 'weekly'])
    .withMessage("payout_preference must be 'daily' or 'weekly'"),
]), async (req, res) => {
  try {
    await pgPool.query(
      'UPDATE users SET payout_preference = $1 WHERE uuid = $2',
      [req.body.payout_preference, req.user.id]
    );
    res.json({ success: true, payout_preference: req.body.payout_preference });
  } catch (err) {
    console.error(`[wallet/payout-preference] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to update payout preference' });
  }
});

// -- DELETE /api/wallet/payout ----------------------------------------------------
// Cancel an active pending payout request and refund to wallet.
// Uses /payout path (not /withdraw) so cancelling never consumes the withdraw rate limit.

router.delete('/payout', authenticate, rl('payout-cancel', 10, 3600), async (req, res) => {
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    // Lock order users -> withdrawal_requests (same as POST /withdraw and failAndRefund) to avoid deadlocks.
    await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [req.user.id]);
    const { rows } = await client.query(
      `SELECT id, amount_paise, minutes_snapshot FROM withdrawal_requests
        WHERE user_uuid = $1 AND status = 'pending'
        FOR UPDATE`,
      [req.user.id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No pending payout request found.' });
    }
    const wr = rows[0];

    const cancelUpd = await client.query(
      `UPDATE withdrawal_requests SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1 AND status = 'pending'`,
      [wr.id]
    );
    if (cancelUpd.rowCount !== 1) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Payout request is no longer pending.' });
    }

    // Restore the exact minutes that were locked in at request time, not paise - a cancelled
    // request gives the earner her unpaid minutes back so they can be re-valued at whatever
    // tier is current when she next requests a withdrawal.
    await restoreWithdrawal(client, {
      withdrawalId: wr.id, earnerId: req.user.id, minutesSnapshot: wr.minutes_snapshot, reason: 'withdrawal_cancelled',
    });

    await client.query('COMMIT');

    setImmediate(() => {
      pushService.sendPush(
        req.user.id, 'withdrawal_cancelled',
        'Payout cancelled', 'Your payout request has been cancelled and the amount returned to your wallet.'
      ).catch(() => {});
    });

    res.json({ success: true, refunded_paise: wr.amount_paise, minutes_restored: wr.minutes_snapshot || null });
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => console.error('[wallet/payout-cancel] rollback failed:', rbErr.message));
    console.error(`[wallet/payout-cancel] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to cancel payout request' });
  } finally {
    client.release();
  }
});

// -- PUT /api/wallet/pan ----------------------------------------------------------

// Locked once KYC is pending/verified (the PAN is part of the reviewed identity). The one
// exception is a verified account with no PAN on file (legacy rows), which may fill it in once.

router.put('/pan', authenticate, rl('pan', 10, 3600), validate([
  body('pan_number').matches(PAN_RE).withMessage('Invalid PAN format (e.g. ABCDE1234F)'),
]), async (req, res) => {
  const pan = req.body.pan_number.trim().toUpperCase();
  try {
    if (await panHeldByOther(pgPool, req.user.id, pan)) {
      return res.status(409).json({ error: PAN_TAKEN_ERROR });
    }
    const encOn = fieldCrypto.isEnabled();
    const params = [fieldCrypto.storeField(pan), req.user.id];
    if (encOn) params.push(fieldCrypto.blindIndex(fieldCrypto.normPan(pan)));
    const { rowCount } = await pgPool.query(
      `UPDATE users SET pan_number = $1${encOn ? ', pan_hash = $3' : ''}
        WHERE uuid = $2
          AND (kyc_status NOT IN ('pending', 'verified') OR (kyc_status = 'verified' AND pan_number IS NULL))`,
      params
    );
    if (rowCount === 0) {
      return res.status(409).json({ error: 'PAN cannot be changed while KYC is under review or verified. Contact support.' });
    }
    res.json({ success: true });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: PAN_TAKEN_ERROR });
    console.error(`[wallet/pan] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to save PAN' });
  }
});

// -- GET /api/wallet/payout-status ------------------------------------------------

router.get('/payout-status', authenticate, async (req, res) => {
  const maskUpi = (upi) => {
    if (!upi) return null;
    const [handle, domain] = String(upi).split('@');
    return domain ? `${handle.slice(0, 2)}****@${domain}` : `${handle.slice(0, 2)}****`;
  };
  const maskBank = (acct) => acct ? `****${String(acct).slice(-4)}` : null;

  const nextPayoutDate = (pref) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    if (pref === 'daily') {
      d.setUTCDate(d.getUTCDate() + 1);
    } else {
      const delta = ((1 - d.getUTCDay() + 7) % 7) || 7;
      d.setUTCDate(d.getUTCDate() + delta);
    }
    return d.toISOString().slice(0, 10);
  };

  try {
    const encKey = process.env.AADHAAR_ENCRYPTION_KEY;

    const { rows: userRows } = await pgPool.query(
      `SELECT payout_preference, kyc_status, kyc_note, saved_upi_id, saved_bank_account, payout_method_changed_at,
              pan_number IS NOT NULL AS has_pan,
              ${encKey
                ? `CASE WHEN aadhaar_last4 IS NOT NULL THEN '**' || RIGHT(pgp_sym_decrypt(aadhaar_last4, $2), 2) ELSE NULL END`
                : `NULL`
              } AS aadhaar_masked
         FROM users WHERE uuid = $1`,
      encKey ? [req.user.id, encKey] : [req.user.id]
    );
    const u = userRows[0];
    const preference = u?.payout_preference || 'weekly';

    const { rows: activeRows } = await pgPool.query(
      `SELECT id, amount_paise, amount_inr, status, payout_type, hold_until, flagged_for_review,
              tds_deducted_paise, created_at
         FROM withdrawal_requests
        WHERE user_uuid = $1 AND status IN ('pending','processing')
        ORDER BY created_at DESC
        LIMIT 1`,
      [req.user.id]
    );

    const savedMethod = u.saved_upi_id
      ? { type: 'upi',  masked: maskUpi(fieldCrypto.decryptField(u.saved_upi_id)) }
      : u.saved_bank_account
        ? { type: 'bank', masked: maskBank(fieldCrypto.decryptField(u.saved_bank_account)) }
        : null;

    const active = activeRows[0] || null;

    res.json({
      payout_preference: preference,
      kyc_status:        u.kyc_status,
      // Reviewer's note for a rejected/revoked KYC (shown so the earner knows what to fix).
      kyc_note:          u.kyc_status === 'rejected' ? (u.kyc_note || null) : null,
      has_pan:           u.has_pan,
      aadhaar_masked:    u.aadhaar_masked || null,
      method:            savedMethod,
      cooling_off_until: coolingOffUntil(u),
      active_payout:     active ? {
        id:                 active.id,
        amount_paise:       active.amount_paise,
        amount_inr:         active.amount_inr,
        status:             active.status,
        payout_type:        active.payout_type,
        hold_until:         active.hold_until,
        flagged_for_review: active.flagged_for_review,
        tds_deducted_paise: active.tds_deducted_paise,
        requested_at:       active.created_at,
      } : null,
      next_payout_date:  nextPayoutDate(preference),
    });
  } catch (err) {
    console.error(`[wallet/payout-status] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch payout status' });
  }
});

router.get('/withdrawals', authenticate, async (req, res) => {
  const limit  = Math.min(parseInt(req.query.limit)  || 20, 50);
  const offset = parseInt(req.query.offset) || 0;
  try {
    const { rows } = await pgPool.query(
      `SELECT id, amount_paise, amount_inr, fee_paise, tds_deducted_paise,
              payout_type, status, flagged_for_review, flagged_reason,
              created_at, paid_at, failed_at, cancelled_at, rejected_at,
              admin_note
         FROM withdrawal_requests
        WHERE user_uuid = $1
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3`,
      [req.user.id, limit, offset]
    );
    res.json({ withdrawals: rows, limit, offset });
  } catch (err) {
    console.error(`[wallet/withdrawals] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch withdrawal history' });
  }
});

module.exports = router;
