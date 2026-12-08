'use strict';

// — Table of Contents ——————————————————————————————————————————
// 1. Requires
// 2. Runtime state  (pgPool / redisClient / io / timers / Maps)
// 3. setDependencies
// 4. Constants      (genders, ring config, moods, purposes, unverified penalties, RING_DEADLINES_KEY)
// 5. Lua scripts    (CLAIM_WINNER, GUARDED_ENQUEUE, RELEASE_*, BUCKET_*)
// 6. Helpers        (normalizeLanguage, isEarner, isPayer, eligibleSurfaces, earnerIdOf,
//                    generateCallId, generateSessionId, surfaceTimeoutSecs, surfaceTimeouts,
//                    escalationTier, earnerLangs, allBucketLangs,
//                    getPurposePass, buildMatchReasons, voiceIntroFor)
// 7. Scoring        (computeScore, queue score refresh)
// 8. Earner queue   (enqueueEarner, guardedSystemEnqueue, earnerInitiatedEnqueue,
//                    dequeueEarner, dequeueEarnerFromSurfaces, refreshEarnerScore,
//                    refreshEarnerGoLiveScore)
// 9. Active-call guards & ring mechanics
//                   (reserveEarner, activateEarner, releaseEarner, releaseReservation,
//                    closeRing, markCallMissed, claimCallWinner, releaseLoserEarner)
// 10. Daily stats   (incrementCallCounters, incrementMatchCounters, passesSoftCap*)
// 11. Candidate selection (getCandidates, buildFilteredCandidates, loadEligibleEarners)
// 12. Ring-group find (findAndReserveNEarners)
// 13. Rate locking  (getDemandBand, lockPayerRate, getLockedRateForPayer, placeMatchHold)
// 14. Payer queue   (savePayerQueueState, incrementBucketDepth, parsePayerPrefs, updatePayerPrefs)
// 15. Payer matching loop (startPayerQueue, stopPayerQueue, runTick, sweepRingDeadlines)
// 16. Earner accept / reject handlers
// 17. Match completion & consent holds
// 18. Consecutive-miss handling
// 19. Earner availability (onEarnerAvailable, onEarnerSocketGone)
// 20. Sweepers & cron  (sweepOrphanedRingingCalls, sweepStaleEarners)
// 21. Profile cache (loadPayerProfile, loadEarnerProfile, invalidateUserProfileCache)
// 22. Compatibility scoring (computeCompatibilityScore, setEarnerHotStreak, setEarnerCooling,
//                            updateEarnerBehavioralScore)
// 23. Match event logging  (logDecision, logMatchEvent)
// 24. Exports
// ——————————————————————————————————————————————————————————————

const crypto   = require('crypto');
const fs       = require('fs');
const path     = require('path');
const presence = require('./presence');
const mmPresence = require('./mmPresence');
const pcs      = require('./premiumChatService');
const { PAYER_RATES, EQUAL_BASE_PAY }  = require('../config/earnerTiers');
const payerPricing                     = require('./payerPricing');
const { MATCHING: MM, COIN_VALUE }     = require('./runtimeConfig');
const featureFlags = require('../config/featureFlags');
const lap                              = require('./lap');
const { getTier, EARNER_TIERS }        = require('../config/earnerTiers');
const matchStats                       = require('./matchStats');
const MV2                              = require('../config/matchV2');
const eqsService                       = require('./eqsService');
const pssService                       = require('./pssService');
const pushService                      = require('./pushService');
const blockService                     = require('./blockService');
const coinHolds                        = require('./coinHoldService');
const { minimumBalanceCheck }          = require('./callBillingService');

const norm = (s) => (s || '').toString().trim().toLowerCase();

// Earner voice intro for payer-facing payloads; null for guest payers.
function voiceIntroFor(payerSocket, earnerRow) {
    const guest = payerSocket?.data?.user?.account_type === 'guest';
    return {
        voiceIntroUrl:         guest ? null : (earnerRow?.voice_intro_url ?? null),
        voiceIntroDurationSec: guest ? null : (earnerRow?.voice_intro_duration_sec ?? null),
    };
}

let pgPool, redisClient, io;

let orphanSweepTimer  = null;
let ringDeadlineTimer = null;
let tickTimer         = null;

function setDependencies(pool, redis, socketIo) {
    pgPool = pool;
    matchStats.setDependencies(pool);
    redisClient = redis;
    io = socketIo;
    if (io && !io._mmSupplyListener) {
        io._mmSupplyListener = true;
        io.on('mm:supply', (surfaces) => { (surfaces || []).forEach(wakeIdlePayers); });
    }
    if (!orphanSweepTimer) {
        orphanSweepTimer = setInterval(() => {
            sweepOrphanedRingingCalls().catch(err => console.error('[matchmaking:orphan-sweep] tick failed:', err.message));
        }, ORPHAN_SWEEP_INTERVAL_MS);
        orphanSweepTimer.unref();
    }
    if (!ringDeadlineTimer) {
        ringDeadlineTimer = setInterval(() => {
            sweepRingDeadlines().catch(err => console.error('[matchmaking:ring-deadline] tick failed:', err.message));
        }, 2000);
        ringDeadlineTimer.unref();
    }
    if (!tickTimer) {
        tickTimer = setInterval(() => {
            runTick().catch(err => console.error('[matchmaking:tick] failed:', err.message));
        }, MV2.TICK_MS);
        tickTimer.unref();
    }
}

// — Constants ——————————————————————————————————————————————————

const RING_DEADLINES_KEY = 'matchmaking:ring_deadlines';

// Genders that participate as earners (must remain in sync with CLAUDE.md)
const EARNER_GENDERS = new Set(['female', 'woman']);

// Genders that participate as payers
const PAYER_GENDERS = new Set(['male', 'man']);

// How often the payer matching loop re-checks the earner pool (ms)
const MATCH_POLL_INTERVAL_MS = 2000;
// Longest gap between polls while the payer's pool has nobody to offer (ms)
const MATCH_POLL_MAX_MS = 8000;

// How long the earner has to accept before the reservation expires (ms)
const EARNER_ACCEPT_TIMEOUT_MS = 8000;
const RING_TTL_MS              = 10000;

// Winner-key sentinels that close a ring without a winner, so a late accept loses the race.
const RING_CLOSED_TIMEOUT   = '__timeout__';
const RING_CLOSED_CANCELLED = '__cancelled__';

// Unverified earner scoring penalties (env-overridable)
const UNVERIFIED_SCORE_PENALTY = Number(process.env.UNVERIFIED_SCORE_PENALTY) || 300;
const UNVERIFIED_DAILY_CALL_CAP = Number(process.env.UNVERIFIED_DAILY_CALL_CAP) || 10;

// Tunable matching numbers (ring size, rests, caps, timeouts, ack windows, ...) live in the admin panel under
// Matching Rules (runtimeConfig.MATCHING). Always read them as MM.NAME at the point of use, never copy them
// into a module-level const, so an admin change applies without a restart.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Sweeper timing constants (referenced inside setDependencies, so must be in Constants)
const ORPHAN_SWEEP_INTERVAL_MS = 30_000;
const ORPHAN_RING_AGE_SECS     = 60;
// Valid mood labels — shared by earner (what they offer) and payer (what they seek).
const VALID_MOODS = ['happy', 'bored', 'low', 'fun'];
const MOOD_LABELS = {
    happy: 'Happy vibes',
    bored: 'Feeling bored',
    low:   'Feeling low',
    fun:   'Just for fun',
};

// Purpose dimension — describes the kind of connection both sides are seeking.
const VALID_PURPOSES = ['friends', 'casual', 'love', 'open'];
const PURPOSE_LABELS = {
    friends: 'Looking for friends',
    casual:  'Casual chat',
    love:    'Love connection',
    open:    'Open to anything',
};

// Purpose compatibility: returns the pass tier (1-4) for a payer×earner pair,
// or null if there is no compatible tier (reserved for future hard blocks).
//   Pass 1 — exact purpose AND exact mood match
//   Pass 2 — exact purpose, any mood
//   Pass 3 — either side is 'open'
//   Pass 4 — compatible fallback (friends×casual, or love+friends/casual last resort)
function getPurposePass(payerPurpose, earnerPurpose, payerMood, earnerMood) {
    const pp = payerPurpose || 'open';
    const ep = earnerPurpose || 'open';

    // Pass 3 fast-path: open always matches
    if (pp === 'open' || ep === 'open') {
        // Still award pass 1/2 if explicit-purpose side also matches mood
        if (pp === ep) {
            if (payerMood && payerMood === earnerMood) return 1;
            return 2;
        }
        if (payerMood && payerMood === earnerMood) return 1;
        return 3;
    }

    if (pp === ep) {
        if (payerMood && payerMood === earnerMood) return 1;
        return 2;
    }

    // Pass 4 — compatible but not identical
    const compat = (
        (pp === 'friends' && ep === 'casual') ||
        (pp === 'casual'  && ep === 'friends') ||
        (pp === 'love' && (ep === 'friends' || ep === 'casual')) ||
        ((pp === 'friends' || pp === 'casual') && ep === 'love')
    );
    if (compat) return 4;

    return null; // truly incompatible (reserved — currently unreachable)
}

// Which of the payer's search choices the matched earner actually satisfies (shown on the match card).
function buildMatchReasons(payerData = {}, earnerRow = {}, earnerProf = {}) {
    const reasons = [];
    const lang = payerData.prefLanguage;
    if (lang && norm(earnerRow?.language) === norm(lang)) reasons.push({ k: 'language', v: earnerRow.language });
    const earnerCity = earnerRow?.city || (earnerRow?.location || '').split(',')[0];
    if (payerData.prefCity && norm(earnerCity) === norm(payerData.prefCity)) {
        reasons.push({ k: 'city', v: earnerCity.trim() });
        const locs = (payerData.prefLocalities || []).map(norm);
        if (earnerRow?.locality && locs.includes(norm(earnerRow.locality))) reasons.push({ k: 'locality', v: earnerRow.locality });
    }
    const purpose = payerData.purposeTag;
    if (purpose && purpose !== 'open' && earnerProf?.purpose === purpose) reasons.push({ k: 'purpose', v: PURPOSE_LABELS[purpose] || purpose });
    if (payerData.moodTag && earnerProf?.mood_tag === payerData.moodTag) reasons.push({ k: 'vibe', v: MOOD_LABELS[payerData.moodTag] || payerData.moodTag });
    return reasons;
}

// Active payer matching loops: Map<userId, { aborted: boolean }>
const activePayerQueues = new Map();

// Matches between the winner's accept and the payer's matchmaking:matched (consent holds included):
// Map<callId, entry>. Every transition checks and flips the entry synchronously, so a timer, an ack,
// a cancel and a disconnect can never both resolve the same match.
const pendingMatches = new Map();

// Lua script for atomic first-accept-wins claim (loaded once at module init)
// Throws at startup if missing — a silent null here breaks every ring-group connection.
const CLAIM_WINNER_SCRIPT = fs.readFileSync(
    path.join(__dirname, 'lua', 'claimCallWinner.lua'),
    'utf8'
);

// — Lua scripts ————————————————————————————————————————————————

const GUARDED_ENQUEUE_LUA = `
local restKey   = KEYS[1]
local dqForKey  = KEYS[2]
local activeKey = KEYS[3]
local guardList = ARGV[1]
if redis.call('EXISTS', activeKey) == 1 then return 'blocked_active' end
if redis.call('EXISTS', restKey) == 1 then return 'blocked_rest' end
local dqfor = redis.call('GET', dqForKey)
if dqfor then
    if string.find(',' .. guardList .. ',', ',' .. dqfor .. ',') then
        return 'blocked_dqfor:' .. dqfor
    end
end
redis.call('DEL', dqForKey)
return 'ok'
`;

// Compare-and-delete: DEL KEYS[1] only if its value is still ARGV[1]. Returns 1 if deleted.
const RELEASE_IF_MATCH_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

// Compare-and-delete on a ring reservation ("{payerSocketId}:{callId}"): DEL only if the key still
// holds a reservation for ARGV[1] = ':' .. callId. A winner's guard (value = callId) never matches.
const RELEASE_RESERVATION_LUA = `
local v = redis.call('GET', KEYS[1])
if v and string.sub(v, -string.len(ARGV[1])) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

// Atomic INCR + cap check + TTL refresh. Returns 1 if admitted, 0 if bucket is full.
const BUCKET_INCR_LUA = `
local d = redis.call('INCR', KEYS[1])
if d > tonumber(ARGV[1]) then
    redis.call('DECR', KEYS[1])
    return 0
