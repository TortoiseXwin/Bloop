'use strict';

/**
 * Call settlement - the one implementation used by POST /calls/end, the orphan-active sweeper and
 * forceEndCallWithBilling (cleanupService). Callers own the transaction and the call_sessions row lock
 * and decide the billable duration; everything after that (rate, hold, charge, ledger, accrual) is here.
 *
 * Lock order: call_sessions (caller) -> coin_holds -> payer users row -> earner users row.
 * Idempotency: callers settle only rows still 'active' under FOR UPDATE; the accrual ledger is unique
 * per call; the hold flip is unique per call.
 */

const { PAYER_RATES } = require('../config/earnerTiers');
const featureFlags = require('../config/featureFlags');
const tierCycleConfig = require('../config/tierCycleConfig');
const coinHolds = require('./coinHoldService');
const { accrueCallMinutes } = require('./earnerMinutesService');
const { CALL_BILLING } = require('./runtimeConfig');
const callPause = require('./callPause');

// Demand boost: during a boost window every paid audio/video minute accrues to the earner at the schedule
// multiplier (1.5x = 1.5 minutes of pay per real minute). Tier-progress minutes use the same multiplier
// (tierService.updateTierMetrics), so cash and tier credit stay in step. A config read failure falls back to
// 1x: the call must still settle.
async function earnerBoostMultiplier(db, callType) {
  if (callType !== 'audio' && callType !== 'video') return 1;
  try {
    const cfg = await tierCycleConfig.getConfig(db);
    return Math.max(1, Number(tierCycleConfig.currentDemandMultiplier(cfg)) || 1);
  } catch (err) {
    console.error('[billing] boost multiplier unavailable, paying 1x:', err.message);
    return 1;
  }
}

function switchSplit(session,videoRate)
{
  if(session.video_switch_secs == null || session.call_type !== 'video') return null;
  const audioSecs = Match.max(0, Number(session.video_switch_secs) || 0);
  const ratio = (Number(session.switch_audio_rate_coins) || PAYER_RATES.audio.standard) / videoRate;
  return {
    audioSecs,
    toEquiv: (x) => (x === Infinity ? Infinity : Match.floor(Math.min(x,audioSecs) * ratio + Math.max(0,x - audioSecs))),
  };
}

function payerRate(surface, lockedRate) {
  const rate = Number(lockedRate || PAYER_RATES[surface]?.standard);
  if (!Number.isSafeInteger(rate) || rate <= 0) throw new Error('Invalid locked call rate');
  return rate;
}

async function lockPayerBalance(client, userId) {
  const { rows } = await client.query(
    `SELECT coin_balance, coin_hold, COALESCE(promotional_coin_balance, 0) AS promotional_coin_balance
     FROM users WHERE uuid = $1 FOR UPDATE`, [userId]
  );
  if (!rows.length) throw new Error('Call payer not found');
  return rows[0];
}

// Seconds the balances can fund at 'rate' coins/min - the same flooring fundedBilling applies.
// Promo is not capped: it funds as many seconds as it covers.
function fundedSecondsFor({ rate, regularBalance, promoBalance = 0 }) {
  const r = Number(rate);
  if (!Number.isSafeInteger(r) || r <= 0) throw new Error('Invalid call rate');
  const ratePerSec = r / 60;
  const regular = Math.max(0, Number(regularBalance) || 0);
  const promo = Math.max(0, Number(promoBalance) || 0);
  return Math.floor(promo / ratePerSec) + Math.floor(regular / ratePerSec);
}

// Owner decision 2: a call may only start when promo + spendable paid coins fund at least a minute.
function minimumBalanceCheck({ rate, spendableRegular, promoBalance }) {
  const fundedSeconds = fundedSecondsFor({ rate, regularBalance: spendableRegular, promoBalance });
  return {
    ok: fundedSeconds >= CALL_BILLING.CALL_MIN_FUNDED_SECONDS,
    rate,
    fundedSeconds,
    requiredCoins: Math.ceil(rate * CALL_BILLING.CALL_MIN_FUNDED_SECONDS / 60),
  };
}

