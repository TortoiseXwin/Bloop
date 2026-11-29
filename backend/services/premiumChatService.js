'use strict';

// premiumChatService.js ♦ billing math, FIFO coin-lot allocation, Redis cache,
// eligibility resolution, and rate limiting for premium chat.
//
// Rules:
//   1 coin = COIN_VALUE.PAISE_PER_COIN paise (default 50) = that × 10 micropaise (GROSS_MICROPAISE).
//   All arithmetic is integer-only. No floats are used for money.
//   PostgreSQL is the source of truth for all writes; Redis is advisory.

const { VALID_TIERS } = require('../config/earnerTiers');
const { CHAT_BUNDLE, COIN_VALUE } = require('./runtimeConfig');

// -- Constants -------------------------------------------------------------

// 1 coin = COIN_VALUE.PAISE_PER_COIN paise (admin setting, default 50) and 1 paise = 10 micropaise.
const grossMicropaise = () => Math.round(COIN_VALUE.PAISE_PER_COIN * 10);

// A payer's first N messages to a given earner are always free (no coin charge,
// no earner credit), regardless of the earner's premium-chat enablement.
// Charging/earner-crediting only begins once this quota is exhausted.
// Earner credit per premium message comes from the tier engine (earner_tiers.message_rate_paise).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Flat earner credit per 5-coin bundle (2 payer messages), by tier.

// No free allowance (D4): every premium message is paid from message 1.
const FREE_PAIR_QUOTA = 0;

// -- Custom error ----------------------------------------------------------

class InsufficientCoinsError extends Error {
  constructor(available) {
    super('Insufficient unexpired coins');
    this.code       = 'INSUFFICIENT_COINS';
    this.available  = available;
  }
}

// -- Billing math ----------------------------------------------------------

// -- Feature flags ---------------------------------------------------------

// Checked at request time so env changes take effect without restart.
function isFeatureEnabled() {
  return process.env.FEATURE_PREMIUM_CHAT === 'true';
}

function getAllowedTiers() {
  const raw = process.env.FEATURE_PREMIUM_CHAT_ALLOWED_TIERS || '';
  return new Set(
    raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  );
}

function isTierEligible(tier) {
  if (!tier || !VALID_TIERS.includes(tier)) return false;
  return getAllowedTiers().has(tier.toLowerCase());
}

// -- Earner effective state ------------------------------------------------

// Determines whether premium messaging is currently effective for an earner.
// earnerRow must include: premium_messages, premium_messages_forced_off,
//   premium_messages_forced_off_until, earner_tier, account_status.
// Returns: { effectiveEnabled, storedEnabled, forcedOff, reasonCode }
function resolveEarnerEffectiveState(earnerRow) {
  const storedEnabled = earnerRow.premium_messages === true;
  const forcedOff     = earnerRow.premium_messages_forced_off === true;
  const forcedOffUntil = earnerRow.premium_messages_forced_off_until;
  const isSuspended   = earnerRow.account_status && earnerRow.account_status !== 'active';

  // A timed forced-off is active only while its deadline is in the future.
  const forcedOffActive = forcedOff && (!forcedOffUntil || new Date(forcedOffUntil) > new Date());

  let effectiveEnabled = false;
  let reasonCode       = null;

  if (isSuspended) {
    reasonCode = 'forced_off';
  } else if (!isFeatureEnabled()) {
    reasonCode = 'feature_unavailable';
  } else if (!isTierEligible(earnerRow.earner_tier)) {
    reasonCode = 'tier_unavailable';
  } else if (!storedEnabled) {
    reasonCode = 'disabled';
  } else if (forcedOffActive) {
    reasonCode = 'forced_off';
  } else {
    effectiveEnabled = true;
  }

  return { effectiveEnabled, storedEnabled, forcedOff: forcedOffActive, reasonCode };
}

// -- Redis cache -----------------------------------------------------------

