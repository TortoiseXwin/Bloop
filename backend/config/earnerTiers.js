'use strict';

// Earner tiers — admin-managed rows in earner_tiers / tier_rate_versions (Tier Engine in /admin).
// EARNER_TIERS is an in-memory cache keyed by tier_key, rebuilt by loadTiersFromDb() at boot and after
// every admin tier edit. display_name and color from the DB are the only source of tier names/colors.
// Payer pricing is FIXED regardless of earner tier — see PAYER_RATES below.
// Earner rates are integer paise (₹100 = 1).

// Fallback snapshot used only until loadTiersFromDb() runs — mirrors the init.sql seed.
const fallback = (displayName, audio, video, msg, threshold, sortOrder, color, dailyTargetPaise = 25000, qualityPrior = 0.5) => ({
  displayName, label: displayName, color,
  audioPaisePerMin: audio, videoPaisePerMin: video, earnerPaisePerMin: audio,
  messagePaisePerMsg: msg, bloopCutPct: 90,
  thresholdMinutes: threshold, promoCapMinutes: 60, promoCapPct: null, sortOrder,
  dailyTargetPaise, qualityPrior,
});

const EARNER_TIERS = {
  starter: fallback('Starter', 50,  175, 5,  0,   0, '#cd7f32', 25000,  0.50),
  growth:  fallback('Growth',  100, 350, 12, 200, 1, '#94a3b8', 50000,  0.60),
  premium: fallback('Premium', 150, 525, 20, 350, 2, '#8b5cf6', 75000,  0.70),
  elite:   fallback('Elite',   200, 700, 32, 500, 3, '#f59e0b', 100000, 0.80),
};

// Loads active tiers + their latest effective rate version from the DB and replaces
// EARNER_TIERS contents in place (object identity preserved — other modules hold a
// reference to this same object via destructuring at require-time in some cases, so
// we mutate keys rather than reassigning the export).
async function loadTiersFromDb(pool) {
  const { rows } = await pool.query(`
    SELECT t.id, t.tier_key, t.display_name, t.threshold_minutes, t.sort_order, t.message_rate_paise, t.color,
           t.daily_target_paise, t.quality_prior,
           v.audio_rate_paise, v.video_rate_paise, v.promo_cap_minutes, v.promo_cap_pct
    FROM earner_tiers t
    JOIN LATERAL (
      SELECT audio_rate_paise, video_rate_paise, promo_cap_minutes, promo_cap_pct
      FROM tier_rate_versions
      WHERE tier_id = t.id AND effective_from <= NOW()
      ORDER BY effective_from DESC LIMIT 1
    ) v ON true
    WHERE t.is_active = true
    ORDER BY t.sort_order ASC
  `);

  if (!rows.length) {
    console.error('[earnerTiers] ALERT: no active tiers with an effective rate version in the DB — keeping the existing in-memory snapshot');
    return; // keep existing snapshot if DB has nothing yet
  }

  for (const key of Object.keys(EARNER_TIERS)) delete EARNER_TIERS[key];
  for (const r of rows) {
    EARNER_TIERS[r.tier_key] = {
      displayName:      r.display_name,
      audioPaisePerMin: r.audio_rate_paise,
      videoPaisePerMin: r.video_rate_paise,
      earnerPaisePerMin: r.audio_rate_paise, // legacy field for preValueChatRoutes / messageRoutes
      messagePaisePerMsg: r.message_rate_paise ?? EARNER_TIERS[r.tier_key]?.messagePaisePerMsg ?? 5,
      bloopCutPct:      EARNER_TIERS[r.tier_key]?.bloopCutPct ?? 90,
      label:            r.display_name,
      color:            r.color || null,
      thresholdMinutes: r.threshold_minutes,
      promoCapMinutes:  r.promo_cap_minutes,
      promoCapPct:      r.promo_cap_pct != null ? Number(r.promo_cap_pct) : null,
      sortOrder:        r.sort_order,
      dailyTargetPaise: r.daily_target_paise,
      qualityPrior:     Number(r.quality_prior),
      id:               r.id,
    };
  }

  warnedMissing.clear();
  VALID_TIERS.length = 0;
  VALID_TIERS.push(...Object.keys(EARNER_TIERS));
}


const PAYER_RATES = {
  audio: { standard: 25,  surge: 30 }, // coins per chargeable minute
  video: { standard: 100, surge: 120 }, // coins per chargeable minute
  chat:  { standard: 5,   surge: 10 }, // coins per chargeable message
};

// Model A equal-base-pay — used when TIER_PAYOUT_ENABLED=false
// Tier code still runs and logs; these constants replace tier rates in captureCallPayer.
const EQUAL_BASE_PAY = {
  audioPaisePerMin: 75,  // ₹0.75/min
  videoPaisePerMin: 250, // ₹2.50/min
  messagePaisePerMsg: 10,
};

// Payer promotional time budget — funded by promotional_coins balance only.
// No lifetime cap: each call gets at most 1 min of promo if the payer has promo coins.

const VALID_TIERS = Object.keys(EARNER_TIERS);
const DEFAULT_TIER = 'starter';

const warnedMissing = new Set();
// Last-resort tier when EARNER_TIERS is empty, so callers never dereference undefined.
const EMPTY_FALLBACK_TIER = fallback('Starter', 50, 175, 5, 0, 0, '#cd7f32');
function lowestTier() {
  return Object.values(EARNER_TIERS).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))[0] || EMPTY_FALLBACK_TIER;
}
function lowestTierKey() {
  return Object.keys(EARNER_TIERS).sort((a, b) => (EARNER_TIERS[a].sortOrder ?? 0) - (EARNER_TIERS[b].sortOrder ?? 0))[0];
}
// Unknown/inactive keys (e.g. a user still on a tier an admin just switched off) fall back to the
// lowest active tier's rates instead of throwing.
function getTier(tierName) {
  if (EARNER_TIERS[tierName]) return EARNER_TIERS[tierName];
  if (tierName && !warnedMissing.has(tierName)) {
    warnedMissing.add(tierName);
    console.warn('[earnerTiers] tier ' + JSON.stringify(tierName) + ' is not active — using lowest active tier');
  }
  return lowestTier();
}

function setBloopCutPct(pct) {
  for (const t of Object.values(EARNER_TIERS)) t.bloopCutPct = pct;
}

module.exports = {
  EARNER_TIERS,
  PAYER_RATES,
  EQUAL_BASE_PAY,
  VALID_TIERS,
  DEFAULT_TIER,
  getTier,
  lowestTier,
  loadTiersFromDb,
  setBloopCutPct,
};
