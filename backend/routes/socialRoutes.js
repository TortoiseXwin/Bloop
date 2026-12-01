'use strict';

/**
 * socialRoutes.js – Bloop social-layer endpoints
 *
 * Routes:
 *   Timepass (earner free-connect settings)
 *     GET   /api/social/timepass/settings                    – earner reads own settings
 *     PATCH /api/social/timepass/settings                    – earner updates enabled / daily_limit_mins
 *     GET   /api/social/timepass/availability/:earnerId – payer checks earner's remaining today (earnerId = uuid)
 *
 *   Blocking lives in /api/safety/block (services/blockService.js).
 */

const express = require('express');
const router  = express.Router();

const { authenticate } = require('../middleware/authMiddleware');
const blockService = require('../services/blockService');

// Platform hard-max for earner free-connect daily allowance.
const PLATFORM_TIMEPASS_MAX_MINS = 60;

let pgPool, redisClient;
router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

// ── TIMEPASS ──────────────────────────────────────────────

// GET /api/social/timepass/settings – earner reads own timepass settings
router.get('/timepass/settings', authenticate, async (req, res) => {
  if (!req.user.is_earner) return res.status(403).json({ error: 'Earners only' });
  try {
    const { rows } = await pgPool.query(
      `SELECT enabled, daily_limit_mins
       FROM earner_free_connect_settings
       WHERE earner_uuid = $1`,
      [req.user.id]
    );
    if (!rows.length) return res.json({ enabled: false, daily_limit_mins: 30 });
    res.json(rows[0]);
  } catch (err) {
    console.error('[social/timepass/settings GET]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/social/timepass/settings – earner enables/disables and sets daily cap
router.patch('/timepass/settings', authenticate, async (req, res) => {
  if (!req.user.is_earner) return res.status(403).json({ error: 'Earners only' });
  const { enabled, daily_limit_mins } = req.body;
  if (enabled !== undefined && typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be a boolean' });
  }
  if (daily_limit_mins !== undefined
      && (!Number.isInteger(daily_limit_mins)
        || daily_limit_mins < 1
        || daily_limit_mins > PLATFORM_TIMEPASS_MAX_MINS)) {
    return res.status(400).json({ error: `daily_limit_mins must be an integer between 1 and ${PLATFORM_TIMEPASS_MAX_MINS}` });
  }
  if (enabled === undefined && daily_limit_mins === undefined) {
    return res.status(400).json({ error: 'Provide enabled or daily_limit_mins' });
  }

  try {
    const { rows } = await pgPool.query(
      `INSERT INTO earner_free_connect_settings (earner_uuid, enabled, daily_limit_mins)
       VALUES ($1, COALESCE($2, false), COALESCE($3, 30))
       ON CONFLICT (earner_uuid) DO UPDATE
         SET enabled = COALESCE($2, earner_free_connect_settings.enabled),
             daily_limit_mins = COALESCE($3, earner_free_connect_settings.daily_limit_mins),
             updated_at = NOW()
       RETURNING enabled, daily_limit_mins`,
      [req.user.id, enabled ?? null, daily_limit_mins ?? null]
    );
    res.json(rows[0]);
  } catch (err) {
    console.error('[social/timepass/settings PATCH]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/social/timepass/availability/:earnerId
router.get('/timepass/availability/:earnerId', authenticate, async (req, res) => {
  const { earnerId } = req.params;
  if (!blockService.isValidUserId(earnerId)) return res.json({ available: false, remaining_mins: 0 });
  try {
    // A blocked pair (either way) sees the earner as simply unavailable
    if (await blockService.isBlockedEitherWay(pgPool, redisClient, req.user.id, earnerId)) {
      return res.json({ available: false, remaining_mins: 0 });
    }
    const { rows } = await pgPool.query(
      `SELECT s.enabled, s.daily_limit_mins,
              COALESCE(u.minutes_used, 0) AS minutes_used
       FROM earner_free_connect_settings s
       LEFT JOIN free_connect_usage u
         ON u.earner_uuid = s.earner_uuid AND u.usage_date = CURRENT_DATE
       WHERE s.earner_uuid = $1`,
      [earnerId]
    );
    if (!rows.length || !rows[0].enabled) {
      return res.json({ available: false, remaining_mins: 0 });
    }
    const remaining = Math.max(0, rows[0].daily_limit_mins - rows[0].minutes_used);
    res.json({ available: remaining > 0, remaining_mins: remaining });
  } catch (err) {
    console.error('[social/timepass/availability]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
