'use strict';

// Feature flags. Exported as a mutable object so runtimeConfig can apply Redis
// overrides in-place after boot — all consumers that hold a reference to this
// module object (rather than a destructured copy) will see live updates.
// Flip defaults via environment variables; override at runtime via the admin panel.

const FLAGS = module.exports = {
  // Tier-based earner pay. false = flat equal-base-pay rate for all earners.
  TIER_PAYOUT_ENABLED:     process.env.TIER_PAYOUT_ENABLED !== 'false',
  // 0 = tier has no ranking influence; 1 = full weight (max 10 pts).
  TIER_RANK_WEIGHT:        parseFloat(process.env.TIER_RANK_WEIGHT ?? '0'),
  // Show tier badge and progress to the earner in-app.
  TIER_VISIBLE_TO_EARNER:  process.env.TIER_VISIBLE_TO_EARNER === 'true',
  // PSS behavioral thresholds.
  PSS_SEVERE_THRESHOLD:    parseFloat(process.env.PSS_SEVERE_THRESHOLD ?? '0.30'),
  PSS_MODERATE_THRESHOLD:  parseFloat(process.env.PSS_MODERATE_THRESHOLD ?? '0.55'),
  // EQS minimum quality floor — earners below this are excluded from candidates.
  EQS_FLOOR:               parseFloat(process.env.EQS_FLOOR ?? '0.20'),
  // Bucket depth above this triggers surge pricing.
  SURGE_DEPTH_THRESHOLD:   parseInt(process.env.SURGE_DEPTH_THRESHOLD ?? '5', 10),
  // Fairness: if lower-tier offer share lags supply share by more than this, promote one.
  FAIRNESS_DEFICIT_THRESHOLD: parseFloat(process.env.FAIRNESS_DEFICIT_THRESHOLD ?? '0.10'),
  // Global queue: earners stay in the pool while navigating away from standby. Needs restart.
  MM_GLOBAL_QUEUE:         process.env.MM_GLOBAL_QUEUE === 'true',
  // Matchmaking v2 scorer (P_accept / Q-baseline / Gumbel exploration).
  MM_V2:                   process.env.MM_V2 === 'true',
  // MM v2 sub-features.
  MM_V2_SEQUENTIAL:        process.env.MM_V2_SEQUENTIAL === 'true',
  MM_V2_TICK:              process.env.MM_V2_TICK === 'true',
  MM_V2_ADMISSION:         process.env.MM_V2_ADMISSION === 'true',
  MM_V2_POOL:              process.env.MM_V2_POOL === 'true',
  // Owner decision 7: tier demotion frozen until payer demand is stable. Promotion always runs;
  // the monthly review still rolls periods (record-keeping) but never warns or demotes.
  DEMOTION_ENABLED:        process.env.DEMOTION_ENABLED === 'true',
  // Only paid (non-promo) seconds make a call "qualifying" (qualifying calls, returning payers).
  QUALIFY_ON_PAID_ONLY:    process.env.QUALIFY_ON_PAID_ONLY !== 'false',
  // Owner decision 4: Paddle (international checkout) is off for launch — routes refuse, UI hides it.
  PADDLE_ENABLED:          process.env.PADDLE_ENABLED === 'true',
  // Weekly performance bonus payouts (tierService.computeWeeklyBonus). Off until the owner turns it on.
  WEEKLY_BONUS_ENABLED:    process.env.WEEKLY_BONUS_ENABLED === 'true',
  // Minimum bought-coin balance (in minutes) a payer must hold before connecting.
  // 2 for early growth, 3 for steady state. Flip via env without a deploy.
  MIN_SESSION_MINUTES:     parseFloat(process.env.MIN_SESSION_MINUTES ?? '3'),
  // Show the "Fun & Romantic" toggle to users. OFF hides it and treats everyone's naughty_mode as off.
  NAUGHTY_MODE_ENABLED:    process.env.NAUGHTY_MODE_ENABLED !== 'false',
};
