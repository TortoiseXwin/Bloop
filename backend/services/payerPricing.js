'use strict';

/*
 * Payer pricing — the one place that turns the base per-minute rate, the demand band and the admin price
 * schedule (tier_config 'payer_price_slots') into the coins/min that gets LOCKED onto a call. Billing,
 * holds and balance checks all read that locked rate (call_sessions.locked_rate_coins), so a call keeps
 * the price it was quoted even if a boost window starts or ends while it is running.
 *
 * Only audio and video are minute-billed, so only they are boosted. Earner pay is unaffected; it is a
 * fixed pause/min per tier (see callBillingService.fundedBilling).
 */

const { PAYER_RATES } = require('../config/earnerTiers');
const tierCycleConfig = require('../config/tierCycleConfig');

const BOOSTED_SURFACES = new Set(['audio', 'video']);

// Whole coins: rates are integers everywhere (billing requires a safe integer rate). Never below the base.
function applyMultiplier(baseCoins, multiplier) {
  return Math.max(baseCoins, Math.round(baseCoins * multiplier));
}

// Base coins/min for a surface and demand band, before any price boost.
function baseRate(surface, demandBand = 'standard') {
  const rates = PAYER_RATES[surface] || PAYER_RATES.audio;
  return rates[demandBand] || rates.standard;
}

// The rate to lock for a new call: { coinsPerMin, baseCoinsPerMin, priceMultiplier }.
async function lockedRate(db, surface, demandBand = 'standard') {
  const base = baseRate(surface, demandBand);
  let priceMultiplier = 1;
  if (BOOSTED_SURFACES.has(surface)) {
    const cfg = await tierCycleConfig.getConfig(db);
    priceMultiplier = tierCycleConfig.currentPayerPriceMultiplier(cfg);
  }
  return { coinsPerMin: applyMultiplier(base, priceMultiplier), baseCoinsPerMin: base, priceMultiplier };
}

// What a payer would pay for a new call right now, plus when the boost ends / the next one starts.
// Backs GET /api/calls/pricing; uses standard demand (the surge band is only known at queue entry).
async function currentPricing(db) {
  const cfg = await tierCycleConfig.getConfig(db);
  const status = tierCycleConfig.slotStatus(cfg.payerPriceSlots);
  const rate = surface => {
    const base = baseRate(surface, 'standard');
    return { coinsPerMin: applyMultiplier(base, status.multiplier), baseCoinsPerMin: base };
  };
  return {
    audio: rate('audio'),
    video: rate('video'),
    priceMultiplier: status.multiplier,
    boosted: status.multiplier > 1,
    activeUntil: status.activeUntil,
    next: status.next,
  };
}

module.exports = { lockedRate, currentPricing, baseRate, applyMultiplier, BOOSTED_SURFACES };