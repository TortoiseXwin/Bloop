const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const mm = require('../services/matchmakingService');
const presence = require('../services/presence');

let pgPool, redisClient;
router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

const { authenticate } = require('../middleware/authMiddleware');

function requireAdmin(req, res, next) {
    const secret = process.env.ADMIN_SECRET;
    if (!secret) return res.status(503).json({ error: 'Admin access not configured (set ADMIN_SECRET)' });
    // Constant-time compare on equal-length digests so the secret can't be probed byte by byte.
    const digest = (v) => crypto.createHash('sha256').update(String(v ?? '')).digest();
    if (!crypto.timingSafeEqual(digest(req.headers['x-admin-secret']), digest(secret))) {
        return res.status(403).json({ error: 'Forbidden' });
    }
    next();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// :userId is interpolated into Redis keys and a uuid query - reject anything else.
function requireUuidParam(req, res, next) {
    if (!UUID_RE.test(String(req.params.userId))) return res.status(400).json({ error: 'Invalid userId' });
    next();
}


// GET /api/matchmaking/stats - admin dashboard stats
router.get('/stats', requireAdmin, async (req, res) => {
    const { surface, date } = req.query;
    const today = date || new Date().toISOString().slice(0, 10);

    try {
        const surfaces = surface ? [surface] : ['audio', 'video', 'chat'];

        // Bucket stats: depth (queued payers) + earner pool size
        // Per-bucket reads issued together (auto-pipelined) instead of 2 round-trips per bucket
        const buckets = {};
        const langLists = await Promise.all(
            surfaces.map(s => redisClient.sMembers(`matchmaking:languages:${s}`).catch(() => []))
        );
        const pairs = surfaces.flatMap((s, i) => langLists[i].map(lang => [s, lang]));
        const stats = await Promise.all(pairs.map(([s, lang]) => Promise.all([
            redisClient.get(`matchmaking:bucket:depth:${s}:${lang}`).catch(() => '0'),
            redisClient.zCard(`matchmaking:${s}:${lang}`).catch(() => 0),
        ])));
        pairs.forEach(([s, lang], i) => {
            const [depthStr, earnerCnt] = stats[i];
            buckets[`${s}:${lang}`] = { depth: parseInt(depthStr || '0'), earnerCount: earnerCnt };
        });

        // Suppression snapshot - SCAN (non-blocking) instead of KEYS
        const countKeys = async (pattern) => {
            let n = 0;
            try {
                for await (const _k of redisClient.scanIterator({ MATCH: pattern, COUNT: 200 })) n++;
            } catch { /* non-fatal */ }
            return n;
        };
        const [suppressedCount, pausedCount, onlineCount] = await Promise.all([
            countKeys('matchmaking:earner:suppressed:*'),
            countKeys('matchmaking:earner:paused:*'),
            presence.getOnlineCount(redisClient).catch(() => 0),
        ]);

        // Daily outcome counts (best-effort - match_events table may not exist)
        let outcomeCounts = {};
        try {
            const params = surface ? [today, surface] : [today];
            const where  = surface ? 'AND surface = $2' : '';
            const { rows } = await pgPool.query(
                `SELECT outcome, COUNT(*) AS cnt
                 FROM match_events
                 WHERE created_at::date = $1::date ${where}
                 GROUP BY outcome`,
                params
            );
            for (const row of rows) outcomeCounts[row.outcome] = parseInt(row.cnt);
        } catch { /* match_events table may not exist yet */ }

        // Time-to-match percentiles and demand by hour (matched/timeout/missed), from match_events
        let waitSeconds = null;
        let hourly = [];
        try {
            const params = surface ? [today, surface] : [today];
            const where  = surface ? 'AND surface = $2' : '';
            const [pct, hrs] = await Promise.all([
                pgPool.query(
                    `SELECT percentile_cont(0.5)  WITHIN GROUP (ORDER BY wait_seconds) AS p50,
                            percentile_cont(0.95) WITHIN GROUP (ORDER BY wait_seconds) AS p95,
                            COUNT(*) AS sample
                     FROM match_events
                     WHERE outcome = 'matched' AND created_at::date = $1::date ${where}`,
                    params
                ),
                pgPool.query(
                    `SELECT EXTRACT(HOUR FROM created_at)::int AS hour, outcome, COUNT(*) AS cnt
                     FROM match_events
                     WHERE created_at::date = $1::date ${where}
                     GROUP BY 1, 2 ORDER BY 1`,
                    params
                ),
            ]);
            const r = pct.rows[0];
            waitSeconds = { p50: r.p50 == null ? null : Math.round(r.p50), p95: r.p95 == null ? null : Math.round(r.p95), sample: parseInt(r.sample) };
            hourly = hrs.rows.map(h => ({ hour: h.hour, outcome: h.outcome, count: parseInt(h.cnt) }));
        } catch { /* non-fatal */ }

        res.json({
            waitSeconds,
            hourly,
            date: today,
            buckets,
            earners: {
                totalOnline: onlineCount,
                suppressed: suppressedCount,
                autoPaused: pausedCount,
            },
            outcomes: outcomeCounts,
        });
    } catch (err) {
        console.error('[matchmaking/stats]', err.message);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// POST /api/matchmaking/admin/earners/:userId/suppress - manually suppress an earner
router.post('/admin/earners/:userId/suppress', requireAdmin, requireUuidParam, async (req, res) => {
    const { userId } = req.params;
    const durationSeconds = Math.max(1, parseInt(req.body.durationSeconds) || 120);
    try {
        await redisClient.set(`matchmaking:earner:suppressed:${userId}`, '1', { EX: durationSeconds });
        res.json({ success: true, userId, durationSeconds });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE /api/matchmaking/admin/earners/:userId/suppress - clear suppression
router.delete('/admin/earners/:userId/suppress', requireAdmin, requireUuidParam, async (req, res) => {
    const { userId } = req.params;
    try {
        await redisClient.del(`matchmaking:earner:suppressed:${userId}`);
        res.json({ success: true, userId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST /api/matchmaking/admin/earners/:userId/pause - force-pause an earner
router.post('/admin/earners/:userId/pause', requireAdmin, requireUuidParam, async (req, res) => {
    const { userId } = req.params;
    try {
        await redisClient.set(`matchmaking:earner:paused:${userId}`, '1');
        const { rows } = await pgPool.query(
            `SELECT id, uuid, gender, language, audio_available, video_available, chat_available, language_flexible
             FROM users WHERE uuid = $1`, [userId]
        );
        if (rows[0] && mm.isEarner(rows[0].gender)) {
            // All surfaces: she may have toggled one off since enqueue, which would leave a stale entry behind.
            await mm.dequeueEarner(rows[0], ['audio', 'video', 'chat'])
                .catch(err => console.error(`[matchmaking/admin] dequeue of paused earner ${userId} failed:`, err.message));
        }
        res.json({ success: true, userId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE /api/matchmaking/admin/earners/:userId/pause - un-pause an earner
router.delete('/admin/earners/:userId/pause', requireAdmin, requireUuidParam, async (req, res) => {
    const { userId } = req.params;
    try {
        await Promise.all([
            redisClient.del(`matchmaking:earner:paused:${userId}`),
            redisClient.del(`matchmaking:earner:misses:${userId}`),
        ]);
        const { rows } = await pgPool.query(
            `SELECT id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                    audio_available, video_available, chat_available, language_flexible
             FROM users WHERE uuid = $1`, [userId]
        );
        if (rows[0] && mm.isEarner(rows[0].gender)) {
            await mm.onEarnerAvailable(rows[0]).catch(() => {});
        }
        res.json({ success: true, userId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
