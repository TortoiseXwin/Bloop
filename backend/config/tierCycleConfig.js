'use strict';

// DB-backed runtime config for the tier cycle engine.
// Reads from tier_config table; in-memory cache refreshed every 60 s so a live
// admin edit propagates within one minute without a restart.

const CACHE_TTL_MS = 60 * 1000;

const DEFAULTS = {
  defaultCycleDays: 14,
  perTierCycleDays: {},
  promotionMode: 'instant', // 'instant' | 'end_of_cycle'
  earlyWithdrawalPenaltyPct: 10,
  minMidSeasonConversionInr: 50,
  maxMidSeasonConversions: 3,
  seasonDemandMultiplier: 1.0,
  // Multiplier applied to minutes credited during high-demand windows (admin-set per slot).
  // Array of { from: "HH:MM", to: "HH:MM", multiplier: N } in IST. Empty = no boost.
  demandSlots: [],
  // Payer price boost: same slot shape as demandSlots ({ from, to, multiplier } in IST). During a window,
  // the coins-per-minute locked for new audio/video calls is multiplied by it. Empty = no price boost.
  payerPriceSlots: [],
  minWithdrawalDailyInr: 300,
  minWithdrawalWeeklyInr: 50,
};

let _cache = null;
let _cacheAt = 0;

async function getConfig(db) {
  if (_cache && (Date.now() - _cacheAt) < CACHE_TTL_MS) return _cache;
  try {
    const { rows } = await db.query(`
      SELECT key, value FROM tier_config
      WHERE key IN ('default_cycle_days', 'per_tier_cycle_days', 'promotion_mode',
                    'early_withdrawal_penalty_pct', 'min_mid_season_conversion_inr',
                    'max_mid_season_conversions', 'season_demand_multiplier',
                    'demand_slots', 'payer_price_slots', 'min_withdrawal_daily_inr', 'min_withdrawal_weekly_inr')
    `);
    const cfg = { ...DEFAULTS };
    for (const { key, value } of rows) {
      switch (key) {
        case 'default_cycle_days': {
          const v = Number(value?.value);
          if (v > 0) cfg.defaultCycleDays = v;
          break;
        }
        case 'per_tier_cycle_days': {
          if (value && typeof value === 'object' && !Array.isArray(value)) cfg.perTierCycleDays = value;
          break;
        }
        case 'promotion_mode': {
          if (value?.value === 'instant' || value?.value === 'end_of_cycle') cfg.promotionMode = value.value;
          break;
        }
        case 'early_withdrawal_penalty_pct': {
          const v = Number(value?.value);
          if (Number.isFinite(v) && v >= 0 && v < 100) cfg.earlyWithdrawalPenaltyPct = v;
          break;
        }
        case 'min_mid_season_conversion_inr': {
          const v = Number(value?.value);
          if (Number.isFinite(v) && v >= 0) cfg.minMidSeasonConversionInr = v;
          break;
        }
        case 'max_mid_season_conversions': {
          const v = Number(value?.value);
          if (Number.isInteger(v) && v >= 1) cfg.maxMidSeasonConversions = v;
          break;
        }
        case 'season_demand_multiplier': {
          const v = Number(value?.value);
          if (Number.isFinite(v) && v > 0) cfg.seasonDemandMultiplier = v;
          break;
        }
        case 'demand_slots': {
          if (Array.isArray(value)) cfg.demandSlots = value;
          break;
        }
        case 'payer_price_slots': {
          if (Array.isArray(value)) cfg.payerPriceSlots = value;
          break;
        }
        case 'min_withdrawal_daily_inr': {
          const v = Number(value?.value);
          if (Number.isFinite(v) && v > 0) cfg.minWithdrawalDailyInr = v;
          break;
        }
        case 'min_withdrawal_weekly_inr': {
          const v = Number(value?.value);
          if (Number.isFinite(v) && v > 0) cfg.minWithdrawalWeeklyInr = v;
          break;
        }
      }
    }
    _cache = cfg;
    _cacheAt = Date.now();
    return cfg;
  } catch (err) {
    console.error('[tierCycleConfig] failed to load, using defaults:', err.message);
    return _cache || { ...DEFAULTS };
  }
}

function cycleDaysForTier(tierKey, config) {
  const override = Number(config.perTierCycleDays?.[tierKey]);
  return (Number.isFinite(override) && override > 0) ? override : config.defaultCycleDays;
}

function invalidateCache() {
  _cache = null;
  _cacheAt = 0;
}

async function saveConfig(key, value, db) {
  const allowed = new Set([
    'default_cycle_days', 'per_tier_cycle_days', 'promotion_mode',
    'early_withdrawal_penalty_pct', 'min_mid_season_conversion_inr',
    'max_mid_season_conversions', 'season_demand_multiplier',
    'demand_slots', 'payer_price_slots', 'min_withdrawal_daily_inr', 'min_withdrawal_weekly_inr',
  ]);
  if (!allowed.has(key)) throw new Error(`Unknown tier cycle config key: ${key}`);
  await db.query(`
    INSERT INTO tier_config (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = NOW()
  `, [key, JSON.stringify(value)]);
  invalidateCache();
}

// Current IST time as zero-padded "HH:MM" (slots are compared as strings in the same format).
function istClock(now = new Date()) {
  return now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

// Where a slot schedule stands right now (IST): the active multiplier, when the active window ends, and the
// next window to start (wrapping to tomorrow). Shared by the earner boost and the payer price boost.
function slotStatus(slots, now = new Date()) {
  const list = Array.isArray(slots) ? slots.filter(s => s && s.from && s.to && Number(s.multiplier) > 0) : [];
  const hhmm = istClock(now);
  const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const nowMin = minutes(hhmm);
  const active = list.find(s => hhmm >= s.from && hhmm < s.to) || null;
  let next = null;
  for (const s of list) {
    if (s === active) continue;
    const start = minutes(s.from);
    const wait = start > nowMin ? start - nowMin : start - nowMin + 1440;
    if (!next || wait < next._wait) next = { from: s.from, to: s.to, multiplier: Number(s.multiplier), tomorrow: start <= nowMin, _wait: wait };
  }
  return {
    multiplier: active ? Number(active.multiplier) : 1.0,
    activeUntil: active ? active.to : null,
    next: next ? { from: next.from, to: next.to, multiplier: next.multiplier, tomorrow: next.tomorrow } : null,
  };
}

// Returns the demand multiplier active right now in IST, or 1.0 if no slot matches.
function currentDemandMultiplier(config) {
  return slotStatus(config.demandSlots).multiplier;
}

// Payer price boost active right now (1.0 = normal price).
function currentPayerPriceMultiplier(config) {
  return slotStatus(config.payerPriceSlots).multiplier;
}

module.exports = {
  getConfig, cycleDaysForTier, invalidateCache, saveConfig, DEFAULTS,
  currentDemandMultiplier, currentPayerPriceMultiplier, slotStatus,
};