// Start gate for a ringing call (REST /calls/:id/start and the socket call:offer path). The call's own
// hold is added back to the spendable balance - it was placed for exactly this call.
async function startFundingCheck(db, callId) {
  const { rows: [r] } = await db.query(
    `SELECT cs.call_type, cs.mode, cs.locked_rate_coins, u.coin_balance, u.coin_hold, u.promotional_coin_balance,
            COALESCE((SELECT h.amount FROM coin_holds h WHERE h.call_id = cs.id AND h.state = 'held'), 0) AS own_hold,
            EXISTS (SELECT 1 FROM user_coin_debt d WHERE d.user_uuid = cs.caller_uuid AND d.state = 'open') AS has_debt
     FROM call_sessions cs JOIN users u ON u.uuid = cs.caller_uuid
     WHERE cs.id = $1 AND cs.status = 'ringing'`,
    [callId]
  );
  // Not ringing (already live, ended, or unknown): nothing to gate - the start UPDATE decides.
  if (!r || r.mode === 'earner_free') return { ok: true };
  if (r.has_debt) return { ok: false, debt: true, rate: 0, requiredCoins: 0 };
  if (r.call_type === 'chat' || r.mode === 'timepass') return { ok: true };
  const rate = payerRate(r.call_type, r.locked_rate_coins);
  return minimumBalanceCheck({
    rate,
    spendableRegular: Number(r.coin_balance) - Number(r.coin_hold) + Number(r.own_hold),
    promoBalance: Number(r.promotional_coin_balance),
  });
}

// Closes a still-ringing call that failed the start gate. Returns the parties, or null if it was not ringing.
async function closeUnfundedCall(pool, callId) {
  const { rows: [r] } = await pool.query(
    `UPDATE call_sessions SET status = 'missed', ended_at = NOW()
     WHERE id = $1 AND status = 'ringing' AND receiver_uuid IS NOT NULL
     RETURNING caller_uuid, receiver_uuid`,
    [callId]
  );
  if (!r) return null; // already live or closed - its hold belongs to that state, leave it
  await coinHolds.releaseQuietly(pool, callId, 'unfunded-start');
  return r;
}

function fundedBilling({ seconds, rate, earnerRate, regularBalance, promoBalance = 0, maxSeconds = Infinity }) {
  const regular = Math.max(0, Number(regularBalance));
  const promo = Math.max(0, Number(promoBalance));
  if (!Number.isSafeInteger(rate) || rate <= 0 || !Number.isFinite(earnerRate) || earnerRate < 0 ||
      !Number.isSafeInteger(regular) || !Number.isSafeInteger(promo)) throw new Error('Invalid call billing values');
  // Whole seconds only: maxSeconds comes from timestamp arithmetic and can be fractional, which would
  // otherwise leak into the INTEGER duration/chargeable columns and fail settlement.
  const duration = Math.floor(Math.max(0, Math.min(Number(seconds), maxSeconds)));
  if (!Number.isFinite(duration)) throw new Error('Invalid call duration');

  if (duration < CALL_BILLING.FREE_CALL_THRESHOLD_SECS) {
    return { coins: 0, promoSecsUsed: 0, promoMinsUsed: 0, promoCoinsUsed: 0, regularCoinsUsed: 0, chargeableSeconds: 0, paidSeconds: 0, baseEarningPaise: 0 };
  }

  // Per-second billing: a 61s call charges for 61s, not a rounded-up 2 minutes.
  // Promo balance covers the first N seconds (unlimited - not capped at 60s).
  // Integer arithmetic throughout: floor seconds then round coins to avoid exceeding the locked balance.
  const ratePerSec = rate / 60;

  const promoSecsMax = Math.floor(promo / ratePerSec);
  const promoSecsUsed = Math.min(promoSecsMax, duration);
  // Math.min(promo, ...) ensures floating-point rounding never exceeds the locked balance.
  const promoCoinsUsed = Math.min(promo, Math.round(promoSecsUsed * ratePerSec));

  const regularSecsAvail = duration - promoSecsUsed;
  const regularSecsMax = Math.floor(regular / ratePerSec);
  const regularSecsFunded = Math.min(regularSecsMax, regularSecsAvail);
  const regularCoinsUsed = Math.min(regular, Math.round(regularSecsFunded * ratePerSec));

  const coins = promoCoinsUsed + regularCoinsUsed;
  const fundedSecs = promoSecsUsed + regularSecsFunded;

  return {
    coins,
    promoSecsUsed,
    promoMinsUsed: promoSecsUsed / 60,
    promoCoinsUsed,
    regularCoinsUsed,
    chargeableSeconds: Math.min(duration, fundedSecs),
    // Seconds funded by real (non-promo) coins - the only seconds that accrue earner minutes.
    paidSeconds: regularSecsFunded,
    baseEarningPaise: Math.floor(regularCoinsUsed * earnerRate / rate),
  };
}