end
redis.call('EXPIRE', KEYS[1], ARGV[2])
return 1
`;

// Atomic clamp-at-0 decrement — never creates the key, never overwrites a concurrent INCR.
const BUCKET_DECR_LUA = `
local d = tonumber(redis.call('GET', KEYS[1]) or '0')
if d > 0 then return redis.call('DECR', KEYS[1]) end
return 0
`;

// — Helpers ————————————————————————————————————————————————————

function normalizeLanguage(lang) {
    return (lang || 'english').trim().toLowerCase().replace(/\s+/g, '_');
}

// IST calendar day (UTC+5:30): daily load counters roll over at Indian midnight.
function todayDateStr() {
    return new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}

function isEarner(gender) { return EARNER_GENDERS.has((gender || '').toLowerCase()); }
function isPayer(gender)  { return PAYER_GENDERS.has((gender || '').toLowerCase()); }

function eligibleSurfaces(earnerData) {
    const s = [];
    if (earnerData.audio_available) s.push('audio');
    if (earnerData.video_available) s.push('video');
    if (earnerData.chat_available)  s.push('chat');
    return s;
}

function earnerIdOf(earnerData) { return String(earnerData.uuid ?? earnerData.id); }

function generateCallId()    { return crypto.randomBytes(12).toString('hex'); }
function generateSessionId() { return crypto.randomBytes(16).toString('hex'); }

function surfaceTimeoutSecs(surface) {
    return MM[`SURFACE_TIMEOUT_${String(surface).toUpperCase()}`] || 0;
}
const surfaceTimeouts = () => ({ audio: MM.SURFACE_TIMEOUT_AUDIO, video: MM.SURFACE_TIMEOUT_VIDEO, chat: MM.SURFACE_TIMEOUT_CHAT });

function escalationTier(surface, waitSecs) {
    const steps = MV2.ESCALATION_SECS[surface] || MV2.ESCALATION_SECS.audio;
    let t = 0;
    for (const s of steps) if (waitSecs >= s) t++;
    return t;
}

function earnerLangs(earnerData) {
    const primary = normalizeLanguage(earnerData.language);
    const extra   = (Array.isArray(earnerData.languages) ? earnerData.languages : [])
        .filter(Boolean).map(normalizeLanguage);
    return [...new Set([primary, ...extra])];
}

async function allBucketLangs(surface) {
    return redisClient.sMembers(`matchmaking:languages:${surface}`).catch(() => []);
}

// Build the Redis ZADD ops for adding an earner to all their language buckets on one surface.
function buildZaddOps(earnerId, score, langs, surface, languageFlexible) {
    const ops = [];
    for (const l of langs) {
        ops.push(
            redisClient.zAdd(`matchmaking:${surface}:${l}`, { score, value: String(earnerId) }),
            redisClient.sAdd(`matchmaking:languages:${surface}`, l),
        );
    }
    if (languageFlexible) {
        ops.push(redisClient.zAdd(`matchmaking:flexible:${surface}`, {
            score,
            value: `${earnerId}:${langs[0]}`,
        }));
    }
    return ops;
}

// — Scoring ————————————————————————————————————————————————————

// Compute a weighted score for sorted-set placement.
// Higher score = matched first.
//
// Formula (replaces old tier×300 + rating×100):
//   go_live_bonus  +1000  if earner has active go-live key for this surface
//   trial_bonus      +50  if earner is in trial window (< MM.TRIAL_CALL_COUNT completions)
//   load_penalty   - (calls_today×20) - (mins_today×0.5)
//
// Tier is no longer a ranking weight — it drives daily earnings targets (floor steering),
// which is handled at Tier-2 compatibility scoring time.
async function computeScore(earnerData, surface) {
    const today = todayDateStr();

    const isTrialPhase = earnerData.trial_calls_remaining !== null;
    // Unverified earners are never excluded (they earn verification through their first calls) but
    // rank below verified ones, and sink to the bottom once they pass a daily call cap.
    const unverified = earnerData.gender_verified === false;

    // Bootstrap: no load penalty while in trial window
    if (isTrialPhase) {
        const goLiveExists = surface
            ? await redisClient.exists(`earner:go_live:${surface}:${earnerIdOf(earnerData)}`).catch(() => 0)
            : 0;
        return (goLiveExists ? 1000 : 0) + 50 - (unverified ? UNVERIFIED_SCORE_PENALTY : 0);
    }

    const [callsStr, minsStr, goLiveExists] = await Promise.all([
        redisClient.get(`earner:calls_today:${earnerIdOf(earnerData)}:${today}`),
        redisClient.get(`earner:mins_today:${earnerIdOf(earnerData)}:${today}`),
        surface
            ? redisClient.exists(`earner:go_live:${surface}:${earnerIdOf(earnerData)}`).catch(() => 0)
            : Promise.resolve(0),
    ]);

    const calls       = parseInt(callsStr) || 0;
    const mins        = parseFloat(minsStr) || 0;
    const goLiveBonus = goLiveExists ? 1000 : 0;
    const loadPenalty = (calls * 20) + (mins * 0.5);
    const verifyPenalty = unverified
        ? (calls >= UNVERIFIED_DAILY_CALL_CAP ? 100000 : UNVERIFIED_SCORE_PENALTY)
        : 0;

    return goLiveBonus - loadPenalty - verifyPenalty;
}

// — Earner Queue Management ————————————————————————————————————————

// Add or update earner in all their eligible surface sorted sets.
// Safe to call multiple times — ZADD with same member updates score.
async function enqueueEarner(earnerData) {
    if (!isEarner(earnerData.gender)) return;

    const langs    = earnerLangs(earnerData);
    const surfaces = eligibleSurfaces(earnerData);

    if (!surfaces.length) return;

    // Record queue-join time for starvation boost (NX: only set if not already waiting)
    // Score is per-surface (go-live bonus depends on which surface the earner is live on)
    const [, ...scores] = await Promise.all([
        recordEarnerQueueJoin(earnerIdOf(earnerData), { onlyIfAbsent: true }),
        ...surfaces.map(surface => computeScore(earnerData, surface)),
    ]);
    const ops = surfaces.flatMap((surface, i) =>
        buildZaddOps(earnerIdOf(earnerData), scores[i], langs, surface, earnerData.language_flexible));
    await Promise.all(ops);
    announceSupply(surfaces);
}

// New supply on a surface: wake payers on this worker that are backing off, and tell the other workers.
// serverSideEmit needs the Redis adapter; the in-memory adapter throws, which is fine on one process.
function announceSupply(surfaces) {
    surfaces.forEach(wakeIdlePayers);
    try { io?.serverSideEmit('mm:supply', surfaces); } catch { /* single instance */ }
}

function wakeIdlePayers(surface) {
    for (const ctrl of activePayerQueues.values()) {
        if (ctrl.aborted || ctrl.surface !== surface || !ctrl.timer || !ctrl.backedOff) continue;
        clearTimeout(ctrl.timer);
        ctrl.timer = null;
        ctrl.backedOff = false;
        setImmediate(ctrl.run);
    }
}

// System-initiated re-enqueue paths (reconnect, call:end, loser release, background return).
// Refuses if earner:rest is set, dequeuedFor is terminal, or earner is in a call (active key).
// Earner-initiated paths (go-online tap, resume tap) skip this and call earnerInitiatedEnqueue.

const GUARD_LIST_STR = Array.from(mmPresence.GUARD_SET).join(',');

async function guardedSystemEnqueue(earnerData) {
    if (!isEarner(earnerData.gender)) return false;

    const userId   = earnerIdOf(earnerData);
    const surfaces = eligibleSurfaces(earnerData);
    if (!surfaces.length) return false;

    // Atomic guard: block if earner is active in a call (checked first, silently),
    // then check earner:rest + dequeuedFor, DEL dequeuedFor if ok
    let result;
    try {
        result = await redisClient.eval(GUARDED_ENQUEUE_LUA, {
            keys:      [`earner:rest:${userId}`, `earner:dequeued_for:${userId}`, `matchmaking:earner:active:${userId}`],
            arguments: [GUARD_LIST_STR],
        });
    } catch (err) {
        console.error(`[mm:guarded-enqueue] Lua error for userId=${userId}:`, err.message);
        return false;
    }

    if (result === 'blocked_active') return false;
    if (result !== 'ok') {
        mmPresence.logEnqueue(userId, `blocked:${result}`);
        return false;
    }

    // Compute scores and enqueue (mirrors enqueueEarner exactly)
    const langs = earnerLangs(earnerData);
    const [, ...scores] = await Promise.all([
        recordEarnerQueueJoin(userId, { onlyIfAbsent: true }),
        ...surfaces.map(surface => computeScore(earnerData, surface)),
    ]);
    const ops = surfaces.flatMap((surface, i) =>
        buildZaddOps(userId, scores[i], langs, surface, earnerData.language_flexible));
    await Promise.all(ops);
    announceSupply(surfaces);
    mmPresence.logEnqueue(userId, 'system');
    schedulePoolCountBroadcast();
    return true;
}

// Used by go-online and resume taps. Clears earner:rest and dequeuedFor unconditionally
// before calling onEarnerAvailable. The guard never applies to earner-initiated actions.
async function earnerInitiatedEnqueue(earnerData) {
    const userId = earnerIdOf(earnerData);
    await Promise.all([
        redisClient.del(`earner:rest:${userId}`).catch(() => {}),
        redisClient.del(`earner:dequeued_for:${userId}`).catch(() => {}),
    ]);
    await onEarnerAvailable(earnerData);
    mmPresence.logEnqueue(userId, 'earner_initiated');
    schedulePoolCountBroadcast();
}

// Remove earner from all their eligible surface sorted sets.
async function dequeueEarner(earnerData, surfacesToRemove) {
    const langs    = earnerLangs(earnerData); // all languages, not just primary
    const surfaces = surfacesToRemove || eligibleSurfaces(earnerData);
    if (!surfaces.length) return;

    // Clear starvation-boost join time when fully dequeued
    if (!surfacesToRemove) {
        clearEarnerQueueJoin(earnerIdOf(earnerData)).catch(() => {});
    }

    const bucketLangs = await Promise.all(surfaces.map(allBucketLangs));
    const ops = surfaces.flatMap((s, i) => {
        // Remove from every bucket lang the earner could be in (bucket index + earner's own langs)
        const allLangs = [...new Set([...langs, ...bucketLangs[i]])];
        const remove = allLangs.map(l => redisClient.zRem(`matchmaking:${s}:${l}`, earnerIdOf(earnerData)));
        if (earnerData.language_flexible) {
            langs.forEach(l => remove.push(redisClient.zRem(`matchmaking:flexible:${s}`, `${earnerIdOf(earnerData)}:${l}`)));
        }
        return remove;
    });

    await Promise.all(ops);
}

// Remove earner from specific surfaces only (e.g. audio+video when call starts, keep chat).
async function dequeueEarnerFromSurfaces(earnerId, language, surfaces) {
    const lang = normalizeLanguage(language);
    const all = await Promise.all(surfaces.map(allBucketLangs));
    await Promise.all(surfaces.flatMap((s, i) =>
        [...new Set([lang, ...all[i]])].map(l => redisClient.zRem(`matchmaking:${s}:${l}`, String(earnerId)))));
}

// Re-score earner in any sorted sets they are currently present in.
// Called after load changes (call ended, day reset).
async function refreshEarnerScore(earnerData) {
    if (!isEarner(earnerData.gender)) return;
    const langs    = earnerLangs(earnerData);
    const surfaces = eligibleSurfaces(earnerData);

    // ZADD XX updates only if already present — atomic, so a concurrent dequeue can't be undone
    await Promise.all(surfaces.map(async surface => {
        const score = await computeScore(earnerData, surface);
        await Promise.all(langs.map(l =>
            redisClient.zAdd(`matchmaking:${surface}:${l}`, { score, value: earnerIdOf(earnerData) }, { XX: true })));
    }));
}

// Refresh sorted-set score for a single earner on a single surface.
// Called when go-live state changes without a full re-enqueue.
async function refreshEarnerGoLiveScore(earnerId, surface) {
    const earnerData = await loadEarnerData(earnerId).catch(() => null);
    if (!earnerData || !isEarner(earnerData.gender)) return;

    const langs = earnerLangs(earnerData);
    const lang  = langs[0];
    const score = await computeScore(earnerData, surface);

    // ZADD XX: only re-score sets the earner is already in (atomic exists-check)
    const ops = langs.map(l => redisClient.zAdd(`matchmaking:${surface}:${l}`, { score, value: String(earnerId) }, { XX: true }));
    if (earnerData.language_flexible) {
        ops.push(redisClient.zAdd(`matchmaking:flexible:${surface}`, {
            score,
            value: `${earnerId}:${lang}`,
        }, { XX: true }));
    }

    await Promise.all(ops);
}

// — Active-Call Guard ——————————————————————————————————————————————

// Atomically reserve an earner for one payer (NX = only set if not exists).
// Returns true if reservation succeeded, false if earner was already reserved.
async function reserveEarner(earnerId, payerSocketId, callId) {
    const result = await redisClient.set(
        `matchmaking:earner:active:${earnerId}`,
        `${payerSocketId}:${callId}`,
        { NX: true, EX: 20 }
    );
    return result === 'OK';
}

// Promote a 20s reservation to a 3600s active call (earner accepted).
async function activateEarner(earnerId, callId) {
    await redisClient.set(`matchmaking:earner:active:${earnerId}`, callId, { EX: 4 * 3600 + 300 });
}

// — Pool count broadcasts ——————————————————————————————————————————
// Throttled: emits at most once per 5s. Earner pages get payer queue depth;
// payer pages get available (non-background) earner count.

let _poolCountTimer = null;
function schedulePoolCountBroadcast() {
    if (!io || _poolCountTimer) return;
    _poolCountTimer = setTimeout(async () => {
        _poolCountTimer = null;
        // io.emit reaches every client through the adapter, so one worker per window is enough.
        if (await redisClient.set('lock:mm:pool_count', '1', { NX: true, EX: 4 }).catch(() => null) !== 'OK') return;
        try {
            // Collect all payer queue entries for display counts
            const payerKeys = [];
            try {
                for await (const k of redisClient.scanIterator({ MATCH: 'matchmaking:payer:queue:*', COUNT: 200 })) payerKeys.push(k);
            } catch { /* non-fatal */ }
            const payerVals = payerKeys.length ? await redisClient.mGet(payerKeys).catch(() => []) : [];
            const payers = payerVals.map(v => { try { return JSON.parse(v); } catch { return null; } }).filter(Boolean);
            const payerCount = payers.length;

            // Earner count: sum of sorted-set sizes across all surfaces.
            // ZCARD is O(1) per key — avoids materialising every member + reachability checks.
            const earnerKeys = (await Promise.all(SURFACES.map(getEarnerQueueKeys))).flat();
            const cards = await Promise.all(earnerKeys.map(key => redisClient.zCard(key).catch(() => 0)));
            // Deduplicate earners that appear in both audio and video keys is not possible from counts
            // alone, but ZCARD is a cheap approximation suitable for a UI count display.
            const earnerCount = cards.reduce((sum, n) => sum + n, 0);

            io.emit('matchmaking:earner_count', { count: earnerCount });
            io.emit('matchmaking:payer_count', { count: payerCount });

        } catch { /* non-fatal */ }
    }, 5_000);
}

// Release earner from active/reserved state (call ended, decline, timeout).
// With callId: only if the guard is still this call's (never strips another call's guard).
async function releaseEarner(earnerId, callId = null) {
    if (callId) {
        await redisClient.eval(RELEASE_IF_MATCH_LUA, {
            keys:      [`matchmaking:earner:active:${earnerId}`],
            arguments: [String(callId)],
        });
        return;
    }
    await redisClient.del(`matchmaking:earner:active:${earnerId}`);
}

// Release a ring reservation this call placed; returns true if it was still held.
async function releaseReservation(earnerId, callId) {
    const n = await redisClient.eval(RELEASE_RESERVATION_LUA, {
        keys:      [`matchmaking:earner:active:${earnerId}`],
        arguments: [`:${callId}`],
    }).catch(() => 0);
    return Number(n) === 1;
}

// Close a ring that has no winner yet. Returns false when an earner already won.
// Throws on Redis error — callers must not proceed as if the ring closed when Redis is down.
async function closeRing(callId, sentinel) {
    const r = await redisClient.set(`matchmaking:call:${callId}:winner`, sentinel, { NX: true, EX: 30 });
    return r !== null;
}

// Ring rows that ended without a winner (or a match that didn't go ahead) are 'missed'.
async function markCallMissed(callId) {
    await pgPool.query(
        `UPDATE call_sessions SET status='missed', ended_at=NOW() WHERE id=$1 AND status='ringing'`,
        [callId]
    ).catch(err => console.error(`[matchmaking] markCallMissed(${callId}) failed — orphan sweeper will reconcile:`, err.message));
}

// — Ring Group — Atomic First-Accept-Wins ——————————————————————————

// Invoke the Lua script that atomically claims the winner slot for a ring group.
// Returns true if this earnerId won, false if another earner already claimed it.
async function claimCallWinner(callId, earnerId) {
    try {
        const result = await redisClient.eval(CLAIM_WINNER_SCRIPT, {
            keys: [
                `matchmaking:call:${callId}:winner`,
                `matchmaking:earner:active:${earnerId}`,
            ],
            arguments: [String(earnerId), '30', String(4 * 3600 + 300), callId],
        });
        return result === 1;
    } catch (err) {
        console.error('[matchmaking] claimCallWinner Lua error:', err.message);
        return false;
    }
}

// Release a losing earner back to the pool after another earner won the call.
// Fire-and-forget — called inside a Promise.all after winner is confirmed.
async function releaseLoserEarner(loserId, callId) {
    // Only this ring's reservation: she may already be re-queued and reserved by another payer.
    await Promise.all([
        releaseReservation(loserId, callId),
        redisClient.del(`matchmaking:earner:ringing:${loserId}`).catch(() => {}),
    ]);
    if (io) {
        io.to(`user:${loserId}`).emit('call:ring_end', { callId, reason: 'call_taken' });
    }
    const freshData = await loadEarnerData(loserId).catch(() => null);
    if (freshData) {
        await guardedSystemEnqueue(freshData).catch(() => {});
    }
}

// — Daily Stats ————————————————————————————————————————————————————

// Called when a call ends and its duration exceeds 45 seconds.
async function incrementCallCounters(earnerId, durationSeconds) {
    const today = todayDateStr();
    const mins  = Number(durationSeconds) / 60;
    // A NaN/negative duration would make INCRBYFLOAT throw (or subtract load) after the call counter moved.
    if (!Number.isFinite(mins) || mins < 0) {
        console.error(`[matchmaking] incrementCallCounters: invalid duration ${durationSeconds} for earner=${earnerId}`);
        return;
    }
    const minsKey  = `earner:mins_today:${earnerId}:${today}`;
    const callsKey = `earner:calls_today:${earnerId}:${today}`;

    // Single round-trip; INCRBYFLOAT avoids the lost-update race of GET-then-SET
    const pipe = redisClient.multi();
    pipe.incr(callsKey);
    pipe.expire(callsKey, 86400);
    pipe.incrByFloat(minsKey, mins);
    pipe.expire(minsKey, 86400);
    await pipe.exec();
}

// Called when a match is confirmed (earner reserved by payer).
async function incrementMatchCounters(earnerId, surface, language) {
    const today = todayDateStr();
    const lang  = normalizeLanguage(language);
    const earnerKey  = `earner:daily_matches:${earnerId}:${today}`;
    const bucketKey  = `matchmaking:daily_total:${surface}:${lang}:${today}`;

    const pipe = redisClient.multi();
    pipe.incr(earnerKey);
    pipe.expire(earnerKey, 86400);
    pipe.incr(bucketKey);
    pipe.expire(bucketKey, 86400);
    await pipe.exec();
}

// Check whether an earner is under the 25% soft daily cap for this bucket.
async function passesSoftCap(earnerId, surface, language) {
    const today = todayDateStr();
    const lang  = normalizeLanguage(language);
    const [earnerStr, totalStr] = await Promise.all([
        redisClient.get(`earner:daily_matches:${earnerId}:${today}`),
        redisClient.get(`matchmaking:daily_total:${surface}:${lang}:${today}`),
    ]);
    const earnerCount = parseInt(earnerStr) || 0;
    const totalCount  = parseInt(totalStr)  || 0;
    if (totalCount < MM.SOFT_CAP_MIN_TOTAL) return true; // too few matches to enforce cap
    return (earnerCount / totalCount) <= MM.SOFT_CAP_RATIO;
}

// Batch soft-cap check: one MGET for every candidate's counters. Same rule as passesSoftCap; a Redis
// failure lets everyone through (the cap only spreads load, it must never empty the pool).
async function passesSoftCapBatch(candidates, surface) {
    if (!candidates.length) return [];
    const today = todayDateStr();
    const keys = candidates.flatMap(c => [
        `earner:daily_matches:${c.id}:${today}`,
        `matchmaking:daily_total:${surface}:${normalizeLanguage(c.lang)}:${today}`,
    ]);
    const vals = await redisClient.mGet(keys).catch(() => null);
    if (!vals) return candidates.map(() => true);
    return candidates.map((_, i) => {
        const earnerCount = parseInt(vals[i * 2]) || 0;
        const totalCount  = parseInt(vals[i * 2 + 1]) || 0;
        if (totalCount < MM.SOFT_CAP_MIN_TOTAL) return true;
        return (earnerCount / totalCount) <= MM.SOFT_CAP_RATIO;
    });
}

// — Candidate Selection ————————————————————————————————————————————

const SURFACES = ['audio', 'video', 'chat'];

// All earner queue keys (matchmaking:{surface}:{lang}) for a surface, from the
// matchmaking:languages:{surface} index that every enqueue maintains. Use instead of SCAN/KEYS.
// The index is never pruned, so some returned keys may be empty/nonexistent.
async function getEarnerQueueKeys(surface) {
    const langs = await redisClient.sMembers(`matchmaking:languages:${surface}`).catch(() => []);
    return langs.map(lang => `matchmaking:${surface}:${lang}`);
}

// Fetch top N earner IDs from a specific language bucket, highest score first.
async function getCandidates(surface, language, limit = 30) {
    const lang = normalizeLanguage(language);
    return redisClient.zRange(`matchmaking:${surface}:${lang}`, 0, limit - 1, { REV: true });
}

// Fetch up to 5 earner IDs from each language bucket (for cross-language mode).
async function getCandidatesAllLanguages(surface) {
    const langs = await redisClient.sMembers(`matchmaking:languages:${surface}`);
    if (!langs.length) return [];
    const buckets = await Promise.all(
        langs.map(lang =>
            redisClient.zRange(`matchmaking:${surface}:${lang}`, 0, 4, { REV: true })
                .then(ids => ids.map(id => ({ id, lang })))
        )
    );
    return buckets.flat().slice(0, 30);
}

// Returns top cross-language-flexible earners for a surface.
// Value format in the sorted set is "{earnerId}:{lang}" so no extra DB lookup is needed.
async function getCandidatesFlexible(surface) {
    const entries = await redisClient.zRange(`matchmaking:flexible:${surface}`, 0, 9, { REV: true });
    return entries.map(entry => {
        const sep  = entry.lastIndexOf(':');
        const id   = entry.substring(0, sep);
        const lang = entry.substring(sep + 1);
        return { id, lang };
    });
}

// Load a candidate earner's full data from DB (needed for match payload + re-queue).
// `id` is the uuid (canonical earner id for queue members + per-earner keys).
const EARNER_DATA_COLS = `uuid AS id, uuid, name, profile_picture, gender, language, premium_tier, earner_tier,
                  total_calls, avg_call_rating,
                  avg_call_duration_secs, distinct_repeat_payers, repeat_call_count, trial_calls_remaining,
                  audio_available, video_available, chat_available, language_flexible, languages,
                  city, locality, location, country,
                  voice_intro_url, voice_intro_duration_sec, gender_verified`;

async function loadEarnerData(earnerId) {
    const r = await pgPool.query(
        `SELECT ${EARNER_DATA_COLS} FROM users WHERE uuid = $1`,
        [earnerId]
    );
    return r.rows[0] || null;
}

// Eligibility depends only on the earner, so each answer is cached briefly instead of every payer
// polling a bucket re-running the query. Writes that make an earner ineligible without taking her
// offline (reports, flagging, gender suspension, availability) call invalidateEarnerEligibility.
const ELIGIBLE_CACHE_TTL_SECS = 30;
const eligibleKey = id => `matchmaking:eligible:${id}`;

async function invalidateEarnerEligibility(earnerId) {
    if (!redisClient || !earnerId) return;
    await redisClient.del(eligibleKey(earnerId)).catch(() => {});
}

// Keeps only earners who may be offered calls (active, not banned, not gender-suspended, not a known
// minor, under 3 distinct reporters in 30 days) and returns their full rows, so scoring needs no
// per-candidate SQL. Rejects on DB error (caller fails closed).
async function loadEligibleEarners(ids) {
    const valid = ids.filter(id => UUID_RE.test(String(id)));
    if (!valid.length) return new Map();

    const out = new Map();
    const cached = await redisClient.mGet(valid.map(eligibleKey)).catch(() => valid.map(() => null));
    const misses = [];
    valid.forEach((id, i) => {
        if (cached[i] == null) misses.push(id);
        else if (cached[i] !== '0') out.set(String(id), JSON.parse(cached[i]));
    });
    if (!misses.length) return out;

    const r = await pgPool.query(
        `SELECT ${EARNER_DATA_COLS}, opt_in_moderate_risk, u.created_at
           FROM users u
          WHERE u.uuid = ANY($1::uuid[])
            AND u.account_status = 'active'
            AND (u.banned_until IS NULL OR u.banned_until < NOW())
            AND u.gender_suspended = false
            AND (u.age IS NULL OR u.age >= 18)
            AND (SELECT COUNT(DISTINCT sr.reporter_uuid) FROM safety_reports sr
                  WHERE sr.reported_user_uuid = u.uuid AND sr.status <> 'dismissed'
                    AND sr.created_at > NOW() - INTERVAL '30 days') < 3`,
        [misses]
    );
    const found = new Map(r.rows.map(row => [String(row.id), row]));
    const writes = redisClient.multi();
    for (const id of misses) {
        const row = found.get(String(id));
        if (row) out.set(String(id), row);
        writes.set(eligibleKey(id), row ? JSON.stringify(row) : '0', { EX: ELIGIBLE_CACHE_TTL_SECS });
    }
    writes.exec().catch(() => {});
    return out;
}

// — Simultaneous ring-group find (N earners at once) ———————————————

// Sort a candidate pool: within TIEBREAK_BAND of the top score, prefer lower daily earnings;
// outside the band, sort by rankScore descending.
function v2Sort(pool) {
    const sorted = pool.slice().sort((a, b) => b.rankScore - a.rankScore);
    if (!sorted.length) return sorted;
    const top = sorted[0].rankScore;
    const cut = top - top * MV2.TIEBREAK_BAND;
    const band = sorted.filter(c => c.rankScore >= cut);
    const rest = sorted.filter(c => c.rankScore < cut);
    band.sort((a, b) => (a.scoreBreakdown?.daily_earned_paise ?? 0) - (b.scoreBreakdown?.daily_earned_paise ?? 0)
        || b.rankScore - a.rankScore);
    return [...band, ...rest];
}

// Increment offer counts per tier for fairness tracking.
async function recordOffers(candidates, surface, language) {
    const today2 = todayDateStr();
    const tierBuckets = {};
    for (const c of candidates) {
        const tier = c.earner_tier || 'starter';
        tierBuckets[tier] = (tierBuckets[tier] || 0) + 1;
    }
    await Promise.all(Object.entries(tierBuckets).map(([tier, cnt]) => {
        const key = `matchmaking:tier_offers:${surface}:${normalizeLanguage(language)}:${tier}:${today2}`;
        return redisClient.multi().incrBy(key, cnt).expire(key, 86400).exec().catch(() => {});
    }));
}

// Build a deduplicated, filtered candidate list using parallel batch checks.
// Returns { earnerId, lang, compatScore, scoreBreakdown }[] sorted by compatScore desc.
async function buildFilteredCandidates(payerSocket, surface, language, crossLanguage, { favoriteEarnerId = null, favoriteEligible = false } = {}) {
    const payerUserId = payerSocket.data.userId;
    const sessionId   = payerSocket.data.matchSessionId;

    // Independent reads — issued together so they share one pipeline round-trip
    const [flexCandidates, primary, skipMembers, lastMatchId, priorityEarnerId, blockedSet] = await Promise.all([
        getCandidatesFlexible(surface).catch(() => []),
        crossLanguage ? getCandidatesAllLanguages(surface) : getCandidates(surface, language, 30),
        redisClient.sMembers(`matchmaking:skip:${sessionId}`).catch(() => []),
        redisClient.get(`matchmaking:last_match:${payerUserId}`).catch(() => null),
        // Referral priority: earner who referred this payer (or vice versa), set at registration (7d TTL)
        redisClient.get(`matchmaking:priority:${payerUserId}`).catch(() => null),
        // Blocks either way (cached set) — a blocked earner is never offered, rung, or nudged
        blockService.getBlockedIds(pgPool, redisClient, payerUserId).catch(() => null),
    ]);
    // Fails closed: without the block set nobody is offered this round (the loop polls again).
    if (!blockedSet) {
        console.error(`[matchmaking] block set unavailable for payer=${payerUserId} — skipping round`);
        return { candidates: [], supplyCount: 0 };
    }

    let candidates;

    if (crossLanguage) {
        candidates = primary;
        const seen = new Set(candidates.map(c => c.id));
        for (const fc of flexCandidates) {
            if (!seen.has(fc.id)) candidates.push(fc);
        }
    } else {
        const ids = primary;
        const primaryLang = normalizeLanguage(language);
        candidates = ids.map(id => ({ id, lang: primaryLang }));
        const primaryIds = new Set(ids);
        for (const fc of flexCandidates) {
            if (!primaryIds.has(fc.id)) candidates.push(fc);
        }
    }

    // Referral-priority earner joins the pool even if outside this bucket; she still goes
    // through every gate below, and is promoted to the front after scoring.
    if (priorityEarnerId) {
        const existing = candidates.find(c => c.id === priorityEarnerId);
        if (existing) existing._isPriority = true;
        else candidates.push({ id: priorityEarnerId, lang: normalizeLanguage(language), _isPriority: true, _outsideQueue: true });
    }

    // Skip-set + block filter (in-memory, O(1)) — before any per-candidate work or priority nudge
    const skipSet = new Set(skipMembers);
    candidates = candidates.filter(c => !skipSet.has(c.id) && !blockedSet.has(String(c.id)));

    // Back-to-back de-dup: exclude last matched earner unless she's the eligible favorite
    if (lastMatchId) {
        candidates = candidates.filter(c =>
            c.id !== lastMatchId ||
            (favoriteEligible && c.id === favoriteEarnerId)
        );
    }
    if (!candidates.length) return { candidates: [], supplyCount: 0 };

    // Batch presence + active-guard + suppression checks (parallel pipelines)
    // One MGET covers the per-earner guards (reservation/active call, rest, admin pause, admin suppress).
    // Admin pause/suppress are honoured here too: a paused earner can be re-added by system re-enqueue paths.
    const guardKeys = candidates.flatMap(c => [
        `matchmaking:earner:active:${c.id}`, `earner:rest:${c.id}`, `matchmaking:earner:paused:${c.id}`, `matchmaking:earner:suppressed:${c.id}`,
    ]);
    const [reachableMap, guardVals] = await Promise.all([
        mmPresence.batchIsReachable(redisClient, candidates.map(c => c.id)).catch(() => new Map()),
        redisClient.mGet(guardKeys).catch(() => guardKeys.map(() => null)),
    ]);
    const activeResults = candidates.map((_, i) => guardVals[i * 4]);
    const suppResults   = candidates.map((_, i) => guardVals[i * 4 + 1] || guardVals[i * 4 + 2] || guardVals[i * 4 + 3]);
    const reachableResults = candidates.map(c => reachableMap.get(String(c.id)) ?? false);

    // Referral-priority earner offline → nudge her to come online (at most once per payer per hour)
    const prioIdx = candidates.findIndex(c => c._isPriority);
    if (prioIdx >= 0 && !reachableResults[prioIdx]) {
        redisClient.set(`matchmaking:priority:notified:${payerUserId}`, '1', { NX: true, EX: 3600 })
            .then(ok => ok && notifyEarnerToConnect(candidates[prioIdx].id, payerUserId))
            .catch(() => {});
    }

    candidates = candidates.filter((_, i) =>
        reachableResults[i] &&
        !activeResults[i] &&
        !suppResults[i]
    );
    if (!candidates.length) return { candidates: [], supplyCount: 0 };

    // Account-state gate (banned/suspended/minor/reported) + the rows scoring needs, in one query.
    // Fails closed like the block set: a DB error skips this round and the loop polls again.
    let eligibleRows;
    try {
        eligibleRows = await loadEligibleEarners(candidates.map(c => c.id));
    } catch (err) {
        console.error(`[matchmaking] eligibility query failed for payer=${payerUserId}:`, err.message);
        return { candidates: [], supplyCount: 0 };
    }
    candidates = candidates.filter(c => eligibleRows.has(String(c.id)));
    if (!candidates.length) return { candidates: [], supplyCount: 0 };

    // EQS floor gate — remove earners below quality minimum (independent of tier)
    const eqsResults = await eqsService.getEqsBatch(candidates.map(c => c.id));
    const eqsById = new Map(candidates.map((c, i) => [c.id, eqsResults[i]]));
    candidates = candidates.filter((_, i) => eqsResults[i] >= featureFlags.EQS_FLOOR);
    if (!candidates.length) return { candidates: [], supplyCount: 0 };

    // PSS moderate gate — if payer PSS is moderate, only show earners who opt in
    const payerPss = payerSocket.data.pss ?? pssService.COLD_START_PSS;
    if (payerPss < featureFlags.PSS_MODERATE_THRESHOLD) {
        candidates = candidates.filter(c => eligibleRows.get(String(c.id))?.opt_in_moderate_risk === true);
        if (!candidates.length) return { candidates: [], supplyCount: 0 };
    }

    // Soft-cap checks (parallel, per-earner)
    const capResults = await passesSoftCapBatch(candidates, surface);
    // The cap spreads matches across earners; it must never leave a payer with nobody when the only
    // available earners are over it (e.g. one earner online all day), so fall back to the capped ones.
    const underCap = candidates.filter((_, i) => capResults[i]);
    if (underCap.length) candidates = underCap;
    if (!candidates.length) return { candidates: [], supplyCount: 0 };

    // — Compatibility scoring ——————————————————————————————
    // Load payer profile once (cached); score all candidates in parallel.
    const [payerProfile, queueDepth] = await Promise.all([
        loadPayerProfile(payerUserId).catch(() => null),
        redisClient.zCard(`matchmaking:${surface}:${normalizeLanguage(language)}`).catch(() => 99),
    ]);
    // Naughty mode is a profile setting, not a search pref: keep it fresh every round.
    if (payerProfile) payerSocket.data.naughtyMode = featureFlags.NAUGHTY_MODE_ENABLED && !!payerProfile.naughty_mode;

    const escTier         = escalationTier(surface, searchWaitSeconds(payerSocket, surface));
    const payerMoodTag    = escTier >= 2 ? null : (payerSocket.data.moodTag || null);
    const payerPurpose    = escTier >= 2 ? 'open' : (payerSocket.data.purposeTag || 'open');
    const priorityConnect = payerSocket.data.priority   || false;
    const payerCity       = escTier >= 1 ? null : (payerSocket.data.prefCity || null);
    const payerLocalities = escTier >= 1 ? [] : (payerSocket.data.prefLocalities || []);

    if (surface === 'chat' && candidates.length) {
        const { rows: busy } = await pgPool.query(
            `SELECT earner_uuid, COUNT(*)::int AS n FROM premium_chat_threads
              WHERE earner_uuid = ANY($1::uuid[]) AND is_random_connect
                AND COALESCE(last_message_at, created_at) > NOW() - make_interval(mins => $2)
                AND (expires_at IS NULL OR expires_at > NOW())
              GROUP BY earner_uuid`,
            [candidates.map(c => String(c.id)), MV2.PAID_CHAT_ACTIVE_MINS]
        ).catch(() => ({ rows: [] }));
        const full = new Set(busy.filter(r => r.n >= MV2.PAID_CHAT_MAX_CONCURRENT).map(r => String(r.earner_uuid)));
        if (full.size) candidates = candidates.filter(c => !full.has(String(c.id)));
        if (!candidates.length) return { candidates: [], supplyCount: 0 };
    }

    const supplyCount = candidates.length; // post-all-filters count; used for scarcity detection

    // Batch-load all earner profiles in one DB round-trip (cache misses only).
    const earnerProfileMap = await loadEarnerProfilesBatch(candidates.map(c => c.id)).catch(() => new Map());

    // Per-earner daily-earnings / queue-join / streak keys read in one MGET (was one MULTI per candidate).
    const dynToday = todayDateStr();
    const dynKeys = candidates.flatMap(c => [
        `earner:daily_earnings_paise:${c.id}:${dynToday}`, `earner:queue_joined:${c.id}`,
        `earner:hot_streak:${c.id}`, `earner:cooling:${c.id}`,
    ]);

    const [statsMap, statsGlobals, dynVals] = await Promise.all([
        matchStats.loadStats(candidates.map(c => String(c.id))).catch(() => new Map()),
        matchStats.loadGlobals().catch(() => null),
        redisClient.mGet(dynKeys).catch(() => null),
    ]);
    const dynById = new Map();
    if (dynVals) candidates.forEach((c, i) => dynById.set(String(c.id), dynVals.slice(i * 4, i * 4 + 4)));

    const scoredCandidates = await Promise.all(candidates.map(async c => {
        const earnerProfile = earnerProfileMap.get(String(c.id)) || null;
        if (!earnerProfile) return null;

        const earnerBase = eligibleRows.get(String(c.id));
        if (!earnerBase) return null;
        const earnerStats = statsMap.get(String(c.id)) || null;
        const earnerFull = {
            ...earnerProfile, ...earnerBase, eqsScore: eqsById.get(c.id) ?? 0.5,
            _stats: earnerStats, _globals: statsGlobals, _surface: surface,
            _dyn: dynById.get(String(c.id)) || null,
        };

        // Priority earner bypassed the surface queue — enforce surface availability + use her own language
        if (c._outsideQueue) {
            if (!isEarner(earnerFull.gender) || !eligibleSurfaces(earnerFull).includes(surface)) return null;
            c.lang = normalizeLanguage(earnerFull.language);
        }

        if (priorityConnect && earnerFull.premium_tier !== 'premium') return null;

        const purposePass = getPurposePass(payerPurpose, earnerFull.purpose, payerMoodTag, earnerFull.mood_tag);
        if (purposePass === null) return null; // hard incompatibility (future use)

        const { score: compatScore, breakdown } = await computeCompatibilityScore(
            payerProfile, earnerFull, queueDepth, payerMoodTag,
            { purpose: payerPurpose, purposePass, city: payerCity, localities: payerLocalities, bucketLang: c.lang }
        );

        return {
            ...c, isSafeMode: !!earnerProfile.safe_mode, compatScore, scoreBreakdown: breakdown, purposePass,
            earner_tier: earnerFull.earner_tier || 'starter', // for fairness tracking (loaded by loadEarnerData)
        };
    }));

    const valid = scoredCandidates.filter(Boolean);
    if (!valid.length) return { candidates: [], supplyCount };

    // Every payer in a bucket sees the same scores, so without noise they all ring the same few earners.
    // The jitter only reorders earners within MM.RANK_JITTER_PTS of each other: mood, purpose, city and
    // daily-floor gaps are larger.
    for (const c of valid) {
        c.noise = -MV2.GUMBEL_TEMPERATURE * Math.log(-Math.log(Math.random() || Number.MIN_VALUE));
        c.rankScore = c.compatScore + c.noise;
    }
    {
        const tau = MV2.GUMBEL_TEMPERATURE;
        const maxS = Math.max(...valid.map(c => c.compatScore));
        const exps = valid.map(c => Math.exp((c.compatScore - maxS) / tau));
        const z = exps.reduce((a, b) => a + b, 0);
        valid.forEach((c, i) => { c.propensity = exps[i] / z; });
    }
    // — 2-pass taste-loosening ————————————————————————————————
    // Pass 1: earners matching at least one thing the payer asked for (vibe, purpose,
    //         preferred city) or sharing their mother tongue (plus any referral-priority earner),
    //         sorted by score.
    // Pass 2: all earners sorted by score (auto-loosens when pass 1 yields nothing).
    // Safe-mode earners rank alongside everyone else — no deferral.
    const tastePools = escTier >= 2 ? [valid] : [
        valid.filter(c => {
            const b = c.scoreBreakdown || {};
            return c._isPriority || b.mood > 0 || b.mother_tongue > 0 || b.purpose >= 20 || b.city >= 15;
        }),
        valid,
    ];

    for (const pool of tastePools) {
        if (!pool.length) continue;
        const fairSorted = v2Sort(pool);
        if (fairSorted.length > 0) {
            await recordOffers(fairSorted, surface, language);
            return { candidates: fairSorted, supplyCount, scored: valid };
        }
    }

    return { candidates: [], supplyCount };
}

// Favorite earner (most matchmaking calls with this payer) and whether today's cap still allows her.
async function loadFavorite(payerUserId) {
    const { rows } = await pgPool.query(
        `SELECT cs.receiver_uuid::text AS earner_uuid,
                COALESCE(dc.connect_count, 0) AS connects_today
           FROM (
               SELECT receiver_uuid
                 FROM call_sessions
                WHERE caller_uuid = $1 AND mode = 'matchmaking' AND receiver_uuid IS NOT NULL
                GROUP BY receiver_uuid ORDER BY COUNT(*) DESC LIMIT 1
           ) cs
           LEFT JOIN payer_daily_earner_connects dc
             ON dc.payer_uuid = $1 AND dc.earner_uuid = cs.receiver_uuid AND dc.connect_date = CURRENT_DATE`,
        [payerUserId]
    );
    const favoriteEarnerId = rows[0]?.earner_uuid || null;
    const favoriteConnectsToday = rows[0]?.connects_today || 0;
    return {
        favoriteEarnerId,
        favoriteEligible: favoriteEarnerId !== null && favoriteConnectsToday < MM.FAVORITE_DAILY_CAP,
    };
}

// Find and atomically reserve up to N earners simultaneously.
// Returns { callId, reservedEarners: [{earnerId, earnerRow, earnerLang}] } or null.
async function findAndReserveNEarners(payerSocket, surface, language, crossLanguage, N = MM.RING_GROUP_SIZE) {
    const payerUserId = payerSocket.data.userId;

    // Favorite + daily cap can't change mid-search (a connect ends the search), so look them up once
    // per search. A failed lookup isn't cached; the next round tries again.
    const sessionId = payerSocket.data.matchSessionId;
    let fav = payerSocket.data.favoriteCache;
    if (!fav?.sessionId || fav.sessionId !== sessionId) {
        fav = await loadFavorite(payerUserId).catch(() => null);
        if (fav && sessionId) payerSocket.data.favoriteCache = { ...fav, sessionId };
    }
    const favoriteEarnerId = fav?.favoriteEarnerId ?? null;
    const favoriteEligible = fav?.favoriteEligible ?? false;

    const { candidates, supplyCount, scored } = await buildFilteredCandidates(
        payerSocket, surface, language, crossLanguage, { favoriteEarnerId, favoriteEligible }
    );
    payerSocket.data.lastSupplyCount = supplyCount;
    if (!candidates.length) return null;

    if (surface !== 'chat') {
        const plan = await applyTickPlan(payerSocket, surface, candidates);
        if (plan === 'wait') { payerSocket.data.retrySoonMs = MV2.FIRST_PLAN_WAIT_MS; return null; }
        if (!candidates.length) return null;
    }

    // With scarce supply, holding several earners for one payer leaves the other payers with nobody:
    // ring roughly this payer's share of the free earners, between 1 and N.
    const waitingPayers = parseInt(
        await redisClient.get(`matchmaking:bucket:depth:${surface}:${normalizeLanguage(language)}`).catch(() => null), 10
    ) || 1;
    const ringSize = Math.max(1, Math.min(N, Math.floor(supplyCount / waitingPayers)));

    // Move favorite to front of candidate list if she's in the pool and eligible
    if (favoriteEligible) {
        const favIdx = candidates.findIndex(c => c.id === favoriteEarnerId);
        if (favIdx > 0) {
            const [favEntry] = candidates.splice(favIdx, 1);
            candidates.unshift(favEntry);
        }
    }

    // Referral priority outranks the favorite: first match goes to the referral partner
    const prioIdx = candidates.findIndex(c => c._isPriority);
    if (prioIdx > 0) {
        const [prio] = candidates.splice(prioIdx, 1);
        candidates.unshift(prio);
    }

    const callId         = generateCallId();
    const reservedEarners = [];

    // Attempt NX reservations in scored order until N succeed.
    // Each window holds exactly as many candidates as slots remain, so every candidate in it
    // would also have been tried one-by-one — same outcome, one round-trip per window.
    let next = 0;
    while (reservedEarners.length < ringSize && next < candidates.length) {
        const window = candidates.slice(next, next + (ringSize - reservedEarners.length));
        next += window.length;

        const reservedFlags = await Promise.all(window.map(c => reserveEarner(c.id, payerSocket.id, callId)));
        const results = await Promise.all(window.map(async ({ id: earnerId, lang: earnerLang, compatScore, scoreBreakdown }, i) => {
            if (!reservedFlags[i]) return null; // another payer won the race for this earner

            // Write per-earner ringing key for reconnect ring-restore
            const [, earnerRow] = await Promise.all([
                redisClient.set(
                    `matchmaking:earner:ringing:${earnerId}`,
                    JSON.stringify({ callId, payerSocketId: payerSocket.id, ringStarted: Date.now() }),
                    { EX: 20 }
                ).catch(() => {}),
                loadEarnerData(earnerId).catch(() => null),
            ]);
            if (!earnerRow) {
                // Both keys carry a 20s TTL, so a failed delete only delays her return to the pool.
                await redisClient.del([`matchmaking:earner:active:${earnerId}`, `matchmaking:earner:ringing:${earnerId}`])
                    .catch(err => console.error(`[matchmaking] release of vanished earner ${earnerId} failed:`, err.message));
                return null;
            }
            return { earnerId, earnerRow, earnerLang, compatScore, scoreBreakdown };
        }));
        for (const r of results) if (r) reservedEarners.push(r);
    }

    if (!reservedEarners.length) return null;

    // Place an atomic coin hold (ledger row keyed by this round's callId) before committing.
    const rateLock     = payerSocket.data.rateLock;
    const coinsPerMin  = rateLock?.coinsPerMin || (await payerPricing.lockedRate(pgPool, surface, 'standard')).coinsPerMin;
    const minCoins     = coinsPerMin * featureFlags.MIN_SESSION_MINUTES;
    // One hold per search: an unanswered round's hold is released before this round's is placed.
    if (payerSocket.data.coinHoldCallId) {
        await coinHolds.releaseQuietly(pgPool, payerSocket.data.coinHoldCallId, 'mm-round');
        payerSocket.data.coinHoldCallId = null;
    }
    const { holdPlaced, holdAmount } = await placeMatchHold(payerUserId, callId, minCoins);
    if (!holdPlaced) {
        // Payer balance insufficient — release all reservations and abort.
        await Promise.all(reservedEarners.map(e => releaseReservation(e.earnerId, callId).catch(() => {})));
        payerSocket.emit('matchmaking:insufficient_balance', {
            required: minCoins,
            coinsPerMin,
            surface,
        });
        payerSocket.data.holdFailed = true; // tells the poll loop to end the search instead of retrying
        return null;
    }
    payerSocket.data.coinHoldCallId = holdAmount > 0 ? callId : null;

    // Persist single call_sessions row with NULL receiver_uuid (winner unknown yet)
    try {
        // Close this payer's leftover unanswered rows first: uq_call_sessions_payer_ringing_mm allows one.
        const { rows: leftovers } = await pgPool.query(
            `UPDATE call_sessions SET status='missed', ended_at=NOW()
              WHERE caller_uuid=$1 AND status='ringing' AND mode='matchmaking' AND receiver_uuid IS NULL
              RETURNING id`,
            [payerUserId]
        );
        for (const { id } of leftovers) await coinHolds.releaseQuietly(pgPool, id, 'mm-leftover');
        await pgPool.query(
            `INSERT INTO call_sessions(id, caller_uuid, receiver_uuid, call_type, mode, ring_earner_ids, locked_rate_coins)
             VALUES($1,$2,NULL,$3,'matchmaking',$4,$5) ON CONFLICT(id) DO NOTHING`,
            [callId, payerUserId, surface, reservedEarners.map(e => e.earnerId), coinsPerMin]
        );
    } catch (err) {
        console.error('[matchmaking:ring-group] Failed to persist call session:', err.message);
        await Promise.all(reservedEarners.map(e => releaseReservation(e.earnerId, callId).catch(() => {})));
        await coinHolds.releaseQuietly(pgPool, callId, 'mm-persist-failed');
        payerSocket.data.coinHoldCallId = null;
        return null;
    }

    // Write ring group metadata key
    await redisClient.set(
        `matchmaking:call:${callId}`,
        JSON.stringify({
            payerSocketId: payerSocket.id,
            payerUserId,
            earnerId:  reservedEarners[0].earnerId,  // backward compat field
            earnerIds: reservedEarners.map(e => e.earnerId),
            surface,
            lang:      reservedEarners[0].earnerLang,
            reservedAt: Date.now(),
            ringGroup: true,
            scarcityMode: supplyCount < MM.SCARCITY_THRESHOLD,
        }),
        { EX: 120 }
    );

    // Remove winning-earner candidates from audio+video sorted sets so they don't
    // get re-matched for another call while this ring group is pending.
    if (surface === 'audio' || surface === 'video') {
        await Promise.all(
            reservedEarners.map(e =>
                dequeueEarnerFromSurfaces(e.earnerId, e.earnerLang, ['audio', 'video']).catch(() => {})
            )
        );
    }

    // NOTE: incrementMatchCounters is intentionally deferred to accept time (winner only).

    await logDecision({
        callId, payerUserId, surface, language, supplyCount, waitingPayers, ringSize,
        slate: candidates, scored: scored || candidates,
        rungIds: new Set(reservedEarners.map(e => String(e.earnerId))),
        coinsPerMin: payerSocket.data.rateLock?.coinsPerMin,
    });

    return { callId, reservedEarners };
}

// — Rate Locking Helpers ———————————————————————————————————————————

// Minimum balance required to enter queue: at least 1 minute at the locked rate.

async function getDemandBand(surface, language) {
    const key = `matchmaking:bucket:depth:${surface}:${normalizeLanguage(language)}`;
    const depth = parseInt(await redisClient.get(key).catch(() => '0'), 10) || 0;
    return depth >= featureFlags.SURGE_DEPTH_THRESHOLD ? 'surge' : 'standard';
}

// Coins/min that would be locked for a new search right now, price boost windows included.
async function getLockedRate(surface, demandBand) {
    return (await payerPricing.lockedRate(pgPool, surface, demandBand)).coinsPerMin;
}

async function lockPayerRate(userId, surface, demandBand, coinsPerMin, deadlineTtlSecs, priceMultiplier = 1) {
    await redisClient.set(
        `matchmaking:rate_lock:${userId}`,
        JSON.stringify({ surface, demandBand, coinsPerMin, priceMultiplier }),
        { EX: deadlineTtlSecs + 30 }
    ).catch(() => {});
}

async function getLockedRateForPayer(userId) {
    const raw = await redisClient.get(`matchmaking:rate_lock:${userId}`).catch(() => null);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
}

// Holds the paid-coin part of one minute for this ring (owner decision 2: promo coins count toward the
// minute, so only the shortfall the promo does not cover is held). Fails closed: a DB error places no hold.
// Returns { holdPlaced, holdAmount }.
async function placeMatchHold(payerUserId, callId, minCoins) {
    try {
        const { rows: [u] } = await pgPool.query(
            'SELECT promotional_coin_balance FROM users WHERE uuid = $1', [payerUserId]
        );
        if (!u) return { holdPlaced: false, holdAmount: 0 };
        const holdAmount = Math.max(0, minCoins - (Number(u.promotional_coin_balance) || 0));
        const holdPlaced = await coinHolds.acquire(pgPool, { callId, userId: payerUserId, amount: holdAmount });
        return { holdPlaced, holdAmount };
    } catch (err) {
        console.error(`[matchmaking] coin hold failed for payer=${payerUserId} call=${callId}:`, err.message);
        return { holdPlaced: false, holdAmount: 0 };
    }
}

// Releases a ring's hold by callId (idempotent via the coin_holds ledger). Never rejects.
function releaseCoinHold(callId, tag = 'mm') {
    return coinHolds.releaseQuietly(pgPool, callId, tag);
}

// — Payer Queue Redis State ————————————————————————————————————————

async function savePayerQueueState(userId, surface, language, crossLanguage, deadline, sessionId, socket) {
    const ttl = Math.ceil((deadline - Date.now()) / 1000) + 30;
    if (ttl <= 0) return;
    const rateLock = socket?.data?.rateLock || null;
    await redisClient.set(
        `matchmaking:payer:queue:${userId}`,
        JSON.stringify({
            surface,
            language,
            crossLanguage: !!crossLanguage,
            deadline,
            sessionId,
            purpose:     socket?.data?.purposeTag  || 'open',
            mood:        socket?.data?.moodTag     || null,
            prefLang:    socket?.data?.prefLanguage || null,
            prefCity:    socket?.data?.prefCity    || null,
            prefLocalities: socket?.data?.prefLocalities || [],
            demandBand:  rateLock?.demandBand      || 'standard',
            coinsPerMin: rateLock?.coinsPerMin     || null,
            priceMultiplier: rateLock?.priceMultiplier || 1,
        }),
        { EX: ttl }
    ).catch(() => {});
}

async function clearPayerQueueState(userId) {
    // Queue state + rate lock in one DEL
    await redisClient.del([`matchmaking:payer:queue:${userId}`, `matchmaking:rate_lock:${userId}`]).catch(() => {});
}

// Safety TTL for bucket depth counters, refreshed on every increment: longest payer queue
// lifetime (max surface timeout + 30s queue-state grace) plus margin. If no payer has joined
// for this long, every counted payer has left, so a leaked (never-decremented) count self-heals.
const bucketDepthTtlSecs = () => Math.max(...Object.values(surfaceTimeouts())) + 30 + 60;

async function incrementBucketDepth(surface, language) {
    const key = `matchmaking:bucket:depth:${surface}:${normalizeLanguage(language)}`;
    const admitted = await redisClient.eval(BUCKET_INCR_LUA, {
        keys:      [key],
        arguments: [String(MM.BUCKET_CAP), String(bucketDepthTtlSecs())],
    }).catch(() => 1); // Redis failure: admit (matches previous fail-open behaviour)
    return admitted === 1;
}

async function decrementBucketDepth(surface, language) {
    const key = `matchmaking:bucket:depth:${surface}:${normalizeLanguage(language)}`;
    await redisClient.eval(BUCKET_DECR_LUA, { keys: [key] }).catch(() => {});
}

// socket.data.depthCounted tracks whether this payer currently holds a bucket slot, so every
// exit path releases it exactly once and a resumed search (after a ring) takes it back.
function uncountPayerDepth(payerSocket, surface, language) {
    if (!payerSocket.data.depthCounted) return;
    payerSocket.data.depthCounted = false;
    const b = payerSocket.data.depthBucket;
    payerSocket.data.depthBucket = null;
    decrementBucketDepth(b?.surface || surface, b?.language || language).catch(() => {});
}

// — Payer Preferences ——————————————————————————————————————————————

// Client prefs payload (matchmaking:join / matchmaking:update_prefs) → socket.data fields.
function parsePayerPrefs({ crossLanguage, purpose, mood, language, city, localities } = {}) {
    const cleanPlace = (v) => (typeof v === 'string' ? v.trim().slice(0, 60) : '');
    const lang = typeof language === 'string' ? language.trim() : '';
    const prefCity = cleanPlace(city);
    const keepCity = prefCity && prefCity.toLowerCase() !== 'anywhere';
    return {
        crossLanguage: !!crossLanguage,
        purposeTag:    VALID_PURPOSES.includes(purpose) ? purpose : 'open',
        moodTag:       VALID_MOODS.includes(mood)       ? mood    : null,
        prefLanguage:  lang && lang.toLowerCase() !== 'any' ? lang : null,
        prefCity:      keepCity ? prefCity : null,
        prefLocalities: keepCity && Array.isArray(localities)
            ? localities.map(cleanPlace).filter(Boolean).slice(0, 5)
            : [],
    };
}

function applyPayerPrefs(payerSocket, prefs) {
    payerSocket.data.purposeTag     = prefs.purposeTag;
    payerSocket.data.moodTag        = prefs.moodTag;
    payerSocket.data.prefLanguage   = prefs.prefLanguage;
    payerSocket.data.prefCity       = prefs.prefCity;
    payerSocket.data.prefLocalities = prefs.prefLocalities;
    payerSocket.data._moodLoaded    = true;
}

// Chip-selected language if set, otherwise the payer's profile language.
function resolvePayerLanguage(payerSocket, prefLang) {
    return (prefLang && prefLang !== 'any')
        ? normalizeLanguage(prefLang)
        : normalizeLanguage(payerSocket.data.user?.language || 'english');
}

// True when the new prefs search a different earner pool than the running loop.
function prefsChangePool(payerSocket, prefs) {
    if (prefs.crossLanguage !== !!payerSocket.data.crossLanguage) return true;
    return !prefs.crossLanguage
        && resolvePayerLanguage(payerSocket, prefs.prefLanguage) !== payerSocket.data.matchLanguage;
}

// Mid-search preference change. Purpose, vibe, city and localities are read fresh by every poll,
// so they apply on the next round. A language change moves the payer to a different pool: the loop
// restarts with a fresh deadline and an empty skip set, keeping the rate lock. While earners are
// ringing the change is held and applied by startPayerQueue when the search resumes.
async function updatePayerPrefs(payerSocket, payload) {
    const userId = payerSocket.data.userId;
    const next   = parsePayerPrefs(payload);

    if (!activePayerQueues.has(userId)) {
        if (!payerSocket.data.pendingCallId) return { status: 'not_searching' };
        payerSocket.data.pendingPrefs = next;
        return { status: 'deferred' };
    }

    const surface = payerSocket.data.matchSurface;
    if (!prefsChangePool(payerSocket, next)) {
        applyPayerPrefs(payerSocket, next);
        await savePayerQueueState(
            userId, surface, payerSocket.data.matchLanguage, payerSocket.data.crossLanguage,
            payerSocket.data.matchDeadline, payerSocket.data.matchSessionId, payerSocket
        ).catch(() => {});
        return { status: 'applied', poolChanged: false };
    }

    const newLang = resolvePayerLanguage(payerSocket, next.prefLanguage);
    if (newLang !== payerSocket.data.matchLanguage && payerSocket.data.depthCounted) {
        const accepted = await incrementBucketDepth(surface, newLang).catch(() => true);
        if (!accepted) return { status: 'queue_full' };
        const old = payerSocket.data.depthBucket;
        decrementBucketDepth(old?.surface || surface, old?.language || payerSocket.data.matchLanguage).catch(() => {});
        payerSocket.data.depthBucket = { surface, language: newLang };
    }
    stopPayerQueue(userId);
    applyPayerPrefs(payerSocket, next);
    if (payerSocket.data.matchSessionId) {
        await redisClient.del(`matchmaking:skip:${payerSocket.data.matchSessionId}`).catch(() => {});
    }
    await startPayerQueue(payerSocket, surface, next.crossLanguage, null, { keepRateLock: true });
    return { status: 'applied', poolChanged: true };
}

// — Payer Matching Loop ————————————————————————————————————————————

async function startPayerQueue(payerSocket, surface, crossLanguage, existingDeadline = null, opts = {}) {
    const userId = payerSocket.data.userId;

    // A prefs change made while earners were ringing applies now that the search resumes.
    if (existingDeadline && payerSocket.data.pendingPrefs) {
        const next = payerSocket.data.pendingPrefs;
        payerSocket.data.pendingPrefs = null;
        const poolChanged = prefsChangePool(payerSocket, next);
        applyPayerPrefs(payerSocket, next);
        if (poolChanged) {
            if (payerSocket.data.matchSessionId) {
                await redisClient.del(`matchmaking:skip:${payerSocket.data.matchSessionId}`).catch(() => {});
            }
            crossLanguage    = next.crossLanguage;
            existingDeadline = null;
            opts = { ...opts, keepRateLock: true };
        }
        payerSocket.emit('matchmaking:prefs_updated', { status: 'applied', poolChanged });
    }
    if (!existingDeadline && !opts.keepRateLock) payerSocket.data.pendingPrefs = null;

    const effectiveLang = resolvePayerLanguage(payerSocket, payerSocket.data.prefLanguage);
    payerSocket.data.matchLanguage = effectiveLang;
    const language = effectiveLang;
    if (!payerSocket.data.depthCounted) {
        payerSocket.data.depthCounted = await incrementBucketDepth(surface, language).catch(() => false);
        if (payerSocket.data.depthCounted) payerSocket.data.depthBucket = { surface, language };
    }
    const abandon = () => {
        uncountPayerDepth(payerSocket, surface, language);
        clearPayerQueueState(userId).catch(() => {});
    };

    // On first queue join, load saved mood + purpose from payer's preferences.
    // On re-queue (earner declined / ring timeout), keep the existing socket values.
    // Naughty mode is loaded on its own: join and restore set _moodLoaded before we get here,
    // so it must not depend on that flag. Read on every fresh search and whenever it is unknown.
    const loadMood = !payerSocket.data._moodLoaded;
    if (loadMood || !existingDeadline || payerSocket.data.naughtyMode === undefined) {
        payerSocket.data._moodLoaded = true;
        const prof = await loadPayerProfile(userId).catch(() => null);
        if (loadMood) {
            if (!payerSocket.data.moodTag)    payerSocket.data.moodTag    = prof?.mood_preference || null;
            if (!payerSocket.data.purposeTag) payerSocket.data.purposeTag = prof?.purpose         || 'open';
        }
        if (prof) payerSocket.data.naughtyMode = featureFlags.NAUGHTY_MODE_ENABLED && !!prof.naughty_mode;
        else if (payerSocket.data.naughtyMode === undefined) payerSocket.data.naughtyMode = false;
    }
    if (!payerSocket.data.purposeTag) payerSocket.data.purposeTag = 'open';
    if (opts.priority !== undefined) payerSocket.data.priority = !!opts.priority;

    // A restored search (new socket after a reconnect) keeps the rate it was quoted.
    if (existingDeadline && !payerSocket.data.rateLock) {
        const saved = await getLockedRateForPayer(userId);
        if (saved?.coinsPerMin) payerSocket.data.rateLock = saved;
    }

    // Rate locking — computed once on first queue entry; preserved on re-queue.
    if (!existingDeadline) {
        // A mid-search language switch keeps the rate the payer was quoted.
        const kept        = opts.keepRateLock ? payerSocket.data.rateLock : null;
        const demandBand  = kept ? kept.demandBand : await getDemandBand(surface, payerSocket.data.matchLanguage || 'english');
        // Locked once for the whole search (price boost windows included): the quote never changes mid-search.
        const locked          = kept ? null : await payerPricing.lockedRate(pgPool, surface, demandBand);
        const coinsPerMin     = kept ? kept.coinsPerMin : locked.coinsPerMin;
        const priceMultiplier = kept ? (kept.priceMultiplier || 1) : locked.priceMultiplier;
        const minCoins    = coinsPerMin * featureFlags.MIN_SESSION_MINUTES;

        // Validate promo + spendable coins fund at least featureFlags.MIN_SESSION_MINUTES at the locked rate (owner decision 2).
        const { rows: balRows } = await pgPool.query(
            `SELECT (coin_balance - coin_hold) AS available, promotional_coin_balance AS promo,
                    (account_status = 'active' AND (banned_until IS NULL OR banned_until < NOW())) AS allowed
               FROM users WHERE uuid = $1`,
            [userId]
        ).catch(err => {
            console.error(`[matchmaking] queue balance check failed payer=${userId}:`, err.message);
            return { rows: [] };
        });
        const available = (parseInt(balRows[0]?.available ?? '0', 10) || 0) + (parseInt(balRows[0]?.promo ?? '0', 10) || 0);

        if (balRows[0] && balRows[0].allowed === false) {
            abandon();
            payerSocket.emit('matchmaking:safety_blocked', { reason: 'account_restricted', surface });
            return;
        }

        const funded = minimumBalanceCheck({
            rate: coinsPerMin,
            spendableRegular: parseInt(balRows[0]?.available ?? '0', 10) || 0,
            promoBalance: parseInt(balRows[0]?.promo ?? '0', 10) || 0,
        });
        if (!funded.ok) {
            abandon();
            payerSocket.emit('matchmaking:insufficient_balance', {
                required: minCoins,
                available,
                coinsPerMin,
                surface,
            });
            return;
        }

        // PSS gate — severe threshold blocks queue entry entirely
        const pss = await pssService.getPss(userId).catch(() => pssService.COLD_START_PSS);
        if (pss < featureFlags.PSS_SEVERE_THRESHOLD) {
            abandon();
            payerSocket.emit('matchmaking:safety_blocked', {
                reason: 'safety_score_too_low',
                surface,
            });
            return;
        }
        payerSocket.data.pss = pss;

        payerSocket.data.rateLock = { surface, demandBand, coinsPerMin, priceMultiplier };
        const timeout = surfaceTimeoutSecs(surface) || 60;
        await lockPayerRate(userId, surface, demandBand, coinsPerMin, timeout + 30, priceMultiplier);
    }

    const prev = activePayerQueues.get(userId);
    if (prev) prev.aborted = true;

    const controller = { aborted: false, surface, timer: null, backedOff: false, run: null };
    activePayerQueues.set(userId, controller);
    payerSocket.data.holdFailed = false;

    const timeout  = surfaceTimeoutSecs(surface) || 60;
    const deadline = existingDeadline || (Date.now() + timeout * 1000);
    payerSocket.data.matchDeadline = deadline;
    payerSocket.data.crossLanguage = crossLanguage;
    payerSocket.data.matchSurface  = surface;

    if (!payerSocket.data.matchSessionId) {
        payerSocket.data.matchSessionId = generateSessionId();
    }
    // Attempt counter — incremented each poll round to track dynamic window sizing
    if (!existingDeadline) {
        payerSocket.data.matchAttempts       = 0;
        payerSocket.data._nearTimeoutEmitted = false;
        payerSocket.data.idleRounds          = 0;
        payerSocket.data.planWaited          = false;
    }

    await savePayerQueueState(userId, surface, language, crossLanguage, deadline, payerSocket.data.matchSessionId, payerSocket).catch(() => {});

    if (!existingDeadline) {
        const rl = payerSocket.data.rateLock;
        payerSocket.emit('matchmaking:queued', {
            surface,
            language:        crossLanguage ? 'any' : language,
            timeoutSeconds:  timeout,
            demandBand:      rl?.demandBand || 'standard',
            coinsPerMin:     rl?.coinsPerMin || null,
            priceMultiplier: rl?.priceMultiplier || 1,
        });
        if (surface !== 'chat') {
            checkAdmission(payerSocket, surface, language, timeout)
                .catch(err => console.error('[matchmaking:admission]', err.message));
        }
    }

    const run = async () => {
        if (controller.aborted || !payerSocket.connected) return;

        const nowMs         = Date.now();
        const remainingMs   = deadline - nowMs;
        const attemptsUsed  = payerSocket.data.matchAttempts || 0;
        payerSocket.data.matchAttempts = attemptsUsed + 1;

        if (remainingMs <= 0) {
            payerSocket.emit('matchmaking:timeout', { surface, reason: 'budget_exhausted' });
            await redisClient.set(
                `matchmaking:notify:${userId}:${surface}:${crossLanguage ? 'any' : normalizeLanguage(language)}`,
                payerSocket.id,
                { EX: 3600 }
            ).catch(() => {});
            logMatchEvent({
                payerId: userId, earnerId: null, callId: null, surface, language,
                outcome: 'timeout', waitSeconds: searchWaitSeconds(payerSocket, surface),
            }).catch(() => {});
            activePayerQueues.delete(userId);
            clearPayerQueueState(userId).catch(() => {});
            uncountPayerDepth(payerSocket, surface, language);
            cleanupPayerSession(payerSocket);
            return;
        }

        // Emit progress so payer UI can show a live indicator
        payerSocket.emit('matchmaking:progress', {
            surface,
            attemptsUsed,
            budgetRemainingMs: remainingMs,
            coinsPerMin: payerSocket.data.rateLock?.coinsPerMin || null,
            priceMultiplier: payerSocket.data.rateLock?.priceMultiplier || 1,
            supplyCount: payerSocket.data.lastSupplyCount ?? null,
        });

        // Near-timeout: warn payer with enough lead time for a consent-based extension
        if (remainingMs < (MM.NEAR_TIMEOUT_SECS * 1000) && !payerSocket.data._nearTimeoutEmitted) {
            payerSocket.data._nearTimeoutEmitted = true;
            payerSocket.emit('matchmaking:near_timeout', { surface, budgetRemainingMs: remainingMs });
        }

        // Dynamic ring window: min(15s, remaining/2) with a floor of 5s
        const ringWindowMs = Math.max(4_000, Math.min(MV2.SEQ_RING_MS[surface] || 8_000, remainingMs - 500));

        try {
            // Ring group of N earners simultaneously
            const result = await findAndReserveNEarners(payerSocket, surface, language, crossLanguage, 1);

            // Search was cancelled or restarted with new prefs while this round was reserving.
            if (controller.aborted) {
                if (result) {
                    redisClient.del(`matchmaking:call:${result.callId}`).catch(() => {});
                    markCallMissed(result.callId);
                    for (const { earnerId } of result.reservedEarners) {
                        releaseLoserEarner(String(earnerId), result.callId).catch(() => {});
                    }
                    // This round's hold was placed after the cancel released the previous one.
                    releaseCoinHold(result.callId, 'mm-aborted-round');
                    if (payerSocket.data.coinHoldCallId === result.callId) payerSocket.data.coinHoldCallId = null;
                }
                return;
            }

            // The coin hold failed this round: the insufficient_balance event is already sent, so end
            // the search instead of retrying every poll.
            if (!result && payerSocket.data.holdFailed) {
                payerSocket.data.holdFailed = false;
                activePayerQueues.delete(userId);
                clearPayerQueueState(userId).catch(() => {});
                uncountPayerDepth(payerSocket, surface, language);
                cleanupPayerSession(payerSocket);
                return;
            }

            if (result) {
                const { callId, reservedEarners } = result;
                activePayerQueues.delete(userId);
                clearPayerQueueState(userId).catch(() => {});
                uncountPayerDepth(payerSocket, surface, language);

                // Tell payer we're ringing earners (state between queued and matched)
                payerSocket.emit('matchmaking:ringing', {
                    surface,
                    earnerCount: reservedEarners.length,
                });

                // Ring all earners simultaneously
                const payerUser    = payerSocket.data.user;
                const payerMoodTag = payerSocket.data.moodTag || null;
                for (const { earnerId, earnerLang, compatScore, scoreBreakdown } of reservedEarners) {
                    io.to(`user:${earnerId}`).emit('call:initiate', {
                        callId,
                        callerId:      userId,
                        receiverId:    String(earnerId),
                        callType:      surface,
                        mode:          'matchmaking',
                        isAnonymous:   false,
                        callerName:    payerUser?.name             || 'Someone',
                        callerPicture: payerUser?.profile_picture || null,
                        payerMoodTag,
                        payerMoodLabel: payerMoodTag ? (MOOD_LABELS[payerMoodTag] || payerMoodTag) : null,
                        ringGroup:     true,
                        groupSize:     reservedEarners.length,
                        ringDismissMs: ringWindowMs,
                    });
                    // Web push fallback — reaches earner even if their tab is backgrounded
                    pushService.sendCallPush(earnerId, {
                        callerName: payerUser?.name || 'Someone',
                        callType:   surface,
                        callId,
                        callerId:   userId,
                    }, redisClient).catch(() => {});

                    logMatchEvent({
                        payerId:            userId,
                        earnerId:           String(earnerId),
                        callId,
                        surface,
                        language:           earnerLang,
                        outcome:            'ring_initiated',
                        waitSeconds:        Math.floor((Date.now() - (deadline - timeout * 1000)) / 1000),
                        compatibilityScore: compatScore,
                        scoreBreakdown,
                    }).catch(() => {});
                }

                redisClient.zAdd(RING_DEADLINES_KEY, [{ score: Date.now() + ringWindowMs + MV2.RING_DEADLINE_GRACE_MS, value: callId }]).catch(() => {});
                redisClient.hDel(`mm:plan:${surface}`, String(userId)).catch(() => {});
                const ringTimer = setTimeout(async () => {
                    redisClient.zRem(RING_DEADLINES_KEY, callId).catch(() => {});
                    // Close the ring atomically: from here a late accept loses the race, so it can
                    // never match this payer after the search has moved on.
                    let closed;
                    try { closed = await closeRing(callId, RING_CLOSED_TIMEOUT); } catch (err) {
                        // Redis state is unknown: do not mark missed or requeue earners.
                        // Clear payer socket state so the payer isn't stuck waiting, then let
                        // the orphan sweeper reconcile Postgres and earner queues within ~90s.
                        console.error('[matchmaking:ring-timeout] closeRing Redis error — deferring to orphan sweeper:', err.message);
                        if (payerSocket.data.acceptTimer === ringTimer) payerSocket.data.acceptTimer = null;
                        if (payerSocket.data.pendingCallId === callId) {
                            payerSocket.data.pendingCallId    = null;
                            payerSocket.data.pendingEarnerIds = null;
                        }
                        payerSocket.emit('matchmaking:timeout', { surface, reason: 'redis_error' });
                        return;
                    }
                    if (!closed) return; // winner accepted — they handled everything
                    if (payerSocket.data.acceptTimer === ringTimer) payerSocket.data.acceptTimer = null;
                    if (payerSocket.data.pendingCallId === callId) {
                        payerSocket.data.pendingCallId    = null;
                        payerSocket.data.pendingEarnerIds = null;
                    }
                    markCallMissed(callId);
                    logMatchEvent({
                        payerId: userId, earnerId: null, callId, surface, language,
                        outcome: 'missed', waitSeconds: searchWaitSeconds(payerSocket, surface),
                    }).catch(() => {});

                    // No winner — process each earner that genuinely didn't answer (earners in parallel)
                    await Promise.all(reservedEarners.map(async ({ earnerId }) => {
                        const [activeVal, missStr] = await Promise.all([
                            redisClient.get(`matchmaking:earner:active:${earnerId}`).catch(() => null),
                            redisClient.get(`earner:miss_streak:${earnerId}`).catch(() => null),
                        ]);
                        // Still holds our reservation = genuine no-answer
                        if (activeVal && activeVal.includes(payerSocket.id)) {
                            matchStats.recordRingSignal(String(earnerId), 'miss', surface).catch(() => {});
                            // For 3rd miss: write earner:rest BEFORE releasing, so guardedSystemEnqueue
                            // sees the rest key and blocks re-enqueue atomically (B11 race fix).
                            // Peek at miss count first to know if this will be the 3rd miss.
                            const peekMissCount = parseInt(missStr || '0', 10) || 0;
                            const willAutoPause = (peekMissCount + 1) >= MM.EARNER_REST_TRIGGER;
                            if (willAutoPause) {
                                // Write rest key before releaseLoserEarner so the guard sees it
                                await redisClient.set(`earner:rest:${earnerId}`, '1', { EX: MM.EARNER_REST_SECONDS })
                                    .catch(err => console.error(`[miss] pre-release rest write failed earner=${earnerId}:`, err.message));
                            }

                            // Compare-and-delete: only release if the key still holds OUR reservation.
                            // If the earner accepted since the GET, claimCallWinner overwrote it with
                            // the callId — a plain DEL would strip the winner's active-call guard.
                            const released = await redisClient.eval(RELEASE_IF_MATCH_LUA, {
                                keys:      [`matchmaking:earner:active:${earnerId}`],
                                arguments: [activeVal],
                            });
                            if (!released) {
                                if (willAutoPause) await redisClient.del(`earner:rest:${earnerId}`).catch(() => {});
                                await addToSkipSet(payerSocket, earnerId);
                                return;
                            }
                            await redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {});
                            // Notify earner ring ended
                            io.to(`user:${earnerId}`).emit('call:ring_end', { callId, reason: 'timeout' });

                            // No late-winner re-check needed: the ring was closed above, so no claim can succeed.
                            // Earner notifications go via the user:{id} room (no socket-id lookup)
                            await handleEarnerNoAnswer(earnerId, null, callId).catch(() => {});
                            // handleEarnerNoAnswer handles re-enqueue (via guardedSystemEnqueue) for misses 1+2
                            // and auto-pause (no re-enqueue) for miss 3+.
                        }
                        await addToSkipSet(payerSocket, earnerId);
                    }));

                    if (!controller.aborted && payerSocket.connected) {
                        payerSocket.emit('matchmaking:still_searching', { surface });
                        await startPayerQueue(payerSocket, surface, crossLanguage, deadline);
                    }
                }, ringWindowMs);

                payerSocket.data.acceptTimer      = ringTimer;
                payerSocket.data.pendingCallId    = callId;
                payerSocket.data.pendingEarnerIds = reservedEarners.map(e => e.earnerId);
                return; // loop paused — waiting for earner accept or ring timeout
            }
            // No candidates available in this poll round — check if skip set has exhausted the pool
            if (!result) {
                const [skipCount, poolSize] = await Promise.all([
                    redisClient.sCard(`matchmaking:skip:${payerSocket.data.matchSessionId}`).catch(() => 0),
                    redisClient.zCard(`matchmaking:${surface}:${normalizeLanguage(language)}`).catch(() => 99),
                ]);
                const poolExhausted = skipCount > 0 && skipCount >= poolSize;

                if (poolExhausted) {
                    payerSocket.emit('matchmaking:timeout', { surface, reason: 'pool_exhausted' });
                    logMatchEvent({
                        payerId: userId, earnerId: null, callId: null, surface, language,
                        outcome: 'timeout', waitSeconds: searchWaitSeconds(payerSocket, surface),
                    }).catch(() => {});
                    activePayerQueues.delete(userId);
                    clearPayerQueueState(userId).catch(() => {});
                    uncountPayerDepth(payerSocket, surface, language);
                    cleanupPayerSession(payerSocket);
                    return;
                }
            }
        } catch (err) {
            console.error('[matchmaking:loop] Error:', err.message);
        }

        // Back off while the pool has nobody to offer (2s, 4s, then 8s) and reset once supply appears.
        // Never sleep past the near-timeout warning or the deadline.
        payerSocket.data.idleRounds = payerSocket.data.lastSupplyCount ? 0 : (payerSocket.data.idleRounds || 0) + 1;
        const backoffMs = Math.min(MATCH_POLL_MAX_MS, MATCH_POLL_INTERVAL_MS * 2 ** Math.max(0, payerSocket.data.idleRounds - 1));
        const leftMs    = deadline - Date.now();
        const wakeMs    = leftMs > (MM.NEAR_TIMEOUT_SECS * 1000) ? leftMs - (MM.NEAR_TIMEOUT_SECS * 1000) : leftMs;
        // Payers past the first 2 s step are woken early by announceSupply when an earner joins.
        controller.backedOff = payerSocket.data.idleRounds >= 2;
        const soonMs = payerSocket.data.retrySoonMs || 0;
        payerSocket.data.retrySoonMs = 0;
        controller.timer = setTimeout(() => { controller.timer = null; run(); },
            Math.max(0, Math.min(soonMs || backoffMs, wakeMs)));
    };

    controller.run = run;
    run();
}

function stopPayerQueue(userId) {
    for (const s of ['audio', 'video']) redisClient.hDel(`mm:plan:${s}`, String(userId)).catch(() => {});
    const ctrl = activePayerQueues.get(userId);
    if (ctrl) {
        ctrl.aborted = true;
        activePayerQueues.delete(userId);
    }
}

// Payer left while earners were still ringing: close the ring, end each earner's ring and put her
// back in the pool. Reservations are compare-and-deleted, so an earner who has just accepted keeps
// her claim (onEarnerAccept then sees the payer gone and releases her itself).
async function releaseRingingEarners(payerSocketId, callId, earnerIds, reason = 'payer_cancelled') {
    await closeRing(callId, RING_CLOSED_CANCELLED);
    markCallMissed(callId);
    await Promise.all(earnerIds.map(async (id) => {
        const earnerId = String(id);
        const released = await releaseReservation(earnerId, callId);
        if (!released) return;
        redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {});
        io?.to(`user:${earnerId}`).emit('call:ring_end', { callId, reason });
        const freshData = await loadEarnerData(earnerId).catch(() => null);
        if (!freshData) return;
        await guardedSystemEnqueue(freshData).catch(() => {});
    }));
}

function cleanupPayerSession(payerSocket) {
    if (payerSocket.data.acceptTimer) {
        clearTimeout(payerSocket.data.acceptTimer);
        payerSocket.data.acceptTimer = null;
    }
    // Mid-ring: release the earners still ringing for this search (A18)
    if (payerSocket.data.pendingCallId && payerSocket.data.pendingEarnerIds?.length) {
        releaseRingingEarners(payerSocket.id, payerSocket.data.pendingCallId, payerSocket.data.pendingEarnerIds)
            .catch(err => console.error('[matchmaking:cleanup] ring release:', err.message));
    }
    // Mid-match (consent hold or finalising): end the winner's wait; the search is not resumed
    const pending = payerSocket.data.pendingAck?.callId ? pendingMatches.get(payerSocket.data.pendingAck.callId) : null;
    if (pending) {
        abortMatch(pending, 'payer_cancelled')
            .catch(err => console.error('[matchmaking:cleanup] match abort:', err.message));
    }
    payerSocket.data.pendingAck = null;
    if (payerSocket.data.matchSessionId) {
        redisClient.del(`matchmaking:skip:${payerSocket.data.matchSessionId}`).catch(() => {});
        payerSocket.data.matchSessionId = null;
    }
    // Release the search's unredeemed hold (a completed match hands its hold to the call — see completeMatch)
    if (payerSocket.data.coinHoldCallId) {
        releaseCoinHold(payerSocket.data.coinHoldCallId, 'mm-cleanup');
        payerSocket.data.coinHoldCallId = null;
    }
    payerSocket.data.rateLock         = null;
    payerSocket.data.matchDeadline    = null;
    payerSocket.data.pendingCallId    = null;
    payerSocket.data.pendingEarnerIds = null;
    payerSocket.data.pendingPrefs     = null;
}

async function addToSkipSet(payerSocket, earnerId) {
    const sessionId = payerSocket.data.matchSessionId;
    if (!sessionId) return;
    // MULTI: one round-trip, and the set can't be left without a TTL
    await redisClient.multi()
        .sAdd(`matchmaking:skip:${sessionId}`, String(earnerId))
        .expire(`matchmaking:skip:${sessionId}`, 600)
        .exec();
}

// — Earner Accept / Reject Handlers ————————————————————————————————

// Called from sockets/index.js when an earner fires call:accept on a matchmaking call.
// The payer is never sent call:accept for these: matchmaking:matched (emitted by completeMatch,
// after any consent hold) is the payer's signal to start media and send the offer.
// Returns { won, isMatchmaking, duplicate? } — duplicate = this earner already won from another tab.
async function onEarnerAccept(callId, earnerId, earnerSocketId = null) {
    const metaStr = await redisClient.get(`matchmaking:call:${callId}`).catch(() => null);
    if (!metaStr) return { won: false, isMatchmaking: false };

    let meta;
    try { meta = JSON.parse(metaStr); } catch { return { won: false, isMatchmaking: false }; }

    // — Ring group path — atomic Lua claim ————————————————————————

    // Reject late accepts (after ring window from ring start)
    try {
        const ringRaw = await redisClient.get(`matchmaking:earner:ringing:${earnerId}`).catch(() => null);
        if (ringRaw) {
            const { ringStarted } = JSON.parse(ringRaw);
            const ttl1Ms = (MV2.SEQ_RING_MS[meta.surface] || 8_000) + 2_000;
            if (Date.now() - ringStarted > ttl1Ms) {
                io.to(`user:${earnerId}`).emit('call:ring_end', { callId, reason: 'timeout' });
                // She already pressed accept: her UI is on "Connecting…"
                io.to(`user:${earnerId}`).emit('call:end', { callId, reason: 'timeout' });
                return { won: false, isMatchmaking: true };
            }
        }
    } catch { /* non-fatal */ }

    const won = await claimCallWinner(callId, earnerId);

    if (!won) {
        // Same earner accepting from a second tab: she is the winner — never release or re-queue her.
        const storedWinner = await redisClient.get(`matchmaking:call:${callId}:winner`).catch(() => null);
        if (storedWinner === String(earnerId)) return { won: false, isMatchmaking: true, duplicate: true };

        // This earner lost the race (or the ring was closed) — release, no miss penalty
        const reason = storedWinner === RING_CLOSED_TIMEOUT ? 'timeout'
            : storedWinner === RING_CLOSED_CANCELLED ? 'payer_cancelled' : 'call_taken';
        await Promise.all([
            releaseReservation(String(earnerId), callId),
            redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {}),
        ]);
        // She already pressed accept: end her "Connecting…" (she is not this call's receiver,
        // so her /calls/end is refused and bills nothing).
        io.to(`user:${earnerId}`).emit('call:end', { callId, reason });
        io.to(`user:${earnerId}`).emit('call:ring_end', { callId, reason });
        const freshData = await loadEarnerData(earnerId).catch(() => null);
        if (freshData) await guardedSystemEnqueue(freshData).catch(() => {});
        matchStats.recordRingSignal(String(earnerId), 'accept', meta.surface).catch(() => {});
        logMatchEvent({
            payerId: String(meta.payerUserId), earnerId: String(earnerId), callId, surface: meta.surface,
            language: meta.lang, outcome: 'lost_race',
        }).catch(() => {});
        return { won: false, isMatchmaking: true };
    }

    // — This earner won ————————————————————————————————————————
    matchStats.recordRingSignal(String(earnerId), 'accept', meta.surface).catch(() => {});
    const loserIds = (meta.earnerIds || []).map(String).filter(id => id !== String(earnerId));
    const entry = {
        callId,
        payerUserId:   String(meta.payerUserId),
        payerSocketId: meta.payerSocketId,
        earnerId:      String(earnerId),
        earnerSocketId,
        surface:       meta.surface,
        earnerLang:    meta.lang,
        loserIds,
        earnerRow:     null,
        needsNaughty:  false,
        stage:         'finalizing',
        timer:         null,
        done:          false,
    };

    // The payer must still be waiting on this exact ring. A cancel, disconnect or ring timeout
    // clears pendingCallId, and an accept landing after that must never produce matchmaking:matched.
    // Checked and claimed synchronously, so a cancel from here on finds the pending match.
    const payerSocket = io.sockets.sockets.get(meta.payerSocketId);
    if (!payerSocket?.connected || payerSocket.data.pendingCallId !== callId) {
        await abortMatch(entry, 'payer_cancelled');
        Promise.all(loserIds.map(id => releaseLoserEarner(id, callId))).catch(() => {});
        return { won: true, isMatchmaking: true, aborted: true };
    }
    clearTimeout(payerSocket.data.acceptTimer);
    payerSocket.data.acceptTimer      = null;
    payerSocket.data.pendingCallId    = null;
    payerSocket.data.pendingEarnerIds = null;
    payerSocket.data.pendingAck       = { callId, kind: 'finalizing' };
    pendingMatches.set(callId, entry);

    // Losers are released now in every path: whatever a consent hold decides, this payer won't ring them again.
    Promise.all(loserIds.map(id => releaseLoserEarner(id, callId))).catch(err =>
        console.error('[matchmaking:ring-group] loser release partial failure:', err.message)
    );

    // Independent winner-side writes — issued together (one pipeline round-trip)
    await Promise.all([
        redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {}),
        resetEarnerMisses(earnerId).catch(() => {}),
        redisClient.del(`earner:decline_streak:${earnerId}`).catch(() => {}),
        // Write in_call ONLY for the winning earner (2h TTL: a missed call-end can't block her forever)
        redisClient.set(`earner:dequeued_for:${earnerId}`, 'in_call', { EX: 7200 }).catch(() => {}),
        // Referral priority consumed once the payer connects with that earner
        redisClient.eval(RELEASE_IF_MATCH_LUA, {
            keys:      [`matchmaking:priority:${meta.payerUserId}`],
            arguments: [String(earnerId)],
        }).catch(() => {}),
    ]);

    const [earnerRow, earnerProf] = await Promise.all([
        loadEarnerData(earnerId).catch(() => null),
        loadEarnerProfile(earnerId).catch(() => null),
    ]);
    if (entry.done) return { won: true, isMatchmaking: true, aborted: true }; // payer cancelled meanwhile
    entry.earnerRow = earnerRow;

    // Safe/naughty consent holds are retired (the UI no longer shows them, so they only added a dead
    // 5-10s wait). startConsentHold/resolveConsent stay for the socket handlers until they are removed.
    await completeMatch(entry, earnerProf);
    return { won: true, isMatchmaking: true };
}

// — Match completion + consent holds ———————————————————————————————

function payerSocketOf(entry) {
    return io.sockets.sockets.get(entry.payerSocketId) || null;
}

// The match stops being pending (resolved, declined or aborted). Idempotent; first caller wins.
// Returns false if it had already been cleared.
function clearPendingMatch(entry) {
    if (entry.done) return false;
    entry.done = true;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    if (pendingMatches.get(entry.callId) === entry) pendingMatches.delete(entry.callId);
    const ps = payerSocketOf(entry);
    if (ps && ps.data.pendingAck?.callId === entry.callId) ps.data.pendingAck = null;
    redisClient.eval(RELEASE_IF_MATCH_LUA, {
        keys:      [`matchmaking:pending_ack:${entry.payerUserId}`],
        arguments: [entry.callId],
    }).catch(() => {});
    return true;
}

// Winner of a match that didn't go ahead: drop her guard for this call, clear the in_call marker
// written at accept, and return her to the queue through the guarded system path.
async function returnWinnerToPool(earnerId, callId) {
    await Promise.all([
        releaseEarner(earnerId, callId).catch(() => {}),
        redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {}),
        redisClient.eval(RELEASE_IF_MATCH_LUA, {
            keys:      [`earner:dequeued_for:${earnerId}`],
            arguments: ['in_call'],
        }).catch(() => {}),
    ]);
    const freshData = await loadEarnerData(earnerId).catch(() => null);
    if (!freshData) return;
    const queued = await guardedSystemEnqueue(freshData).catch(() => false);
    if (queued) io.to(`user:${earnerId}`).emit('matchmaking:state', { phase: 'searching', missCount: 0 });
}

// The payer left (cancelled, disconnected) or the call row closed before the match connected: end
// the winner's "Connecting…", mark the row missed and return her to the pool. The search is not resumed.
// Returns false if the match had already been resolved by someone else.
async function abortMatch(entry, reason) {
    if (!clearPendingMatch(entry)) return false;
    logMatchEvent({
        payerId: entry.payerUserId, earnerId: entry.earnerId, callId: entry.callId, surface: entry.surface,
        language: entry.earnerLang, outcome: 'cancelled',
    }).catch(() => {});
    await markCallMissed(entry.callId);
    // The match did not go ahead: its hold goes back to the payer (idempotent with socket cleanup).
    await releaseCoinHold(entry.callId, 'mm-abort');
    const ps = payerSocketOf(entry);
    if (ps && ps.data.coinHoldCallId === entry.callId) ps.data.coinHoldCallId = null;
    redisClient.del(`call:participants:${entry.callId}`).catch(() => {});
    io.to(`user:${entry.earnerId}`).emit('call:end', { callId: entry.callId, reason });
    await returnWinnerToPool(entry.earnerId, entry.callId);
    return true;
}

// Consent declined, or the winner left during a hold: as abortMatch, then the payer keeps searching
// (winner and losers skipped) or times out at the deadline.
async function declineMatch(entry, reason) {
    if (!(await abortMatch(entry, reason))) return;
    const payerSocket = payerSocketOf(entry);
    if (!payerSocket?.connected) return;
    await Promise.all([entry.earnerId, ...entry.loserIds].map(id => addToSkipSet(payerSocket, id).catch(() => {})));
    const deadline = payerSocket.data.matchDeadline;
    const cross    = payerSocket.data.crossLanguage || false;
    if (deadline && Date.now() < deadline) {
        payerSocket.emit('matchmaking:still_searching', { surface: entry.surface });
        await startPayerQueue(payerSocket, entry.surface, cross, deadline);
    } else {
        payerSocket.emit('matchmaking:timeout', { surface: entry.surface });
        cleanupPayerSession(payerSocket);
    }
}

// Consent hold: the winner has accepted, the call waits for an ack — 'safe' from the payer,
// 'naughty' from the winning earner. A server timer auto-confirms after (MM.SAFE_ACK_SECS * 1000) / (MM.NAUGHTY_ACK_SECS * 1000),
// never later than the payer's search deadline. The call row stays 'ringing' with no receiver, so
// neither side can signal (or start billing) until completeMatch.
async function startConsentHold(entry, kind) {
    if (entry.done) return;
    const payerSocket = payerSocketOf(entry);
    if (!payerSocket?.connected) return abortMatch(entry, 'payer_left');

    const windowMs  = kind === 'safe' ? (MM.SAFE_ACK_SECS * 1000) : (MM.NAUGHTY_ACK_SECS * 1000);
    const deadline  = payerSocket.data.matchDeadline || (Date.now() + windowMs);
    const waitMs    = Math.max(0, Math.min(windowMs, deadline - Date.now()));
    const expiresAt = Date.now() + waitMs;

    entry.stage = kind;
    entry.timer = setTimeout(() => {
        entry.timer = null;
        resolveConsent(entry.callId, kind, true, null, { auto: true })
            .catch(err => console.error(`[matchmaking:${kind}_ack] auto-confirm failed:`, err.message));
    }, waitMs);
    payerSocket.data.pendingAck = { callId: entry.callId, kind };
    redisClient.set(`matchmaking:pending_ack:${entry.payerUserId}`, entry.callId, { EX: Math.ceil(waitMs / 1000) + 30 })
        .catch(() => {});

    const earnerRow = entry.earnerRow;
    if (kind === 'safe') {
        payerSocket.emit('matchmaking:safe_mode_warning', {
            callId:      entry.callId,
            earnerName:  earnerRow?.name            || 'Earner',
            earnerPic:   earnerRow?.profile_picture || null,
            ...voiceIntroFor(payerSocket, earnerRow),
            surface:     entry.surface,
            expiresInMs: waitMs,
        });
        return;
    }

    const payerRow = await pgPool.query(
        `SELECT name, profile_picture FROM users WHERE uuid = $1`, [entry.payerUserId]
    ).then(r => r.rows[0]).catch(() => null);
    if (entry.done || entry.stage !== 'naughty') return; // resolved during the read

    // Ask the earner; the countdown she sees matches the server auto-confirm
    io.to(`user:${entry.earnerId}`).emit('matchmaking:naughty_request', {
        callId:      entry.callId,
        payerName:   payerRow?.name || 'Someone',
        payerPic:    payerRow?.profile_picture || null,
        surface:     entry.surface,
        expiresInMs: Math.max(0, expiresAt - Date.now()),
    });
    // Tell payer we're waiting for the earner to accept
    payerSocket.emit('matchmaking:awaiting_naughty_ack', {
        callId:      entry.callId,
        earnerName:  earnerRow?.name            || 'Earner',
        earnerPic:   earnerRow?.profile_picture || null,
        surface:     entry.surface,
    });
}

// Resolve a consent hold. Only the party the hold waits on may answer: the payer for 'safe', the
// winning earner for 'naughty' (the payer also learns the callId, so this check is what stops him
// approving his own request). opts.auto = the server timer. Returns true if this call resolved it.
async function resolveConsent(callId, kind, accepted, fromUserId, { auto = false } = {}) {
    const entry = pendingMatches.get(callId);
    if (!entry || entry.done || entry.stage !== kind) return false;
    if (!auto) {
        const expected = kind === 'safe' ? entry.payerUserId : entry.earnerId;
        if (!fromUserId || String(fromUserId) !== expected) return false;
    }
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    entry.stage = 'finalizing';
    const ps = payerSocketOf(entry);
    if (ps && ps.data.pendingAck?.callId === callId) ps.data.pendingAck = { callId, kind: 'finalizing' };

    if (!accepted) {
        await declineMatch(entry, kind === 'safe' ? 'payer_declined' : 'earner_declined');
        return true;
    }
    // Both apply: the naughty check runs after the safe-mode hold confirms.
    if (kind === 'safe' && entry.needsNaughty) {
        await startConsentHold(entry, 'naughty');
        return true;
    }
    await completeMatch(entry);
    return true;
}

// A party left a pending match (hung up on "Connecting…", disconnected, or the payer cancelled):
// the winner leaving is a decline (the payer keeps searching); the payer leaving aborts.
// Returns true if callId was a pending match involving userId.
async function leavePendingMatch(callId, userId) {
    const entry = callId ? pendingMatches.get(String(callId)) : null;
    if (!entry || entry.done) return false;
    const uid = String(userId);
    if (uid === entry.earnerId) { await declineMatch(entry, 'earner_left'); return true; }
    if (uid === entry.payerUserId) { await abortMatch(entry, 'payer_cancelled'); return true; }
    return false;
}

// One of an earner's sockets disconnected: if she is the winner of a pending match and that was the
// accepting tab (or her last socket), treat it as a decline.
function onEarnerSocketGone(earnerId, socketId, isNowOffline) {
    for (const entry of [...pendingMatches.values()]) {
        if (entry.earnerId !== String(earnerId)) continue;
        if (!isNowOffline && entry.earnerSocketId && entry.earnerSocketId !== socketId) continue;
        leavePendingMatch(entry.callId, earnerId)
            .catch(err => console.error('[matchmaking] earner-left decline failed:', err.message));
    }
}

// Final step of every match: the winner becomes the call's receiver, both sides may signal, and the
// payer gets matchmaking:matched — CallContext then starts media and sends the offer. Audio/video rows
// stay 'ringing' until that offer (startCallBilling), so consent waits and setup are never billed.
async function completeMatch(entry, earnerProf = null) {
    if (entry.done) return;
    const { callId, earnerId, surface } = entry;
    entry.stage = 'finalizing';
    const payerSocket = payerSocketOf(entry);
    if (!payerSocket?.connected) return abortMatch(entry, 'payer_left');

    // Chat has no media step: it is live (and billed per message) from here.
    const { rowCount } = await pgPool.query(
        surface === 'chat'
            ? `UPDATE call_sessions SET receiver_uuid=$1, status='active', started_at=NOW()
                WHERE id=$2 AND status='ringing' AND receiver_uuid IS NULL`
            : `UPDATE call_sessions SET receiver_uuid=$1
                WHERE id=$2 AND status='ringing' AND receiver_uuid IS NULL`,
        [earnerId, callId]
    ).catch(err => {
        console.error('[matchmaking:ring-group] call_sessions update failed:', err.message);
        return { rowCount: 0 };
    });
    if (entry.done) return; // cancelled meanwhile — abortMatch already ran
    if (!rowCount) return declineMatch(entry, 'call_closed');
    // The call row now owns this ring's hold: /calls/end (or the sweepers) settle it, so a later
    // search or socket cleanup must not release it while the call is live.
    if (payerSocket.data.coinHoldCallId === callId) payerSocket.data.coinHoldCallId = null;
    // Record participants so the signaling relays can verify ownership
    await redisClient.setEx(`call:participants:${callId}`, 3600, JSON.stringify([entry.payerUserId, earnerId]))
        .catch(() => {});

    // Match is confirmed — now safe to record counters that shouldn't fire on aborted matches
    await Promise.all([
        incrementMatchCounters(earnerId, surface, entry.earnerLang).catch(() => {}),
        redisClient.set(
            `matchmaking:last_match:${entry.payerUserId}`,
            String(earnerId),
            { EX: MM.LAST_MATCH_TTL_SECS }
        ).catch(() => {}),
        pgPool.query(
            `INSERT INTO payer_daily_earner_connects (payer_uuid, earner_uuid, connect_date, connect_count)
             VALUES ($1, $2, CURRENT_DATE, 1)
             ON CONFLICT (payer_uuid, earner_uuid, connect_date)
             DO UPDATE SET connect_count = payer_daily_earner_connects.connect_count + 1`,
            [entry.payerUserId, earnerId]
        ).catch(() => {}),
    ]);

    const prof          = earnerProf || await loadEarnerProfile(earnerId).catch(() => null);
    const earnerRow     = entry.earnerRow || await loadEarnerData(earnerId).catch(() => null);
    const earnerMoodTag = prof?.mood_tag || null;
    const payerMoodTag  = payerSocket.data.moodTag || null;

    // For chat surface: create/retrieve the premium thread so the client can navigate directly.
    let chatThreadId = null;
    if (surface === 'chat' && pgPool && !entry.done) {
        try {
            const thread = await pcs.ensureThread(pgPool, entry.payerUserId, earnerId, { isRandomConnect: true });
            chatThreadId = thread.id;
            io.to(`user:${earnerId}`).emit('premium_chat:incoming_thread', {
                threadId:  thread.id,
                payerName: payerSocket.data.userName || 'Someone',
                expiresAt: thread.expires_at,
            });
        } catch (err) {
            console.error('[matchmaking:chat] ensureThread failed:', err.message);
            await pgPool.query(
                `UPDATE call_sessions SET status='ended', ended_at=NOW(), duration_seconds=0, coins_charged=0
                  WHERE id=$1 AND status='active'`,
                [callId]
            ).catch(() => {});
            payerSocket.emit('matchmaking:error', { code: 'CHAT_SETUP_FAILED', message: "Couldn't open the chat — please try again." });
            return declineMatch(entry, 'call_closed');
        }
    }

    if (entry.done) {
        redisClient.del(`call:participants:${callId}`).catch(() => {});
        return;
    }
    if (!payerSocket.connected) return abortMatch(entry, 'payer_left');
    clearPendingMatch(entry);

    logMatchEvent({
        payerId: entry.payerUserId, earnerId, callId, surface, language: entry.earnerLang,
        outcome: 'matched', waitSeconds: searchWaitSeconds(payerSocket, surface),
    }).catch(() => {});

    // Safe-mode flag: show "positive conversation" badge on payer's match screen.
    // Not emitted when earner's purpose is romantic (adult conversation permitted).
    const earnerSafeMode = !!(prof?.safe_mode && prof?.purpose !== 'romantic');

    payerSocket.emit('matchmaking:matched', {
        earnerId,
        earnerName:       earnerRow?.name            || 'Earner',
        earnerPic:        earnerRow?.profile_picture || null,
        earnerMoodTag,
        earnerMoodLabel:  earnerMoodTag ? (MOOD_LABELS[earnerMoodTag] || earnerMoodTag) : null,
        matchReasons:     buildMatchReasons(payerSocket.data, earnerRow || {}, prof || {}),
        ...voiceIntroFor(payerSocket, earnerRow),
        callId,
        surface,
        threadId:         chatThreadId,
        earnerSafeMode,
    });
    // Tell the winning earner the payer's mood so both sides can display it
    io.to(`user:${earnerId}`).emit('call:mood_exchange', {
        callId,
        payerMoodTag,
        payerMoodLabel:  payerMoodTag  ? (MOOD_LABELS[payerMoodTag]  || payerMoodTag)  : null,
        earnerMoodTag,
        earnerMoodLabel: earnerMoodTag ? (MOOD_LABELS[earnerMoodTag] || earnerMoodTag) : null,
    });
}

// Called from server.js when earner fires call:reject on a matchmaking call.
// Returns { suppressPayerNotification, isMatchmaking }.
async function onEarnerReject(callId, earnerId) {
    const metaStr = await redisClient.get(`matchmaking:call:${callId}`).catch(() => null);
    if (!metaStr) return { suppressPayerNotification: false, isMatchmaking: false };

    let meta;
    try { meta = JSON.parse(metaStr); } catch { return { suppressPayerNotification: false, isMatchmaking: false }; }

    // — Ring group path — active choice, no miss penalty ——————————————
    // Only this ring's reservation: if she already won from another tab, her guard stays.
    const [released] = await Promise.all([
        releaseReservation(String(earnerId), callId),
        redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {}),
        resetEarnerMisses(earnerId).catch(() => {}), // decline = earner proved present
    ]);
    await noteEarnerDecline(earnerId); // may set earner:rest, which makes the guarded enqueue below refuse
    matchStats.recordRingSignal(String(earnerId), 'decline', meta.surface).catch(() => {});
    logMatchEvent({
        payerId: meta.payerUserId, earnerId: String(earnerId), callId, surface: meta.surface,
        language: meta.lang, outcome: 'earner_declined',
        waitSeconds: Math.floor((Date.now() - meta.reservedAt) / 1000),
    }).catch(() => {});
    const freshData = await loadEarnerData(earnerId).catch(() => null);
    if (freshData) await guardedSystemEnqueue(freshData).catch(() => {});

    // If someone already won, suppress payer notification
    // (winner + other earners' active keys fetched together — one round-trip)
    const otherIds   = (meta.earnerIds || []).filter(id => String(id) !== String(earnerId));
    const [winner, ...otherVals] = await Promise.all([
        redisClient.get(`matchmaking:call:${callId}:winner`).catch(() => null),
        ...otherIds.map(id => redisClient.get(`matchmaking:earner:active:${id}`).catch(() => null)),
    ]);
    if (winner) return { suppressPayerNotification: true, isMatchmaking: true };

    // Check if any other earner is still actively ringing for this call
    const stillRinging = otherVals.some(v => v && v.includes(meta.payerSocketId));

    if (stillRinging) {
        // Other earners still ringing — payer sees nothing yet
        return { suppressPayerNotification: true, isMatchmaking: true };
    }

    // All earners have now either rejected or timed out — restart payer search, but only if the
    // payer is still on this ring (a cancelled search must not restart) and no one wins meanwhile.
    const payerSocket = io.sockets.sockets.get(meta.payerSocketId);
    if (payerSocket?.connected && payerSocket.data.pendingCallId === callId) {
        let ringClosed;
        try { ringClosed = await closeRing(callId, RING_CLOSED_TIMEOUT); } catch (err) {
            // Redis state unknown: leave the ring to its own timer (it re-checks) and the orphan sweeper.
            console.error('[matchmaking:reject] closeRing Redis error — deferring to ring timer:', err.message);
            return { suppressPayerNotification: true, isMatchmaking: true };
        }
        if (!ringClosed) return { suppressPayerNotification: true, isMatchmaking: true };
        if (payerSocket.data.pendingCallId !== callId) return { suppressPayerNotification: true, isMatchmaking: true };
        clearTimeout(payerSocket.data.acceptTimer);
        payerSocket.data.acceptTimer      = null;
        payerSocket.data.pendingCallId    = null;
        payerSocket.data.pendingEarnerIds = null;
        markCallMissed(callId);
        await Promise.all((meta.earnerIds || []).map(id => addToSkipSet(payerSocket, String(id))));
        payerSocket.emit('matchmaking:still_searching', { surface: meta.surface });
        const deadline = payerSocket.data.matchDeadline;
        const cross    = payerSocket.data.crossLanguage || false;
        if (deadline && Date.now() < deadline) {
            await startPayerQueue(payerSocket, meta.surface, cross, deadline);
        } else {
            payerSocket.emit('matchmaking:timeout', { surface: meta.surface });
            clearPayerQueueState(meta.payerUserId).catch(() => {});
            uncountPayerDepth(payerSocket, meta.surface, meta.lang);
            cleanupPayerSession(payerSocket);
        }
    }

    return { suppressPayerNotification: true, isMatchmaking: true };
}

// — Consecutive-Miss Handling ——————————————————————————————————————
// Streak resets on answer or on TTL expiry (15-min rolling window).
// After MM.EARNER_REST_TRIGGER consecutive no-answers, earner rests unless scarcity
// mode is active — in scarcity, re-queue immediately to keep supply alive.

async function handleEarnerNoAnswer(earnerId, earnerSocket, callId = null) {
    const streakKey = `earner:miss_streak:${earnerId}`;
    const restKey   = `earner:rest:${earnerId}`;

    let missCount = 1;
    try {
        // MULTI: one round-trip, and the streak can't be left without its TTL window
        [missCount] = await redisClient.multi()
            .incr(streakKey)
            .expire(streakKey, MM.MISS_STREAK_TTL_SECS)
            .exec();
    } catch { /* Redis unavailable — treat as first miss */ }

    if (missCount < MM.EARNER_REST_TRIGGER) {
        // Misses 1 and 2: re-queue immediately, no penalty
        const earnerData = await loadEarnerData(earnerId).catch(() => null);
        if (earnerData) {
            await guardedSystemEnqueue(earnerData).catch(() => {});
            io.to(`user:${earnerId}`).emit('matchmaking:state', { phase: 'searching', missCount });
        }
        mmPresence.logMiss(earnerId, missCount);
        return;
    }

    // Miss 3+: check scarcity mode before applying rest
    let scarcityMode = false;
    if (callId) {
        try {
            const meta = await redisClient.get(`matchmaking:call:${callId}`);
            if (meta) scarcityMode = !!(JSON.parse(meta).scarcityMode);
        } catch { /* non-fatal */ }
    }

    if (scarcityMode) {
        const earnerData = await loadEarnerData(earnerId).catch(() => null);
        if (earnerData) await guardedSystemEnqueue(earnerData).catch(() => {});
        return;
    }

    // Auto-pause: remove from queue and mark as resting
    const earnerData = await loadEarnerData(earnerId).catch(() => null);
    if (earnerData) {
        const langs    = earnerLangs(earnerData);
        const surfaces = eligibleSurfaces(earnerData);
        await Promise.all(surfaces.flatMap(surface =>
            langs.flatMap(lang => [
                redisClient.zRem(`matchmaking:${surface}:${lang}`, String(earnerId)).catch(() => {}),
                earnerData.language_flexible
                    ? redisClient.zRem(`matchmaking:flexible:${surface}`, `${earnerId}:${lang}`).catch(() => {})
                    : null,
            ].filter(Boolean))
        ));
    }
    // Both keys share the 24h rest window: the dequeue marker must not outlive the rest key and block
    // system re-enqueue forever (mmPresence keeps 'rest' persistent only for earner-set reasons).
    await Promise.all([
        // Write dequeuedFor='rest' (overwrites; earner action)
        redisClient.set(`earner:dequeued_for:${earnerId}`, 'rest', { EX: 86400 })
            .catch(err => console.error(`[miss] dequeued_for write failed earner=${earnerId}:`, err.message)),
        redisClient.set(restKey, '1', { EX: 86400 })
            .catch(err => console.error(`[miss] rest write failed earner=${earnerId}:`, err.message)),
    ]);
    io.to(`user:${earnerId}`).emit('matchmaking:state', {
        phase: 'paused', reason: 'auto_paused', pausedAt: Date.now(), missCount,
    });
    mmPresence.logAutoPause(earnerId);
    console.log(`[miss] Earner ${earnerId} auto-paused (miss #${missCount})`);
}

