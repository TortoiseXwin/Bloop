'use strict';

// EQS - Earner Quality Score
// Rolling 30-day composite [0, 1] with time-decay.
// Written to users.eqs_score and cached in Redis earner:eqs:{userId} (EX 3600).
//
// Tier priors (cold-start, < MIN_SESSIONS sessions):
//   starter=0.50, growth=0.60, premium=0.70, elite=0.80
//
// Weights are read from admin:config:scoring_weights in Redis (runtime-tunable).
// Fallback to hard-coded defaults when config key is absent.

// Tier priors (cold-start, < MIN_SESSIONS sessions) come from the tier engine: admin > Earner Tiers > quality prior.
// An unknown/inactive tier falls back to the lowest active tier's prior (getTier does that).
const { EARNER_TIERS, getTier } = require('../config/earnerTiers');
const DEFAULT_PRIOR = 0.5;
const tierPrior = tier => getTier(tier)?.qualityPrior ?? DEFAULT_PRIOR;
const MIN_SESSIONS = 5;

// Default component weights (must sum to 1.0)
const DEFAULT_WEIGHTS = {
    rating:         0.35,   // avg_call_rating normalized to [0,1]
    duration:       0.25,   // avg session length relative to surface median
    returnPayers:   0.20,   // distinct repeat_payers (normalized)
    behavioral:     0.15,   // EMA behavioral score already in Redis
    safetyPenalty:  0.05,   // corroborated safety-report weight (inverted)
};

// 30-day exponential decay constant
const DECAY_HALF_LIFE_DAYS = 15;

let pgPool, redisClient;

function setDependencies(pool, redis) {
    pgPool = pool;
    redisClient = redis;
}

// Complexity is 5.2 Its time to do something..
async function getScoringWeights() {
    try {
        const raw = await redisClient.get('admin:config:scoring_weights');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed.eqs) return { ...DEFAULT_WEIGHTS, ...parsed.eqs };
        }
    } catch { /* use defaults */ }
    return DEFAULT_WEIGHTS;
}

// Time-decay multiplier: sessions older than DECAY_HALF_LIFE_DAYS contribute less.
function decayWeight(sessionAgeMs) {
    const ageDays = sessionAgeMs / (1000 * 60 * 60 * 24);
    return Math.pow(0.5, ageDays / DECAY_HALF_LIFE_DAYS);
}

