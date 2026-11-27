'use strict';

// Matchmaking v2 constants. Every number here is a starting guess, env-overridable, and meant to be
// refit from match_outcomes / random_chat_threads once there is data. Nothing here is tuned.

const num = (name, dflt) => {
  const v = parseFloat(process.env[name]);
  return Number.isFinite(v) ? v : dflt;
};

// Bump whenever the ranking logic changes. Never pool logged data across versions without reweighting.
const POLICY_VERSION_LEGACY = 'legacy-13tank-v1';
const POLICY_VERSION_V2     = 'v2-pq-gumbel-1';

// -- Exploration --
// Gumbel noise scale on the compatibility score. argmax(score + gumbel) is an exact softmax sample at
// temperature c, so P(candidate picked first) = exp(s/c) / sum exp(s_j/c) is recorded as the propensity.
const GUMBEL_TEMPERATURE = num('MM_V2_TEMPERATURE', 0.1);

// -- P_accept --
// p = (0 + p_A_chat + PRIOR_A) / (A + U + p_A_chat + p_U_chat + PRIOR_N), floored.
const ACCEPT_HALF_LIFE_DAYS = num('MM_V2_ACCEPT_HALF_LIFE_DAYS', 14);
const ACCEPT_PRIOR_A        = 3; // prior ~ 0.6 for a brand-new earner
const ACCEPT_PRIOR_N        = 5;
const ACCEPT_FLOOR          = num('MM_V2_ACCEPT_FLOOR', 0.15);
// A miss (no response) is absent, an explicit decline or unhang. Video declines are gentler still
// (video decision involves appearance, lighting and who else is in the room).
const DECLINE_WEIGHT = { audio: num('MM_V2_DECLINE_W_AUDIO', 0.3), video: num('MM_V2_DECLINE_W_VIDEO', 0.15) };
const MISS_WEIGHT    = 1.0;

// -- Q baseline (expected call seconds) --
const DURATION_HALF_LIFE_DAYS = num('MM_V2_DURATION_HALF_LIFE_DAYS', 14);
const DURATION_PRIOR_CALLS    = 5;
const DURATION_WINSOR_SECS    = { audio: num('MM_V2_WINSOR_AUDIO', 1200), video: num('MM_V2_WINSOR_VIDEO', 1500) }; // global-raw.max
const DEFAULT_GLOBAL_MEAN_SECS = { audio: 100, video: 240 };

// -- Free-chat prior (cold start) --
// A free_chat_msg paid calls' worth of evidence a strong free-chat record is worth.
// p: how much a chat reply counts as answering a ring. Both weaker for video (appearance signal).
// Validate before trusting: if chat reply-rate doesn't predict ring show-up, set p to 0.
const CHAT_KAPPA         = { audio: num('MM_V2_CHAT_KAPPA_AUDIO', 0.3), video: num('MM_V2_CHAT_KAPPA_VIDEO', 0.15) };
const CHAT_RHO           = { audio: num('MM_V2_CHAT_RHO_AUDIO', 0.6), video: num('MM_V2_CHAT_RHO_VIDEO', 0.3) };
const CHAT_HALF_LIFE_DAYS = num('MM_V2_CHAT_HALF_LIFE_DAYS', 7);
const CHAT_REPLY_WINDOW_SECS = 300; // a reply within 5 min counts as "answered"
const CHAT_RATIO_CLAMP   = [0.5, 1.5]; // p_free / globalMean * clamp(turns ratio)

// -- Tiebreaker (replaces the 100-pt ₹250 floor bonus) --
// Among candidates within this fraction of the top rank score, prefer the lowest earnings today.
const TIEBREAK_BAND = num('MM_V2_TIEBREAK_BAND', 0.10);

// Admin-configurable via runtimeConfig.FREE_CHAT_CONFIG (SLOTS, PAIR_CAP_MSGS, REVEAL_MSGS, RATE_PER_HOUR)
const { FREE_CHAT_CONFIG } = require('../services/runtimeConfig');
// Backwards-compat aliases — read from FREE_CHAT_CONFIG at call time via the object reference
const FREE_CHAT_SLOTS         = FREE_CHAT_CONFIG.SLOTS;
const FREE_CHAT_PAIR_CAP_MSGS = FREE_CHAT_CONFIG.PAIR_CAP_MSGS;
const FREE_CHAT_REVEAL_MSGS   = FREE_CHAT_CONFIG.REVEAL_MSGS;
const FREE_CHAT_RATE_PER_HOUR = FREE_CHAT_CONFIG.RATE_PER_HOUR;

const SEQ_RING_MS = { audio: num('MM_V2_RING_MS_AUDIO', 8000), video: num('MM_V2_RING_MS_VIDEO', 15000), chat: num('MM_V2_RING_MS_CHAT', 8000) };
const ESCALATION_SECS = { audio: [10, 25, 45], video: [15, 35, 60], chat: [10, 25, 45] };
const RING_DEADLINE_GRACE_MS = 5000;

