'use strict';

// Persists admin-edited config overrides to Redis and mutates the shared
// config objects in-place so all importers see the change immediately.
// Changes survive restarts via Redis keys loaded at boot.

const crypto = require('node:crypto');
const { PAYER_RATES, EQUAL_BASE_PAY } = require('../config/earnerTiers');
const { COIN_PACKS, PACK_TAGS } = require('../config/coinPacks');

// Code defaults, captured before any Redis override is applied. Saved packs from before the
// shop fields existed (active/sort/originalInr/tag) fall back to these.
const DEFAULT_PACKS = structuredClone(COIN_PACKS);
const PACK_FALLBACK = { bonus: 0, usd: 0, originalInr: 0, tag: '', active: true, sort: 1000 };

const KEY_PAYER = 'admin:config:payer_rates';
const KEY_PACKS = 'admin:config:coin_packs';
const KEY_FLAGS = 'admin:config:feature_flags';
const KEY_BONUS = 'admin:config:bonus_commission_inr';

// App-wide configurable defaults
const KEY_CALL_BILLING = 'admin:config:call_billing';
const KEY_CHAT_BUNDLE = 'admin:config:chat_bundle';
const KEY_VIP_MESSAGING = 'admin:config:vip_messaging';
const KEY_LIVE_PHOTO = 'admin:config:live_photo';
const KEY_PREMIUM_MSG = 'admin:config:premium_msg';
const KEY_COIN_EXPIRY = 'admin:config:coin_expiry';
const KEY_PMLA = 'admin:config:pmla';
const KEY_WEEKLY_BONUS = 'admin:config:weekly_bonus_milestones';
const KEY_SAFETY_PENALTY = 'admin:config:safety_penalty';
const KEY_BLOOP_CUT = 'admin:config:bloop_cut';
const KEY_REFEREE_REWARD = 'admin:config:referee_reward';
const KEY_COMMISSION_TIERS = 'admin:config:commission_tiers';
const KEY_FREE_CHAT = 'admin:config:free_chat';
const KEY_CONNECT_MIN_COINS = 'admin:config:connect_min_coins';
const KEY_CALL_THRESHOLDS = 'admin:config:call_thresholds';
const KEY_COUPONS_ENABLED = 'admin:config:coupons_enabled';
const KEY_WITHDRAWAL_POLICY = 'admin:config:withdrawal_policy';
const KEY_WALLET_POLICY = 'admin:config:wallet_policy';

// Flat INR bonus added on top of the % commission for every qualifying payer coin purchase.
const BONUS_COMMISSION = { inr: 0 };

// Call billing thresholds (callBillingService / cleanupService)
const CALL_BILLING = {
  FREE_CALL_THRESHOLD_SECS: 30, // calls shorter than this are free
  QUALIFYING_CALL_SECS: 120,    // counts toward tier metrics
  CALL_MIN_FUNDED_SECONDS: 60,  // payer must fund >=N secs before call starts
  EARNER_FREE_MAX_SECS: 300,    // earner-initiated free call cap
  MIN_SESSION_MINUTES: 3,       // minimum coin balance (in minutes) payer must hold before connecting
  CALL_MAX_SECS: 14400,         // server-enforced ceiling on any single call
};

// Premium chat bundle (premiumChatService)
const CHAT_BUNDLE = {
  BUNDLE_COST_COINS: 10,                  // coins payer pays per bundle
  BUNDLE_SIZE: 4,                         // payer messages per bundle
  BUNDLE_EARNER_CREDIT_MICROPAISE: 2000,  // earner credit per bundle in micropaise
};

// Free-stranger chat / VIP messaging (chatRules)
const VIP_MESSAGING = {
  FREE_MSGS: 2,       // free messages before female must reply
  VIP_PACK_COINS: 10, // coins per VIP pack
  VIP_PACK_MSGS: 4,   // messages per VIP pack
};

// Live photo feature (profileRoutes)
const LIVE_PHOTO = {
  COST: 15, // coins charged to payer
  EARN: 10, // coins credited to earner
};

// Legacy direct-message pricing (messageRoutes old path)
const PREMIUM_MSG = { COINS_PER_MSG: 1 };

// Coin expiry window (coinPurchaseService)
const COIN_EXPIRY = { DAYS: 90 };

// PMLA / compliance thresholds (withdrawalService)
const PMLA_CONFIG = {
  SINGLE_PAYER_PCT: 80, // flag when one payer accounts for >=X% of earner's income
  LOOKBACK_DAYS: 30,    // rolling window for concentration check
};

// Weekly bonus milestones (tierService)
const WEEKLY_BONUS_MILESTONES = [
  { minQualifyingCalls: 200, bonusPaise: 50000 },
  { minQualifyingCalls: 100, bonusPaise: 20000 },
  { minQualifyingCalls: 50, bonusPaise: 8000 },
  { minQualifyingCalls: 20, bonusPaise: 2000 },
];

// Safety penalty multiplier: effectiveCalls = qualCalls - issues * N (tierService)
const SAFETY_PENALTY = { MULTIPLIER: 10 };

// Platform cut: earner receives (100 - PCT)% of gross (earnerTiers)
const BLOOP_CUT = { PCT: 90 };

// Referral reward granted to referee at first purchase (commissionService)
const REFEREE_REWARD = { PROMO_COINS: 50 };

// Commission tiers (commissionService)
const COMMISSION_TIERS = [
  { tier: 0, name: 'Starter', minReferrals: 0, minINR: 0, rate: 0.03 },
  { tier: 1, name: 'Bronze', minReferrals: 3, minINR: 1000, rate: 0.04 },
  { tier: 2, name: 'Silver', minReferrals: 5, minINR: 3000, rate: 0.05 },
  { tier: 3, name: 'Gold', minReferrals: 25, minINR: 45000, rate: 0.06 },
  { tier: 4, name: 'Platinum', minReferrals: 50, minINR: 150000, rate: 0.07 },
  { tier: 5, name: 'Diamond', minReferrals: 100, minINR: 300000, rate: 0.08 },
];