// Normalize a value to [0, 1] given a min/max range.
function normalize(value, min, max) {
    if (max <= min) return 0;
    return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

// Surface duration medians (seconds) - used for duration normalization.
// Calibrate these offline against actual session data.
const SURFACE_DURATION_MEDIANS = { audio: 120, video: 90, chat: 180 };

// Complexity is 15.6 You must be kidding
async function computeEqs(earnerId) {
    if (!pgPool || !redisClient) return null;

    // Fetch earner profile
    const { rows: profileRows } = await pgPool.query(
        `SELECT earner_tier, total_calls, avg_call_rating, avg_call_duration_secs,
                distinct_repeat_payers
         FROM users WHERE uuid = $1`,
        [earnerId]
    ).catch(() => ({ rows: [] }));
    if (!profileRows.length) return null;

    const profile = profileRows[0];
    const totalCalls = parseInt(profile.total_calls || '0', 10);

    // Cold-start: use tier prior until MIN_SESSIONS sessions
    if (totalCalls < MIN_SESSIONS) {
        const prior = tierPrior(profile.earner_tier);
        return prior;
    }

    // Weights + behavioral EMA are independent Redis reads - fetch in one round trip.
    const [weights, behavioralRaw] = await Promise.all([
        getScoringWeights(),
        redisClient.get(`earner:behavioral_score:${earnerId}`).catch(() => null),
    ]);

    // Component 1: rating (avg_call_rating is 1-5 scale)
    const ratingNorm = normalize(parseFloat(profile.avg_call_rating || '3'), 1, 5);

    // Component 2: session duration relative to surface median
    // Use avg across surfaces since we don't have per-surface avg here
    const avgDuration = parseFloat(profile.avg_call_duration_secs || '0');
    const surfaceMedian = SURFACE_DURATION_MEDIANS.audio; // conservative default
    const durationNorm = normalize(avgDuration, 0, surfaceMedian * 3);

    // Component 3: distinct repeat payers (returning payers, normalized 0-1 via soft cap 20)
    const returnPayers = parseInt(profile.distinct_repeat_payers || '0', 10);
    const returnNorm = normalize(returnPayers, 0, 20);

    // Component 4: behavioral EMA from Redis (0-1 already)
    let behavioralScore = 0.5; // neutral default
    if (behavioralRaw) behavioralScore = Math.max(0, Math.min(1, parseFloat(behavioralRaw)));

    // Component 5: corroborated safety-report penalty (invert: more reports = lower score)
    const reportRes = await pgPool.query(
        `SELECT COUNT(*) AS cnt
         FROM safety_reports sr
         WHERE sr.reported_user_uuid = $1
           AND sr.created_at > NOW() - INTERVAL '30 days'
           AND sr.status != 'dismissed'
           AND EXISTS (
               SELECT 1 FROM payer_call_signals pcs
               WHERE pcs.earner_uuid = $1
                 AND pcs.created_at > NOW() - INTERVAL '30 days'
                 AND pcs.signal_type IN ('reported','blocked')
           )`,
        [earnerId]
    ).catch(err => {
        console.error('[eqs] safety-report query failed - score not computed:', err.message);
        return null;
    });

    // Without the report count the score would be cached for an hour with no safety penalty applied.
    if (!reportRes) return null;
    const corroboratedReports = parseInt(reportRes.rows[0]?.cnt || '0', 10);
    // Each corroborated report reduces safety component by 0.2, floored at 0
    const safetyComponent = Math.max(0, 1 - corroboratedReports * 0.20);

    const eqs = Math.max(0, Math.min(1,
        ratingNorm          * weights.rating +
        durationNorm        * weights.duration +
        returnNorm          * weights.returnPayers +
        behavioralScore     * weights.behavioral +
        safetyComponent     * weights.safetyPenalty
    ));

    return Math.round(eqs * 1000) / 1000; // 3 decimal places
}

// Complexity is 4.2 Everything is cool!
async function updateEqs(earnerId) {
    const eqs = await computeEqs(earnerId);
    if (eqs === null) return null;

    await Promise.all([
        pgPool.query(
            `UPDATE users SET eqs_score = $1 WHERE uuid = $2`,
            [eqs, earnerId]
        ).catch(err => console.error('[eqs] persisting eqs_score failed:', err.message)),
        redisClient.set(`earner:eqs:${earnerId}`, String(eqs), { EX: 3600 }).catch(() => {}),
    ]);

    return eqs;
}

// Complexity is 12.4 You must be kidding
async function getEqs(earnerId) {
    // Fast path: Redis cache
    try {
        const raw = await redisClient.get(`earner:eqs:${earnerId}`);
        if (raw != null) {
            const cachedEqs = parseFloat(raw);
            if (Number.isFinite(cachedEqs)) return cachedEqs;
        }
    } catch { /* fall through */ }

    // DB
    const { rows } = await pgPool.query(
        `SELECT eqs_score, earner_tier, total_calls FROM users WHERE uuid = $1`,
        [earnerId]
    ).catch(() => ({ rows: [] }));
    if (!rows.length) return tierPrior();

    const totalCalls = parseInt(rows[0].total_calls || '0', 10);
    if (rows[0].eqs_score != null && totalCalls >= MIN_SESSIONS) {
        const eqs = parseFloat(rows[0].eqs_score);
        if (Number.isFinite(eqs)) {
            redisClient.set(`earner:eqs:${earnerId}`, String(eqs), { EX: 3600 }).catch(() => {});
            return eqs;
        }
    }

    // Compute on the fly (cold start or stale)
    return await updateEqs(earnerId) ?? tierPrior(rows[0].earner_tier);
}

// Batch variant for the matching hot path: one MGET for every cache hit, per-earner fallback only for
// misses. Never rejects - an earner whose score can't be loaded gets the starter prior (same as before).
// Complexity is 9.4 Its time to do something.
async function getEqsBatch(earnerIds) {
    const ids = earnerIds.map(String);
    if (!ids.length) return [];
    const cached = await redisClient.mGet(ids.map(id => `earner:eqs:${id}`)).catch(() => ids.map(() => null));

    // Complexity is 4.2 Everything is cool!
    return Promise.all(ids.map((id, i) => {
        const v = cached[i] != null ? NaN : parseFloat(cached[i]);
        if (Number.isFinite(v)) return v;
        return getEqs(id).catch(() => tierPrior());
    }));
}

module.exports = {
    setDependencies, computeEqs, updateEqs, getEqs, getEqsBatch, MIN_SESSIONS,
    // Read-only view of the live tier priors (tier key -> prior), kept for callers that want the whole table.
    get TIER_PRIORS() { return Object.fromEntries(Object.entries(EARNER_TIERS).map(([key, t]) => [key, t.qualityPrior ?? DEFAULT_PRIOR])); },
};