'use strict';

const {
  EARNER_TIERS,
  EQUAL_BASE_PAY,
  DEFAULT_TIER,
  getTier,
  lowestTierKey,
} = require('../config/earnerTiers');
const featureFlags = require('../config/featureFlags');
const tierCycleConfig = require('../config/tierCycleConfig');
const { WEEKLY_BONUS_MILESTONES, SAFETY_PENALTY, TIER_RULES } = require('./runtimeConfig');

// Missed periods in a row before an earner is demoted (admin: Earner Tiers tier rules). Read live from TIER_RULES.

function sortedActiveTiers() {
  return Object.entries(EARNER_TIERS)
    .map(([key, cfg]) => ({ key, ...cfg }))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

function promoCapFor(tier) {
  let cap = 0;
  if (tier.promoCapMinutes != null) cap = Number(tier.promoCapMinutes);
  else if (tier.promoCapPct != null) cap = (Number(tier.promoCapPct) / 100) * (Number(tier.thresholdMinutes) || 0);
  return Number.isFinite(cap) && cap > 0 ? cap : 0;
}

function qualificationMinutes(period, tier) {
  const audio = Number(period.accepted_audio_minutes) || 0;
  const video = Number(period.accepted_video_minutes) || 0;
  const promoGranted = Number(period.promo_minutes_granted) || 0;
  const promoEligible = Math.min(promoGranted, promoCapFor(tier));
  return { audio, video, promoGranted, promoEligible, total: audio + video + promoEligible };
}

// Highest active tier (by sort_order) whose threshold the given qualification
// minutes actually meets. Tiers are evaluated against their OWN cap (each tier
// has its own promo cap), so this recomputes per-candidate.
function highestQualifyingTier(period) {
  const tiers = sortedActiveTiers();
  let best = tiers[0] || { key: DEFAULT_TIER, thresholdMinutes: 0 };
  for (const tier of tiers) {
    const { total } = qualificationMinutes(period, tier);
    if (total >= (tier.thresholdMinutes || 0)) best = tier;
  }
  return best;
}

// The ONE source of the per-minute rates an earner is actually paid: call capture, the withdrawal
// quote/snapshot, the dashboard estimate and admin views all read this, so what she sees is what she
// gets. TIER_PAYOUT_ENABLED=false pays every tier the equal base rate. An unknown/inactive tier key
// resolves to the lowest active tier.
function effectivePayRates(tierKey) {
  const key = EARNER_TIERS[tierKey] ? tierKey : (lowestTierKey() || DEFAULT_TIER);
  const t = getTier(key);
  const audio = featureFlags.TIER_PAYOUT_ENABLED ? t.audioPaisePerMin : EQUAL_BASE_PAY.audioPaisePerMin;
  const video = featureFlags.TIER_PAYOUT_ENABLED ? t.videoPaisePerMin : EQUAL_BASE_PAY.videoPaisePerMin;
  const ok = v => Number.isFinite(Number(v)) && Number(v) >= 0;
  if (!ok(audio) || !ok(video)) throw new Error(`effectivePayRates: invalid rates for tier ${key}`);
  return { tierKey: key, audioPaisePerMin: Number(audio), videoPaisePerMin: Number(video) };
}

/**
 * Write the earner's current tier and rates into call_sessions at call start.
 * These columns are immutable - never overwrite after call starts.
 */
async function captureCallTier(callId, earnerId, db) {
  const { rows } = await db.query(
    'SELECT earner_tier FROM users WHERE uuid = $1',
    [earnerId]
  );
  // Model A (TIER_PAYOUT_ENABLED=false) pays equal base rates; tier_at_start is still recorded.
  const { tierKey: tier, audioPaisePerMin, videoPaisePerMin } = effectivePayRates(rows[0]?.earner_tier);

  await db.query(
    `UPDATE call_sessions
     SET earner_tier_at_start = $2,
         earner_audio_rate_paise_per_min = $3,
         earner_video_rate_paise_per_min = $4
     WHERE id = $1
       AND earner_tier_at_start IS NULL`, // guard against double-capture
    [callId, tier, audioPaisePerMin, videoPaisePerMin]
  );

  return { tier, audioPaisePerMin, videoPaisePerMin };
}

/**
 * Find the active global season, or create the first one if none exists.
 * Always returns a row; never throws - callers depend on a valid season.
 */
async function getOrCreateCurrentSeason(db) {
  const { rows } = await db.query(
    `SELECT * FROM tier_seasons WHERE start_at <= NOW() AND end_at > NOW()
     ORDER BY season_number DESC LIMIT 1`
  );
  if (rows.length) return rows[0];

  const cfg = await tierCycleConfig.getConfig(db);
  const { rows: created } = await db.query(
    `INSERT INTO tier_seasons (season_number, start_at, end_at, cycle_days, per_tier_days)
     VALUES (
       COALESCE((SELECT MAX(season_number) FROM tier_seasons), 0) + 1,
       NOW(),
       NOW() + ($1 * INTERVAL '1 day'),
       $1,
       $2::jsonb
     )
     ON CONFLICT (season_number) DO UPDATE
       SET start_at = tier_seasons.start_at
     RETURNING *`,
    [cfg.defaultCycleDays, JSON.stringify(cfg.perTierCycleDays)]
  );
  return created[0];
}

/**
 * Get (or create on first call) the active performance period for an earner.
 * Period end is capped to the current season end; per-tier cycle overrides can
 * make it shorter (e.g. Starter on a 14-day cycle inside a 30-day season).
 * Must be called inside a transaction when modifying metrics.
 */
async function getOrCreateActivePeriod(earnerId, tierAtStart, db) {
  const { rows } = await db.query(
    `SELECT * FROM earner_performance_periods
     WHERE earner_uuid = $1 AND review_status = 'active'
     ORDER BY period_start DESC LIMIT 1`,
    [earnerId]
  );
  if (rows.length > 0) return rows[0];

  const [season, cfg] = await Promise.all([
    getOrCreateCurrentSeason(db),
    tierCycleConfig.getConfig(db),
  ]);

  const cycleDays = tierCycleConfig.cycleDaysForTier(tierAtStart || DEFAULT_TIER, cfg);
  const tierEnd = new Date(Date.now() + cycleDays * 24 * 60 * 60 * 1000);
  const seasonEnd = new Date(season.end_at);
  const periodEnd = tierEnd < seasonEnd ? tierEnd : seasonEnd;

  const { rows: created } = await db.query(
    `INSERT INTO earner_performance_periods
       (earner_uuid, period_start, period_end, tier_at_start, peak_tier, review_status, season_id)
     VALUES ($1, NOW(), $2, $3, $3, 'active', $4)
     ON CONFLICT (earner_uuid, period_start) DO UPDATE
       SET review_status = 'active'
     RETURNING *`,
    [earnerId, periodEnd, tierAtStart || DEFAULT_TIER, season.id]
  );
  return created[0];
}

/**
 * Update tier metrics after a settled call.
 * Runs outside the billing transaction - fire-and-forget safe.
 *
 * callType: 'audio' | 'video' | 'chat' (chat calls don't count toward qualification minutes).
 * promoMinsUsed: promotional minutes consumed on this call (counts toward promo_minutes_granted,
 * capped per-tier at read time in qualificationMinutes()).
 */
async function updateTierMetrics(callId, payerId, earnerId, chargeableSecondsRaw, isQualifying, tierAtStart, pool, callType = null, promoMinsUsed = 0) {
  // One transaction so the payer_earner_calls row (the idempotency key) and the period counters
  // commit together: a failure rolls both back and a retry cannot double-count or lose minutes.
  const ownsClient = typeof pool.connect === 'function' && typeof pool.release !== 'function';
  const db = ownsClient ? await pool.connect() : pool;
  const secsNum = Number(chargeableSecondsRaw);
  const chargeableSeconds = Number.isFinite(secsNum) ? Math.max(0, Math.floor(secsNum)) : 0;
  try {
    if (ownsClient) await db.query('BEGIN');

    // Lock order must match checkAndPromote / runSingleDemotionReview (earner user row first, then the
    // period row). The payer_earner_calls FK insert takes KEY SHARE on the users row, so taking the period
    // lock first would deadlock against a concurrent promotion that holds the users row and wants the period.
    await db.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [earnerId]);
    let period = await getOrCreateActivePeriod(earnerId, tierAtStart, db);

    // Serialize concurrent metric updates for this earner and make sure we credit a period that is
    // still active (a promotion may have closed the one we just read).
    for (let attempt = 0; attempt < 2; attempt++) {
      const { rows: locked } = await db.query(
        'SELECT review_status FROM earner_performance_periods WHERE id = $1 FOR UPDATE',
        [period.id]
      );
      if (locked[0]?.review_status === 'active') break;
      period = await getOrCreateActivePeriod(earnerId, tierAtStart, db);
    }

    // Record this payer-earner interaction
    const inserted = await db.query(
      `INSERT INTO payer_earner_calls
         (payer_uuid, earner_uuid, call_id, period_id, chargeable_seconds, is_qualifying)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (call_id) DO NOTHING`,
      [payerId, earnerId, callId, period.id, chargeableSeconds, isQualifying]
    );

    if (inserted.rowCount === 0) {
      // Already recorded for this call (second settle path/retry): nothing more to count.
      if (ownsClient) await db.query('COMMIT');
      return;
    }

    if (inserted.rowCount > 0 && chargeableSeconds > 0) {
      await db.query(
        `UPDATE users SET trial_calls_remaining = NULLIF(GREATEST(trial_calls_remaining - 1, 0), 0)
         WHERE uuid = $1 AND trial_calls_remaining IS NOT NULL`,
        [earnerId]
      );
    }

    const promoMinutesThisCall = Math.max(0, Number(promoMinsUsed) || 0);
    // Promo-funded seconds go to promo_minutes_granted (capped at read time), never to paid minutes.
    const baseMinutesThisCall = Math.max(0, chargeableSeconds / 60 - promoMinutesThisCall);
    // Boost window: audio/video minutes credit at the schedule multiplier (chat has no minutes). The extra is tracked as bonus minutes.
    const boostMult = (callType === 'audio' || callType === 'video')
      ? Math.max(1, Number(tierCycleConfig.currentDemandMultiplier(await tierCycleConfig.getConfig(db))) || 1)
      : 1;
    const chargeableMinutesThisCall = baseMinutesThisCall * boostMult;
    const bonusMinutesThisCall = chargeableMinutesThisCall - baseMinutesThisCall;
    if (bonusMinutesThisCall > 0 || baseMinutesThisCall > 0) {
      await db.query(
        'UPDATE payer_earner_calls SET boost_bonus_minutes = $2, paid_minutes = $3 WHERE call_id = $1',
        [callId, bonusMinutesThisCall, baseMinutesThisCall]
      );
    }

    // Update chargeable time counter always (even non-qualifying minutes still count for demotion floor).
    // Earner-initiated calls (owner decision 1) arrive with 0 chargeable seconds and promo minutes only.
    if (chargeableSeconds > 0 || isQualifying || promoMinutesThisCall > 0) {
      const audioDelta = callType === 'audio' ? chargeableMinutesThisCall : 0;
      const videoDelta = callType === 'video' ? chargeableMinutesThisCall : 0;
      await db.query(
        `UPDATE earner_performance_periods
         SET chargeable_seconds = chargeable_seconds + $2,
             qualifying_calls = qualifying_calls + $3,
             accepted_audio_minutes = accepted_audio_minutes + $4,
             accepted_video_minutes = accepted_video_minutes + $5,
             promo_minutes_granted = promo_minutes_granted + $6,
             boost_bonus_minutes = boost_bonus_minutes + $7
         WHERE id = $1`,
        [period.id, chargeableSeconds, isQualifying ? 1 : 0, audioDelta, videoDelta, promoMinutesThisCall, bonusMinutesThisCall]
      );
    }

    // Returning payer: increment unique count only on exactly the 2nd qualifying call
    if (isQualifying) {
      const { rows: pec } = await db.query(
        `SELECT COUNT(*)::int AS n
         FROM payer_earner_calls
         WHERE earner_uuid = $1 AND payer_uuid = $2 AND period_id = $3 AND is_qualifying = TRUE`,
        [earnerId, payerId, period.id]
      );
      if (Number(pec[0].n) === 2) {
        await db.query(
          `UPDATE earner_performance_periods
           SET unique_returning_payers = unique_returning_payers + 1
           WHERE id = $1`,
          [period.id]
        );
      }
    }

    if (ownsClient) await db.query('COMMIT');
  } catch (err) {
    if (ownsClient) {
      await db.query('ROLLBACK').catch(rbErr => console.error('[tierService.updateTierMetrics] rollback failed:', rbErr.message));
    }
    console.error('[tierService.updateTierMetrics]', err.message);
    throw err;
  } finally {
    if (ownsClient) db.release();
  }
}