// Free-chat matchmaking constants (matchV2 / randomChatRoutes / chatRules / messageRoutes)
const FREE_CHAT_CONFIG = {
  ACTIVE_SECS: 1800,   // thread counts toward earner's concurrent slots for this long
  REMATCH_DAYS: 7,     // days before payer/earner pair can be rematched
  MIN_SAMPLES: 5,      // minimum signals before unresponsive filter applies
  MIN_REPLY_RATE: 0.2, // earners below this reply rate are excluded
  SLOTS: 5,            // concurrent free threads per earner
  PAIR_CAP_MSGS: 30,   // free messages per payer/earner pair before paid required
  REVEAL_MSGS: 10,     // messages until photos are revealed
  RATE_PER_HOUR: 20,   // max free chats a payer can start per hour
};

// Frontend coin gates (CallConnectPage)
const CONNECT_MIN_COINS = { audio: 20, video: 28 };

// Message-count gates before call buttons unlock in chat (callConfig / Composer)
const CALL_THRESHOLDS = { camera: 5, audio: 10, video: 20 };

// Coupon feature flag (frontend)
const COUPONS_ENABLED = { value: false };

// Withdrawal auto-approve and monitoring policy (withdrawalService)
const WITHDRAWAL_POLICY = {
  AUTO_APPROVE_DAILY_MAX_PAISE: 1_000_000, // max paise auto-approved per day without admin intervention
  STUCK_ALERT_HOURS: 24,                  // alert if payout remains processing longer than this
  DAILY_PAYOUT_FEE_PCT: 2,                // % fee on a same-day ("daily") payout; weekly payouts are free
  MAX_PAYOUT_PER_DAY_PAISE: Number.parseInt(process.env.MAX_PAYOUT_PER_DAY_PAISE, 10) || 10_000_000, // per earner per day
  COOLING_OFF_HOURS: Number.parseInt(process.env.PAYOUT_COOLING_OFF_HOURS, 10) || 24, // payouts paused after a payout-method change
  NEW_ACCOUNT_FLAG_HOURS: Number.parseInt(process.env.NEW_ACCOUNT_FLAG_HOURS, 10) || 72, // withdrawals from accounts younger than this are flagged
};

// Earner wallet expiry policy (cleanupService)
const WALLET_POLICY = {
  EXPIRY_DAYS: 90,       // wallet expires after this many inactive days
  EXPIRY_ENABLED: false, // off by default — enable when owner decides
};

const CONFIG_RELOAD_CHANNEL = 'admin:config:reload';

let redis = null;

function init(redisClient) {
  redis = redisClient;
}

const reloadHooks = [];
function onReload(fn) {
  reloadHooks.push(fn);
}

function subscribeReload(subscriberClient) {
  subscriberClient.subscribe(CONFIG_RELOAD_CHANNEL, () => {
    for (const fn of reloadHooks) {
      Promise.resolve().then(fn).catch(e => console.error('[runtimeConfig] reload hook failed:', e.message));
    }
    loadOverrides().catch(e => console.error('[runtimeConfig] reload failed:', e.message));
  }).catch(e => console.error('[runtimeConfig] subscribe failed:', e.message));
}

const PAYER_SURFACES = ['audio', 'video', 'chat'];
const MAX_PAYER_RATE = 10_000;

function isValidRate(v) {
  return Number.isSafeInteger(v) && v > 0 && v <= MAX_PAYER_RATE;
}

function normalizeSurfaceRate(input, current) {
  if (input != null && typeof input !== 'object') {
    const standard = Number(input);
    return isValidRate(standard) ? { standard, surge: current.surge } : null;
  }
  if (!input) return null;
  const standard = input.standard != null ? Number(input.standard) : current.standard;
  const surge = input.surge != null ? Number(input.surge) : current.surge;
  return isValidRate(standard) && isValidRate(surge) ? { standard, surge } : null;
}

// Applies a JSON-parsed object onto a target, skipping keys not already in target.
// validators: { key: (v) => bool } optional per-key validators.
function applyObj(target, json, validators = {}) {
  if (!json) return;
  try {
    const saved = JSON.parse(json);
    for (const [k, v] of Object.entries(saved)) {
      if (!(k in target)) continue;
      if (validators[k] && !validators[k](v)) {
        console.warn(`[runtimeConfig] invalid saved value for ${k}:`, v, '- skipped');
        continue;
      }
      target[k] = v;
    }
  } catch (e) {
    console.error('[runtimeConfig] applyObj parse error:', e.message);
  }
}

const isNonNegInt = v => Number.isInteger(v) && v >= 0;
const isPosInt = v => Number.isInteger(v) && v > 0;
const isPosNum = v => Number.isFinite(v) && v > 0;
const isRate01 = v => Number.isFinite(v) && v >= 0 && v <= 1;
const isNonNegNum = v => Number.isFinite(v) && v >= 0;

// Settings registry
// A setting added with registerConfig() is loaded from Redis at boot and on every admin change, saved and
// audited through PATCH /api/admin/app-config/:domain, and listed by GET /api/admin/app-config — no other
// wiring. obj is a flat object of defaults (mutated in place, so importers see changes immediately).
// apply(obj) is optional: use it when the code consuming the setting keeps its own copy.
const REGISTRY = {};
function registerConfig(domain, obj, validators = {}, apply = null) {
  REGISTRY[domain] = { obj, validators, apply, key: 'admin:config:' + domain };
  return obj;
}

