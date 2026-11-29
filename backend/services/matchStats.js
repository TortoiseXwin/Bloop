'use strict';

const C = require('../config/matchV2');

let pgPool = null;
function setDependencies(pool) { pgPool = pool; }

const decay = (col, tcol, hl) =>
  `earner_match_stats.${col} * power(0.5, GREATEST(0, EXTRACT(EPOCH FROM now() - earner_match_stats.${tcol})) / 86400.0 / ${Number(hl)})`;

async function upsert(earnerId, insertCols, insertVals, setSql) {
  if (!pgPool || !earnerId) return;
  const placeholders = insertVals.map((_, i) => `$${i + 2}`).join(', ');
  await pgPool.query(
    `INSERT INTO earner_match_stats (earner_uuid${insertCols.length ? ', ' + insertCols.join(', ') : ''})
    VALUES ($1${insertVals.length ? ', ' + placeholders : ''})
    ON CONFLICT (earner_uuid) DO UPDATE SET ${setSql}, updated_at = now()`,
    [earnerId, ...insertVals]
  ).catch(err => console.error('[matchStats]', err.message));
}

async function recordRingSignal(earnerId, kind, surface) {
  const hl = C.ACCEPT_HALF_LIFE_DAYS;
  const a = kind === 'accept' ? 1 : 0;
  const d = kind === 'miss' ? C.MISS_WEIGHT : kind === 'decline' ? (C.DECLINE_WEIGHT[surface] ?? C.DECLINE_WEIGHT.audio) : 0;
  await upsert(earnerId, ['acc_a', 'acc_d'], [a, d],
    `acc_a = ${decay('acc_a', 'acc_t', hl)} + EXCLUDED.acc_a,
     acc_d = ${decay('acc_d', 'acc_t', hl)} + EXCLUDED.acc_d,
     acc_t = now()`);
}

async function recordCallDuration(earnerId, surface, seconds, qualified) {
  if (surface !== 'audio' && surface !== 'video') return;
  const hl = C.DURATION_HALF_LIFE_DAYS;
  const secs = Math.max(0, Math.min(Number(seconds) || 0, C.DURATION_WINSOR_SECS[surface]));
  const w = surface === 'audio' ? 'dur_audio_w' : 'dur_video_w';
  const s = surface === 'audio' ? 'dur_audio_sum' : 'dur_video_sum';
  const other = surface === 'audio' ? ['dur_video_w', 'dur_video_sum'] : ['dur_audio_w', 'dur_audio_sum'];
  const qual = surface === 'audio' && qualified ? 1 : 0;
  await upsert(earnerId, [w, s, 'audio_qualified_calls'], [1, secs, qual],
    `${w} = ${decay(w, 'dur_t', hl)} + EXCLUDED.${w},
     ${s} = ${decay(s, 'dur_t', hl)} + EXCLUDED.${s},
     ${other[0]} = ${decay(other[0], 'dur_t', hl)},
     ${other[1]} = ${decay(other[1], 'dur_t', hl)},
     dur_t = now(),
     audio_qualified_calls = earner_match_stats.audio_qualified_calls + EXCLUDED.audio_qualified_calls`);
}

async function recordChat(earnerId, { a = 0, d = 0, turns = 0, threads = 0, good = 0 } = {}) {
  const hl = C.CHAT_HALF_LIFE_DAYS;
  await upsert(earnerId, ['chat_a', 'chat_d', 'chat_turns', 'chat_threads', 'chat_good_threads'], [a, d, turns, threads, good],
    `chat_a = GREATEST(0, ${decay('chat_a', 'chat_t', hl)} + EXCLUDED.chat_a),
     chat_d = GREATEST(0, ${decay('chat_d', 'chat_t', hl)} + EXCLUDED.chat_d),
     chat_turns = ${decay('chat_turns', 'chat_t', hl)} + EXCLUDED.chat_turns,
     chat_threads = ${decay('chat_threads', 'chat_t', hl)} + EXCLUDED.chat_threads,
     chat_t = now(),
     chat_good_threads = earner_match_stats.chat_good_threads + EXCLUDED.chat_good_threads`);
}

const readDecay = (col, tcol, hl) =>
  `${col} * power(0.5, GREATEST(0, EXTRACT(EPOCH FROM now() - ${tcol})) / 86400.0 / ${Number(hl)}) AS ${col}`;