/**
 * Check whether an earner qualifies for promotion (by qualification_minutes vs.
 * each active tier's threshold) and promote if a higher tier is now reached.
 * Promotion is always allowed immediately, including during a downgrade cooldown
 * (resets the missed-period counter since the earner is clearly active again).
 */
async function checkAndPromote(earnerId, db) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows: earnerRows } = await client.query(
      'SELECT earner_tier FROM users WHERE uuid = $1 FOR UPDATE',
      [earnerId]
    );
    const earner = earnerRows[0];
    if (!earner) { await client.query('ROLLBACK'); return null; }

    const { rows: periodRows } = await client.query(
      `SELECT * FROM earner_performance_periods
       WHERE earner_uuid = $1 AND review_status = 'active'
       ORDER BY period_start DESC LIMIT 1`,
      [earnerId]
    );
    if (!periodRows.length) { await client.query('ROLLBACK'); return null; }

    const period = periodRows[0];
    const currentTierCfg = getTier(earner.earner_tier);
    const best = highestQualifyingTier(period);

    const currentSort = currentTierCfg.sortOrder ?? 0;
    if ((best.sortOrder ?? 0) <= currentSort) { await client.query('ROLLBACK'); return null; }

    const previousTier = earner.earner_tier;
    const newTier = best.key;
    const q = qualificationMinutes(period, best);

    const cfg = await tierCycleConfig.getConfig(client);
    // end_of_cycle mode: mark pending on the period, apply at season rollover.
    if (cfg.promotionMode === 'end_of_cycle') {
      await client.query(
        `UPDATE earner_performance_periods
         SET pending_promotion_tier = $2,
             peak_tier = CASE WHEN peak_tier IS NULL THEN $2
               WHEN (SELECT sort_order FROM earner_tiers WHERE tier_key = $2) >
                    (SELECT sort_order FROM earner_tiers WHERE tier_key = peak_tier) THEN $2
               ELSE peak_tier END
         WHERE id = $1`,
        [period.id, newTier]
      );
      await client.query('COMMIT');
      console.log(`[tier] earner ${earnerId}: pending promotion ${previousTier} -> ${newTier} (end_of_cycle mode)`);
      return { previousTier, newTier, pending: true };
    }

    const cycleDays = tierCycleConfig.cycleDaysForTier(newTier, cfg);
    const season = await getOrCreateCurrentSeason(client);
    const tierEnd = new Date(Date.now() + cycleDays * 24 * 60 * 60 * 1000);
    const seasonEnd = new Date(season.end_at);
    const nextReview = tierEnd < seasonEnd ? tierEnd : seasonEnd;

    const promoUpd = await client.query(
      `UPDATE users
       SET earner_tier = $2,
           tier_effective_at = NOW(),
           next_tier_review_at = $3,
           cooldown_started_at = NULL
       WHERE uuid = $1`,
      [earnerId, newTier, nextReview]
    );
    if (promoUpd.rowCount !== 1) throw new Error(`promotion update affected ${promoUpd.rowCount} rows for earner ${earnerId}`);

    await client.query(
      'UPDATE earner_performance_periods SET missed_period_count = 0 WHERE id = $1',
      [period.id]
    );

    await client.query(
      `INSERT INTO earner_tier_history
         (earner_uuid, previous_tier, new_tier, change_type,
          chargeable_minutes_at_decision, qualifying_calls_at_decision,
          returning_payers_at_decision, reason, source)
       VALUES ($1, $2, $3, 'promotion', $4, $5, $6, $7, 'system')`,
      [
        earnerId, previousTier, newTier,
        Math.floor(q.total),
        period.qualifying_calls,
        period.unique_returning_payers,
        `Promoted ${previousTier} -> ${newTier}: ${q.total.toFixed(1)} qualification minutes (audio ${q.audio.toFixed(1)} + video ${q.video.toFixed(1)} + promo ${q.promoEligible.toFixed(1)}) >= ${best.thresholdMinutes} required`,
      ]
    );

    // Owner decision 7: promotion is the moment the earner sees - tell her (same transaction as the change)
    await client.query(
      `INSERT INTO notifications (user_uuid, type, message, created_at) VALUES ($1, 'tier_promoted', $2, NOW())`,
      [earnerId, `You've reached ${best.displayName || newTier}! Your per-minute rate just went up.`]
    );

    // Close the current period early; open a fresh one for the new tier
    await client.query(
      `UPDATE earner_performance_periods
       SET review_status = 'promoted_early'
       WHERE earner_uuid = $1 AND review_status = 'active'`,
      [earnerId]
    );
    const newCycleDays = tierCycleConfig.cycleDaysForTier(newTier, cfg);
    const newTierEnd = new Date(Date.now() + newCycleDays * 24 * 60 * 60 * 1000);
    const newPeriodEnd = newTierEnd < seasonEnd ? newTierEnd : seasonEnd;
    await client.query(
      `INSERT INTO earner_performance_periods
         (earner_uuid, period_start, period_end, tier_at_start, peak_tier, review_status, season_id)
       VALUES ($1, NOW(), $2, $3, $3, 'active', $4)`,
      [earnerId, newPeriodEnd, newTier, season.id]
    );

    await client.query('COMMIT');
    console.log(`[tier] promoted earner ${earnerId}: ${previousTier} -> ${newTier} (${q.total.toFixed(1)} qualification minutes)`);
    return { previousTier, newTier };
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => console.error('[tier] promotion rollback failed:', rbErr.message));
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Downgrade cooldown review - run daily via cleanup cron for earners whose
 * review is due. Uses qualification_minutes vs. the earner's CURRENT tier
 * threshold. Requalifying resets missed_period_count; missing it
 * DOWNGRADE_COOLDOWN_PERIODS times in a row demotes to the highest tier
 * actually qualified for right now.
 */