async function resetEarnerMisses(earnerId) {
    await Promise.all([
        redisClient.del(`earner:miss_streak:${earnerId}`).catch(() => {}),
    ]);
}

// — Earner Availability ————————————————————————————————————————————

async function onEarnerAvailable(earnerData) {
    if (!isEarner(earnerData.gender)) return;
    // guardedSystemEnqueue checks active, rest and dequeuedFor atomically via Lua.
    // paused is an admin flag that the guard's dequeued_for check covers.
    const [paused] = await Promise.all([
        redisClient.get(`matchmaking:earner:paused:${earnerIdOf(earnerData)}`).catch(() => null),
    ]);
    if (paused) return;
    await guardedSystemEnqueue(earnerData);
}

// — Match Event Logging ————————————————————————————————————————————

function marginPaisePerMin(surface, tier, coinsPerMin) {
    const coins = coinsPerMin || PAYER_RATES[surface]?.standard;
    if (!coins) return null;
    const key = surface === 'video' ? 'videoPaisePerMin' : 'audioPaisePerMin';
    const pay = featureFlags.TIER_PAYOUT_ENABLED ? getTier(tier || 'starter')[key] : EQUAL_BASE_PAY[key];
    return Math.round(coins * COIN_VALUE.PAISE_PER_COIN - (pay || 0));
}