// Settles a paid (normal/spark/random/matchmaking) audio/video call inside the caller's transaction.
// session: the call_sessions row locked FOR UPDATE (id, caller_uuid, receiver_uuid, call_type,
// locked_rate_coins, earner_tier_at_start, earner_audio/video_rate_paise_per_min).
// duration/maxSeconds: billable bounds chosen by the caller. reasonSuffix tags the coin_ledger rows.
async function settlePaidCall(client, session, { duration, maxSeconds = Infinity, reasonSuffix = '' }) {
  const callId = session.id;
  if (!callId || !session.caller_uuid || !session.receiver_uuid) throw new Error('settlePaidCall: incomplete session');
  const dur = Math.floor(Math.max(0, Number(duration) || 0)-(await callPause.pausedSecs(callId)));

  // Rates are frozen at call start; a call that missed the capture is frozen now (honours TIER_PAYOUT_ENABLED).
  if (!session.earner_tier_at_start) {
    const cap = await require('./tierService').captureCallTier(callId, session.receiver_uuid, client);
    session.earner_tier_at_start = cap.tier;
    session.earner_audio_rate_paise_per_min = cap.audioPaisePerMin;
    session.earner_video_rate_paise_per_min = cap.videoPaisePerMin;
  }
  let earnerRate = Number(session.call_type === 'video'
    ? session.earner_video_rate_paise_per_min
    : session.earner_audio_rate_paise_per_min) || 0;
  const rate = payerRate(session.call_type, session.locked_rate_coins);

  // Upgraded audio -> video: bill in video-rate-equivalent seconds and blend the earner rate so each
// segment is paid at its own rate.
const split = switchSplit(session, rate);
let seconds = dur;
let cap = maxSeconds;
if (split) {
  seconds = split.toEquiv(dur);
  cap = split.toEquiv(maxSeconds);
  const a = Math.min(split.audioSecs, dur);
  const eA = Number(session.earner_audio_rate_paise_per_min) || 0;
  earnerRate = seconds > 0 ? (a * eA + (dur - a) * earnerRate) / seconds : earnerRate;
}


  // The match-time hold is settled before the payer row is locked (lock order) and in the same
  // transaction as the charge, so it can never be released twice or left behind.
  await coinHolds.settle(client, callId, 'converted');
  const payer = await lockPayerBalance(client, session.caller_uuid);
  const billing = fundedBilling({
    seconds, maxSeconds: cap, rate, earnerRate,
    regularBalance: Number(payer.coin_balance), promoBalance: Number(payer.promotional_coin_balance),
  });
  if (split) {
  // Earner minutes accrue as video minutes worth exactly the blended earning.
  const eV = Number(session.earner_video_rate_paise_per_min) || 0;
  if (eV > 0) billing.paidSeconds = Math.floor(billing.baseEarningPaise * 60 / eV);
}
  const { coins, promoSecsUsed, promoCoinsUsed, regularCoinsUsed, chargeableSeconds } = billing;
  // What the earner is paid for this call, boosted when a demand-boost window is running.
  const boostMultiplier = billing.paidSeconds > 0 ? await earnerBoostMultiplier(client, session.call_type) : 1;
  const baseEarningPaise = Math.floor(billing.baseEarningPaise * boostMultiplier);

  const upd = await client.query(
    `UPDATE call_sessions
     SET status = 'ended',
         ended_at = NOW(),
         duration_seconds = $1,
         coins_charged = $2,
         earning_paise_awarded = $5::numeric,
         free_seconds_used = $3,
         chargeable_duration_seconds = $4,
         base_earning_paise = $5::numeric,
         settled_at = NOW()
     WHERE id = $6 AND status = 'active'`,
    [dur, coins, promoSecsUsed, chargeableSeconds, baseEarningPaise, callId]
  );
  if (upd.rowCount !== 1) throw new Error(`settlePaidCall: call ${callId} was not active`);

  // Deduct promo first, then regular. coin_hold is clamped to the post-charge balance so the
  // CHECK (coin_hold <= coin_balance) cannot abort settlement when another hold is still open.
  if (coins > 0) {
    const debit = await client.query(
      `UPDATE users
       SET promotional_coin_balance = promotional_coin_balance - $1,
           coin_balance = coin_balance - $2,
           coin_hold = LEAST(coin_hold, coin_balance - $2)
       WHERE uuid = $3 AND promotional_coin_balance >= $1 AND coin_balance >= $2
       RETURNING coin_balance, promotional_coin_balance`,
      [promoCoinsUsed, regularCoinsUsed, session.caller_uuid]
    );
    if (debit.rowCount !== 1) throw new Error(`settlePaidCall: payer ${session.caller_uuid} balance changed under lock`);
    const after = debit.rows[0];
    if (promoCoinsUsed > 0) {
      await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid, created_at, reference_id)
         VALUES ($1, $2, $3, $4, $5, NOW(), $6)`,
        [session.caller_uuid, -promoCoinsUsed, `call:${session.call_type}:promo${reasonSuffix}`, after.promotional_coin_balance, session.receiver_uuid, callId]
      );
    }
    if (regularCoinsUsed > 0) {
      await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid, created_at, reference_id)
         VALUES ($1, $2, $3, $4, $5, NOW(), $6)`,
        [session.caller_uuid, -regularCoinsUsed, `call:${session.call_type}:paid${reasonSuffix}`, after.coin_balance, session.receiver_uuid, callId]
      );
    }
  }

  // Owner decision 1: only earners accrue payable minutes. The create/switch gates enforce this;
  // this check is the last line of defence against a non-earner receiver.
  let earnerLedgerId = null;
  if (billing.paidSeconds > 0) {
    const { rows: [rcv] } = await client.query('SELECT is_earner FROM users WHERE uuid = $1', [session.receiver_uuid]);
    if (rcv?.is_earner === true) {
      earnerLedgerId = await accrueCallMinutes(client, {
        earnerId: session.receiver_uuid, callType: session.call_type,
        paidSeconds: billing.paidSeconds * boostMultiplier, callId,
      });
    } else {
      console.error(`[billing] call ${callId}: receiver ${session.receiver_uuid} is not an earner - minutes not accrued`);
    }
  }

  return { ...billing, baseEarningPaise, boostMultiplier, duration: dur, earnerLedgerId };
}