// Coin rupee value. One number used for margin logging, premium-chat gross and tier-change payloads.
const COIN_VALUE = registerConfig('coin_value', { PAISE_PER_COIN: 50 }, { PAISE_PER_COIN: isPosNum });

// Tier lifecycle rules.
const TIER_RULES = registerConfig('tier_rules', { DOWNGRADE_COOLDOWN_PERIODS: 2 }, { DOWNGRADE_COOLDOWN_PERIODS: isPosInt });

// Flat per-minute pay used for every earner while TIER_PAYOUT_ENABLED is off (the object is shared with earnerTiers).
registerConfig('equal_base_pay', EQUAL_BASE_PAY, {
  audioPaisePerMin: isPosInt,
  videoPaisePerMin: isPosInt,
  messagePaisePerMsg: isNonNegInt,
});

// Referral-commission payout policy.
const COMMISSION_POLICY = registerConfig('commission_policy', {
  AUTO_APPROVE_INR: 25000,   // commission withdrawals below this are approved automatically
  NOTIFY_THRESHOLD_INR: 500, // a single commission at or above this notifies the referrer
  HOLD_DAYS: 7,              // payer-purchase commissions are held this long (chargeback window)
}, {
  AUTO_APPROVE_INR: isNonNegNum,
  NOTIFY_THRESHOLD_INR: isNonNegNum,
  HOLD_DAYS: isNonNegInt,
});

// Matchmaking tuning (legacy and v2 both). Times are seconds unless the key says otherwise.
const MATCHING = registerConfig('matching', {
  RING_GROUP_SIZE: 3,              // earners rung at once (first to accept wins)
  SURFACE_TIMEOUT_AUDIO: 120,      // how long a payer search runs before giving up
  SURFACE_TIMEOUT_VIDEO: 90,
  SURFACE_TIMEOUT_CHAT: 150,
  NEAR_TIMEOUT_SECS: 10,           // "about to time out" warning lead time
  EARNER_REST_TRIGGER: 3,          // consecutive unanswered rings before an earner is rested
  EARNER_REST_SECONDS: 300,        // length of that rest
  MISS_STREAK_TTL_SECS: 900,       // window after which the miss streak resets
  DECLINE_REST_TRIGGER: Number.parseInt(process.env.MM_DECLINE_REST_TRIGGER, 10) || 5, // consecutive declines before a rest
  SOFT_CAP_RATIO: 0.25,            // one earner may take at most this share of a bucket's daily matches
  SOFT_CAP_MIN_TOTAL: 4,           // ...but only once the bucket has this many matches
  RANK_JITTER_PTS: 5,              // random points added to candidate scores
  BOOTSTRAP_THRESHOLD: 10,         // calls below which the cold-start exploration bonus applies
  TRIAL_CALL_COUNT: 10,            // qualifying calls during which a new earner gets a placement lift
  GO_LIVE_EXPIRY_SECS: 1200,       // Go-Live reverts to the normal online toggle after this long idle
  FAVORITE_DAILY_CAP: 2,           // favourite-earner matches per payer per day
  LAST_MATCH_TTL_SECS: 300,        // how long a payer's last match is remembered (avoids instant repeats)
  SAFE_ACK_SECS: 5,                // safe-mode earner: seconds the payer is told before the call connects
  NAUGHTY_ACK_SECS: 10,            // fun-mode payer: seconds the earner has to skip before the call connects
  BUCKET_CAP: 100,                 // max payers counted per demand bucket
  SCARCITY_THRESHOLD: 6,           // below this many available earners, rests are switched off
  FLOOR_TARGET_PAISE: 25000,       // daily earnings floor guaranteed before higher-level steering (paise)
}, {
  RING_GROUP_SIZE: isPosInt,
  SURFACE_TIMEOUT_AUDIO: isPosInt,
  SURFACE_TIMEOUT_VIDEO: isPosInt,
  SURFACE_TIMEOUT_CHAT: isPosInt,
  NEAR_TIMEOUT_SECS: isNonNegInt,
  EARNER_REST_TRIGGER: isPosInt,
  EARNER_REST_SECONDS: isNonNegInt,
  MISS_STREAK_TTL_SECS: isPosInt,
  DECLINE_REST_TRIGGER: isPosInt,
  SOFT_CAP_RATIO: isRate01,
  SOFT_CAP_MIN_TOTAL: isNonNegInt,
  RANK_JITTER_PTS: isNonNegNum,
  BOOTSTRAP_THRESHOLD: isNonNegInt,
  TRIAL_CALL_COUNT: isNonNegInt,
  GO_LIVE_EXPIRY_SECS: isPosInt,
  FAVORITE_DAILY_CAP: isNonNegInt,
  LAST_MATCH_TTL_SECS: isNonNegInt,
  SAFE_ACK_SECS: isNonNegInt,
  NAUGHTY_ACK_SECS: isNonNegInt,
  BUCKET_CAP: isPosInt,
  SCARCITY_THRESHOLD: isNonNegInt,
  FLOOR_TARGET_PAISE: isNonNegInt,
});