const TICK_MS = num('MM_V2_TICK_MS', 500);
const PLAN_TTL_MS = 4000;
const PLAN_TOP_K = 20;
const FIRST_PLAN_WAIT_MS = 600;

const ADMISSION_THRESHOLD = num('MM_V2_ADMISSION_THRESHOLD', 0.35);

const PAID_CHAT_MAX_CONCURRENT = num('PAID_CHAT_MAX_CONCURRENT', 3);
const PAID_CHAT_ACTIVE_MINS = 15;
const LANG_PRIMARY_PTS = num('MM_V2_LANG_PRIMARY_PTS', 8);

module.exports = {
  SEQ_RING_MS, ESCALATION_SECS, RING_DEADLINE_GRACE_MS,
  TICK_MS, PLAN_TTL_MS, PLAN_TOP_K, FIRST_PLAN_WAIT_MS,
  ADMISSION_THRESHOLD, PAID_CHAT_MAX_CONCURRENT, PAID_CHAT_ACTIVE_MINS, LANG_PRIMARY_PTS,
  POLICY_VERSION_LEGACY, POLICY_VERSION_V2,
  GUMBEL_TEMPERATURE,
  ACCEPT_HALF_LIFE_DAYS, ACCEPT_PRIOR_A, ACCEPT_PRIOR_N, ACCEPT_FLOOR, DECLINE_WEIGHT, MISS_WEIGHT,
  DURATION_HALF_LIFE_DAYS, DURATION_PRIOR_CALLS, DURATION_WINSOR_SECS, DEFAULT_GLOBAL_MEAN_SECS,
  CHAT_KAPPA, CHAT_RHO, CHAT_HALF_LIFE_DAYS, CHAT_REPLY_WINDOW_SECS, CHAT_RATIO_CLAMP,
  TIEBREAK_BAND,
  // Getters so an admin change to the free-chat limits is seen immediately (a plain copy would freeze at boot).
  get FREE_CHAT_SLOTS()         { return FREE_CHAT_CONFIG.SLOTS; },
  get FREE_CHAT_PAIR_CAP_MSGS() { return FREE_CHAT_CONFIG.PAIR_CAP_MSGS; },
  get FREE_CHAT_REVEAL_MSGS()   { return FREE_CHAT_CONFIG.REVEAL_MSGS; },
  get FREE_CHAT_RATE_PER_HOUR() { return FREE_CHAT_CONFIG.RATE_PER_HOUR; },
  FREE_CHAT_CONFIG,
};

// -- Admin-editable copy --
// Every tunable number above, flattened for the admin panel (Matching Rules -> V2 scorer); apply() writes
// the saved values back into the exports, so scoring code that reads V2.X sees them without a restart.
// Nothing changes until an admin saves; the defaults are the env-overridable values above.
const V2 = module.exports;
const posNum = v => Number.isFinite(v) && v > 0;
const nonNeg = v => Number.isFinite(v) && v >= 0;
const posInt = v => Number.isInteger(v) && v > 0;
const secs = i => ESCALATION_SECS[i[0]][i[1]];