// Settles a free call (earner_free / timepass) inside the caller's transaction.
async function settleFreeCall(client, session, duration) {
  const cap = session.mode === 'earner_free' ? CALL_BILLING.EARNER_FREE_MAX_SECS : Infinity;
  const dur = Math.floor(Math.max(0, Math.min((Number(duration) || 0) - (await callPause.pausedSecs(session.id)), cap)));
  await coinHolds.settle(client, session.id, 'released');
  const upd = await client.query(
    `UPDATE call_sessions SET status='ended', ended_at=NOW(),
     duration_seconds=$1, coins_charged=0, earning_paise_awarded=0,
     free_seconds_used=0, chargeable_duration_seconds=0, base_earning_paise=0, settled_at=NOW()
     WHERE id=$2 AND status='active'`,
    [dur, session.id]
  );
  if (upd.rowCount !== 1) throw new Error(`settleFreeCall: call ${session.id} was not active`);
  if (session.mode === 'timepass' && dur > 0) {
    await client.query(
      `INSERT INTO free_connect_usage(earner_uuid, usage_date, minutes_used)
       VALUES($1, CURRENT_DATE, $2)
       ON CONFLICT (earner_uuid, usage_date)
       DO UPDATE SET minutes_used = free_connect_usage.minutes_used + EXCLUDED.minutes_used`,
      [session.receiver_uuid, Math.ceil(dur / 60)]
    );
  }
  return { duration: dur };
}

// Post-commit work for a paid call: tier metrics, promotion check, referrer commission. Never throws.
function afterPaidSettle(pool, session, result, tag = 'settle') {
  const tierService = require('./tierService');
  const qualifyingSecs = featureFlags.QUALIFY_ON_PAID_ONLY ? result.paidSeconds : result.chargeableSeconds;
  const isQualifying = qualifyingSecs >= CALL_BILLING.QUALIFYING_CALL_SECS;
  tierService.updateTierMetrics(
    session.id, session.caller_uuid, session.receiver_uuid, result.chargeableSeconds, isQualifying,
    session.earner_tier_at_start || null, pool, session.call_type, result.promoMinsUsed
  )
    .then(() => (result.chargeableSeconds > 0 ? tierService.checkAndPromote(session.receiver_uuid, pool) : null))
    .catch(err => console.error(`[${tag}] tier metrics/promotion for call ${session.id}:`, err.message));

  // No referral commission on earner call earnings - commission is paid only when the
  // REFERRED user is a payer (coin purchases), never when the referred user is an earner.
}

// Post-commit work for a free call. Owner decision 1: an earner-initiated call (earner_free: the caller
// is the earner) counts only as promotional minutes toward her tier - never as payable minutes.
function afterFreeSettle(pool, session, duration, tag = 'settle') {
  if (session.mode !== 'earner_free' || !(duration >= CALL_BILLING.FREE_CALL_THRESHOLD_SECS)) return;
  const tierService = require('./tierService');
  const secs = Math.min(Math.floor(duration), CALL_BILLING.EARNER_FREE_MAX_SECS);
  tierService.updateTierMetrics(
    session.id, session.receiver_uuid, session.caller_uuid, 0, false, null, pool, session.call_type, secs / 60
  )
    .then(() => tierService.checkAndPromote(session.caller_uuid, pool))
    .catch(err => console.error(`[${tag}] earner_free promo minutes for call ${session.id}:`, err.message));
}

module.exports = {
  payerRate, switchSplit, lockPayerBalance, fundedBilling, fundedSecondsFor, minimumBalanceCheck,
  startFundingCheck, closeUnfundedCall,
  settlePaidCall, settleFreeCall, afterPaidSettle, afterFreeSettle,
  CALL_BILLING,
};