async function loadOverrides() {
  if (!redis) return;
  try {
    const [
      payerJson, packsJson, bonusJson,
      callBillingJson, chatBundleJson, vipJson, livePhotoJson, premMsgJson,
      coinExpiryJson, pmlaJson, weeklyBonusJson, safetyPenJson, bloopCutJson,
      refereeRewardJson, commTiersJson, freeChatJson, connectMinJson,
      callThreshJson, couponsJson, withdrawalJson, walletJson,
    ] = await Promise.all([
      redis.get(KEY_PAYER).catch(() => null),
      redis.get(KEY_PACKS).catch(() => null),
      redis.get(KEY_BONUS).catch(() => null),
      redis.get(KEY_CALL_BILLING).catch(() => null),
      redis.get(KEY_CHAT_BUNDLE).catch(() => null),
      redis.get(KEY_VIP_MESSAGING).catch(() => null),
      redis.get(KEY_LIVE_PHOTO).catch(() => null),
      redis.get(KEY_PREMIUM_MSG).catch(() => null),
      redis.get(KEY_COIN_EXPIRY).catch(() => null),
      redis.get(KEY_PMLA).catch(() => null),
      redis.get(KEY_WEEKLY_BONUS).catch(() => null),
      redis.get(KEY_SAFETY_PENALTY).catch(() => null),
      redis.get(KEY_BLOOP_CUT).catch(() => null),
      redis.get(KEY_REFEREE_REWARD).catch(() => null),
      redis.get(KEY_COMMISSION_TIERS).catch(() => null),
      redis.get(KEY_FREE_CHAT).catch(() => null),
      redis.get(KEY_CONNECT_MIN_COINS).catch(() => null),
      redis.get(KEY_CALL_THRESHOLDS).catch(() => null),
      redis.get(KEY_COUPONS_ENABLED).catch(() => null),
      redis.get(KEY_WITHDRAWAL_POLICY).catch(() => null),
      redis.get(KEY_WALLET_POLICY).catch(() => null),
    ]);

    // Existing config
    if (payerJson) {
      const saved = JSON.parse(payerJson);
      let repaired = false;
      for (const surface of PAYER_SURFACES) {
        if (!PAYER_RATES[surface] || saved?.[surface] === undefined) continue;
        const rate = normalizeSurfaceRate(saved[surface], PAYER_RATES[surface]);
        if (!rate) {
          console.error(`[runtimeConfig] ignoring invalid saved payer rate for ${surface}:`, JSON.stringify(saved[surface]));
          repaired = true;
          continue;
        }
        if (typeof saved[surface] !== 'object' || saved[surface].standard !== rate.standard || saved[surface].surge !== rate.surge) {
          repaired = true;
        }
        Object.assign(PAYER_RATES[surface], rate);
      }
      if (repaired) {
        await redis.set(KEY_PAYER, JSON.stringify(PAYER_RATES)).catch(e => console.error('[runtimeConfig] payer rate repair save failed:', e.message));
      }
    }
    if (packsJson) loadSavedPacks(JSON.parse(packsJson));
    if (bonusJson) {
      const v = Number.parseFloat(JSON.parse(bonusJson));
      if (Number.isFinite(v) && v >= 0) BONUS_COMMISSION.inr = v;
    }
    await loadFlagOverrides();

    // New configurable values
    applyObj(CALL_BILLING, callBillingJson, {
      FREE_CALL_THRESHOLD_SECS: isNonNegInt,
      QUALIFYING_CALL_SECS: isNonNegInt,
      CALL_MIN_FUNDED_SECONDS: isNonNegInt,
      EARNER_FREE_MAX_SECS: isNonNegInt,
      MIN_SESSION_MINUTES: isPosNum,
      CALL_MAX_SECS: isPosInt,
    });
    applyObj(CHAT_BUNDLE, chatBundleJson, {
      BUNDLE_COST_COINS: isPosInt,
      BUNDLE_SIZE: isPosInt,
      BUNDLE_EARNER_CREDIT_MICROPAISE: isPosInt,
    });
    applyObj(VIP_MESSAGING, vipJson, {
      FREE_MSGS: isNonNegInt,
      VIP_PACK_COINS: isPosInt,
      VIP_PACK_MSGS: isPosInt,
    });
    applyObj(LIVE_PHOTO, livePhotoJson, { COST: isPosInt, EARN: isPosInt });
    applyObj(PREMIUM_MSG, premMsgJson, { COINS_PER_MSG: isPosInt });
    applyObj(COIN_EXPIRY, coinExpiryJson, { DAYS: isPosInt });
    applyObj(PMLA_CONFIG, pmlaJson, {
      SINGLE_PAYER_PCT: v => isPosNum(v) && v <= 100,
      LOOKBACK_DAYS: isPosInt,
    });
    applyObj(SAFETY_PENALTY, safetyPenJson, { MULTIPLIER: isPosNum });
    applyObj(CONNECT_MIN_COINS, connectMinJson, { audio: isNonNegInt, video: isNonNegInt });
    applyObj(CALL_THRESHOLDS, callThreshJson, {
      camera: isNonNegInt,
      audio: isNonNegInt,
      video: isNonNegInt,
    });

    if (bloopCutJson) {
      const v = Number(JSON.parse(bloopCutJson));
      if (Number.isFinite(v) && v > 0 && v < 100) {
        BLOOP_CUT.PCT = v;
        const et = require('../config/earnerTiers');
        if (typeof et.setBloopCutPct === 'function') et.setBloopCutPct(v);
      }
    }
    if (refereeRewardJson) {
      const v = Number(JSON.parse(refereeRewardJson));
      if (isNonNegInt(v)) REFEREE_REWARD.PROMO_COINS = v;
    }
    if (commTiersJson) {
      const saved = JSON.parse(commTiersJson);
      if (Array.isArray(saved) && saved.length > 0 && saved.every(t =>
        Number.isFinite(t.rate) && t.rate > 0 && t.rate <= 1 && isNonNegInt(t.minReferrals) && isNonNegInt(t.minINR)
      )) {
        COMMISSION_TIERS.length = 0;
        COMMISSION_TIERS.push(...saved);
      }
    }
    if (weeklyBonusJson) {
      const saved = JSON.parse(weeklyBonusJson);
      if (Array.isArray(saved) && saved.length > 0 && saved.every(m =>
        isPosInt(m.minQualifyingCalls) && isPosInt(m.bonusPaise)
      )) {
        WEEKLY_BONUS_MILESTONES.length = 0;
        WEEKLY_BONUS_MILESTONES.push(...saved);
      }
    }
    applyObj(FREE_CHAT_CONFIG, freeChatJson, {
      ACTIVE_SECS: isNonNegInt,
      REMATCH_DAYS: isNonNegInt,
      MIN_SAMPLES: isNonNegInt,
      MIN_REPLY_RATE: isRate01,
      SLOTS: isPosInt,
      PAIR_CAP_MSGS: isPosInt,
      REVEAL_MSGS: isNonNegInt,
      RATE_PER_HOUR: isPosInt,
    });
    applyObj(WITHDRAWAL_POLICY, withdrawalJson, {
      AUTO_APPROVE_DAILY_MAX_PAISE: isNonNegInt,
      STUCK_ALERT_HOURS: isPosInt,
      DAILY_PAYOUT_FEE_PCT: v => isNonNegNum(v) && v < 100,
      MAX_PAYOUT_PER_DAY_PAISE: isPosInt,
      COOLING_OFF_HOURS: isNonNegInt,
      NEW_ACCOUNT_FLAG_HOURS: isNonNegInt,
    });
    applyObj(WALLET_POLICY, walletJson, {
      EXPIRY_DAYS: isPosInt,
      EXPIRY_ENABLED: v => typeof v === 'boolean',
    });
    if (couponsJson) {
      const v = JSON.parse(couponsJson);
      COUPONS_ENABLED.value = !!v;
    }

    // Registered settings (REGISTRY above): one Redis key each, applied in place.
    const regEntries = Object.values(REGISTRY);
    const regJsons = await Promise.all(regEntries.map(e => redis.get(e.key).catch(() => null)));
    regEntries.forEach((entry, i) => {
      applyObj(entry.obj, regJsons[i], entry.validators);
      if (entry.apply) entry.apply(entry.obj);
    });
  } catch (e) {
    console.error('[runtimeConfig] ALERT: admin config overrides failed to load, running on code defaults:', e.message);
  }
}