// Cluster-wide lock id (withdrawalService uses 727001/727002). Session-level advisory lock held on a
// dedicated connection for the whole run, so a second instance's cron skips instead of double-processing.
const DEMOTION_REVIEW_LOCK_ID = 727101;
const DEMOTION_REVIEW_BATCH = 5000;

async function runDemotionReview(db) {
  const lockClient = await db.connect();
  let locked = false;
  let releaseErr;
  try {
    const { rows: lockRows } = await lockClient.query('SELECT pg_try_advisory_lock($1) AS ok', [DEMOTION_REVIEW_LOCK_ID]);
    locked = lockRows[0]?.ok === true;
    if (!locked) {
      console.log('[tier] demotion review already running on another instance - skipping');
      return { checked: 0, demoted: 0, errors: 0, skipped: true };
    }

    // Only earners carry a tier; every user row has next_tier_review_at (NOT NULL default), so
    // without the is_earner filter every payer would be scanned each month.
    const { rows: due } = await db.query(
      `SELECT uuid AS id, earner_tier FROM users
       WHERE is_earner = true
         AND next_tier_review_at IS NOT NULL
         AND next_tier_review_at <= NOW()
       ORDER BY next_tier_review_at ASC
       LIMIT $1`,
      [DEMOTION_REVIEW_BATCH]
    );

    let demoted = 0;
    let errors = 0;

    for (const earner of due) {
      const result = await runSingleDemotionReview(earner.id, earner.earner_tier, db);
      if (result === 'demoted') demoted++;
      if (result === 'error') errors++;
    }

    console.log(`[tier] demotion review: ${due.length} earners checked, ${demoted} demoted, ${errors} errors`);
    return { checked: due.length, demoted, errors };
  } finally {
    if (locked) {
      try {
        await lockClient.query('SELECT pg_advisory_unlock($1)', [DEMOTION_REVIEW_LOCK_ID]);
      } catch (err) {
        // Destroy the connection so the session lock cannot outlive this run.
        console.error('[tier] demotion review lock release failed:', err.message);
        releaseErr = err;
      }
    }
    lockClient.release(releaseErr);
  }
}

