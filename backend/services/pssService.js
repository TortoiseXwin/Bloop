'use strict';

// PSS - Payer Safety Score
// Rolling 30-day composite [0, 1] with time-decay.
// Cold-start: neutral PSS = 0.70.
// High spend NEVER raises PSS - behavioral signals only.
// Written to users.pss_score and cached in Redis payer:pss:{userId} (EX 900).
//
// Weights are read from admin:config:scoring_weights in Redis (runtime-tunable).

const COLD_START_PSS = 0.70;

// Default component weights (must sum to 1.0)
const DEFAULT_WEIGHTS = {
  durationRatio:  0.25,  // avg session length relative to surface - low = exits early
  requeueRapidly: 0.20,  // rapid requeue after session = payer satisfaction signal (inverted)
  earnerReports:  0.30,  // active earner_report flags (time-weighted)
  blocks:         0.15,  // earner-block rate
  favorited:      0.10,  // earner favoring this payer (positive signal)
};

const DECAY_HALF_LIFE_DAYS = 15;
const MIN_SESSIONS = 3;

let pgPool, redisClient;

function setDependencies(pool, redis) {
  pgPool = pool;
  redisClient = redis;
}

async function getScoringWeights() {
  try {
    const raw = await redisClient.get('admin:config:scoring_weights');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.pss) return { ...DEFAULT_WEIGHTS, ...parsed.pss };
    }
  } catch { /* use defaults */ }
  return DEFAULT_WEIGHTS;
}

function decayWeight(ageMs) {
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  return Math.pow(0.5, ageDays / DECAY_HALF_LIFE_DAYS);
}

function normalize(v, min, max) {
  if (max <= min) return 0;
  return Math.max(0, Math.min(1, (v - min) / (max - min)));
}

async function computePss(payerId) {
  if (!pgPool || !redisClient) return null;

  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  // Aggregate payer_call_signals for the last 30 days (one row per call)
  const signalQuery = await pgPool.query(
    `SELECT max(signal_value) FILTER (WHERE signal_type = 'duration_ratio') AS duration_ratio,
            bool_or(signal_type = 'requeued_quickly')               AS requeued_quickly,
            bool_or(signal_type = 'reported')                       AS reported,
            bool_or(signal_type = 'blocked')                        AS blocked,
            bool_or(signal_type = 'favorited')                      AS favorited,
            max(signal_value) FILTER (WHERE signal_type = 'micro_rating') AS micro_rating,
            max(created_at)                                         AS created_at
     FROM payer_call_signals
     WHERE payer_uuid = $1
       AND created_at > NOW() - INTERVAL '30 days'
     GROUP BY call_id
     ORDER BY created_at DESC`,
    [payerId]
  ).catch(err => {
    // Not "no history": returning the cold-start score here would be cached and persisted over a real (possibly low) PSS.
    console.error(`[pss] signal query failed for payer-${payerId}:`, err.message);
    return null;
  });

  if (!signalQuery) return null;
  const signalRows = signalQuery.rows;

  if (signalRows.length < MIN_SESSIONS) {
    return COLD_START_PSS;
  }

  const weights = await getScoringWeights();

  let totalWeight = 0;
  let durationSum = 0, requeueSum = 0, reportSum = 0, blockSum = 0, favSum = 0;

  for (const row of signalRows) {
    const ageMs = now - new Date(row.created_at).getTime();
    const w = decayWeight(Math.min(ageMs, thirtyDaysMs));
    totalWeight += w;

    // duration_ratio: how much of session payer stayed (0-1). Low = bad.
    durationSum += (parseFloat(row.duration_ratio ?? '0.5')) * w;

    // requeued_quickly: 1 = payer immediately re-joined after leaving (impatience signal, mild negative)
    requeueSum += (row.requeued_quickly ? 1 : 0) * w;

    // reported: earner filed a report against this payer
    reportSum += (row.reported ? 1 : 0) * w;

    // blocked: earner blocked this payer after session
    blockSum += (row.blocked ? 1 : 0) * w;

    // favorited: earner favorited this payer (strong positive signal)
    favSum += (row.favorited ? 1 : 0) * w;
  }

  if (totalWeight === 0) return COLD_START_PSS;

  const avgDuration = durationSum / totalWeight;
  const requeueRate = requeueSum / totalWeight;
  const reportRate = reportSum / totalWeight;
  const blockRate = blockSum / totalWeight;
  const favRate = favSum / totalWeight;

  // Combine: higher = safer payer
  const pss = Math.max(0, Math.min(1,
    avgDuration              * weights.durationRatio +
    (1 - requeueRate)        * weights.requeueRapidly +
    (1 - reportRate)         * weights.earnerReports +
    (1 - blockRate)          * weights.blocks +
    favRate                  * weights.favorited
  ));

  return Math.round(pss * 1000) / 1000;
}

async function updatePss(payerId) {
  const pss = await computePss(payerId);
  if (pss === null) return null;

  await Promise.all([
    pgPool.query(
      `UPDATE users SET pss_score = $1 WHERE uuid = $2`,
      [pss, payerId]
    ).catch(err => console.error(`[pss] persisting pss_score failed payer-${payerId}:`, err.message)),
    redisClient.set(`payer:pss:${payerId}`, String(pss), { EX: 900 }).catch(() => {}),
  ]);

  return pss;
}

async function getPss(payerId) {
  // Fast path: Redis cache
  try {
    const raw = await redisClient.get(`payer:pss:${payerId}`);
    if (raw !== null) {
      const cachedPss = parseFloat(raw);
      if (Number.isFinite(cachedPss)) return cachedPss;
    }
  } catch { /* fall through */ }

  // DB
  const { rows } = await pgPool.query(
    `SELECT pss_score FROM users WHERE uuid = $1`,
    [payerId]
  ).catch(() => ({ rows: [] }));

  if (rows.length && rows[0].pss_score !== null) {
    const pss = parseFloat(rows[0].pss_score);
    if (Number.isFinite(pss)) {
      redisClient.set(`payer:pss:${payerId}`, String(pss), { EX: 900 }).catch(() => {});
      return pss;
    }
  }

  return await updatePss(payerId) ?? COLD_START_PSS;
}

module.exports = { setDependencies, computePss, updatePss, getPss, COLD_START_PSS };