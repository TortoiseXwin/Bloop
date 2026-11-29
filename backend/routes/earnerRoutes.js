'use strict';

const express = require('express');
const router = express.Router();
const tierService = require('../services/tierService');

let pgPool, redisClient;

router.setDependencies = (pool, redis) => {
  pgPool = pool;
  redisClient = redis;
};

const { authenticate } = require('../middleware/authMiddleware');
const tierCycleConfig = require('../config/tierCycleConfig');

// GET /api/earner/rate-card — active tiers and their current earner rates, as set in the admin Tier Engine.
router.get('/rate-card', authenticate, (req, res) => {
  const { EARNER_TIERS, EQUAL_BASE_PAY } = require('../config/earnerTiers');
  const { TIER_PAYOUT_ENABLED } = require('../config/featureFlags');

  const tiers = Object.entries(EARNER_TIERS)
    .map(([key, t]) => ({
      key,
      displayName: t.displayName,
      color: t.color || null,
      sortOrder: t.sortOrder ?? 0,
      thresholdMinutes: t.thresholdMinutes ?? 0,
      audioPaise: t.audioPaisePerMin,
      videoPaise: t.videoPaisePerMin,
      messagePaise: t.messagePaisePerMsg,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  res.json({
    tiered: TIER_PAYOUT_ENABLED,
    tiers,
    equal: {
      audioPaise: EQUAL_BASE_PAY.audioPaisePerMin,
      videoPaise: EQUAL_BASE_PAY.videoPaisePerMin
    },
  });
});

// GET /api/earner/app-config — admin-controlled switches the earner app needs (live flag values).
router.get('/app-config', authenticate, (req, res) => {
  const { NAUGHTY_MODE_ENABLED } = require('../config/featureFlags');

  res.json({ funRomanticEnabled: !NAUGHTY_MODE_ENABLED });
});

// GET /api/earner/dashboard
// Returns the authenticated earner's tier, rates, promotion progress, and demotion review info.
router.get('/dashboard', authenticate, async (req, res) => {
  try {
    const [data, cfg] = await Promise.all([
      tierService.getDashboardData(req.user.id, pgPool),
      tierCycleConfig.getConfig(pgPool),
    ]);

    if (!data) return res.status(404).json({ error: 'Earner not found' });

    const { TIER_VISIBLE_TO_EARNER } = require('../config/featureFlags');

    const { rows: bonusRows } = await pgPool.query(
      `SELECT COALESCE(SUM(boost_bonus_minutes) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'), 0) AS today,
              COALESCE(SUM(paid_minutes) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'), 0) AS paid_today
       FROM payer_earner_calls
       WHERE earner_uuid = $1 AND created_at >= NOW() - INTERVAL '31 days'`,
      [req.user.id]
    );

    res.json({
      ...data,
      tierVisible: TIER_VISIBLE_TO_EARNER,
      demandSlots: cfg.demandSlots,
      currentDemandMultiplier: tierCycleConfig.currentDemandMultiplier(cfg),
      bonusMinutesToday: Math.round(Number(bonusRows[0]?.today || 0)),
      paidMinutesToday: Math.round(Number(bonusRows[0]?.paid_today || 0)),
    });
  } catch (err) {
    console.error('[earner/dashboard]', err.message);
    res.status(500).json({ error: 'Failed to load dashboard' });
  }
});

// GET /api/earner/seasons — list all seasons the earner has a period in, plus the active one
router.get('/seasons', authenticate, async (req, res) => {
  try {
    const { rows } = await pgPool.query(
      `SELECT DISTINCT s.id, s.season_number, s.start_at, s.end_at, s.cycle_days,
              (s.start_at <= NOW() AND s.end_at > NOW()) AS is_active,
              (s.start_at > NOW()) AS is_future
       FROM tier_seasons s
       JOIN earner_performance_periods p ON p.season_id = s.id
       WHERE p.earner_uuid = $1
       ORDER BY s.season_number DESC`,
      [req.user.id]
    );

    res.json({ seasons: rows.map(r => ({
      id: r.id,
      number: r.season_number,
      label: `Season ${r.season_number}`,
      startAt: r.start_at,
      endAt: r.end_at,
      cycleDays: r.cycle_days,
      isActive: r.is_active,
      isFuture: r.is_future,
    })) });
  } catch (err) {
    console.error('[earner/seasons]', err.message);
    res.status(500).json({ error: 'Failed to load seasons' });
  }
});

// GET /api/earner/season-data?season_id=X — earnings + chart for a specific past season
router.get('/season-data', authenticate, async (req, res) => {
  const seasonId = parseInt(req.query.season_id, 10);
  if (!seasonId) return res.status(400).json({ error: 'season_id required' });

  try {
    const [seasonRow, periodRow, ledgerDaily, callsRow, conversionsRow] = await Promise.all([
      pgPool.query(
        'SELECT id, season_number, start_at, end_at, cycle_days FROM tier_seasons WHERE id = $1',
        [seasonId]
      ),
      pgPool.query(
        'SELECT tier_at_start, peak_tier, accepted_audio_minutes, accepted_video_minutes, boost_bonus_minutes, qualifying_calls, conversions_used FROM earner_performance_periods WHERE earner_uuid = $1 AND season_id = $2 LIMIT 1',
        [req.user.id, seasonId]
      ),
      pgPool.query(
        `SELECT to_char(DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
                COALESCE(SUM(change) FILTER (WHERE reason = 'call:audio' OR reason LIKE 'call:audio:%'), 0) AS audio,
                COALESCE(SUM(change) FILTER (WHERE reason = 'call:video' OR reason LIKE 'call:video:%'), 0) AS video,
                COALESCE(SUM(change) FILTER (WHERE reason IN ('mid_season_conversion', 'season_end_conversion')), 0) AS converted
         FROM earner_wallet_ledger
         WHERE user_uuid = $1 AND created_at >= $2 AND created_at < $3
         GROUP BY 1 ORDER BY 1`,
        [req.user.id, null, null] // dates filled below
      ).then(() => null), // replaced below
      pgPool.query(
        `SELECT COUNT(*)::int AS total_calls,
                COALESCE(SUM(duration_seconds),0)::int AS total_secs
         FROM call_sessions
         WHERE receiver_uuid = $1 AND status = 'ended' AND call_type <> 'chat'
           AND ended_at >= $2 AND ended_at < $3`,
        [req.user.id, null, null]
      ).then(() => null),
      null
    ]);

    if (!seasonRow.rows[0]) return res.status(404).json({ error: 'Season not found' });

    const s = seasonRow.rows[0];
    const p = periodRow.rows[0] || {};

    const [dailyRows, callRes, convRes] = await Promise.all([
      pgPool.query(
        `SELECT to_char(DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
                COALESCE(SUM(change) FILTER (WHERE reason = 'call:audio' OR reason LIKE 'call:audio:%'), 0) AS audio_paise,
                COALESCE(SUM(change) FILTER (WHERE reason = 'call:video' OR reason LIKE 'call:video:%'), 0) AS video_paise
         FROM earner_wallet_ledger
         WHERE user_uuid = $1 AND change > 0 AND created_at >= $2 AND created_at < $3
         GROUP BY 1 ORDER BY 1`,
        [req.user.id, s.start_at, s.end_at]
      ),
      pgPool.query(
        `SELECT COUNT(*)::int AS total_calls,
                COALESCE(SUM(duration_seconds),0)::int AS total_secs
         FROM call_sessions
         WHERE receiver_uuid = $1 AND status = 'ended' AND call_type <> 'chat'
           AND ended_at >= $2 AND ended_at < $3`,
        [req.user.id, s.start_at, s.end_at]
      ),
      pgPool.query(
        `SELECT COALESCE(SUM(change) FILTER (WHERE reason IN ('mid_season_conversion', 'season_end_conversion')), 0)::bigint AS total_converted_paise
         FROM earner_wallet_ledger
         WHERE user_uuid = $1 AND created_at >= $2 AND created_at < $3`,
        [req.user.id, s.start_at, s.end_at]
      ),
    ]);

    // Earners accrue minutes rather than per-call wallet credits, so value the season's accrued minutes at the tier rates.
    const accrued = await require('../services/earnerMinutesService').dailyAccruedMinutes(pgPool, req.user.id, s.start_at, s.end_at);
    const rates = tierService.effectivePayRates(p, tier_at_start);
    const dailyByDay = new Map(dailyRows.rows.map(r => [r.day, { day: r.day, audio_paise: Number(r.audio_paise), video_paise: Number(r.video_paise) }]));

    for (const a of accrued) {
      const row = dailyByDay.get(a.day) || { day: a.day, audio_paise: 0, video_paise: 0 };
      row.audio_paise += Math.round(a.audio * rates.audioPaisePerMin);
      row.video_paise += Math.round(a.video * rates.videoPaisePerMin);
      dailyByDay.set(a.day, row);
    }

    res.json({
      season: { id: s.id, number: s.season_number, startAt: s.start_at, endAt: s.end_at, cycleDays: s.cycle_days },
      period: {
        tierAtStart: p.tier_at_start,
        peakTier: p.peak_tier,
        audioMinutes: Number(p.accepted_audio_minutes || 0),
        videoMinutes: Number(p.accepted_video_minutes || 0),
        bonusMinutes: Number(p.boost_bonus_minutes || 0),
        qualifyingCalls: Number(p.qualifying_calls || 0),
        conversionsUsed: Number(p.conversions_used || 0),
      },
      daily: [...dailyByDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
      calls: { total: callRes.rows[0]?.total_calls || 0, totalSecs: callRes.rows[0]?.total_secs || 0 },
      totalConvertedPaise: Number(convRes.rows[0]?.total_converted_paise || 0),
    });
  } catch (err) {
    console.error('[earner/season-data]', err.message);
    res.status(500).json({ error: 'Failed to load season data' });
  }
});

module.exports = router;