async function runSingleDemotionReview(earnerId, tierKey, db) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows: earnerRows } = await client.query(
      'SELECT earner_tier, tier_effective_at, created_at, cooldown_started_at FROM users WHERE uuid = $1 FOR UPDATE',
      [earnerId]
    );
    const earner = earnerRows[0];
    if (!earner) { await client.query('ROLLBACK'); return 'skip'; }

    // Re-check under the row lock: another worker (or a promotion) may already have handled this
    // earner and pushed the review date forward - never process the same review twice.
    const { rows: dueRows } = await client.query(
      'SELECT (next_tier_review_at > NOW()) AS not_due FROM users WHERE uuid = $1',
      [earnerId]
    );
    if (dueRows[0]?.not_due === true) { await client.query('ROLLBACK'); return 'skip'; }

    // Use the tier as it is NOW (locked row), not the value the caller read before the lock.
    const tierCfg = getTier(earner.earner_tier || tierKey);
    const [cfg, season] = await Promise.all([
      tierCycleConfig.getConfig(client),
      getOrCreateCurrentSeason(client),
    ]);
    const cycleDays = tierCycleConfig.cycleDaysForTier(earner.earner_tier || tierKey, cfg);
    const tierEnd = new Date(Date.now() + cycleDays * 24 * 60 * 60 * 1000);
    const seasonEnd = new Date(season.end_at);
    const nextReview = tierEnd < seasonEnd ? tierEnd : seasonEnd;
    const gracePeriods = TIER_RULES.DOWNGRADE_COOLDOWN_PERIODS;

    const { rows: periodRows } = await client.query(
      `SELECT * FROM earner_performance_periods
       WHERE earner_uuid = $1 AND review_status = 'active'
       ORDER BY period_start DESC LIMIT 1
       FOR UPDATE`,
      [earnerId]
    );
    const period = periodRows[0];
    if (!period) {
      await client.query('UPDATE users SET next_tier_review_at = $2 WHERE uuid = $1', [earnerId, nextReview]);
      await client.query('COMMIT');
      return 'skip';
    }

    // Every review closes the period it measured and opens the next one, so qualification is always
    // judged on one period's minutes (never a cumulative total). missedCount carries into the new period.
    const rollPeriod = async (newTier, missedCount) => {
      await client.query(
        `UPDATE earner_performance_periods SET review_status = 'reviewed' WHERE id = $1`,
        [period.id]
      );
      await client.query(
        `INSERT INTO earner_performance_periods
           (earner_uuid, period_start, period_end, tier_at_start, review_status, missed_period_count, season_id)
         VALUES ($1, NOW(), $2, $3, 'active', $4, $5)`,
        [earnerId, nextReview, newTier, missedCount, season.id]
      );
    };

    // Owner decision 7: demotion is frozen. Roll the period for record-keeping only - no missed-period
    // counting, no warnings, no tier change.
    if (!featureFlags.DEMOTION_ENABLED || (tierCfg.thresholdMinutes || 0) === 0) {
      await rollPeriod(earner.earner_tier || tierKey, 0);
      await client.query(
        'UPDATE users SET next_tier_review_at = $2, cooldown_started_at = NULL WHERE uuid = $1',
        [earnerId, nextReview]
      );
      await client.query('COMMIT');
      return 'rolled';
    }

    const q = qualificationMinutes(period, tierCfg);
    const qualifies = q.total >= (tierCfg.thresholdMinutes || 0);

    if (qualifies) {
      await rollPeriod(earner.earner_tier, 0);
      await client.query(
        'UPDATE users SET next_tier_review_at = $2, cooldown_started_at = NULL WHERE uuid = $1',
        [earnerId, nextReview]
      );
      await client.query('COMMIT');
      return 'retained';
    }

    const missedCount = (period.missed_period_count || 0) + 1;

    if (missedCount < gracePeriods) {
      // Still within the cooldown grace window - keep tier/rates unchanged.
      await client.query(
        'UPDATE earner_performance_periods SET missed_period_count = $2 WHERE id = $1',
        [period.id, missedCount]
      );
      await rollPeriod(earner.earner_tier, missedCount);
      await client.query(
        'UPDATE users SET next_tier_review_at = $2, cooldown_started_at = COALESCE(cooldown_started_at, NOW()) WHERE uuid = $1',
        [earnerId, nextReview]
      );
      await client.query(
        `INSERT INTO notifications (user_uuid, type, message, created_at) VALUES ($1, 'tier_demotion_warning', $2, NOW())`,
        [earnerId, `You're below the ${tierCfg.thresholdMinutes} minutes needed to stay ${tierCfg.displayName} (${q.total.toFixed(0)} so far this period). Missed periods: ${missedCount}/${gracePeriods} before a tier change.`]
      );
      await client.query('COMMIT');
      return 'warned';
    }

    // Cooldown exhausted - demote to the highest tier actually qualified for now.
    let target = highestQualifyingTier(period);
    const currentSort = tierCfg.sortOrder ?? 0;
    // Per-tier promo caps can make a higher tier look reachable even though the current one was
    // missed; a demotion must always move strictly down, to the next lower active tier.
    if ((target.sortOrder ?? 0) >= currentSort) {
      const lower = sortedActiveTiers().filter(t => (t.sortOrder ?? 0) < currentSort);
      target = lower[lower.length - 1];
    }
    if (!target) {
      // No lower active tier exists (config changed under us) - nothing to demote to.
      await client.query('UPDATE users SET next_tier_review_at = $2 WHERE uuid = $1', [earnerId, nextReview]);
      await client.query('COMMIT');
      return 'skip';
    }

    const previousTier = earner.earner_tier;
    const newTier = target.key;

    const demoteUpd = await client.query(
      `UPDATE users
       SET earner_tier = $2,
           tier_effective_at = NOW(),
           next_tier_review_at = $3,
           cooldown_started_at = NULL
       WHERE uuid = $1`,
      [earnerId, newTier, nextReview]
    );
    if (demoteUpd.rowCount !== 1) throw new Error(`demotion update affected ${demoteUpd.rowCount} rows`);

    await client.query(
      `INSERT INTO earner_tier_history
         (earner_uuid, previous_tier, new_tier, change_type,
          chargeable_minutes_at_decision, qualifying_calls_at_decision,
          returning_payers_at_decision, reason, source)
       VALUES ($1, $2, $3, 'demotion', $4, 0, 0, $5, 'system_cron')`,
      [
        earnerId, previousTier, newTier,
        Math.floor(q.total),
        `Downgrade cooldown exhausted (${missedCount} consecutive missed periods): ${q.total.toFixed(1)} min < ${tierCfg.thresholdMinutes} required for ${previousTier}`,
      ]
    );

    // Close the old period (otherwise it stays 'active' next to the new one) and start fresh.
    await client.query(
      `UPDATE earner_performance_periods SET missed_period_count = 0, review_status = 'reviewed' WHERE id = $1`,
      [period.id]
    );
    await client.query(
      `INSERT INTO earner_performance_periods
         (earner_uuid, period_start, period_end, tier_at_start, review_status, season_id)
       VALUES ($1, NOW(), $2, $3, 'active', $4)`,
      [earnerId, nextReview, newTier, season.id]
    );

    await client.query(
      `INSERT INTO notifications (user_uuid, type, message, created_at) VALUES ($1, 'tier_demoted', $2, NOW())`,
      [earnerId, `Your tier changed to ${target.displayName} after ${missedCount} missed periods. You can earn your way back up.`]
    );

    await client.query('COMMIT');
    console.log(`[tier] demoted earner ${earnerId}: ${previousTier} -> ${newTier} (${q.total.toFixed(1)} qualification minutes, ${missedCount} missed periods)`);
    return 'demoted';
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => console.error(`[tier] demotion rollback failed for earner ${earnerId}:`, rbErr.message));
    console.error(`[tier] demotion review error for earner ${earnerId}:`, err.message);
    return 'error';
  } finally {
    client.release();
  }
}

/**
 * Earner dashboard data for GET /api/earner/dashboard.
 */