async function loadFlagOverrides() {
  if (!redis) return;
  try {
    const json = await redis.get(KEY_FLAGS).catch(() => null);
    if (!json) return;
    const saved = JSON.parse(json);
    const featureFlags = require('../config/featureFlags');
    for (const [k, v] of Object.entries(saved)) {
      if (k in featureFlags) featureFlags[k] = v;
    }
  } catch (e) {
    console.error('[runtimeConfig] flag overrides failed to load:', e.message);
  }
}

async function savePayerRates(updates) {
  const clean = {};
  for (const surface of PAYER_SURFACES) {
    if (updates?.[surface] == null) continue;
    const rate = normalizeSurfaceRate(updates[surface], PAYER_RATES[surface]);
    if (!rate) throw new Error(`Invalid ${surface} rate: expected a positive integer (max ${MAX_PAYER_RATE}) or { standard, surge }`);
    clean[surface] = rate;
  }
  if (!Object.keys(clean).length) throw new Error('No payer rates provided');
  const previous = JSON.stringify(PAYER_RATES);
  for (const [surface, rate] of Object.entries(clean)) Object.assign(PAYER_RATES[surface], rate);
  try {
    await redis.set(KEY_PAYER, JSON.stringify(PAYER_RATES));
  } catch (e) {
    const prev = JSON.parse(previous);
    for (const surface of Object.keys(clean)) Object.assign(PAYER_RATES[surface], prev[surface]);
    throw e;
  }
  publishReload();
}

const PACK_ID_RE = /^[a-z0-9_]{1,40}$/i;

// Validates pack fields from the admin panel or from Redis. With partial, only fields that are present are checked.
function cleanPackFields(u, partial) {
  const out = {};
  const has = k => u[k] !== undefined && u[k] !== null && u[k] !== '';
  const whole = (k, min, max, msg) => {
    const n = Number(u[k]);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(msg);
    out[k] = n;
  };

  if (has('coins') || !partial) whole('coins', 1, 10_000_000, 'Coins must be a whole number, 1 or more');
  if (has('bonus')) whole('bonus', 0, 10_000_000, 'Bonus coins must be a whole number, 0 or more');
  if (has('inr') || !partial) whole('inr', 100, 100_000_000, 'Price must be at least ₹1');
  if (has('usd')) whole('usd', 0, 100_000_000, 'Dollar price must be 0 or more');
  if (has('originalInr')) whole('originalInr', 0, 100_000_000, 'Crossed-out price must be 0 or more');
  if (has('sort')) whole('sort', 0, 1_000_000, 'Position must be a whole number');
  if (u.label !== undefined && u.label !== null) {
    const s = String(u.label).trim();
    if (s.length > 60) throw new Error('Name can be at most 60 characters');
    out.label = s;
  }
  if (u.tag !== undefined && u.tag !== null) {
    if (!PACK_TAGS.includes(u.tag)) throw new Error('Unknown highlight: ' + u.tag);
    out.tag = u.tag;
  }
  if (u.active !== undefined && u.active !== null) out.active = u.active === true || u.active === 'true';
  return out;
}

function autoLabel(p) {
  return (p.coins + (p.bonus || 0)).toLocaleString('en-IN') + ' Coins';
}

// Swaps the live pack set in place: other modules hold a reference to the COIN_PACKS object itself.
function replacePacks(next) {
  for (const id of Object.keys(COIN_PACKS)) delete COIN_PACKS[id];
  Object.assign(COIN_PACKS, next);
}