async function logDecision({ callId, payerUserId, surface, language, supplyCount, waitingPayers, ringSize, slate, scored, rungIds, coinsPerMin }) {
    try {
        const finalRank = new Map(slate.map((c, i) => [String(c.id), i + 1]));
        const preNoise  = [...scored].sort((a, b) => b.compatScore - a.compatScore);
        const preRank   = new Map(preNoise.map((c, i) => [String(c.id), i + 1]));
        const { rows: [d] } = await pgPool.query(
            `INSERT INTO match_decision (call_id, surface, language, payer_uuid, policy_version, temperature,
                                         supply_count, waiting_payers, ring_size, candidate_count)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
            [callId, surface, normalizeLanguage(language), payerUserId,
             MV2.POLICY_VERSION_V2,
             MV2.GUMBEL_TEMPERATURE,
             supplyCount, waitingPayers, ringSize, scored.length]
        );
        if (!d || !scored.length) return;
        const vals = [], params = [];
        scored.forEach((c, i) => {
            const id = String(c.id);
            const o = i * 11;
            const ph = Array.from({ length: 11 }, (_, k) => `$${o + k + 1}${k === 9 ? '::jsonb' : ''}`);
            vals.push(`(${ph.join(',')})`);
            params.push(d.id, id, c.compatScore ?? null, c.noise ?? null, c.rankScore ?? null,
                preRank.get(id) ?? null, finalRank.get(id) ?? null, c.propensity ?? null,
                rungIds.has(id), JSON.stringify(c.scoreBreakdown || {}), marginPaisePerMin(surface, c.earner_tier, coinsPerMin));
        });
        await pgPool.query(
            `INSERT INTO match_candidate (decision_id, earner_uuid, score, noise, rank_score, pre_noise_rank,
                                          final_rank, propensity, rung, breakdown, margin_paise_per_min)
             VALUES ${vals.join(',')}`,
            params
        );
    } catch (err) { console.error('[matchmaking] logDecision:', err.message); }
}

const OUTCOME_ORDER = ['declined', 'lost_race', 'cancelled', 'missed', 'matched', 'connected_short', 'connected'];

async function logOutcome({ callId, earnerId, outcome, durationSeconds, endedBy }) {
    const final = outcome === 'earner_declined' ? 'declined' : outcome;
    if (!callId || !OUTCOME_ORDER.includes(final)) return;
    const connected = final === 'connected' || final === 'connected_short';
    await pgPool.query(
        `INSERT INTO match_outcome (call_id, final_outcome, winner_uuid, decline_count, lost_race_count,
                                    connected, duration_seconds, ended_by, matched_at, ended_at)
         VALUES ($1, $2::varchar, $3, $4, $5, $6, $7, $8,
                 CASE WHEN $2::varchar = 'matched' THEN now() END, CASE WHEN $6 THEN now() END)
         ON CONFLICT (call_id) DO UPDATE SET
            final_outcome = CASE WHEN array_position($9::text[], EXCLUDED.final_outcome::text)
                                 >= COALESCE(array_position($9::text[], match_outcome.final_outcome::text), 0)
                            THEN EXCLUDED.final_outcome ELSE match_outcome.final_outcome END,
            winner_uuid      = COALESCE(EXCLUDED.winner_uuid, match_outcome.winner_uuid),
            decline_count    = match_outcome.decline_count + EXCLUDED.decline_count,
            lost_race_count  = match_outcome.lost_race_count + EXCLUDED.lost_race_count,
            connected        = match_outcome.connected OR EXCLUDED.connected,
            duration_seconds = COALESCE(EXCLUDED.duration_seconds, match_outcome.duration_seconds),
            ended_by         = COALESCE(EXCLUDED.ended_by, match_outcome.ended_by),
            matched_at       = COALESCE(match_outcome.matched_at, EXCLUDED.matched_at),
            ended_at         = COALESCE(EXCLUDED.ended_at, match_outcome.ended_at),
            updated_at       = now()`,
        [callId, final, final === 'matched' ? earnerId : null,
         final === 'declined' ? 1 : 0, final === 'lost_race' ? 1 : 0,
         connected, connected ? (durationSeconds ?? null) : null, endedBy || null, OUTCOME_ORDER]
    );
}

async function logMatchEvent({ payerId, earnerId, callId, surface, language, outcome, waitSeconds, compatibilityScore, scoreBreakdown, candidateSlate, durationSeconds, endedBy }) {
    logOutcome({ callId, earnerId, outcome, durationSeconds, endedBy })
        .catch(err => console.error('[matchmaking] logOutcome:', err.message));
    try {
        await pgPool.query(
            `INSERT INTO match_events(payer_uuid, earner_uuid, call_id, surface, language, outcome, wait_seconds, compatibility_score, score_breakdown, candidate_slate, created_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,NOW())`,
            [payerId, earnerId, callId, surface, language, outcome, waitSeconds || 0,
             compatibilityScore ?? null, scoreBreakdown ? JSON.stringify(scoreBreakdown) : null,
             candidateSlate ? JSON.stringify(candidateSlate) : null]
        );
    } catch (err) { console.error('[matchmaking] match_events insert failed:', err.message); }
}

function searchWaitSeconds(payerSocket, surface) {
    const started = (payerSocket.data.matchDeadline || Date.now()) - (surfaceTimeoutSecs(surface) || 60) * 1000;
    return Math.max(0, Math.floor((Date.now() - started) / 1000));
}

// Explicit declines in a row: rest the earner after MM.DECLINE_REST_TRIGGER so she can't hold the
// pool "online" while refusing every call. Streak resets when she wins a call or the window lapses.
async function noteEarnerDecline(earnerId) {
    const key = `earner:decline_streak:${earnerId}`;
    let n = 1;
    try {
        [n] = await redisClient.multi().incr(key).expire(key, MM.MISS_STREAK_TTL_SECS).exec();
    } catch { return false; }
    if (n < MM.DECLINE_REST_TRIGGER) return false;
    await Promise.all([
        redisClient.set(`earner:rest:${earnerId}`, '1', { EX: MM.EARNER_REST_SECONDS }).catch(() => {}),
        redisClient.del(key).catch(() => {}),
    ]);
    io?.to(`user:${earnerId}`).emit('earner:away_detected', { restSeconds: MM.EARNER_REST_SECONDS, missCount: n });
    return true;
}

// One join per payer at a time: the second of two near-simultaneous joins (double tap, two devices)
// loses and must not count toward the bucket depth. Caller: the matchmaking:join socket handler.
async function claimPayerJoin(userId) {
    const r = await redisClient.set(`matchmaking:payer:joining:${userId}`, '1', { NX: true, EX: 5 })
        .catch(() => 'OK'); // Redis failure: admit (matches incrementBucketDepth's fail-open)
    return r === 'OK';
}

// — Orphaned ring sweeper ——————————————————————————————————————————
// Ring timers live in the process that started the ring. If it died, the call row stays 'ringing'
// with no receiver and the payer's coin hold (kept in that process's socket state) is never
// released. A live ring closes within ~15s, so a matchmaking row still ringing after 60s is orphaned.
async function sweepOrphanedRingingCalls() {
    const lock = await redisClient.set('matchmaking:sweep:orphan_rings', '1', { NX: true, EX: 40 }).catch(() => null);
    if (lock !== 'OK') return 0; // another instance is sweeping
    try {
        const { rows } = await pgPool.query(
            `UPDATE call_sessions SET status='missed', ended_at=NOW()
              WHERE status='ringing' AND mode='matchmaking' AND receiver_uuid IS NULL
                AND created_at < NOW() - make_interval(secs => $1)
              RETURNING id, caller_uuid, locked_rate_coins, call_type, ring_earner_ids`,
            [ORPHAN_RING_AGE_SECS]
        );
        for (const r of rows) await closeOrphanRow(r);
        if (rows.length) console.log(`[matchmaking:orphan-sweep] Closed ${rows.length} orphaned ringing call(s)`);
        return rows.length;
    } catch (err) {
        console.error('[matchmaking:orphan-sweep]', err.message);
        return 0;
    }
}

async function sweepRingDeadlines() {
    const due = await redisClient.zRangeByScore(RING_DEADLINES_KEY, 0, Date.now()).catch(() => []);
    for (const callId of due) {
        const claimed = await redisClient.zRem(RING_DEADLINES_KEY, callId).catch(() => 0);
        if (!claimed) continue;
        let closed;
        try { closed = await closeRing(callId, RING_CLOSED_TIMEOUT); } catch { continue; }
        if (!closed) continue;
        const { rows } = await pgPool.query(
            `UPDATE call_sessions SET status='missed', ended_at=NOW()
              WHERE id=$1 AND status='ringing' AND mode='matchmaking' AND receiver_uuid IS NULL
              RETURNING id, caller_uuid, locked_rate_coins, call_type, ring_earner_ids`,
            [callId]
        ).catch(err => {
            // The ring is closed but the row is still 'ringing': the orphan sweeper (60s) closes it and frees the hold.
            console.error(`[matchmaking:ring-deadline] closing row ${callId} failed — orphan sweeper will retry:`, err.message);
            return { rows: [] };
        });
        for (const r of rows) {
            await closeOrphanRow(r);
            console.log(`[matchmaking:ring-deadline] closed stranded ring ${callId}`);
        }
    }
}

async function applyTickPlan(payerSocket, surface, candidates) {
    const payerId = String(payerSocket.data.userId);
    const top = candidates.slice(0, MV2.PLAN_TOP_K)
        .map(c => [String(c.id), Math.max(0, Number(c.rankScore ?? c.compatScore) || 0)]);
    const planKey = `mm:plan:${surface}`;
    await redisClient.multi()
        .hSet(planKey, payerId, JSON.stringify({ ts: Date.now(), c: top }))
        .pExpire(planKey, MV2.PLAN_TTL_MS * 3)
        .exec().catch(() => {});

    const raw = await redisClient.hGetAll(`mm:assign:${surface}`).catch(() => ({}));
    const now = Date.now();
    let mine = null;
    const taken = new Set();
    for (const [pid, v] of Object.entries(raw || {})) {
        let a;
        try { a = JSON.parse(v); } catch { continue; }
        if (!a || now - a.ts > MV2.PLAN_TTL_MS) continue;
        if (pid === payerId) mine = a;
        else if (a.e) taken.add(String(a.e));
    }
    if (!mine && !payerSocket.data.planWaited) {
        payerSocket.data.planWaited = true;
        return 'wait';
    }
    const assigned = mine?.e ? String(mine.e) : null;
    const first = candidates.filter(c => String(c.id) === assigned);
    const free  = candidates.filter(c => String(c.id) !== assigned && !taken.has(String(c.id)));
    const rest  = candidates.filter(c => String(c.id) !== assigned && taken.has(String(c.id)));
    candidates.length = 0;
    candidates.push(...first, ...free, ...(mine ? [] : rest));
    return assigned ? 'assigned' : 'unassigned';
}

const PLAN_MAX_PAYERS = 200;

async function planSurface(surface) {
    const planKey   = `mm:plan:${surface}`;
    const assignKey = `mm:assign:${surface}`;
    const raw = await redisClient.hGetAll(planKey).catch(() => ({}));
    const now = Date.now();
    let payers = [];
    for (const [pid, v] of Object.entries(raw || {})) {
        let p;
        try { p = JSON.parse(v); } catch { continue; }
        if (!p || now - p.ts > MV2.PLAN_TTL_MS || !Array.isArray(p.c)) continue;
        payers.push({ pid, c: p.c });
    }
    if (!payers.length) { await redisClient.del(assignKey).catch(() => {}); return; }
    // The assignment is O(n^3) on payers + earners and runs on the event loop every tick. Payers past the
    // cap get no assignment and fall back to their own ranking (applyTickPlan treats them like "unassigned").
    if (payers.length > PLAN_MAX_PAYERS) payers = payers.slice(0, PLAN_MAX_PAYERS);

    const build = (k) => {
        const colIdx = new Map(), cols = [];
        for (const p of payers) for (const [e] of p.c.slice(0, k)) {
            if (!colIdx.has(e)) { colIdx.set(e, cols.length); cols.push(e); }
        }
        return { colIdx, cols };
    };
    let k = MV2.PLAN_TOP_K;
    let { colIdx, cols } = build(k);
    while (cols.length > 150 && k > 4) { k = Math.floor(k / 2); ({ colIdx, cols } = build(k)); }

    const W = payers.map(p => {
        const row = new Array(cols.length).fill(null);
        for (const [e, w] of p.c.slice(0, k)) if (colIdx.has(e)) row[colIdx.get(e)] = w;
        return row;
    });
    const a = lap.maxWeightAssignment(W, cols.length);
    const out = {};
    payers.forEach((p, i) => { out[p.pid] = JSON.stringify({ e: a[i] >= 0 ? cols[a[i]] : null, ts: now }); });
    await redisClient.multi().del(assignKey).hSet(assignKey, out).pExpire(assignKey, MV2.PLAN_TTL_MS * 2)
        .exec().catch(() => {});
}

async function wakeAssignedPayers(surface) {
    const raw = await redisClient.hGetAll(`mm:assign:${surface}`).catch(() => ({}));
    for (const [userId, ctrl] of activePayerQueues.entries()) {
        if (ctrl.aborted || ctrl.surface !== surface || !ctrl.timer) continue;
        let a;
        try { a = JSON.parse(raw?.[String(userId)] || 'null'); } catch { a = null; }
        if (!a?.e || a.e === ctrl.lastAssigned) continue;
        ctrl.lastAssigned = a.e;
        clearTimeout(ctrl.timer);
        ctrl.timer = null;
        ctrl.backedOff = false;
        setImmediate(ctrl.run);
    }
}

async function runTick() {
    for (const surface of ['audio', 'video']) {
        const lock = await redisClient.set(`mm:tick:lock:${surface}`, '1',
            { NX: true, PX: Math.max(100, MV2.TICK_MS - 50) }).catch(() => null);
        if (lock === 'OK') await planSurface(surface).catch(err => console.error('[matchmaking:tick]', err.message));
        await wakeAssignedPayers(surface);
    }
}

function poissonCdf(k, mu) {
    if (k < 0) return 0;
    let term = Math.exp(-mu), sum = term;
    for (let i = 1; i <= k; i++) { term *= mu / i; sum += term; }
    return Math.min(1, sum);
}

async function checkAdmission(payerSocket, surface, language, timeoutSecs) {
    const lang = normalizeLanguage(language);
    const [depthRaw, freeNow, busyRes, g] = await Promise.all([
        redisClient.get(`matchmaking:bucket:depth:${surface}:${lang}`).catch(() => null),
        redisClient.zCard(`matchmaking:${surface}:${lang}`).catch(() => 0),
        pgPool.query(
            `SELECT COUNT(*)::int AS n FROM call_sessions
              WHERE status = 'active' AND mode = 'matchmaking' AND call_type = $1`,
            [surface]
        ).catch(() => ({ rows: [{ n: 0 }] })),
        matchStats.loadGlobals().catch(() => null),
    ]);
    const ahead = Math.max(0, (parseInt(depthRaw, 10) || 1) - 1);
    const busy = busyRes.rows[0]?.n || 0;
    const meanSecs = g?.mean?.[surface] || MV2.DEFAULT_GLOBAL_MEAN_SECS[surface] || 300;
    const freeRate = busy / meanSecs;
    const need = ahead + 1;
    const pServed = 1 - poissonCdf(need - 1, freeNow + freeRate * timeoutSecs);
    const estWaitSecs = freeNow >= need ? 0 : freeRate > 0 ? Math.round((need - freeNow) / freeRate) : null;

    logMatchEvent({
        payerId: payerSocket.data.userId, earnerId: null, callId: null, surface, language,
        outcome: 'admission',
        scoreBreakdown: { pServed: Number(pServed.toFixed(4)), estWaitSecs, ahead, freeNow, busy, meanSecs: Math.round(meanSecs) },
    }).catch(() => {});

    if (pServed < MV2.ADMISSION_THRESHOLD && payerSocket.connected) {
        payerSocket.emit('matchmaking:admission', { surface, pServed: Number(pServed.toFixed(2)), estWaitSecs });
    }
}

async function closeOrphanRow(r) {
    await releaseCoinHold(r.id, 'mm-orphan-ring');
    redisClient.del(`matchmaking:call:${r.id}`).catch(() => {});
    io?.to(`user:${r.caller_uuid}`).emit('matchmaking:timeout', { surface: r.call_type, reason: 'match_expired' });

    // Release earner reservations and requeue so orphaned earners re-enter the pool.
    // Two active-key shapes to clear:
    //   reservation (before accept): "${payerSocketId}:${callId}" — matched by releaseReservation
    //   winner promoted (after Lua claim, before Postgres update): bare "${callId}" — matched by releaseEarner(id, callId)
    const earnerIds = Array.isArray(r.ring_earner_ids) ? r.ring_earner_ids : [];
    await Promise.all(earnerIds.map(async (earnerId) => {
        try {
            await Promise.all([
                releaseReservation(earnerId, r.id).catch(() => {}),
                releaseEarner(earnerId, r.id).catch(() => {}),
                redisClient.del(`matchmaking:earner:ringing:${earnerId}`).catch(() => {}),
            ]);
            const freshData = await loadEarnerData(earnerId).catch(() => null);
            if (freshData) await guardedSystemEnqueue(freshData).catch(() => {});
        } catch (err) {
            console.error(`[matchmaking:orphan-sweep] releasing earner ${earnerId} for call ${r.id} failed:`, err.message);
        }
    }));
}

// — Stale Earner Sweeper ———————————————————————————————————————————

// True when an earner queued in a sorted set is no longer reachable (all sockets gone / grace over).
async function isEarnerQueueStale(earnerId) {
    const eff = await redisClient.get(`presence:eff:${earnerId}`).catch(() => null);
    return !eff; // all sockets gone
}

// Queue members whose account was banned / deleted / suspended while queued (one query per bucket).
// Eligibility already keeps them from being offered; this takes them out of the sets so they stop
// inflating pool sizes and starving the flexible top-10. Fails open (an error removes nobody).
async function findInactiveAccounts(memberIds) {
    const ids = [...new Set(memberIds.map(String))].filter(id => UUID_RE.test(id));
    if (!ids.length) return new Set();
    try {
        const { rows } = await pgPool.query(
            `SELECT u.uuid::text AS uuid,
                    (u.account_status <> 'active' OR (u.banned_until IS NOT NULL AND u.banned_until > NOW())) AS inactive
               FROM users u WHERE u.uuid = ANY($1::uuid[])`,
            [ids]
        );
        const known = new Set(rows.map(r => r.uuid));
        const out = new Set(rows.filter(r => r.inactive).map(r => r.uuid));
        // Ids that no longer exist at all (hard-deleted) are inactive too.
        for (const id of ids) if (!known.has(id.toLowerCase())) out.add(id);
        return out;
    } catch (err) {
        console.error('[matchmaking-sweep] account-status check failed:', err.message);
        return new Set();
    }
}

async function sweepStaleEarners() {
    let removed = 0;
    try {
        for (const surface of ['audio', 'video', 'chat']) {
            const langs = await redisClient.sMembers(`matchmaking:languages:${surface}`).catch(() => []);
            const bucketResults = await Promise.all(langs.map(async (lang) => {
                const key     = `matchmaking:${surface}:${lang}`;
                const members = await redisClient.zRange(key, 0, -1).catch(() => []);
                const [removeFlags, inactive] = await Promise.all([
                    Promise.all(members.map(isEarnerQueueStale)),
                    findInactiveAccounts(members),
                ]);
                return { key, lang, members, removeFlags, inactive };
            }));
            for (const { key, lang, members, removeFlags, inactive } of bucketResults) {
                const stale = members.filter((m, i) => removeFlags[i] || inactive.has(String(m)));
                if (!stale.length) continue;
                await redisClient.zRem(key, stale).catch(() => {});
                await Promise.all(stale.map(earnerId => {
                    mmPresence.logDequeue(earnerId, 'disconnect', 'sweepStaleEarners');
                    return mmPresence.setDequeuedFor(redisClient, earnerId, 'disconnect').catch(() => {});
                }));
                removed += stale.length;
                const remaining = await redisClient.zCard(key).catch(() => -1);
                if (remaining === 0) await redisClient.sRem(`matchmaking:languages:${surface}`, lang).catch(() => {});
            }

            // Cross-language pool ("{earnerId}:{lang}" members). It was never swept, so offline earners
            // piled up there and, since only its top 10 are read per round, crowded out live ones.
            const flexKey     = `matchmaking:flexible:${surface}`;
            const flexMembers = await redisClient.zRange(flexKey, 0, -1).catch(() => []);
            if (flexMembers.length) {
                const flexId = m => m.substring(0, m.lastIndexOf(':'));
                const [flexFlags, flexInactive] = await Promise.all([
                    Promise.all(flexMembers.map(m => isEarnerQueueStale(flexId(m)))),
                    findInactiveAccounts(flexMembers.map(flexId)),
                ]);
                const flexStale = flexMembers.filter((m, i) => flexFlags[i] || flexInactive.has(flexId(m)));
                if (flexStale.length) {
                    await redisClient.zRem(flexKey, flexStale).catch(() => {});
                    removed += flexStale.length;
                }
            }
        }
    } catch (err) {
        console.error('[matchmaking-sweep] Error:', err.message);
    }
    if (removed > 0) {
        console.log(`[matchmaking-sweep] Removed ${removed} stale earner(s) from sorted sets`);
    }
    return removed;
}

// — Dynamic Matching: Profile Cache ————————————————————————————————
//
// Profiles are cached in Redis for 15 min so scoring never hits the DB
// during a match poll cycle. Call invalidateUserProfileCache on profile update.

const PROFILE_CACHE_TTL = 900; // 15 min

async function cachePayerProfile(payerId, data) {
    const pipe = redisClient.multi();
    pipe.hSet(`user:${payerId}:profile`, data.profile);
    pipe.expire(`user:${payerId}:profile`, PROFILE_CACHE_TTL);
    await pipe.exec().catch(() => {});
}

function buildEarnerCacheArgs(row, moodRow) {
    return {
        profile: {
            id:           String(row.id),
            safe_mode:    String(!!row.safe_mode),
            mother_tongue: row.mother_tongue || '',
            city_id:      row.city_id ? String(row.city_id) : '',
            total_calls:  String(row.total_calls || 0),
        },
        mood: {
            mood_tag:             moodRow.mood_tag || '',
            purpose:              moodRow.purpose  || 'open',
            safe_mode_compatible: String(moodRow.safe_mode_compatible !== false),
        },
    };
}

async function cacheEarnerProfile(earnerId, data) {
    const pipe = redisClient.multi();
    pipe.hSet(`user:${earnerId}:profile`, data.profile);
    pipe.expire(`user:${earnerId}:profile`, PROFILE_CACHE_TTL);
    if (data.mood) {
        pipe.hSet(`user:${earnerId}:mood`, data.mood);
        pipe.expire(`user:${earnerId}:mood`, PROFILE_CACHE_TTL);
    }
    await pipe.exec().catch(() => {});
}

async function invalidateUserProfileCache(userId) {
    await Promise.all([
        redisClient.del(`user:${userId}:profile`),
        redisClient.del(`user:${userId}:interests`),
        redisClient.del(`user:${userId}:prefs`),
        redisClient.del(`user:${userId}:mood`),
    ]).catch(() => {});
}

// Load payer's scoring profile. Checks Redis cache first; falls back to DB.
// Includes mood_preference + purpose from payer_preferences and city_id from users.
async function loadPayerProfile(payerId) {
    try {
        const cached = await redisClient.hGetAll(`user:${payerId}:profile`);
        if (cached && cached.id) {
            return {
                id:              parseInt(cached.id),
                safe_mode:       cached.safe_mode === 'true',
                naughty_mode:    cached.naughty_mode === 'true',
                payer_tier:      cached.payer_tier || 'standard',
                mother_tongue:   cached.mother_tongue || null,
                city_id:         cached.city_id ? parseInt(cached.city_id) : null,
                mood_preference: cached.mood_preference || null,
                purpose:         cached.purpose || 'open',
            };
        }
    } catch { /* cache miss — fall through to DB */ }

    const [userRes, prefRes] = await Promise.all([
        pgPool.query(
            `SELECT id, safe_mode, naughty_mode, payer_tier, mother_tongue, city_id FROM users WHERE uuid = $1`,
            [payerId]
        ),
        pgPool.query(
            `SELECT mood_preference, purpose FROM payer_preferences WHERE payer_uuid = $1`,
            [payerId]
        ),
    ]);

    const row = userRes.rows[0];
    if (!row) return null;

    const prefRow        = prefRes.rows[0] || {};
    const moodPreference = prefRow.mood_preference || null;
    const purpose        = prefRow.purpose || 'open';

    const profile = {
        id:              row.id,
        safe_mode:       !!row.safe_mode,
        naughty_mode:    !!row.naughty_mode,
        payer_tier:      row.payer_tier || 'standard',
        mother_tongue:   row.mother_tongue || null,
        city_id:         row.city_id || null,
        mood_preference: moodPreference,
        purpose,
    };

    cachePayerProfile(payerId, {
        profile: {
            id:              String(row.id),
            safe_mode:       String(!!row.safe_mode),
            naughty_mode:    String(!!row.naughty_mode),
            payer_tier:      row.payer_tier || 'standard',
            mother_tongue:   row.mother_tongue || '',
            city_id:         row.city_id ? String(row.city_id) : '',
            mood_preference: moodPreference || '',
            purpose:         purpose,
        },
    }).catch(() => {});

    return profile;
}

// Batch-load earner profiles for a list of UUIDs. Checks Redis cache per earner;
// falls back to a single DB round-trip (ANY array) for all cache misses.
async function loadEarnerProfilesBatch(earnerIds) {
    const ids = earnerIds.map(String);
    const results = new Map();

    // Check Redis cache for all earners in parallel
    const cached = await Promise.all(ids.map(id => Promise.all([
        redisClient.hGetAll(`user:${id}:profile`).catch(() => ({})),
        redisClient.hGetAll(`user:${id}:mood`).catch(() => ({})),
    ])));

    const misses = [];
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const [profile, mood] = cached[i];
        if (profile && profile.id) {
            results.set(id, {
                id,
                safe_mode:     profile.safe_mode === 'true',
                mother_tongue: profile.mother_tongue || null,
                city_id:       profile.city_id ? parseInt(profile.city_id) : null,
                total_calls:   parseInt(profile.total_calls) || 0,
                mood_tag:      mood.mood_tag || null,
                purpose:       mood.purpose  || 'open',
                mood_safe:     mood.safe_mode_compatible !== 'false',
            });
        } else {
            misses.push(id);
        }
    }

    if (misses.length) {
        const [profileRes, moodRes] = await Promise.all([
            pgPool.query(
                `SELECT id, uuid, safe_mode, mother_tongue, city_id, total_calls FROM users WHERE uuid = ANY($1::uuid[])`,
                [misses]
            ),
            pgPool.query(
                `SELECT earner_uuid, mood_tag, purpose, safe_mode_compatible FROM earner_mood WHERE earner_uuid = ANY($1::uuid[])`,
                [misses]
            ),
        ]);
        const moodMap = new Map(moodRes.rows.map(r => [r.earner_uuid, r]));
        for (const row of profileRes.rows) {
            const id = row.uuid;
            const moodRow = moodMap.get(id) || {};
            const profile = {
                id,
                safe_mode:     !!row.safe_mode,
                mother_tongue: row.mother_tongue || null,
                city_id:       row.city_id       || null,
                total_calls:   row.total_calls   || 0,
                mood_tag:      moodRow.mood_tag  || null,
                purpose:       moodRow.purpose   || 'open',
                mood_safe:     moodRow.safe_mode_compatible !== false,
            };
            results.set(id, profile);
            cacheEarnerProfile(id, buildEarnerCacheArgs(row, moodRow)).catch(() => {});
        }
    }

    return results;
}

// Load earner's scoring profile. Checks Redis cache first; falls back to DB.
// Loads: safe_mode, mood_tag, purpose, total_calls, mother_tongue, city_id.
async function loadEarnerProfile(earnerId) {
    const id = String(earnerId); // users.uuid — also the profile cache key
    try {
        // Profile + mood hashes fetched together (one round-trip; mood unused on a miss)
        const [cached, mood] = await Promise.all([
            redisClient.hGetAll(`user:${id}:profile`),
            redisClient.hGetAll(`user:${id}:mood`).catch(() => ({})),
        ]);
        if (cached && cached.id) {
            return {
                id,
                safe_mode:     cached.safe_mode === 'true',
                mother_tongue: cached.mother_tongue || null,
                city_id:       cached.city_id ? parseInt(cached.city_id) : null,
                total_calls:   parseInt(cached.total_calls) || 0,
                mood_tag:      mood.mood_tag  || null,
                purpose:       mood.purpose   || 'open',
                mood_safe:     mood.safe_mode_compatible !== 'false',
            };
        }
    } catch { /* cache miss */ }

    const [profileRes, moodRes] = await Promise.all([
        pgPool.query(
            `SELECT id, safe_mode, mother_tongue, city_id, total_calls FROM users WHERE uuid = $1`,
            [id]
        ),
        pgPool.query(
            `SELECT mood_tag, purpose, safe_mode_compatible FROM earner_mood WHERE earner_uuid = $1`,
            [id]
        ),
    ]);

    const row = profileRes.rows[0];
    if (!row) return null;
    const moodRow = moodRes.rows[0] || {};

    const profile = {
        id,
        safe_mode:     !!row.safe_mode,
        mother_tongue: row.mother_tongue || null,
        city_id:       row.city_id       || null,
        total_calls:   row.total_calls   || 0,
        mood_tag:      moodRow.mood_tag  || null,
        purpose:       moodRow.purpose   || 'open',
        mood_safe:     moodRow.safe_mode_compatible !== false,
    };

    cacheEarnerProfile(id, buildEarnerCacheArgs(row, moodRow)).catch(() => {});

    return profile;
}

// — Dynamic Matching: Scoring ——————————————————————————————————————

// Compatibility score (Tier-2 per-payer ranking).
//
// Dimensions:
//   Mood match          — +50 pts for exact match
//   Behavioral quality  — avg_call_duration + distinct_repeat_payers (max 40 pts)
//   Daily-goal steering — floor-first +100 (if below ₹250/day) + deficit fraction max 30
//   Dynamic             — starvation +5, hot_streak +5, cooling -8
//   Mother tongue       — +3
//   Purpose             — +20 exact, +8 when either side is open, +0 compatible fallback
//   Preferred city      — +15 (payer's chosen city); else +1 same home city
//   Preferred locality  — +10 (only on top of a city match)
//
// Load penalty is NOT applied here — it lives in computeScore (Tier-1 placement score).
// prefs: { purpose, purposePass, city, localities } — the payer's search-time choices.
async function computeCompatibilityScore(payerProfile, earnerData, queueDepth, payerMoodTag, prefs = {}) {
    const breakdown = {};

    // — Mood match (50 pts) ————————————————————————————————
    const moodPts = (payerMoodTag && earnerData.mood_tag === payerMoodTag) ? 50 : 0;
    breakdown.mood = moodPts;

    // — EQS — primary quality signal (max 40 pts) ——————————————
    // earnerData.eqsScore is pre-fetched in buildFilteredCandidates
    const eqsScore = earnerData.eqsScore ?? 0.5;
    const eqsPts   = Math.min(40, eqsScore * 40);
    breakdown.eqs  = parseFloat(eqsPts.toFixed(2));

    // — Acceptance reliability (max 20 pts) — from behavioral EMA + miss streak —
    // behavioral_score EMA already computed and attached to earnerData
    const acceptPts = matchStats.pHatAccept(earnerData._stats, earnerData._surface) * 20;
    breakdown.acceptance = parseFloat(acceptPts.toFixed(2));

    // — Recent load (max 15 pts) — inverse of today's call count ——————
    const callsToday = parseInt(earnerData.calls_today ?? '0', 10);
    const loadPts    = Math.max(0, 15 - callsToday * 1.5);
    breakdown.load   = parseFloat(loadPts.toFixed(2));

    // — Session duration/quality confidence (max 10 pts) ———————
    const isTrialPhase = earnerData.trial_calls_remaining !== null;
    const durationPts = earnerData._globals
        ? Math.min(10, (matchStats.baselineSecs(earnerData._stats, earnerData._surface, earnerData._globals) / 300) * 10)
        : isTrialPhase ? 5 : Math.min(10, (earnerData.avg_call_duration_secs / 300) * 10);
    breakdown.duration = parseFloat(durationPts.toFixed(2));

    // — Tier prior (0-10 pts, config-gated) ————————————————————
    // Ordinal = position among the active tiers by sort_order (0 = lowest), so admin-managed tier keys
    // rank correctly; the static map is only the fallback while the tier cache is empty. Same 0..3 values
    // for starter/growth/premium/elite, so the magnitudes are unchanged.
    const TIER_ORDINALS = { starter: 0, growth: 1, premium: 2, elite: 3 };
    const tierKey       = earnerData.earner_tier ?? 'starter';
    const tierRank      = Object.keys(EARNER_TIERS)
        .sort((a, b) => (EARNER_TIERS[a].sortOrder ?? 0) - (EARNER_TIERS[b].sortOrder ?? 0))
        .indexOf(tierKey);
    const tierOrdinal   = tierRank >= 0 ? tierRank : (TIER_ORDINALS[tierKey] ?? 0);
    const tierWeight    = Number.isFinite(featureFlags.TIER_RANK_WEIGHT) ? featureFlags.TIER_RANK_WEIGHT : 0;
    const tierPts       = tierOrdinal * tierWeight * 10;
    breakdown.tier      = parseFloat(tierPts.toFixed(2));

    // — Cold-start exploration bonus (5 pts for earners with < MM.BOOTSTRAP_THRESHOLD calls) —
    const totalCalls = parseInt(earnerData.total_calls ?? '0', 10);
    const explorePts = (!payerMoodTag && totalCalls < (MM.BOOTSTRAP_THRESHOLD || 10)) ? 5 : 0;
    breakdown.explore = explorePts;

    // — Daily-goal steering + dynamic Redis reads — single pipeline ———————
    // The matching hot path pre-reads these for the whole slate (earnerData._dyn); other callers read them here.
    let dynVals = Array.isArray(earnerData._dyn) ? earnerData._dyn : null;
    if (!dynVals) {
        const today = todayDateStr();
        const pipe = redisClient.multi();
        pipe.get(`earner:daily_earnings_paise:${earnerIdOf(earnerData)}:${today}`);
        pipe.get(`earner:queue_joined:${earnerIdOf(earnerData)}`);
        pipe.get(`earner:hot_streak:${earnerIdOf(earnerData)}`);
        pipe.get(`earner:cooling:${earnerIdOf(earnerData)}`);
        dynVals = await pipe.exec().catch(() => [null, null, null, null]);
    }
    const [dailyStr, joinedAtStr, hotStreak, cooling] = dynVals;

    const dailyEarned = parseInt(dailyStr) || 0;
    breakdown.daily_goal = 0;
    breakdown.daily_earned_paise = dailyEarned;

    // — Dynamic adjustments ————————————————————————————————
    const joinedAt      = parseInt(joinedAtStr) || 0;
    const waitMins      = joinedAt ? (Date.now() - joinedAt) / 60000 : 0;
    const starvationPts = waitMins > 5 ? 5 : 0;
    const dynamicPts    = (hotStreak ? 5 : 0) - (cooling ? 8 : 0) + starvationPts;
    breakdown.dynamic = dynamicPts;

    // — Mother tongue bonus ————————————————————————————————
    breakdown.mother_tongue = (
        payerProfile?.mother_tongue && earnerData.mother_tongue &&
        payerProfile.mother_tongue.toLowerCase() === earnerData.mother_tongue.toLowerCase()
    ) ? 3 : 0;

    // — Purpose (payer's explicit choice only; "open" is neutral) ————————
    const payerPurpose = prefs.purpose || 'open';
    breakdown.purpose = payerPurpose === 'open' ? 0
        : (prefs.purposePass === 1 || prefs.purposePass === 2) && (earnerData.purpose || 'open') === payerPurpose ? 20
        : prefs.purposePass === 3 ? 8
        : prefs.purposePass === 4 ? 4
        : 0;

    // — City + locality ————————————————————————————————————
    const earnerCity = norm(earnerData.city) || norm((earnerData.location || '').split(',')[0]);
    if (prefs.city) {
        breakdown.city = earnerCity && earnerCity === norm(prefs.city) ? 15 : 0;
    } else {
        breakdown.city = (
            payerProfile.city_id != null && earnerData.city_id != null &&
            payerProfile.city_id === earnerData.city_id
        ) ? 1 : 0;
    }
    const wantedLocalities = (prefs.localities || []).map(norm).filter(Boolean);
    breakdown.locality = breakdown.city === 15 && wantedLocalities.length &&
        wantedLocalities.includes(norm(earnerData.locality)) ? 10 : 0;

    breakdown.lang_primary = prefs.bucketLang
        && normalizeLanguage(earnerData.language) === prefs.bucketLang ? MV2.LANG_PRIMARY_PTS : 0;

    const total = Math.max(0,
        breakdown.lang_primary +
        breakdown.mood +
        breakdown.eqs +
        breakdown.acceptance +
        breakdown.load +
        breakdown.duration +
        breakdown.tier +
        breakdown.explore +
        breakdown.daily_goal +
        breakdown.dynamic +
        breakdown.mother_tongue +
        breakdown.purpose +
        breakdown.city +
        breakdown.locality
    );

    // A non-finite term (null/garbage column) must not turn the whole score into NaN and break ordering.
    if (!Number.isFinite(total)) {
        console.error('[matchmaking] non-finite compat score', JSON.stringify(breakdown));
        return { score: 0, breakdown };
    }
    return { score: parseFloat(total.toFixed(2)), breakdown };
}

// Set hot-streak key after a high rating (called from callRoutes.js rating endpoint).
async function setEarnerHotStreak(earnerId) {
    await redisClient.set(`earner:hot_streak:${earnerId}`, '1', { EX: 7200 }).catch(() => {});
}

// Set cooling-period key after a low rating.
async function setEarnerCooling(earnerId) {
    await redisClient.set(`earner:cooling:${earnerId}`, '1', { EX: 14400 }).catch(() => {});
}

// Update behavioral score from a micro-rating or post-call signal.
// Score is a rolling average stored as 0-1 float.
async function updateEarnerBehavioralScore(earnerId, signalValue) {
    const key = `earner:behavioral_score:${earnerId}`;
    const raw = await redisClient.get(key).catch(() => null);
    // Exponential moving average (alpha=0.2). Use signal as seed on first call regardless of its value.
    const updated = raw == null ? signalValue : (0.8 * (parseFloat(raw) || 0) + 0.2 * signalValue);
    await redisClient.set(key, String(updated.toFixed(4)), { EX: 86400 * 30 }).catch(() => {});
}

// Record earner's queue-join timestamp for starvation-boost computation.
// onlyIfAbsent: keep an existing join time (NX) — replaces a GET-then-SET round trip.
async function recordEarnerQueueJoin(earnerId, { onlyIfAbsent = false } = {}) {
    const opts = onlyIfAbsent ? { NX: true, EX: 3600 } : { EX: 3600 };
    await redisClient.set(`earner:queue_joined:${earnerId}`, String(Date.now()), opts).catch(() => {});
}

async function clearEarnerQueueJoin(earnerId) {
    await redisClient.del(`earner:queue_joined:${earnerId}`).catch(() => {});
}

// Payer answered the safe-mode notice (optional — it auto-confirms after (MM.SAFE_ACK_SECS * 1000)).
// accepted=true → continue (naughty check, then connect); false → skip this earner, keep searching.
async function handleSafeModeAck(callId, accepted, payerSocket) {
    return resolveConsent(String(callId), 'safe', accepted, payerSocket?.data?.userId);
}

// Winning earner answered a naughty-mode payer's request (auto-confirms after (MM.NAUGHTY_ACK_SECS * 1000)).
// accepted=true → connect; false → cancel, re-queue her, the payer keeps searching.
async function handleNaughtyAck(callId, accepted, earnerSocket) {
    return resolveConsent(String(callId), 'naughty', accepted, earnerSocket?.data?.userId);
}

// Notify an earner that their referred payer is waiting for a call
async function notifyEarnerToConnect(earnerId, payerUserId) {
    const payerRow = await pgPool.query('SELECT name FROM users WHERE uuid = $1', [payerUserId]);
    const payerName = payerRow.rows[0]?.name || 'Someone you referred';
    const msg = `${payerName} (your referral) is looking to connect — go online to take the call!`;
    await pgPool.query(
        `INSERT INTO notifications (user_uuid, type, message, created_at)
         VALUES ($1, 'referral_payer_waiting', $2, NOW())`,
        [earnerId, msg]
    );
    if (io) io.to(`user:${earnerId}`).emit('notification:new', { type: 'referral_payer_waiting', message: msg });
}

// — Exports ————————————————————————————————————————————————————

module.exports = {
    setDependencies,
    isEarner,
    isPayer,
    normalizeLanguage,
    eligibleSurfaces,
    enqueueEarner,
    guardedSystemEnqueue,
    earnerInitiatedEnqueue,
    dequeueEarner,
    dequeueEarnerFromSurfaces,
    refreshEarnerScore,
    releaseEarner,
    activateEarner,
    claimCallWinner,
    releaseLoserEarner,
    incrementCallCounters,
    loadEarnerData,
    invalidateEarnerEligibility,
    startPayerQueue,
    stopPayerQueue,
    parsePayerPrefs,
    applyPayerPrefs,
    updatePayerPrefs,
    cleanupPayerSession,
    onEarnerAccept,
    onEarnerReject,
    onEarnerAvailable,
    handleEarnerNoAnswer,
    resetEarnerMisses,
    schedulePoolCountBroadcast,
    savePayerQueueState,
    clearPayerQueueState,
    incrementBucketDepth,
    uncountPayerDepth,
    decrementBucketDepth,
    logMatchEvent,
    sweepStaleEarners,
    addToSkipSet,
    getEarnerQueueKeys,
    SURFACES,
    // Dynamic matching
    loadPayerProfile,
    loadEarnerProfile,
    invalidateUserProfileCache,
    setEarnerHotStreak,
    setEarnerCooling,
    updateEarnerBehavioralScore,
    recordEarnerQueueJoin,
    clearEarnerQueueJoin,
    handleSafeModeAck,
    handleNaughtyAck,
    leavePendingMatch,
    onEarnerSocketGone,
    RING_TTL_MS,
    // Admin-editable (Matching Rules): getters so readers always see the live value.
    get SURFACE_TIMEOUTS() { return surfaceTimeouts(); },
    get BUCKET_CAP() { return MM.BUCKET_CAP; },
    get RING_GROUP_SIZE() { return MM.RING_GROUP_SIZE; },
    VALID_MOODS,
    MOOD_LABELS,
    VALID_PURPOSES,
    PURPOSE_LABELS,
    getPurposePass,
    computeCompatibilityScore,
    refreshEarnerGoLiveScore,
    get GO_LIVE_EXPIRY_SECS() { return MM.GO_LIVE_EXPIRY_SECS; },
    // Rate locking / wallet hold
    getDemandBand,
    getLockedRate,
    getLockedRateForPayer,
    placeMatchHold,
    releaseCoinHold,
    claimPayerJoin,
    sweepOrphanedRingingCalls,
};
