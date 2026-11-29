'use strict';

const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/authMiddleware');
const { EARNER_TIERS, getTier } = require('../config/earnerTiers');
const { qualificationMinutes } = require('../services/tierService');

let pgPool, redisClient;
router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

/*
 * GET /api/announcements
 *
 * HOMEPAGE ANNOUNCEMENTS CONTENT CONTRACT
 * Returns personalised announcements for the authenticated user.
 *
 * What belongs here:
 *   announcement: official platform/community policy or safety notices.
 *   update: released product changes, or a verified personal matching boost.
 *   festival: timely greetings/events; set expires_at when the event ends.
 *   maintenance: service disruption, affected features and expected recovery.
 *   milestone: personal tier progress (only 0 < remaining minutes <= 30).
 *   nudge: optional availability reminder for earners with zero calls today.
 * Do not use this feed for chat messages, call history, generic ads, invented
 * activity, or guaranteed earnings/matches. Community rules have their own card.
 *
 * Admin eligibility: active, unexpired, and target_role matches all/earner/payer.
 * Up to 10 admin rows are considered, newest first within equal priorities.
 * Personal eligibility: earner only; milestone uses qualificationMinutes;
 * nudge uses the daily call counter; boost requires the Redis hot-streak key.
 * Payers receive eligible admin notices only.
 *
 * Shape of each item:
 *   { id, category, title, body, cta?, ctaPath?, priority }
 * title: concise factual headline; body: context, impact and any next steps.
 * cta + ctaPath: optional pair; only show an action with a working app route.
 * A null ctaPath is informational, not an actionable "Go online" button.
 * UI shows category, full title/body and an optional link, one item at a time;
 * manual arrows/dots/swipe keep long notices readable without auto-rotation.
 * Empty results and load failures must not be replaced with fabricated notices.
 *
 * Categories: announcement | update | festival | maintenance | milestone | nudge
 * Priority: higher number = shown first across admin AND personal notices.
 * Defaults: admin 50; personal nudge 70, boost 75, milestone 80.
 * Set admin priority above 80 when an urgent notice must outrank personal ones.
 * Final feed: descending priority, unique IDs, at most 8 items.
 */

router.get('/', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const gender = req.user.gender || '';
    const isEarner = req.user.is_earner || req.user.isEarner ||
      gender === 'female' || gender === 'woman' || false;
    const notices = [];

    /* — 1. Admin-pushed notices (stored in DB, shown to everyone) — */
    const { rows: adminRows } = await pgPool.query(
      `SELECT id, category, title, body, cta_label, cta_path, priority
       FROM announcements
       WHERE active = true
         AND (target_role = 'all'
              OR (target_role = 'earner' AND $1)
              OR (target_role = 'payer' AND NOT $1))
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY priority DESC, created_at DESC
       LIMIT 10`,
      [isEarner]
    );

    for (const r of adminRows) {
      notices.push({
        id: `admin-${r.id}`,
        category: r.category || 'announcement',
        title: r.title,
        body: r.body || null,
        cta: r.cta_label || null,
        ctaPath: r.cta_path || null,
        priority: r.priority || 50,
      });
    }

    /* — 2. Dynamic personalised notices (earner only) — */
    if (isEarner) {

      /* 2a. Tier-threshold proximity — "X mins away from Growth" */
      try {
        const { rows: earnerRows } = await pgPool.query(
          `SELECT u.earner_tier, epp.accepted_audio_minutes,
                  epp.accepted_video_minutes, epp.promo_minutes_granted
           FROM users u
           LEFT JOIN earner_performance_periods epp
             ON epp.earner_uuid = u.uuid AND epp.review_status = 'active'
           WHERE u.uuid = $1`,
          [userId]
        );
        const earner = earnerRows[0];
        if (earner) {
          const tierKey = earner.earner_tier || 'starter';
          const tierCfg = getTier(tierKey);
          const sortedTiers = Object.entries(EARNER_TIERS)
            .map(([k, t]) => ({ key: k, ...t }))
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          const currentSort = tierCfg.sortOrder ?? 0;
          const nextTier = sortedTiers.find(t => (t.sortOrder ?? 0) > currentSort);

          if (nextTier && nextTier.thresholdMinutes > 0) {
            const period = {
              accepted_audio_minutes: earner.accepted_audio_minutes || 0,
              accepted_video_minutes: earner.accepted_video_minutes || 0,
              promo_minutes_granted: earner.promo_minutes_granted || 0,
            };
            const q = qualificationMinutes(period, nextTier);
            const remaining = Math.max(0, nextTier.thresholdMinutes - q.total);

            if (remaining > 0 && remaining <= 30) {
              notices.push({
                id: 'tier-proximity',
                category: 'milestone',
                title: `Only ${Math.ceil(remaining)} min away from ${nextTier.displayName || nextTier.key}!`,
                body: `The next tier requires ${nextTier.thresholdMinutes} qualification minutes. Check My Tier for progress and the earning rates that apply to you.`,
                cta: 'View my tier',
                ctaPath: '/my-tier',
                priority: 80,
              });
            }
          }
        }
      } catch (_) { /* non-fatal */ }

      /* 2b. First call of the day nudge */
      try {
        const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const callsKey = `earner:calls_today:${userId}:${today}`;
        const callsToday = parseInt(await redisClient.get(callsKey) || '0', 10);
        if (callsToday === 0) {
          notices.push({
            id: 'first-call-today',
            category: 'nudge',
            title: 'Available for a conversation?',
            body: 'Go online from the Calls tab when it suits you. Matching depends on demand, preferences, and availability; calls and earnings are not guaranteed.',
            cta: 'Go online',
            ctaPath: null,
            priority: 70,
          });
        }
      } catch (_) { /* non-fatal */ }

      /* 2c. Hot streak active — earner is boosted in matchmaking */
      try {
        const streakKey = `earner:hot-streak:${userId}`;
        const hasStreak = await redisClient.exists(streakKey);
        if (hasStreak) {
          notices.push({
            id: 'hot-streak',
            category: 'update',
            title: 'Your matching boost is active',
            body: 'Recent high ratings have added a temporary matching boost. Other factors also affect matching, and you can go offline whenever you choose.',
            cta: null,
            ctaPath: null,
            priority: 75,
          });
        }
      } catch (_) { /* non-fatal */ }
    }

    /* Sort by priority desc, deduplicate ids */
    const seen = new Set();
    const sorted = notices
      .sort((a, b) => (b.priority || 0) - (a.priority || 0))
      .filter((n) => {
        if (seen.has(n.id)) return false;
        seen.add(n.id);
        return true;
      })
      .slice(0, 8);

    res.json({ announcements: sorted });
  } catch (err) {
    console.error('[announcements]', err.message);
    res.status(500).json({ error: 'Failed to load announcements' });
  }
});

module.exports = router;