// Redis decides which packs exist, so a deleted pack stays deleted after a restart.
// Packs saved before the shop fields existed fall back to the code defaults for them.
function loadSavedPacks(saved) {
  if (!saved || typeof saved !== 'object') return;
  const next = {};
  for (const [id, raw] of Object.entries(saved)) {
    if (!PACK_ID_RE.test(id) || !raw || typeof raw !== 'object') continue;
    const base = { ...PACK_FALLBACK, ...DEFAULT_PACKS[id] };
    try {
      const pack = { ...base, ...cleanPackFields(raw, true) };
      if (!pack.coins || !pack.inr) throw new Error('missing coins or price');
      if (!pack.label) pack.label = autoLabel(pack);
      next[id] = pack;
    } catch (e) {
      console.error(`[runtimeConfig] invalid saved coin pack ${id}:`, e.message);
      if (DEFAULT_PACKS[id]) next[id] = base;
    }
  }
  if (Object.keys(next).length || !Object.keys(saved).length) replacePacks(next);
}

// Runs mutate on the live packs, saves them, and undoes the change if the save fails.
async function persistPacks(mutate) {
  const snapshot = structuredClone(COIN_PACKS);
  mutate();
  try {
    await redis.set(KEY_PACKS, JSON.stringify(COIN_PACKS));
  } catch (e) {
    replacePacks(snapshot);
    throw e;
  }
  publishReload();
}

async function saveCoinPack(packId, updates) {
  if (!COIN_PACKS[packId]) throw new Error('Unknown pack: ' + packId);
  const merged = { ...COIN_PACKS[packId], ...cleanPackFields(updates || {}, true) };
  if (!merged.label) merged.label = autoLabel(merged);
  await persistPacks(() => { COIN_PACKS[packId] = merged; });
  return { id: packId, ...merged };
}

async function createCoinPack(input) {
  const clean = cleanPackFields(input || {}, false);
  let id;
  do {
    id = 'pack_' + crypto.randomBytes(4).toString('hex');
  } while (COIN_PACKS[id]);
  const last = Math.max(0, ...Object.values(COIN_PACKS).map(p => Number(p.sort) || 0));
  const pack = { ...PACK_FALLBACK, sort: last + 10, ...clean };
  if (!pack.label) pack.label = autoLabel(pack);
  await persistPacks(() => { COIN_PACKS[id] = pack; });
  return { id, ...pack };
}

// The route refuses packs that have orders, so a payment in flight can never lose its pack.
async function deleteCoinPack(packId) {
  if (!COIN_PACKS[packId]) throw new Error('Unknown pack: ' + packId);
  await persistPacks(() => { delete COIN_PACKS[packId]; });
}

// ids is the new shop order; packs not listed go after them in their current order.
async function reorderCoinPacks(ids) {
  if (!Array.isArray(ids) || ids.some(id => !COIN_PACKS[id])) throw new Error('The new order includes an unknown pack');
  const listed = new Set(ids);
  await persistPacks(() => {
    ids.forEach((id, i) => { COIN_PACKS[id].sort = (i + 1) * 10; });
    let next = (ids.length + 1) * 10;
    for (const [id, p] of Object.entries(COIN_PACKS)) {
      if (!listed.has(id)) {
        p.sort = next;
        next += 10;
      }
    }
  });
}

function publishReload() {
  redis?.publish(CONFIG_RELOAD_CHANNEL, '1').catch(() => {});
}

// Feature Flags
const BOOL_FLAGS = new Set([
  'TIER_PAYOUT_ENABLED', 'TIER_VISIBLE_TO_EARNER', 'MM_GLOBAL_QUEUE',
  'MM_V2', 'MM_V2_SEQUENTIAL', 'MM_V2_TICK', 'MM_V2_ADMISSION', 'MM_V2_POOL',
  'DEMOTION_ENABLED', 'QUALIFY_ON_PAID_ONLY', 'PADDLE_ENABLED', 'WEEKLY_BONUS_ENABLED', 'NAUGHTY_MODE_ENABLED',
]);

const NUM_FLAGS = new Set([
  'TIER_RANK_WEIGHT', 'PSS_SEVERE_THRESHOLD', 'PSS_MODERATE_THRESHOLD',
  'EQS_FLOOR', 'SURGE_DEPTH_THRESHOLD', 'FAIRNESS_DEFICIT_THRESHOLD',
  'MIN_SESSION_MINUTES',
]);

async function saveFlagOverride(key, value) {
  const featureFlags = require('../config/featureFlags');
  if (!(key in featureFlags)) throw new Error('Unknown flag: ' + key);
  let coerced;
  if (BOOL_FLAGS.has(key)) {
    coerced = Boolean(value);
  } else if (NUM_FLAGS.has(key)) {
    coerced = Number(value);
    if (!Number.isFinite(coerced)) throw new Error(`${key} must be a finite number`);
  } else {
    throw new Error('Flag not writable via admin: ' + key);
  }
  const current = JSON.parse(await redis.get(KEY_FLAGS).catch(() => null) || '{}');
  current[key] = coerced;
  await redis.set(KEY_FLAGS, JSON.stringify(current));
  featureFlags[key] = coerced;
  publishReload();
}

async function getStoredFlags() {
  const json = await redis.get(KEY_FLAGS).catch(() => null);
  return json ? JSON.parse(json) : {};
}

async function resetFlagOverride(key) {
  const featureFlags = require('../config/featureFlags');
  if (!(key in featureFlags)) throw new Error('Unknown flag: ' + key);
  const current = await getStoredFlags();
  if (!(key in current)) return false;
  delete current[key];
  await redis.set(KEY_FLAGS, JSON.stringify(current));
  await loadFlagOverrides();
  publishReload();
  return true;
}