const EARNER_STATE_TTL = 300; // seconds
const CONV_PRICING_TTL = 30;  // seconds

function earnerStateKey(earnerId)  { return `premium_chat:earner:${earnerId}:state`; }
function convPricingKey(convId, payerId) { return `premium_chat:conv:${convId}:payer:${payerId}:pricing`; }

async function invalidateEarnerPremiumCache(redisClient, earnerId) {
  try {
    await redisClient.del(earnerStateKey(earnerId));
  } catch { /* non-fatal */ }
}

async function getConvPricingCache(redisClient, convId, payerId) {
  try {
    const raw = await redisClient.get(convPricingKey(convId, payerId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

async function setConvPricingCache(redisClient, convId, payerId, val) {
  try {
    await redisClient.setEx(convPricingKey(convId, payerId), CONV_PRICING_TTL, JSON.stringify(val));
  } catch { /* non-fatal */ }
}

async function invalidateConvPricingCache(redisClient, convId, payerId) {
  try {
    await redisClient.del(convPricingKey(convId, payerId));
  } catch { /* non-fatal */ }
}

// -- Rate limiting ---------------------------------------------------------

const RATE_LIMIT_CONV_MAX   = 20; // per conversation per minute
const RATE_LIMIT_GLOBAL_MAX = 60; // across all conversations per minute
const RATE_LIMIT_TTL        = 120; // key TTL in seconds

// Increment a per-minute counter and compare to max. MULTI incr+expire: one round-trip,
// and a counter can't be left without a TTL. Redis failure is non-fatal (allows).
async function hitRateCounter(redisClient, key, max) {
  try {
    const [count] = await redisClient.multi().incr(key).expire(key, RATE_LIMIT_TTL).exec();
    return count <= max;
  } catch {
    return true;
  }
}

// Across all conversations ♦ usable before the threadId is known.
async function checkGlobalRateLimit(redisClient, payerId) {
  const bucket = Math.floor(Date.now() / 60000);
  const ok = await hitRateCounter(redisClient, `ratelimit:premium_chat:payer:${payerId}:${bucket}`, RATE_LIMIT_GLOBAL_MAX);
  return ok ? { allowed: true, code: null } : { allowed: false, code: 'GLOBAL_RATE_LIMIT' };
}

// Per conversation.
async function checkConvRateLimit(redisClient, payerId, threadId) {
  const bucket = Math.floor(Date.now() / 60000);
  const ok = await hitRateCounter(redisClient, `ratelimit:premium_chat:conv:${threadId}:payer:${payerId}:${bucket}`, RATE_LIMIT_CONV_MAX);
  return ok ? { allowed: true, code: null } : { allowed: false, code: 'CONV_RATE_LIMIT' };
}

// Both checks (conversation first) when the threadId is already known.
async function checkRateLimit(redisClient, payerId, threadId) {
  const conv = await checkConvRateLimit(redisClient, payerId, threadId);
  if (!conv.allowed) return conv;
  return checkGlobalRateLimit(redisClient, payerId);
}

// -- FIFO coin-lot spend ---------------------------------------------------

// Multi-coin variant of spendCoinFIFO. Deducts `amount` coins across FIFO lots.
// Throws InsufficientCoinsError if unexpired balance < amount, unless allowPartial is set;
// then it consumes whatever unexpired lots exist (callers that have already checked
// users.coin_balance use this, since calls/gifts/spend debit coin_balance but not lots).
// Returns { usedLots: [{lotId, coinsUsed}], totalDeducted }.
async function spendCoinsFIFO(pgClient, payerId, amount, { allowPartial = false } = {}) {
  const { rows: lots } = await pgClient.query(
    `SELECT id, remaining_coins
     FROM coin_lots
     WHERE user_uuid = $1
       AND remaining_coins > 0
       AND expires_at > NOW()
     ORDER BY expires_at ASC, purchased_at ASC, id ASC
     FOR UPDATE SKIP LOCKED`,
    [payerId]
  );

  const totalAvailable = lots.reduce((sum, l) => sum + Number(l.remaining_coins), 0);
  if (totalAvailable < amount && !allowPartial) throw new InsufficientCoinsError(totalAvailable);

  const target = Math.min(amount, totalAvailable);
  let remaining = target;
  const usedLots = [];
  for (const lot of lots) {
    if (remaining === 0) break;
    const use = Math.min(remaining, Number(lot.remaining_coins));
    await pgClient.query(
      `UPDATE coin_lots SET remaining_coins = remaining_coins - $1 WHERE id = $2`,
      [use, lot.id]
    );
    usedLots.push({ lotId: lot.id, coinsUsed: use });
    remaining -= use;
  }
  return { usedLots, totalDeducted: target };
}

// Records multiple lot allocations for a single ledger entry (single round-trip).
async function recordLotAllocations(pgClient, usedLots, ledgerEntryId) {
  if (!usedLots.length) return;
  const values = usedLots.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(',');
  const params = usedLots.flatMap(({ lotId, coinsUsed }) => [lotId, ledgerEntryId, coinsUsed]);
  await pgClient.query(
    `INSERT INTO coin_lot_allocations(lot_id, ledger_entry_id, coins_consumed) VALUES ${values}`,
    params
  );
}

// -- Earnings summary helpers ----------------------------------------------

async function getEarnerWithdrawablePaise(pgClient, earnerId) {
  const { rows: [row] } = await pgClient.query(
    `SELECT
       COALESCE(SUM(earner_credit_micropaise) FILTER (WHERE withdrawal_status = 'available'), 0) AS avail_mp,
       COALESCE(SUM(earner_credit_micropaise) FILTER (WHERE withdrawal_status = 'withdrawn'), 0) AS withdrawn_mp
     FROM premium_message_earnings
     WHERE earner_uuid = $1`,
    [earnerId]
  );
  const availMicropaise    = Number(row.avail_mp);
  const withdrawablePaise  = Math.floor(availMicropaise / 10);
  const residueMicropaise  = availMicropaise % 10;
  const withdrawnMicropaise = Number(row.withdrawn_mp);
  return { availMicropaise, withdrawablePaise, residueMicropaise, withdrawnMicropaise };
}

// -- Thread upsert ---------------------------------------------------------

// Creates or retrieves a premium_chat_thread for the given payer/earner pair.
// Always stamps expires_at = NOW() + 24h on upsert so both create and re-open
// paths reset the sliding window. Requires a pg pool or client.
async function ensureThread(pgClient, payerId, earnerId, { isRandomConnect = false } = {}) {
  const { rows: [row] } = await pgClient.query(
    `INSERT INTO premium_chat_threads (payer_uuid, earner_uuid, is_random_connect, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 year')
     ON CONFLICT (payer_uuid, earner_uuid) DO UPDATE
       SET expires_at = NOW() + INTERVAL '1 year'
     RETURNING id, bundle_messages_used, expires_at`,
    [payerId, earnerId, isRandomConnect]
  );
  return row;
}

// -- Utilities -------------------------------------------------------------

function isValidUUID(s) {
  return typeof s === 'string' && UUID_RE.test(s);
}

// -- Exports ---------------------------------------------------------------

module.exports = {
  get GROSS_MICROPAISE() { return grossMicropaise(); },
  FREE_PAIR_QUOTA,
  CHAT_BUNDLE,

  InsufficientCoinsError,
  isFeatureEnabled,
  getAllowedTiers,
  isTierEligible,
  resolveEarnerEffectiveState,
  invalidateEarnerPremiumCache,
  getConvPricingCache,
  setConvPricingCache,
  invalidateConvPricingCache,
  checkRateLimit,
  checkGlobalRateLimit,
  checkConvRateLimit,
  getEarnerWithdrawablePaise,
  ensureThread,
  spendCoinsFIFO,
  recordLotAllocations,
  isValidUUID,
};