async function getDashboardData(earnerId, db) {
  const { rows: earnerRows } = await db.query(
    `SELECT earner_tier, tier_effective_at, next_tier_review_at, cooldown_started_at,
            unpaid_audio_minutes, unpaid_video_minutes, earner_wallet_paise
     FROM users WHERE uuid = $1`,
    [earnerId]
  );
  const earner = earnerRows[0];
  if (!earner) return null;

  const [{ rows: withdrawnRows }, season, cfg] = await Promise.all([
    db.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::BIGINT AS total_paise, COUNT(*)::int AS count
       FROM withdrawal_requests WHERE user_uuid = $1 AND status = 'paid'`,
      [earnerId]
    ),
    getOrCreateCurrentSeason(db),
    tierCycleConfig.getConfig(db),
  ]);

  const tierKey = earner.earner_tier || DEFAULT_TIER;
  const tierConfig = getTier(tierKey);

  const { rows: periodRows } = await db.query(
    `SELECT * FROM earner_performance_periods
     WHERE earner_uuid = $1 AND review_status = 'active'
     ORDER BY period_start DESC LIMIT 1`,
    [earnerId]
  );
  const period = periodRows[0] || {
    accepted_audio_minutes: 0, accepted_video_minutes: 0, promo_minutes_granted: 0,
    qualifying_calls: 0, unique_returning_payers: 0, missed_period_count: 0,
  };

  const q = qualificationMinutes(period, tierConfig);
  const tiers = sortedActiveTiers();
  const currentSort = tierConfig.sortOrder ?? 0;
  const nextTier = tiers.find(t => (t.sortOrder ?? 0) > currentSort) || null;

  const nextReviewAt = earner.next_tier_review_at;
  const daysRemaining = nextReviewAt
    ? Math.max(0, Math.ceil((new Date(nextReviewAt) - Date.now()) / (86400 * 1000)))
    : null;

  const seasonEnd = season ? new Date(season.end_at) : null;
  const seasonStart = season ? new Date(season.start_at) : null;
  const seasonDaysRemaining = seasonEnd
    ? Math.max(0, Math.ceil((seasonEnd - Date.now()) / (86400 * 1000)))
    : null;
  const seasonProgressPct = (season && seasonStart && seasonEnd)
    ? Math.min(100, Math.round(((Date.now() - seasonStart.getTime()) / (seasonEnd.getTime() - seasonStart.getTime())) * 100))
    : 0;

  // One row per season (a mid-season promotion closes a period and opens another in the same season).
  // Chat and referral earnings are summed over the season window, outside the per-period minutes.
  const { rows: historyRows } = await db.query(
    `SELECT h.*,
            COALESCE((SELECT SUM(change) FROM earner_wallet_ledger l
                      WHERE l.user_uuid = $1 AND l.change > 0
                        AND l.reason IN ('premium_message', 'premium_message_earned')
                        AND l.created_at >= h.start_at AND l.created_at < h.end_at), 0)::BIGINT AS chat_paise,
            COALESCE((SELECT SUM(GREATEST(c.commission_inr - c.reversed_inr, 0)) FROM commission_ledger c
                      WHERE c.referrer_uuid = $1 AND c.released = TRUE
                        AND c.credited_at >= h.start_at AND c.credited_at < h.end_at), 0)::FLOAT AS referral_inr
     FROM (
       SELECT s.season_number, s.start_at, s.end_at,
              (array_agg(p.tier_at_start ORDER BY p.period_end DESC))[1] AS tier_held,
              (array_agg(p.review_status ORDER BY p.period_end DESC))[1] AS outcome,
              SUM(p.accepted_audio_minutes + p.accepted_video_minutes + p.promo_minutes_granted)::FLOAT AS total_minutes,
              SUM(p.accepted_audio_minutes)::FLOAT AS audio_minutes,
              SUM(p.accepted_video_minutes)::FLOAT AS video_minutes,
              MAX(p.period_end) AS period_end
       FROM earner_performance_periods p
       JOIN tier_seasons s ON p.season_id = s.id
       WHERE p.earner_uuid = $1 AND p.review_status NOT IN ('active')
       GROUP BY s.id, s.season_number, s.start_at, s.end_at
       ORDER BY MAX(p.period_end) DESC LIMIT 10
     ) h
     ORDER BY h.period_end DESC`,
    [earnerId]
  );

  // Chat and referral earnings so far in the current season.
  let seasonChatPaise = 0;
  let seasonReferralInr = 0;
  if (season) {
    const [{ rows: chatRows }, { rows: refRows }] = await Promise.all([
      db.query(
        `SELECT COALESCE(SUM(change), 0)::BIGINT AS paise FROM earner_wallet_ledger
         WHERE user_uuid = $1 AND change > 0 AND reason IN ('premium_message', 'premium_message_earned')
           AND created_at >= $2 AND created_at < $3`,
        [earnerId, season.start_at, season.end_at]
      ),
      db.query(
        `SELECT COALESCE(SUM(GREATEST(commission_inr - reversed_inr, 0)), 0)::FLOAT AS inr FROM commission_ledger
         WHERE referrer_uuid = $1 AND released = TRUE AND credited_at >= $2 AND credited_at < $3`,
        [earnerId, season.start_at, season.end_at]
      ),
    ]);
    seasonChatPaise = Number(chatRows[0]?.paise) || 0;
    seasonReferralInr = Number(refRows[0]?.inr) || 0;
  }

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const tierThreshold = num(tierConfig.thresholdMinutes);
  // Same rates the withdrawal quote locks (walletRoutes.payoutQuote) - shown value == paid value.
  const pay = effectivePayRates(tierKey);
  const payAudio = pay.audioPaisePerMin;
  const payVideo = pay.videoPaisePerMin;
  const nextQ = nextTier ? qualificationMinutes(period, nextTier) : null;
  const nextThreshold = nextTier ? num(nextTier.thresholdMinutes) : 0;

  return {
    tier: tierKey,
    displayTier: tierConfig.displayName,
    tierColor: tierConfig.color || null,
    rates: {
      audio: { paise: payAudio, display: `₹${(payAudio / 100).toFixed(2)}/min` },
      video: { paise: payVideo, display: `₹${(payVideo / 100).toFixed(2)}/min` },
      message: { paise: tierConfig.messagePaisePerMsg || 0, display: `₹${((tierConfig.messagePaisePerMsg || 0) / 100).toFixed(2)}/msg` },
    },
    // Unpaid minutes still waiting to convert to cash - valued LIVE at the CURRENT tier rate.
    unpaid: {
      audioMinutes: Number(earner.unpaid_audio_minutes) || 0,
      videoMinutes: Number(earner.unpaid_video_minutes) || 0,
      estimatedValuePaise:
        Math.round((Number(earner.unpaid_audio_minutes) || 0) * payAudio) +
        Math.round((Number(earner.unpaid_video_minutes) || 0) * payVideo),
      currentTierKey: tierKey,
    },
    // Mid-season conversion preview
    pendingConversion: (() => {
      const audioMin = Number(earner.unpaid_audio_minutes) || 0;
      const videoMin = Number(earner.unpaid_video_minutes) || 0;
      const penaltyPct = cfg.earlyWithdrawalPenaltyPct;
      const grossPaise = Math.round(audioMin * payAudio) + Math.round(videoMin * payVideo);
      const netPaise = Math.floor(grossPaise * (1 - penaltyPct / 100));
      const conversionsUsed = Number(period.conversions_used) || 0;
      const conversionsRemaining = Math.max(0, cfg.maxMidSeasonConversions - conversionsUsed);
      const canConvert = conversionsRemaining > 0 && netPaise >= cfg.minMidSeasonConversionInr * 100;
      return {
        audioMinutes: audioMin,
        videoMinutes: videoMin,
        grossPaise,
        netPaise,
        penaltyPct,
        estimatedInr: +(netPaise / 100).toFixed(2),
        conversionsUsed,
        conversionsRemaining,
        maxConversions: cfg.maxMidSeasonConversions,
        minConversionInr: cfg.minMidSeasonConversionInr,
        canConvert,
      };
    })(),
    walletPaise: Math.max(0, Number(earner.earner_wallet_paise) || 0),
    withdrawn: {
      totalPaise: Number(withdrawnRows[0]?.total_paise) || 0,
      count: Number(withdrawnRows[0]?.count) || 0,
    },
    qualification: {
      audioMinutes: q.audio,
      videoMinutes: q.video,
      promoMinutesGranted: q.promoGranted,
      promoMinutesEligible: q.promoEligible,
      promoMinutesExcluded: Math.max(0, q.promoGranted - q.promoEligible),
      boostBonusMinutes: Number(period.boost_bonus_minutes) || 0,
      totalMinutes: q.total,
      thresholdMinutes: tierThreshold,
    },
    progress: nextTier ? {
      nextTier: nextTier.key,
      nextTierDisplay: nextTier.displayName,
      minutesRemaining: Math.max(0, nextThreshold - nextQ.total),
      thresholds: { thresholdMinutes: nextThreshold },
    } : null,
    season: season ? {
      number: season.season_number,
      label: `Season ${season.season_number}`,
      startAt: season.start_at,
      endAt: season.end_at,
      cycleDays: season.cycle_days,
      daysRemaining: seasonDaysRemaining,
      progressPct: seasonProgressPct,
    } : null,
    promotionMode: cfg.promotionMode,
    seasonEarnings: { chatPaise: seasonChatPaise, referralInr: seasonReferralInr },
    history: historyRows.map(r => ({
      season: r.season_number,
      tierHeld: r.tier_held,
      totalMinutes: Math.round(Number(r.total_minutes) * 10) / 10,
      audioMinutes: Math.round(Number(r.audio_minutes) * 10) / 10,
      videoMinutes: Math.round(Number(r.video_minutes) * 10) / 10,
      chatPaise: Number(r.chat_paise) || 0,
      referralInr: Number(r.referral_inr) || 0,
      outcome: r.outcome,
      periodEnd: r.period_end,
    })),
    nextReviewAt,
    demotionEnabled: !!featureFlags.DEMOTION_ENABLED,
    retention: {
      requiredMinutes: 0,
      daysRemaining,
      missedPeriodCount: 0,
      cooldownPeriods: TIER_RULES.DOWNGRADE_COOLDOWN_PERIODS,
      cooldownActive: false,
      cooldownStartedAt: null,
    },
  };
}

// ---------- Mid-season minutes -> wallet conversion ----------
// Earner explicitly converts unpaid minutes to earner_wallet_paise mid-season.
// Season-end auto-conversion (in rolloverOneSeason) uses the same math without penalty.
// A flat penalty % is deducted; minimum ₹50; max 3 conversions per season.
async function convertMinutesToWallet(earnerId, db) {
  const client = typeof db.connect === 'function' ? await db.connect() : db;
  const ownsClient = typeof db.connect === 'function';
  try {
    if (ownsClient) await client.query('BEGIN');

    const cfg = await tierCycleConfig.getConfig(client);

    const { rows: earnerRows } = await client.query(
      `SELECT earner_tier, unpaid_audio_minutes, unpaid_video_minutes, earner_wallet_paise
       FROM users WHERE uuid = $1 FOR UPDATE`,
      [earnerId]
    );
    const earner = earnerRows[0];
    if (!earner) throw Object.assign(new Error('Earner not found'), { code: 'NOT_FOUND', status: 404 });

    const audioMin = Number(earner.unpaid_audio_minutes) || 0;
    const videoMin = Number(earner.unpaid_video_minutes) || 0;
    if (audioMin <= 0 && videoMin <= 0) {
      throw Object.assign(new Error('No unpaid minutes to convert.'), { code: 'NO_MINUTES', status: 400 });
    }

    const { rows: periodRows } = await client.query(
      `SELECT id, conversions_used FROM earner_performance_periods
       WHERE earner_uuid = $1 AND review_status = 'active'
       ORDER BY period_start DESC LIMIT 1 FOR UPDATE`,
      [earnerId]
    );
    const period = periodRows[0];
    if (!period) throw Object.assign(new Error('No active season period found.'), { code: 'NO_PERIOD', status: 400 });

    const conversionsUsed = Number(period.conversions_used) || 0;
    if (conversionsUsed >= cfg.maxMidSeasonConversions) {
      throw Object.assign(
        new Error(`Maximum ${cfg.maxMidSeasonConversions} conversions per season reached.`),
        { code: 'CONVERSIONS_EXHAUSTED', status: 400 }
      );
    }

    const { audioPaisePerMin, videoPaisePerMin } = effectivePayRates(earner.earner_tier);
    const grossPaise = Math.round(audioMin * audioPaisePerMin) + Math.round(videoMin * videoPaisePerMin);
    const penaltyFactor = 1 - cfg.earlyWithdrawalPenaltyPct / 100;
    const netPaise = Math.floor(grossPaise * penaltyFactor);

    if (netPaise < cfg.minMidSeasonConversionInr * 100) {
      throw Object.assign(
        new Error(`Minimum conversion is ₹${cfg.minMidSeasonConversionInr}. You have ₹${(netPaise / 100).toFixed(2)} after the ${cfg.earlyWithdrawalPenaltyPct}% early season fee.`),
        { code: 'BELOW_MINIMUM', status: 400 }
      );
    }

    // Credit wallet, zero minutes, increment conversions_used - all in one transaction
    const { rows: walletRows } = await client.query(
      `UPDATE users
       SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $2,
           unpaid_audio_minutes = 0,
           unpaid_video_minutes = 0
       WHERE uuid = $1
       RETURNING earner_wallet_paise`,
      [earnerId, netPaise]
    );
    const balanceAfter = walletRows[0].earner_wallet_paise;

    await client.query(
      `INSERT INTO earner_wallet_ledger (user_uuid, change, reason, balance_after, reference_id)
       VALUES ($1, $2, 'mid_season_conversion', $3, $4)`,
      [earnerId, netPaise, balanceAfter, `mid_season_conversion:${period.id}:${conversionsUsed + 1}`]
    );

    await client.query(
      `INSERT INTO earner_minutes_ledger (user_uuid, call_type, change_minutes, reason, balance_after, reference_id)
       VALUES ($1, 'audio', $2, 'mid_season_conversion', 0, $4),
              ($1, 'video', $3, 'mid_season_conversion', 0, $4)`,
      [earnerId, -audioMin, -videoMin, `mid_season_conversion:${period.id}:${conversionsUsed + 1}`]
    ).catch(() => {}); // minutes ledger is best-effort audit trail

    await client.query(
      'UPDATE earner_performance_periods SET conversions_used = conversions_used + 1 WHERE id = $1',
      [period.id]
    );

    if (ownsClient) await client.query('COMMIT');
    return {
      netPaise,
      grossPaise,
      penaltyPct: cfg.earlyWithdrawalPenaltyPct,
      audioMinutes: audioMin,
      videoMinutes: videoMin,
      conversionsRemaining: cfg.maxMidSeasonConversions - (conversionsUsed + 1),
    };
  } catch (err) {
    if (ownsClient) await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    if (ownsClient) client.release();
  }
}

// ---------- Season rollover ----------
// Called daily to close any ended seasons, auto-convert earner minutes, recalculate
// tiers from season performance, and open the next season.

const SEASON_ROLLOVER_LOCK_ID = 727201;

async function runSeasonRollover(pool) {
  const lockClient = await pool.connect();
  let locked = false;
  let releaseErr;
  try {
    const { rows: lk } = await lockClient.query('SELECT pg_try_advisory_lock($1) AS ok', [SEASON_ROLLOVER_LOCK_ID]);
    locked = lk[0]?.ok === true;
    if (!locked) {
      console.log('[season] rollover already running on another instance - skipping');
      return { skipped: true };
    }

    const { rows: ended } = await pool.query(
      'SELECT * FROM tier_seasons WHERE end_at <= NOW() AND rolled_over_at IS NULL ORDER BY season_number ASC'
    );
    if (!ended.length) return { rolledOver: 0 };

    let rolledOver = 0;
    for (const season of ended) {
      await rolloverOneSeason(season, pool);
      rolledOver++;
    }
    console.log(`[season] rolled over ${rolledOver} season(s)`);
    return { rolledOver };
  } finally {
    if (locked) {
      try {
        await lockClient.query('SELECT pg_advisory_unlock($1)', [SEASON_ROLLOVER_LOCK_ID]);
      } catch (err) {
        console.error('[season] rollover lock release failed:', err.message);
        releaseErr = err;
      }
    }
    lockClient.release(releaseErr);
  }
}

async function rolloverOneSeason(season, pool) {
  const cfg = await tierCycleConfig.getConfig(pool);

  // Fetch all earners with an active period this season for per-earner processing.
  const { rows: activePeriods } = await pool.query(
    `SELECT p.id AS period_id, p.earner_uuid, p.tier_at_start,
            p.accepted_audio_minutes, p.accepted_video_minutes, p.promo_minutes_granted,
            p.qualifying_calls, p.unique_returning_payers,
            p.pending_promotion_tier,
            u.earner_tier, u.unpaid_audio_minutes, u.unpaid_video_minutes
     FROM earner_performance_periods p
     JOIN users u ON u.uuid = p.earner_uuid
     WHERE p.season_id = $1 AND p.review_status = 'active'`,
    [season.id]
  );

  for (const row of activePeriods) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [row.earner_uuid]);

      // Step 1: Auto-convert remaining unpaid minutes -> wallet at full rate (no penalty, no minimum).
      const audioMin = Number(row.unpaid_audio_minutes) || 0;
      const videoMin = Number(row.unpaid_video_minutes) || 0;
      if (audioMin > 0 || videoMin > 0) {
        const { audioPaisePerMin, videoPaisePerMin } = effectivePayRates(row.earner_tier);
        const creditPaise = Math.round(audioMin * audioPaisePerMin) + Math.round(videoMin * videoPaisePerMin);
        if (creditPaise > 0) {
          const { rows: walletRows } = await client.query(
            `UPDATE users
             SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $2,
                 unpaid_audio_minutes = 0,
                 unpaid_video_minutes = 0
             WHERE uuid = $1
             RETURNING earner_wallet_paise`,
            [row.earner_uuid, creditPaise]
          );
          await client.query(
            `INSERT INTO earner_wallet_ledger (user_uuid, change, reason, balance_after, reference_id)
             VALUES ($1, $2, 'season_end_conversion', $3, $4)`,
            [row.earner_uuid, creditPaise, walletRows[0].earner_wallet_paise, `season_end:${season.id}`]
          );
        }
      }

      // Step 2: Recalculate tier from season qualification minutes * demand multiplier.
      // Apply multiplier to thresholds: a multiplier < 1 makes qualifying easier on low-demand seasons.
      const periodForCalc = {
        accepted_audio_minutes: row.accepted_audio_minutes,
        accepted_video_minutes: row.accepted_video_minutes,
        promo_minutes_granted: row.promo_minutes_granted,
      };
      const allTiers = sortedActiveTiers();
      const mult = cfg.seasonDemandMultiplier;
      let newTier = allTiers[0] || { key: DEFAULT_TIER };
      for (const tier of allTiers) {
        const { total } = qualificationMinutes(periodForCalc, tier);
        const adjustedThreshold = (tier.thresholdMinutes || 0) * mult;
        if (total >= adjustedThreshold) newTier = tier;
      }

      // Apply pending end_of_cycle promotion if it's higher than recalculated tier.
      if (row.pending_promotion_tier) {
        const pendingCfg = getTier(row.pending_promotion_tier);
        if ((pendingCfg.sortOrder ?? 0) > (newTier.sortOrder ?? 0)) newTier = pendingCfg;
      }

      const previousTier = row.earner_tier;

      // Step 3: Update earner tier if changed.
      if (newTier.key !== previousTier) {
        const changeType = (newTier.sortOrder ?? 0) > (getTier(previousTier).sortOrder ?? 0) ? 'promotion' : 'demotion';
        await client.query(
          'UPDATE users SET earner_tier = $2, tier_effective_at = NOW(), cooldown_started_at = NULL WHERE uuid = $1',
          [row.earner_uuid, newTier.key]
        );
        await client.query(
          `INSERT INTO earner_tier_history
             (earner_uuid, previous_tier, new_tier, change_type,
              chargeable_minutes_at_decision, qualifying_calls_at_decision,
              returning_payers_at_decision, reason, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'system_season_end')`,
          [
            row.earner_uuid, previousTier, newTier.key, changeType,
            Math.floor((Number(row.accepted_audio_minutes) || 0) + (Number(row.accepted_video_minutes) || 0)),
            row.qualifying_calls,
            row.unique_returning_payers || 0,
            `Season ${season.season_number} end: tier recalculated from performance (demand multiplier ${mult})`,
          ]
        );
        const tierLabel = newTier.displayName || newTier.key;
        const msg = changeType === 'promotion'
          ? `Season ${season.season_number} ended - great work! You've moved up to ${tierLabel}.`
          : `Season ${season.season_number} ended. Your tier is now ${tierLabel} based on this season's activity.`;
        await client.query(
          `INSERT INTO notifications (user_uuid, type, message, created_at) VALUES ($1, $2, $3, NOW())`,
          [row.earner_uuid, `tier_${changeType}`, msg]
        );
      }

      // Step 4: Close the period.
      await client.query(
        `UPDATE earner_performance_periods SET review_status = 'season_end' WHERE id = $1`,
        [row.period_id]
      );

      // Step 5: Open a new period for the next season (created below) at the new tier.
      // We defer this until after the new season row is inserted (see below), so we just
      // set next_tier_review_at so the earner gets a period on their next active moment.
      await client.query(
        'UPDATE users SET next_tier_review_at = $2 WHERE uuid = $1',
        [row.earner_uuid, new Date(season.end_at)]
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`[season] rollover failed for earner ${row.earner_uuid}:`, err.message);
    } finally {
      client.release();
    }
  }

  // Create the next season.
  const nextStart = new Date(season.end_at);
  const nextEnd = new Date(nextStart.getTime() + cfg.defaultCycleDays * 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO tier_seasons (season_number, start_at, end_at, cycle_days, per_tier_days)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (season_number) DO NOTHING`,
    [season.season_number + 1, nextStart, nextEnd, cfg.defaultCycleDays, JSON.stringify(cfg.perTierCycleDays)]
  );

  // Mark season rolled over - subsequent runs skip it.
  await pool.query('UPDATE tier_seasons SET rolled_over_at = NOW() WHERE id = $1', [season.id]);
  console.log(`[season] Season ${season.season_number} closed -> Season ${season.season_number + 1} opens ${nextStart.toISOString()} (${activePeriods.length} earners processed)`);
}

// ---------- Weekly bonus computation (Model A) ----------
// Progressive milestones based on quality-adjusted activity. Additive, never all-or-nothing.
// Call from processWeeklyBatch in cleanupService to append bonus to weekly payout.
async function computeWeeklyBonus(earnerId, weekStart, weekEnd, db) {
  // DB errors propagate: the caller must NOT treat a failed computation as "bonus 0" (or as paid).
  // Idempotency is the caller's job - this function is a pure read; record the paid (earner, week)
  // under a unique key in the same transaction as the credit.
  // Counts come from independent subqueries; a LEFT JOIN on safety_reports multiplied each
  // qualifying call by the number of reports and inflated the call count.
  let rows;
  try {
    ({ rows } = await db.query(
      `SELECT
        (SELECT COUNT(*) FROM payer_earner_calls pac
         WHERE pac.earner_uuid = $1 AND pac.is_qualifying = true
           AND pac.created_at >= $2 AND pac.created_at <= $3)::int AS qualifying_calls,
        (SELECT COUNT(*) FROM safety_reports sr
         WHERE sr.reported_user_uuid = $1 AND sr.status <> 'dismissed'
           AND sr.created_at >= $2 AND sr.created_at <= $3)::int AS safety_issues`,
      [earnerId, weekStart, weekEnd]
    ));
  } catch (err) {
    console.error(`[tierService.computeWeeklyBonus] query failed for earner ${earnerId}:`, err.message);
    throw err;
  }

  const qualCalls = parseInt(rows[0]?.qualifying_calls || '0', 10) || 0;
  const safetyIssues = parseInt(rows[0]?.safety_issues || '0', 10) || 0;

  // Safety issues reduce effective qualifying calls
  const effectiveCalls = Math.max(0, qualCalls - safetyIssues * SAFETY_PENALTY.MULTIPLIER);

  for (const milestone of WEEKLY_BONUS_MILESTONES) {
    if (effectiveCalls >= milestone.minQualifyingCalls) {
      return milestone.bonusPaise;
    }
  }
  return 0;
}

// ISO week label (e.g. 2026-W46) and its [Monday 00:00 UTC, next Monday) bounds for the week before now
function previousIsoWeek(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  const thisMonday = new Date(d); thisMonday.setUTCDate(d.getUTCDate() - (dow - 1));
  const start = new Date(thisMonday); start.setUTCDate(thisMonday.getUTCDate() - 7);
  const end = thisMonday;

  const thursday = new Date(start); thursday.setUTCDate(start.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7);
  return { isoWeek: `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`, start, end };
}

// Pays the weekly bonus for the previous ISO week, at most once per (earner, week): the unique row in
// earner_weekly_bonuses and the wallet credit commit in one transaction. A failed earner is logged and
// retried on the next run (its row was never written). Gated by WEEKLY_BONUS_ENABLED.
async function runWeeklyBonuses(pool, now = new Date()) {
  if (!featureFlags.WEEKLY_BONUS_ENABLED) return { skipped: true };
  const { isoWeek, start, end } = previousIsoWeek(now);
  const minCalls = Math.min(...WEEKLY_BONUS_MILESTONES.map(m => m.minQualifyingCalls));

  const { rows: candidates } = await pool.query(
    `SELECT pac.earner_uuid
     FROM payer_earner_calls pac
     WHERE pac.is_qualifying = true AND pac.created_at >= $1 AND pac.created_at < $2
       AND NOT EXISTS (SELECT 1 FROM earner_weekly_bonuses b WHERE b.earner_uuid = pac.earner_uuid AND b.iso_week = $3)
     GROUP BY pac.earner_uuid
     HAVING COUNT(*) >= $4`,
    [start, end, isoWeek, minCalls]
  );

  let paid = 0, errors = 0;
  for (const { earner_uuid: earnerId } of candidates) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Inclusive upper bound in computeWeeklyBonus: pass the last millisecond of the week.
      const bonusPaise = await computeWeeklyBonus(earnerId, start, new Date(end.getTime() - 1), client);
      if (!Number.isSafeInteger(bonusPaise) || bonusPaise <= 0) { await client.query('ROLLBACK'); continue; }

      const ins = await client.query(
        `INSERT INTO earner_weekly_bonuses (earner_uuid, iso_week, bonus_paise) VALUES ($1, $2, $3)
         ON CONFLICT (earner_uuid, iso_week) DO NOTHING RETURNING earner_uuid`,
        [earnerId, isoWeek, bonusPaise]
      );
      if (!ins.rowCount) { await client.query('ROLLBACK'); continue; } // already paid by another run

      const { rows } = await client.query(
        `UPDATE users SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $1
         WHERE uuid = $2 AND is_earner = true RETURNING earner_wallet_paise`,
        [bonusPaise, earnerId]
      );
      if (!rows.length) throw new Error('earner not found or no longer an earner');

      await client.query(
        `INSERT INTO earner_wallet_ledger (user_uuid, change, reason, balance_after, reference_id)
         VALUES ($1, $2, 'weekly_bonus', $3, $4)`,
        [earnerId, bonusPaise, rows[0].earner_wallet_paise, `weekly_bonus:${isoWeek}`]
      );
      await client.query(
        `INSERT INTO notifications (user_uuid, type, message, created_at) VALUES ($1, 'weekly_bonus', $2, NOW())`,
        [earnerId, `Weekly bonus: ₹${(bonusPaise / 100).toFixed(0)} added to your wallet for ${isoWeek}.`]
      );
      await client.query('COMMIT');
      paid++;
    } catch (err) {
      await client.query('ROLLBACK').catch(rbErr => console.error('[tier] weekly bonus rollback failed:', rbErr.message));
      console.error(`[tier] weekly bonus failed for earner ${earnerId} (${isoWeek}) - will retry next run:`, err.message);
      errors++;
    } finally {
      client.release();
    }
  }
  console.log(`[tier] weekly bonus ${isoWeek}: ${candidates.length} candidates, ${paid} paid, ${errors} errors`);
  return { isoWeek, candidates: candidates.length, paid, errors };
}

module.exports = {
  effectivePayRates,
  runWeeklyBonuses,
  previousIsoWeek,
  captureCallTier,
  updateTierMetrics,
  checkAndPromote,
  convertMinutesToWallet,
  runSeasonRollover,
  getDashboardData,
  getOrCreateActivePeriod,
  getOrCreateCurrentSeason,
  computeWeeklyBonus,
  qualificationMinutes,
  highestQualifyingTier,
  promoCapFor,
  get DOWNGRADE_COOLDOWN_PERIODS() { return TIER_RULES.DOWNGRADE_COOLDOWN_PERIODS; },
  WEEKLY_BONUS_MILESTONES,
};