async function saveBonusCommission(amountINR) {
  const v = Number.parseFloat(amountINR);
  if (!Number.isFinite(v) || v < 0) throw new Error('bonus INR must be a non-negative number');
  const previous = BONUS_COMMISSION.inr;
  BONUS_COMMISSION.inr = Math.round(v * 100) / 100;
  try {
    await redis.set(KEY_BONUS, JSON.stringify(BONUS_COMMISSION.inr));
  } catch (e) {
    BONUS_COMMISSION.inr = previous;
    throw e;
  }
  publishReload();
}

// Generic save for flat objects (all new domains except arrays).
async function saveAppConfig(domain, updates) {
  const domainMap = {
    call_billing: {
      obj: CALL_BILLING,
      key: KEY_CALL_BILLING,
      validators: {
        FREE_CALL_THRESHOLD_SECS: isNonNegInt,
        QUALIFYING_CALL_SECS: isNonNegInt,
        CALL_MIN_FUNDED_SECONDS: isNonNegInt,
        EARNER_FREE_MAX_SECS: isNonNegInt,
        MIN_SESSION_MINUTES: isPosNum,
        CALL_MAX_SECS: isPosInt,
      },
    },
    chat_bundle: {
      obj: CHAT_BUNDLE,
      key: KEY_CHAT_BUNDLE,
      validators: {
        BUNDLE_COST_COINS: isPosInt,
        BUNDLE_SIZE: isPosInt,
        BUNDLE_EARNER_CREDIT_MICROPAISE: isPosInt,
      },
    },
    vip_messaging: {
      obj: VIP_MESSAGING,
      key: KEY_VIP_MESSAGING,
      validators: {
        FREE_MSGS: isNonNegInt,
        VIP_PACK_COINS: isPosInt,
        VIP_PACK_MSGS: isPosInt,
      },
    },
    live_photo: {
      obj: LIVE_PHOTO,
      key: KEY_LIVE_PHOTO,
      validators: { COST: isPosInt, EARN: isPosInt },
    },
    premium_msg: {
      obj: PREMIUM_MSG,
      key: KEY_PREMIUM_MSG,
      validators: { COINS_PER_MSG: isPosInt },
    },
    coin_expiry: {
      obj: COIN_EXPIRY,
      key: KEY_COIN_EXPIRY,
      validators: { DAYS: isPosInt },
    },
    pmla: {
      obj: PMLA_CONFIG,
      key: KEY_PMLA,
      validators: { SINGLE_PAYER_PCT: v => isPosNum(v) && v <= 100, LOOKBACK_DAYS: isPosInt },
    },
    safety_penalty: {
      obj: SAFETY_PENALTY,
      key: KEY_SAFETY_PENALTY,
      validators: { MULTIPLIER: isPosNum },
    },
    free_chat: {
      obj: FREE_CHAT_CONFIG,
      key: KEY_FREE_CHAT,
      validators: {
        ACTIVE_SECS: isNonNegInt,
        REMATCH_DAYS: isNonNegInt,
        MIN_SAMPLES: isNonNegInt,
        MIN_REPLY_RATE: isRate01,
        SLOTS: isPosInt,
        PAIR_CAP_MSGS: isPosInt,
        REVEAL_MSGS: isNonNegInt,
        RATE_PER_HOUR: isPosInt,
      },
    },
    connect_min_coins: {
      obj: CONNECT_MIN_COINS,
      key: KEY_CONNECT_MIN_COINS,
      validators: { audio: isNonNegInt, video: isNonNegInt },
    },
    call_thresholds: {
      obj: CALL_THRESHOLDS,
      key: KEY_CALL_THRESHOLDS,
      validators: { camera: isNonNegInt, audio: isNonNegInt, video: isNonNegInt },
    },
    withdrawal_policy: {
      obj: WITHDRAWAL_POLICY,
      key: KEY_WITHDRAWAL_POLICY,
      validators: {
        AUTO_APPROVE_DAILY_MAX_PAISE: isNonNegInt,
        STUCK_ALERT_HOURS: isPosInt,
        DAILY_PAYOUT_FEE_PCT: v => isNonNegNum(v) && v < 100,
        MAX_PAYOUT_PER_DAY_PAISE: isPosInt,
        COOLING_OFF_HOURS: isNonNegInt,
        NEW_ACCOUNT_FLAG_HOURS: isNonNegInt,
      },
    },
    wallet_policy: {
      obj: WALLET_POLICY,
      key: KEY_WALLET_POLICY,
      validators: { EXPIRY_DAYS: isPosInt, EXPIRY_ENABLED: v => typeof v === 'boolean' },
    },
  };
  const registered = REGISTRY[domain];
  const entry = domainMap[domain] || (registered && { obj: registered.obj, key: registered.key, validators: registered.validators });
  if (!entry) throw new Error('Unknown config domain: ' + domain);
  const { obj, key, validators } = entry;
  const clean = {};
  for (const [k, v] of Object.entries(updates)) {
    if (!(k in obj)) throw new Error(`Unknown key ${k} in domain ${domain}`);
    if (validators[k] && !validators[k](v)) throw new Error(`Invalid value for ${k}: ${v}`);
    clean[k] = v;
  }
  if (!Object.keys(clean).length) throw new Error('No updates provided');
  const prev = { ...obj };
  Object.assign(obj, clean);
  try {
    await redis.set(key, JSON.stringify(obj));
    if (registered?.apply) registered.apply(obj);
  } catch (e) {
    Object.assign(obj, prev);
    throw e;
  }
  publishReload();
}