async function loadStats(ids) {
  const out = new Map();
  if (!pgPool || !ids.length) return out;
  const { rows } = await pgPool.query(
    `SELECT earner_uuid,
      ${readDecay('acc_a', 'acc_t', C.ACCEPT_HALF_LIFE_DAYS)},
      ${readDecay('acc_d', 'acc_t', C.ACCEPT_HALF_LIFE_DAYS)},
      ${readDecay('dur_audio_w', 'dur_t', C.DURATION_HALF_LIFE_DAYS)},
      ${readDecay('dur_audio_sum', 'dur_t', C.DURATION_HALF_LIFE_DAYS)},
      ${readDecay('dur_video_w', 'dur_t', C.DURATION_HALF_LIFE_DAYS)},
      ${readDecay('dur_video_sum', 'dur_t', C.DURATION_HALF_LIFE_DAYS)},
      ${readDecay('chat_a', 'chat_t', C.CHAT_HALF_LIFE_DAYS)},
      ${readDecay('chat_d', 'chat_t', C.CHAT_HALF_LIFE_DAYS)},
      ${readDecay('chat_turns', 'chat_t', C.CHAT_HALF_LIFE_DAYS)},
      ${readDecay('chat_threads', 'chat_t', C.CHAT_HALF_LIFE_DAYS)},
      chat_good_threads, audio_qualified_calls
    FROM earner_match_stats WHERE earner_uuid = ANY($1::uuid[])`,
    [ids]
  );
  for (const r of rows) out.set(String(r.earner_uuid), r);
  return out;
}

let globals = { at: 0, mean: { ...C.DEFAULT_GLOBAL_MEAN_SECS }, turnsPerThread: null };

async function loadGlobals() {
  if (!pgPool || Date.now() - globals.at < 10 * 60 * 1000) return globals;
  try {
    const { rows: [r] } = await pgPool.query(
      `SELECT SUM(dur_audio_sum) AS a_s, SUM(dur_audio_w) AS a_w,
        SUM(dur_video_sum) AS v_s, SUM(dur_video_w) AS v_w,
        SUM(chat_turns) AS t, SUM(chat_threads) AS n
      FROM earner_match_stats`
    );
    const mean = { ...C.DEFAULT_GLOBAL_MEAN_SECS };
    if (Number(r?.a_w) >= 20) mean.audio = Number(r.a_s) / Number(r.a_w);
    if (Number(r?.v_w) >= 20) mean.video = Number(r.v_s) / Number(r.v_w);
    const turnsPerThread = Number(r?.n) >= 20 ? Number(r.t) / Number(r.n) : null;
    globals = { at: Date.now(), mean, turnsPerThread };
  } catch (err) {
    console.error('[matchStats] globals:', err.message);
    globals.at = Date.now();
  }
  return globals;
}

function pHatAccept(stats, surface) {
  const rho = C.CHAT_RHO[surface] ?? 0;
  const A = Number(stats?.acc_a) || 0, D = Number(stats?.acc_d) || 0;
  const ca = Number(stats?.chat_a) || 0, cd = Number(stats?.chat_d) || 0;
  const p = (A + rho * ca + C.ACCEPT_PRIOR_A) / (A + D + rho * (ca + cd) + C.ACCEPT_PRIOR_N);
  return Math.max(C.ACCEPT_FLOOR, Math.min(1, p));
}

function baselineSecs(stats, surface, g) {
  const mean = g.mean[surface] ?? C.DEFAULT_GLOBAL_MEAN_SECS.audio;
  const w = Number(surface === 'video' ? stats?.dur_video_w : stats?.dur_audio_w) || 0;
  const s = Number(surface === 'video' ? stats?.dur_video_sum : stats?.dur_audio_sum) || 0;
  let kFree = 0, muFree = 0;
  const threads = Number(stats?.chat_threads) || 0;
  if (threads >= 1 && g.turnsPerThread) {
    const ratio = (Number(stats.chat_turns) / threads) / g.turnsPerThread;
    const [lo, hi] = C.CHAT_RATIO_CLAMP;
    muFree = mean * Math.max(lo, Math.min(hi, ratio));
    kFree = (C.CHAT_KAPPA[surface] ?? 0) * Math.min(1, threads / 5);
  }
  const k0 = C.DURATION_PRIOR_CALLS;
  return (s + kFree * muFree + k0 * mean) / (w + kFree + k0);
}

module.exports = {
  setDependencies,
  recordRingSignal, recordCallDuration, recordChat,
  loadStats, loadGlobals, pHatAccept, baselineSecs,
};