require('../services/runtimeConfig').registerConfig('matching_v2', {
  GUMBEL_TEMPERATURE, TIEBREAK_BAND, ADMISSION_THRESHOLD, LANG_PRIMARY_PTS, TICK_MS,
  ACCEPT_HALF_LIFE_DAYS, ACCEPT_PRIOR_A, ACCEPT_PRIOR_N, ACCEPT_FLOOR,
  DECLINE_WEIGHT_AUDIO: DECLINE_WEIGHT.audio, DECLINE_WEIGHT_VIDEO: DECLINE_WEIGHT.video, MISS_WEIGHT,
  DURATION_HALF_LIFE_DAYS, DURATION_PRIOR_CALLS, DURATION_WINSOR_AUDIO: DURATION_WINSOR_SECS.audio, DURATION_WINSOR_VIDEO: DURATION_WINSOR_SECS.video,
  CHAT_KAPPA_AUDIO: CHAT_KAPPA.audio, CHAT_KAPPA_VIDEO: CHAT_KAPPA.video, CHAT_RHO_AUDIO: CHAT_RHO.audio, CHAT_RHO_VIDEO: CHAT_RHO.video,
  CHAT_HALF_LIFE_DAYS, CHAT_REPLY_WINDOW_SECS,
  RING_MS_AUDIO: SEQ_RING_MS.audio, RING_MS_VIDEO: SEQ_RING_MS.video, RING_MS_CHAT: SEQ_RING_MS.chat, RING_DEADLINE_GRACE_MS,
  ESC_AUDIO_1: secs(['audio', 0]), ESC_AUDIO_2: secs(['audio', 1]), ESC_AUDIO_3: secs(['audio', 2]),
  ESC_VIDEO_1: secs(['video', 0]), ESC_VIDEO_2: secs(['video', 1]), ESC_VIDEO_3: secs(['video', 2]),
  ESC_CHAT_1: secs(['chat', 0]), ESC_CHAT_2: secs(['chat', 1]), ESC_CHAT_3: secs(['chat', 2]),
  PLAN_TTL_MS, PLAN_TOP_K, FIRST_PLAN_WAIT_MS, PAID_CHAT_MAX_CONCURRENT, PAID_CHAT_ACTIVE_MINS,
}, {
  GUMBEL_TEMPERATURE: posNum, TIEBREAK_BAND: nonNeg, ADMISSION_THRESHOLD: nonNeg, LANG_PRIMARY_PTS: nonNeg, TICK_MS: posInt,
  ACCEPT_HALF_LIFE_DAYS: posNum, ACCEPT_PRIOR_A: nonNeg, ACCEPT_PRIOR_N: posNum, ACCEPT_FLOOR: v => Number.isFinite(v) && v >= 0 && v <= 1,
  DECLINE_WEIGHT_AUDIO: nonNeg, DECLINE_WEIGHT_VIDEO: nonNeg, MISS_WEIGHT: nonNeg,
  DURATION_HALF_LIFE_DAYS: posNum, DURATION_PRIOR_CALLS: posNum, DURATION_WINSOR_AUDIO: posNum, DURATION_WINSOR_VIDEO: posNum,
  CHAT_KAPPA_AUDIO: nonNeg, CHAT_KAPPA_VIDEO: nonNeg, CHAT_RHO_AUDIO: nonNeg, CHAT_RHO_VIDEO: nonNeg,
  CHAT_HALF_LIFE_DAYS: posNum, CHAT_REPLY_WINDOW_SECS: posInt,
  RING_MS_AUDIO: posInt, RING_MS_VIDEO: posInt, RING_MS_CHAT: posInt, RING_DEADLINE_GRACE_MS: posInt,
  ESC_AUDIO_1: posInt, ESC_AUDIO_2: posInt, ESC_AUDIO_3: posInt,
  ESC_VIDEO_1: posInt, ESC_VIDEO_2: posInt, ESC_VIDEO_3: posInt,
  ESC_CHAT_1: posInt, ESC_CHAT_2: posInt, ESC_CHAT_3: posInt,
  PLAN_TTL_MS: posInt, PLAN_TOP_K: posInt, FIRST_PLAN_WAIT_MS: nonNeg, PAID_CHAT_MAX_CONCURRENT: posInt, PAID_CHAT_ACTIVE_MINS: posInt,
}, o => {
  for (const k of ['GUMBEL_TEMPERATURE', 'TIEBREAK_BAND', 'ADMISSION_THRESHOLD', 'LANG_PRIMARY_PTS', 'TICK_MS',
    'ACCEPT_HALF_LIFE_DAYS', 'ACCEPT_PRIOR_A', 'ACCEPT_PRIOR_N', 'ACCEPT_FLOOR', 'MISS_WEIGHT',
    'DURATION_HALF_LIFE_DAYS', 'DURATION_PRIOR_CALLS', 'CHAT_HALF_LIFE_DAYS', 'CHAT_REPLY_WINDOW_SECS',
    'RING_DEADLINE_GRACE_MS', 'PLAN_TTL_MS', 'PLAN_TOP_K', 'FIRST_PLAN_WAIT_MS', 'PAID_CHAT_MAX_CONCURRENT', 'PAID_CHAT_ACTIVE_MINS']) V2[k] = o[k];
  V2.DECLINE_WEIGHT.audio = o.DECLINE_WEIGHT_AUDIO; V2.DECLINE_WEIGHT.video = o.DECLINE_WEIGHT_VIDEO;
  V2.DURATION_WINSOR_SECS.audio = o.DURATION_WINSOR_AUDIO; V2.DURATION_WINSOR_SECS.video = o.DURATION_WINSOR_VIDEO;
  V2.CHAT_KAPPA.audio = o.CHAT_KAPPA_AUDIO; V2.CHAT_KAPPA.video = o.CHAT_KAPPA_VIDEO;
  V2.CHAT_RHO.audio = o.CHAT_RHO_AUDIO; V2.CHAT_RHO.video = o.CHAT_RHO_VIDEO;
  V2.SEQ_RING_MS.audio = o.RING_MS_AUDIO; V2.SEQ_RING_MS.video = o.RING_MS_VIDEO; V2.SEQ_RING_MS.chat = o.RING_MS_CHAT;
  for (const c of ['audio', 'video', 'chat']) {
    V2.ESCALATION_SECS[c] = [1, 2, 3].map(n => o['ESC_' + c.toUpperCase() + '_' + n]);
  }
});