async function saveBloopCut(pct) {
  const v = Number(pct);
  if (!Number.isFinite(v) || v <= 0 || v >= 100) throw new Error('bloopCutPct must be between 0 and 100 exclusive');
  const prev = BLOOP_CUT.PCT;
  BLOOP_CUT.PCT = v;
  const et = require('../config/earnerTiers');
  if (typeof et.setBloopCutPct === 'function') et.setBloopCutPct(v);
  try {
    await redis.set(KEY_BLOOP_CUT, JSON.stringify(v));
  } catch (e) {
    BLOOP_CUT.PCT = prev;
    if (typeof et.setBloopCutPct === 'function') et.setBloopCutPct(prev);
    throw e;
  }
  publishReload();
}

async function saveRefereeReward(promoCoins) {
  const v = Number(promoCoins);
  if (!isNonNegInt(v)) throw new Error('promoCoins must be a non-negative integer');
  const prev = REFEREE_REWARD.PROMO_COINS;
  REFEREE_REWARD.PROMO_COINS = v;
  try {
    await redis.set(KEY_REFEREE_REWARD, JSON.stringify(v));
  } catch (e) {
    REFEREE_REWARD.PROMO_COINS = prev;
    throw e;
  }
  publishReload();
}

async function saveCommissionTiers(tiers) {
  if (!Array.isArray(tiers) || !tiers.length) throw new Error('tiers must be a non-empty array');
  for (const t of tiers) {
    if (!Number.isFinite(t.rate) || t.rate <= 0 || t.rate > 1) throw new Error(`Invalid rate ${t.rate}`);
    if (!isNonNegInt(t.minReferrals)) throw new Error(`Invalid minReferrals ${t.minReferrals}`);
    if (!isNonNegInt(t.minINR)) throw new Error(`Invalid minINR ${t.minINR}`);
    if (!t.name) throw new Error('Each tier needs a name');
  }
  const prev = [...COMMISSION_TIERS];
  COMMISSION_TIERS.length = 0;
  COMMISSION_TIERS.push(...tiers);
  try {
    await redis.set(KEY_COMMISSION_TIERS, JSON.stringify(tiers));
  } catch (e) {
    COMMISSION_TIERS.length = 0;
    COMMISSION_TIERS.push(...prev);
    throw e;
  }
  publishReload();
}

async function saveWeeklyBonusMilestones(milestones) {
  if (!Array.isArray(milestones) || !milestones.length) throw new Error('milestones must be a non-empty array');
  for (const m of milestones) {
    if (!isPosInt(m.minQualifyingCalls)) throw new Error(`Invalid minQualifyingCalls ${m.minQualifyingCalls}`);
    if (!isPosInt(m.bonusPaise)) throw new Error(`Invalid bonusPaise ${m.bonusPaise}`);
  }
  const prev = [...WEEKLY_BONUS_MILESTONES];
  WEEKLY_BONUS_MILESTONES.length = 0;
  WEEKLY_BONUS_MILESTONES.push(...milestones);
  try {
    await redis.set(KEY_WEEKLY_BONUS, JSON.stringify(milestones));
  } catch (e) {
    WEEKLY_BONUS_MILESTONES.length = 0;
    WEEKLY_BONUS_MILESTONES.push(...prev);
    throw e;
  }
  publishReload();
}

async function saveCouponsEnabled(enabled) {
  COUPONS_ENABLED.value = !!enabled;
  await redis.set(KEY_COUPONS_ENABLED, JSON.stringify(!!enabled));
  publishReload();
}

function getAllAppConfig() {
  const registered = {};
  for (const [domain, entry] of Object.entries(REGISTRY)) registered[domain] = { ...entry.obj };
  return {
    ...registered,
    call_billing: { ...CALL_BILLING },
    chat_bundle: { ...CHAT_BUNDLE },
    vip_messaging: { ...VIP_MESSAGING },
    live_photo: { ...LIVE_PHOTO },
    premium_msg: { ...PREMIUM_MSG },
    coin_expiry: { ...COIN_EXPIRY },
    pmla: { ...PMLA_CONFIG },
    weekly_bonus_milestones: [...WEEKLY_BONUS_MILESTONES],
    safety_penalty: { ...SAFETY_PENALTY },
    bloop_cut: { ...BLOOP_CUT },
    referee_reward: { ...REFEREE_REWARD },
    commission_tiers: [...COMMISSION_TIERS],
    free_chat: { ...FREE_CHAT_CONFIG },
    connect_min_coins: { ...CONNECT_MIN_COINS },
    call_thresholds: { ...CALL_THRESHOLDS },
    coupons_enabled: { ...COUPONS_ENABLED },
    withdrawal_policy: { ...WITHDRAWAL_POLICY },
    wallet_policy: { ...WALLET_POLICY },
  };
}

module.exports = {
  init, loadOverrides, subscribeReload, onReload, publishReload,
  savePayerRates, saveCoinPack, createCoinPack, deleteCoinPack, reorderCoinPacks, saveFlagOverride, resetFlagOverride, getStoredFlags,
  saveBonusCommission, BONUS_COMMISSION,
  saveAppConfig, saveBloopCut, saveRefereeReward, saveCommissionTiers,
  saveWeeklyBonusMilestones, saveCouponsEnabled, getAllAppConfig,
  CALL_BILLING, CHAT_BUNDLE, VIP_MESSAGING, LIVE_PHOTO, PREMIUM_MSG,
  COIN_EXPIRY, PMLA_CONFIG, WEEKLY_BONUS_MILESTONES, SAFETY_PENALTY,
  BLOOP_CUT, REFEREE_REWARD, COMMISSION_TIERS, FREE_CHAT_CONFIG,
  CONNECT_MIN_COINS, CALL_THRESHOLDS, COUPONS_ENABLED,
  WITHDRAWAL_POLICY, WALLET_POLICY,
  registerConfig, COIN_VALUE, TIER_RULES, COMMISSION_POLICY, MATCHING,
  COIN_PACKS,
};
