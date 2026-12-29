const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');
const mm = require('../services/matchmakingService');
const { patchSession, revokeAllSessions } = require('../services/sessionStore');
const { withTransaction } = require('../services/idempotencyService');
const { recomputeVerificationAsync, recomputeVerification, verifiedSql, isVerified } = require('../services/verificationService');
const blockService = require('../services/blockService');
const presence = require('../services/presence');
const { receiveImage, sanitizeImage, uploadErrorToHttp, screenImage } = require('../utils/imageSafety');
const photoStorage = require('../utils/photoStorage');
const { getCloudinary } = photoStorage;

// Viewing someone else's profile requires a verified account. Own profile and the
// person you're currently on a call with stay visible.
async function requireVerifiedToView(req, res, next) {
    const viewerId = req.user.id;
    const targetId = req.params.userId;
    if (viewerId === targetId) return next();
    try {
        // Verified viewers (the common case) need one cheap boolean read; the full recompute (earner call
        // history subquery + possible UPDATE) only runs for the unverified, who need the checklist anyway.
        if (await isVerified(pgPool, viewerId)) return next();
        const v = await recomputeVerification(pgPool, viewerId);
        if (v?.status === 'verified') return next();

        const inCall = await pgPool.query(
            `SELECT 1 FROM call_sessions
             WHERE status IN ('ringing', 'active')
               AND ((caller_uuid = $1 AND receiver_uuid = $2) OR (caller_uuid = $2 AND receiver_uuid = $1))
             LIMIT 1`,
            [viewerId, targetId]
        );
        if (inCall.rowCount > 0) return next();

        const { stored_status, ...verification } = v || {};
        return res.status(403).json({
            error: 'Get verified to view the profile',
            code: 'VERIFICATION_REQUIRED',
            verification,
        });
    } catch (err) {
        console.error('[profile] verification gate:', err.message);
        return res.status(500).json({ error: 'Internal server error' });
    }
}

// Dependencies will be set from server.js
let pgPool, redisClient, io;

// Initialize dependencies
router.setDependencies = (pool, redis, ioInstance) => {
    pgPool = pool;
    redisClient = redis;
    io = ioInstance;
};

const { authenticate, optionalAuthenticate } = require('../middleware/authMiddleware');

// ---------------------------------------------------------------------------
// User serialization
// ---------------------------------------------------------------------------
// Coerce driver-specific types (MySQL TINYINT 0/1) to real JS booleans, but
// leave undefined and null unchanged so callers can distinguish "missing from
// session" from explicitly false.
function coerceBool(v) {
    if (v === true || v === 1) return true;
    if (v === false || v === 0) return false;
    return v; // null / undefined pass through
}

function serializeUser(row) {
    if (!row) return row;
    const u = { ...row };
    if ('onboarding_complete' in u) u.onboarding_complete = coerceBool(u.onboarding_complete);
    if (typeof u.interests === 'string') { try { u.interests = JSON.parse(u.interests); } catch { u.interests = []; } } else { u.interests = u.interests ?? []; }
    if (typeof u.preferences === 'string') { try { u.preferences = JSON.parse(u.preferences); } catch { u.preferences = {}; } } else { u.preferences = u.preferences ?? {}; }
    if (typeof u.privacy_settings === 'string') { try { u.privacy_settings = JSON.parse(u.privacy_settings); } catch { u.privacy_settings = {}; } } else { u.privacy_settings = u.privacy_settings ?? {}; }
    return u;
}

// ---------------------------------------------------------------------------
// Validation helpers (shared by PUT and onboarding-complete)
// ---------------------------------------------------------------------------
// Reject non-integer strings like "25abc" or "18.9". Same 18-99 range as the UI.
function parseAge(raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 18 || n > 99) return null;
    return n;
}

// Editable profile field rules (PUT /api/profile). Lengths match the Edit Profile UI.
const FIELD_LIMITS = {
    name: 50, bio: 300, status_message: 80, opener_message: 500, character_bio: 500,
    city: 100, country: 100, locality: 100, location: 200,
};
const VALID_GENDERS = ['male', 'female', 'other'];
const NAME_LOCK_DAYS = 15;
const MAX_LANGUAGES = 5;
// "Vibe" (internal: mood) and purpose — the option keys from config/matchPrefs.
const VALID_MATCH_MOODS = ['Exploring', 'Playful', 'Hyped', 'Lonely'];
const VALID_MATCH_PURPOSES = ['Casual', 'Love', 'Exploring'];
const VALID_INTEREST_TAGS = [
    'music', 'movies', 'travel', 'fitness', 'cooking', 'gaming', 'books',
    'fashion', 'technology', 'art', 'sports', 'spirituality', 'politics',
    'comedy', 'finance', 'astrology', 'photography', 'nature',
];
const MAX_INTERESTS = 10;
const PERSONALITY_VALUES = {
    relationship_goal: ['love', 'friends', 'conversations', 'vibing'],
    conflict_resolution: ['calm-discussion', 'compromise', 'need-space', 'avoid'],
    respect_commitment: ['yes', 'no'],
    identity_verification_willing: ['yes', 'maybe', 'no'],
};
// "Looking for" is no longer asked separately; it follows match_purpose because Discover/Expert filters read it.
const PURPOSE_TO_GOAL = { Love: 'love', Friends: 'friends', Casual: 'vibing', Exploring: 'conversations' };

/** Normalise an interests array to valid lowercase tags. Returns null if invalid. */
function cleanInterests(raw) {
    if (raw === null) return [];
    if (!Array.isArray(raw)) return null;
    const tags = [...new Set(raw.filter(t => typeof t === 'string').map(t => t.trim().toLowerCase()))];
    if (tags.length > MAX_INTERESTS || tags.some(t => !VALID_INTEREST_TAGS.includes(t))) return null;
    return tags;
}

/** Refresh the interests Redis set + matchmaking profile cache after users.interests changed. */
function refreshInterestCache(userId, tags) {
    mm.invalidateUserProfileCache(String(userId)).catch(() => {});
    const key = `user:${userId}:interests`;
    const multi = redisClient.multi().del(key);
    if (tags.length) multi.sAdd(key, tags).expire(key, 900);
    multi.exec().catch(() => {});
}

/** 404 the same way as a missing user, so a block is indistinguishable from "not found". */
async function blockedEitherWay(viewerId, targetId) {
    if (!viewerId || !targetId) return false;
    try {
        return await blockService.isBlockedEitherWay(pgPool, redisClient, viewerId, targetId);
    } catch (err) {
        // Fail closed: if we can't tell, treat the pair as blocked.
        console.error('[profile] block check:', err.message);
        return true;
    }
}

// Picture / avatar inputs (PUT /profile). profile_picture is an illustrated tile or a URL on our
// own Cloudinary cloud / R2 bucket; avatar_key is one of the emoji avatars from SignIn.
const ILLUSTRATED_PIC_RE = /^illustrated:(male|female):([0-9]|1[0-5])$/;
const VALID_AVATAR_KEYS = ['fox', 'cat', 'bear', 'wolf', 'panda', 'owl', 'lion', 'rabbit'];
const PROFILE_PICTURE_MAX = 500; // VARCHAR(500)

function isOwnMediaUrl(value) {
    let u;
    try { u = new URL(value); } catch { return false; }
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    try {
        const cloud = process.env.CLOUDINARY_URL && new URL(process.env.CLOUDINARY_URL).hostname;
        if (cloud && u.host === 'res.cloudinary.com' && u.pathname.startsWith(`/${cloud}/`)) return true;
    } catch { /* malformed CLOUDINARY_URL */ }
    try {
        const r2 = process.env.R2_PUBLIC_URL && new URL(process.env.R2_PUBLIC_URL);
        const base = r2 && (r2.pathname.endsWith('/') ? r2.pathname : `${r2.pathname}/`);
        if (r2 && u.origin === r2.origin && u.pathname.startsWith(base)) return true;
    } catch { /* malformed R2_PUBLIC_URL */ }
    return false;
}

function isValidProfilePicture(v) {
    if (v === null) return true;
    if (typeof v !== 'string' || v.length > PROFILE_PICTURE_MAX) return false;
    return ILLUSTRATED_PIC_RE.test(v) || isOwnMediaUrl(v);
}

// ---------------------------------------------------------------------------
// Public profile views. Every surface that shows someone else applies the same rules:
// the owner's privacy toggles, ghost mode, no moderation fields, and the soft verification
// gate (unverified viewers and guests get a teaser).
// ---------------------------------------------------------------------------

/** Enforce the owner's privacy server-side — the client toggle alone hides nothing. */
function applyPrivacyMasks(profile) {
    const ps = profile.privacy_settings || {};
    if (ps.showProfilePic === false) profile.profile_picture = null;
    if (ps.showLocation === false) {
        profile.location = null; profile.city = null; profile.country = null;
    }
    if (ps.showAge === false) profile.age = null;
    return profile;
}

// What an unverified viewer sees of someone else, on the full profile and in lists.
const TEASER_FIELDS = [
    'uuid', 'name', 'age', 'gender', 'gender_verified', 'is_verified', 'verification_status', 'is_earner',
    'voice_intro_url', 'voice_intro_duration_sec',
];
// List card fields a verified viewer also gets. Anything not named here (moderation counters,
// session time, contact details, privacy settings) is never sent.
const SUMMARY_FIELDS = [
    ...TEASER_FIELDS,
    'bio', 'profile_picture', 'avatar_key', 'location', 'city', 'country', 'interests', 'language',
    'status_message', 'relationship_goal', 'respect_commitment', 'conflict_resolution',
    'identity_verification_willing', 'character_bio', 'safe_mode',
    'coins_per_min', 'avg_call_rating', 'total_calls', 'photo_count',
];
// List bookkeeping rather than profile content: presence, Discover status, call availability, account kind.
const LIST_META_FIELDS = [
    'account_type', 'is_guest', 'is_online', 'last_active', 'last_login', 'chat_status', 'avg_reply_secs',
    'audio_available', 'video_available', 'chat_available', 'audio_calls_enabled', 'video_calls_enabled',
];
const PRESENCE_FIELDS = ['is_online', 'last_active', 'last_login', 'chat_status'];

/**
 * Public profile summary for list endpoints (Discover, Browse, friends, follows, viewers).
 * `row` is a users row — uuid, privacy_settings, show_online and is_verified (verifiedSql) plus
 * the card fields — and may carry resolved presence. `viewer` is { isGuest, verified }.
 * Returns only whitelisted fields, with id = uuid. Callers add their own list fields after.
 */
function serializePublicSummary(row, { isGuest = false, verified = false } = {}) {
    const u = applyPrivacyMasks(serializeUser(row));
    const fields = verified && !isGuest ? SUMMARY_FIELDS : TEASER_FIELDS;
    const out = {};
    for (const k of [...fields, ...LIST_META_FIELDS]) if (k in u) out[k] = u[k];
    out.id = String(u.uuid ?? u.id);
    out.uuid = out.id;
    out.is_verified = u.is_verified === true;
    if ('is_earner' in out) out.is_earner = !!out.is_earner;
    if (!out.is_earner) delete out.coins_per_min;
    // Ghost mode: no online pill, activity or call status.
    if (u.show_online === false) {
        for (const k of PRESENCE_FIELDS) if (k in out) out[k] = k === 'is_online' ? false : null;
    }
    // Voice intros are for logged-in (non-guest) viewers only.
    if (isGuest) {
        if ('voice_intro_url' in out) out.voice_intro_url = null;
        if ('voice_intro_duration_sec' in out) out.voice_intro_duration_sec = null;
    }
    return out;
}

/** { isGuest, verified } for the requester. Fails closed (unverified) if the lookup errors. */
async function viewerContext(pg, req) {
    if (req.isGuest) return { isGuest: true, verified: false };
    const verified = await isVerified(pg, req.user.id).catch((err) => {
        console.error('[profile] viewer verification:', err.message);
        return false;
    });
    return { isGuest: false, verified };
}

// Rate limiter for expensive endpoints — keyed per user ID (not IP, to handle NAT correctly)
const matchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many requests, please slow down' },
    skipFailedRequests: true,
});

// GET /api/profile - Get user profile
router.get('/', authenticate, async (req, res) => {
    try {
        // Handle guest users
        if (req.isGuest) {
            const guestProfile = {
                id: req.user.id,
                email: null,
                name: req.user.name || 'Guest User',
                age: req.user.age || 0,
                gender: req.user.gender || 'unknown',
                bio: 'Browsing as a guest. Register for full access!',
                profile_picture: null,
                location: null,
                interests: [],
                preferences: {},
                account_type: 'guest',
                premium_tier: 'free',
                created_at: req.user.created_at,
                total_session_time: 0,
                last_login: null,
                flag_count: 0,
                is_flagged: false,
                current_session_time: 0,
                total_time_with_current: 0
            };
            return res.status(200).json({ profile: guestProfile });
        }

        const result = await pgPool.query(
            `SELECT id, uuid, email, name, age, gender, bio, profile_picture, location, city, locality, country,
                    interests, preferences, account_type, premium_tier, created_at,
                    total_session_time, last_login, flag_count, is_flagged,
                    gender_verified, ${verifiedSql()} AS is_verified, privacy_settings,
                    relationship_goal, respect_commitment, conflict_resolution,
                    identity_verification_willing, character_bio, status_message,
                    language, languages, avatar_key, voice_intro_url, voice_intro_duration_sec,
                    sound_enabled, onboarding_complete, opener_message,
                    email_verified, phone_verified, earner_tier, is_earner, language_flexible,
                    audio_available, video_available, chat_available, 
                    match_mood, match_purpose, naughty_mode, name_changed_at, last_reminded_at,
                    (password_hash IS NOT NULL) AS has_password,
                    COALESCE(like_count, 0)::int AS likes_count,
                    (SELECT COUNT(*)::int FROM profile_views WHERE viewed_uuid = users.uuid) AS views_count,
                    (SELECT COUNT(*)::int FROM friend_requests
                       WHERE status = 'accepted' AND (sender_uuid = users.uuid OR receiver_uuid = users.uuid)) AS friends_count,
                    (SELECT COUNT(*)::int FROM user_follows WHERE following_uuid = users.uuid) AS follower_count,
                    (SELECT COUNT(*)::int FROM user_follows WHERE follower_uuid = users.uuid) AS following_count
             FROM users WHERE uuid = $1`,
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Profile not found' });
        }

        const profile = serializeUser(result.rows[0]);

        // Get current session duration
        const loginTimeStr = await redisClient.get(`user_status:${req.user.id}:login_time`);
        const currentSessionTime = loginTimeStr ? Math.floor((Date.now() - parseInt(loginTimeStr)) / 1000) : 0;
        profile.current_session_time = currentSessionTime;
        profile.total_time_with_current = (profile.total_session_time || 0) + currentSessionTime;

        res.status(200).json({ profile });
    } catch (error) {
        console.error('Get profile error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /api/profile - Update user profile
// Note: onboarding_complete is intentionally NOT in the destructure — clients cannot set it here.
// gender_verified is intentionally NOT accepted — it is only set by the OTP/verification flow.
// Use POST /api/profile/onboarding-complete to complete onboarding.
router.put('/', authenticate, async (req, res) => {
    const { name, age, gender, bio, location, country, city, locality, interests, preferences, profile_picture, relationship_goal, respect_commitment, conflict_resolution, identity_verification_willing, character_bio, status_message, privacy_settings, audio_calls_enabled, video_calls_enabled, language, languages, language_flexible, avatar_key, sound_enabled, show_online, read_receipts, safe_mode, opener_message, match_mood, match_purpose, last_reminded_at } = req.body;

    try {
        // Guests can ONLY update their profile picture — block all other fields
        if (req.isGuest) {
            const blockedFields = [
                name, age, gender, bio, location, country, city, locality, interests, preferences,
                relationship_goal, respect_commitment, conflict_resolution,
                identity_verification_willing, character_bio, status_message,
                opener_message, languages, match_mood, match_purpose,
            ];
            if (blockedFields.some(f => f !== undefined)) {
                return res.status(403).json({ error: 'Guests can only update their profile picture. Register for full access.' });
            }
            if (profile_picture === undefined) {
                return res.status(400).json({ error: 'No fields to update' });
            }
            if (!isValidProfilePicture(profile_picture)) {
                return res.status(400).json({ error: 'Invalid profile picture', code: 'INVALID_PICTURE', field: 'profile_picture' });
            }
            // authenticate already loaded the session into req.user — no second GET.
            // patchSession only updates a live session and doesn't extend the guest hour.
            const token = req.cookies.authToken;
            const sessionData = { ...req.user, profile_picture };
            const saved = await patchSession(redisClient, token, sessionData);
            if (saved) {
                return res.status(200).json({
                    profile: {
                        ...sessionData,
                        profile_picture,
                        bio: 'Browsing as a guest. Register for full access!',
                        interests: [],
                        preferences: {},
                    }
                });
            }
            return res.status(500).json({ error: 'Failed to update guest session' });
        }

        const updates = [];
        const values = [];
        let paramCount = 1;

        // -- Validation (all before any write) --
        const invalid = (field, code, error) => res.status(422).json({ error, code, field });
        const tooLong = (field, v) => v != null && String(v).length > FIELD_LIMITS[field];
        for (const field of ['name', 'bio', 'status_message', 'opener_message', 'character_bio', 'city', 'country', 'locality', 'location']) {
            const v = req.body[field];
            if (v !== undefined && v !== null && typeof v !== 'string') return invalid(field, 'INVALID_TYPE', `${field} must be text`);
            if (tooLong(field, v)) return invalid(field, 'TOO_LONG', `${field} must be at most ${FIELD_LIMITS[field]} characters`);
        }
        if (name !== undefined && !String(name || '').trim()) return invalid('name', 'REQUIRED', 'Name is required');
        if (gender !== undefined && !VALID_GENDERS.includes(String(gender || '').toLowerCase())) {
            return invalid('gender', 'INVALID_GENDER', `gender must be one of: ${VALID_GENDERS.join(', ')}`);
        }
        if (match_mood !== undefined && match_mood !== null && !VALID_MATCH_MOODS.includes(match_mood)) {
            return invalid('match_mood', 'INVALID_VALUE', `match_mood must be one of: ${VALID_MATCH_MOODS.join(', ')}`);
        }
        if (match_purpose !== undefined && match_purpose !== null && !VALID_MATCH_PURPOSES.includes(match_purpose)) {
            return invalid('match_purpose', 'INVALID_VALUE', `match_purpose must be one of: ${VALID_MATCH_PURPOSES.join(', ')}`);
        }
        for (const [field, allowed] of Object.entries(PERSONALITY_VALUES)) {
            const v = req.body[field];
            if (v !== undefined && v !== null && v !== '' && !allowed.includes(v)) {
                return invalid(field, 'INVALID_VALUE', `${field} must be one of: ${allowed.join(', ')}`);
            }
        }
        let cleanedInterests;
        if (interests !== undefined) {
            cleanedInterests = cleanInterests(interests);
            if (cleanedInterests === null) {
                return invalid('interests', 'INVALID_INTERESTS', `Up to ${MAX_INTERESTS} interests from: ${VALID_INTEREST_TAGS.join(', ')}`);
            }
        }
        if (languages !== undefined && languages !== null && !Array.isArray(languages)) {
            return invalid('languages', 'INVALID_TYPE', 'languages must be an array');
        }
        if (Array.isArray(languages) && languages.filter(l => typeof l === 'string' && l.trim()).length > MAX_LANGUAGES) {
            return invalid('languages', 'TOO_MANY', `At most ${MAX_LANGUAGES} languages`);
        }
        if (profile_picture !== undefined && !isValidProfilePicture(profile_picture)) {
            return res.status(400).json({ error: 'Invalid profile picture', code: 'INVALID_PICTURE', field: 'profile_picture' });
        }
        if (avatar_key !== undefined && avatar_key !== null && !VALID_AVATAR_KEYS.includes(avatar_key)) {
            return res.status(400).json({ error: `avatar_key must be one of: ${VALID_AVATAR_KEYS.join(', ')}`, code: 'INVALID_VALUE', field: 'avatar_key' });
        }

        if (name !== undefined) {
            // After onboarding a name change locks further changes for NAME_LOCK_DAYS.
            // Re-sending the current name is a no-op.
            const nextName = String(name).trim();
            const cur = await pgPool.query('SELECT name, name_changed_at, onboarding_complete FROM users WHERE uuid = $1', [req.user.id]);
            const row = cur.rows[0];
            if (row && coerceBool(row.onboarding_complete) && nextName !== (row.name || '').trim()) {
                const unlockAt = row.name_changed_at ? new Date(new Date(row.name_changed_at).getTime() + NAME_LOCK_DAYS * 86400000) : null;
                if (unlockAt && unlockAt > new Date()) {
                    const days = Math.ceil((unlockAt - Date.now()) / 86400000);
                    return res.status(403).json({
                        error: `You can change your name again in ${days} day${days === 1 ? '' : 's'}.`,
                        code: 'NAME_LOCKED', field: 'name', unlock_at: unlockAt.toISOString(),
                    });
                }
                updates.push('name_changed_at = NOW()');
            }
            updates.push(`name = $${paramCount++}`);
            values.push(nextName);
        }
        if (age !== undefined) {
            // null / '' clears the age
            let validAge = null;
            if (age !== null && age !== '') {
                validAge = parseAge(age);
                if (validAge === null) return invalid('age', 'INVALID_AGE', 'Age must be a whole number between 18 and 99');
            }
            updates.push(`age = $${paramCount++}`);
            values.push(validAge);
        }
        if (gender !== undefined) {
            // Gender decides earner status (who gets paid), so it locks once onboarding is done.
            // Changes after that go through support. Re-sending the same value is a no-op.
            const cur = await pgPool.query('SELECT gender, onboarding_complete FROM users WHERE uuid = $1', [req.user.id]);
            const row = cur.rows[0];
            const normGender = String(gender).toLowerCase();
            if (row && coerceBool(row.onboarding_complete) && row.gender && String(row.gender).toLowerCase() !== normGender) {
                return res.status(403).json({ error: 'Gender can’t be changed after signup. Contact support if it’s wrong.', code: 'GENDER_LOCKED' });
            }
            updates.push(`gender = $${paramCount++}`);
            values.push(normGender);
            // Keep is_earner in sync whenever gender changes
            updates.push(`is_earner = $${paramCount++}`);
            values.push(mm.isEarner(normGender));
        }
        if (bio !== undefined) {
            updates.push(`bio = $${paramCount++}`);
            values.push(bio ? String(bio).trim() || null : null);
        }
        // Location: city / country / locality columns are the source of truth; the composite
        // `location` string is rebuilt from them. A bare `location` is accepted only on its own.
        const nz = v => (v ? String(v).trim() || null : null);
        if (country !== undefined || city !== undefined) {
            const cur = await pgPool.query('SELECT city, country FROM users WHERE uuid = $1', [req.user.id]);
            const nextCity = city !== undefined ? nz(city) : cur.rows[0]?.city || null;
            const nextCountry = country !== undefined ? nz(country) : cur.rows[0]?.country || null;
            if (country !== undefined) { updates.push(`country = $${paramCount++}`); values.push(nextCountry); }
            if (city !== undefined) { updates.push(`city = $${paramCount++}`); values.push(nextCity); }
            updates.push(`location = $${paramCount++}`);
            values.push([nextCity, nextCountry].filter(Boolean).join(', ') || null);
        } else if (location !== undefined) {
            updates.push(`location = $${paramCount++}`);
            values.push(nz(location));
        }
        if (locality !== undefined) {
            updates.push(`locality = $${paramCount++}`);
            values.push(nz(locality));
        }
        if (interests !== undefined) {
            updates.push(`interests = $${paramCount++}`);
            values.push(JSON.stringify(cleanedInterests));
        }
        if (match_mood !== undefined) {
            updates.push(`match_mood = $${paramCount++}`);
            values.push(match_mood || null);
        }
        if (last_reminded_at !== undefined) {
            const today = new Date().toISOString().slice(0, 10);
            updates.push(`last_reminded_at = $${paramCount++}`);
            values.push(today);
        }
        if (match_purpose !== undefined) {
            updates.push(`match_purpose = $${paramCount++}`);
            values.push(match_purpose || null);
            if (relationship_goal === undefined && PURPOSE_TO_GOAL[match_purpose]) {
                updates.push(`relationship_goal = $${paramCount++}`);
                values.push(PURPOSE_TO_GOAL[match_purpose]);
            }
        }
        if (preferences !== undefined) {
            updates.push(`preferences = $${paramCount++}`);
            values.push(JSON.stringify(preferences));
        }
        if (profile_picture !== undefined) {
            updates.push(`profile_picture = $${paramCount++}`);
            values.push(profile_picture);
        }
        if (relationship_goal !== undefined) {
            updates.push(`relationship_goal = $${paramCount++}`);
            values.push(relationship_goal || null);
        }
        if (respect_commitment !== undefined) {
            updates.push(`respect_commitment = $${paramCount++}`);
            values.push(respect_commitment || null);
        }
        if (conflict_resolution !== undefined) {
            updates.push(`conflict_resolution = $${paramCount++}`);
            values.push(conflict_resolution || null);
        }
        if (identity_verification_willing !== undefined) {
            updates.push(`identity_verification_willing = $${paramCount++}`);
            values.push(identity_verification_willing || null);
        }
        if (character_bio !== undefined) {
            updates.push(`character_bio = $${paramCount++}`);
            values.push(nz(character_bio));
        }
        if (opener_message !== undefined) {
            updates.push(`opener_message = $${paramCount++}`);
            values.push(nz(opener_message));
        }
        if (status_message !== undefined) {
            updates.push(`status_message = $${paramCount++}`);
            values.push(nz(status_message));
        }
        if (privacy_settings !== undefined) {
            if (!privacy_settings || typeof privacy_settings !== 'object' || Array.isArray(privacy_settings)) {
                return res.status(422).json({ error: 'privacy_settings must be an object' });
            }
            updates.push(`privacy_settings = $${paramCount++}`);
            values.push(JSON.stringify(privacy_settings));
        }
        if (audio_calls_enabled !== undefined) {
            if (typeof audio_calls_enabled !== 'boolean') return invalid('audio_calls_enabled', 'INVALID_TYPE', 'audio_calls_enabled must be true or false');
            updates.push(`audio_calls_enabled = $${paramCount++}`);
            values.push(audio_calls_enabled);
        }
        if (video_calls_enabled !== undefined) {
            if (typeof video_calls_enabled !== 'boolean') return invalid('video_calls_enabled', 'INVALID_TYPE', 'video_calls_enabled must be true or false');
            updates.push(`video_calls_enabled = $${paramCount++}`);
            values.push(video_calls_enabled);
        }
        if (language !== undefined) {
            updates.push(`language = $${paramCount++}`);
            values.push(language);
        }
        if (languages !== undefined) {
            // null / [] clears the list (the scalar `language` used by matchmaking is kept)
            const cleaned = Array.isArray(languages)
                ? [...new Set(languages.filter(l => typeof l === 'string' && l.trim()).map(l => l.trim().slice(0, 40)))].slice(0, MAX_LANGUAGES)
                : [];
            updates.push(`languages = $${paramCount++}`);
            values.push(cleaned);
            // Keep the scalar language column in sync with the first entry.
            if (cleaned.length > 0 && language === undefined) {
                updates.push(`language = $${paramCount++}`);
                values.push(cleaned[0]);
            }
        }
        if (language_flexible !== undefined) {
            updates.push(`language_flexible = $${paramCount++}`);
            values.push(!!language_flexible);
        }
        if (avatar_key !== undefined) {
            updates.push(`avatar_key = $${paramCount++}`);
            values.push(avatar_key);
        }
        if (sound_enabled !== undefined) {
            updates.push(`sound_enabled = $${paramCount++}`);
            values.push(!!sound_enabled);
        }
        if (show_online !== undefined) {
            updates.push(`show_online = $${paramCount++}`);
            values.push(!!show_online);
            // Sync to Redis immediately so the socket ghost-mode check stays consistent
            // without needing a socket reconnect to pick up the new value.
            redisClient.set(`user_status:${req.user.id}:show_online`, String(!!show_online)).catch(() => {});
        }
        if (read_receipts !== undefined) {
            updates.push(`read_receipts = $${paramCount++}`);
            values.push(!!read_receipts);
        }
        if (safe_mode !== undefined) {
            updates.push(`safe_mode = $${paramCount++}`);
            values.push(!!safe_mode);
        }

        if (updates.length === 0) {
            return res.status(400).json({ error: 'No fields to update' });
        }

        values.push(req.user.id);

        const langChanging = language !== undefined || languages !== undefined || language_flexible !== undefined;
        const prevEarner = langChanging ? await mm.loadEarnerData(req.user.id).catch(() => null) : null;

        const result = await pgPool.query(
            `UPDATE users SET ${updates.join(', ')}, updated_at = NOW()
             WHERE uuid = $${paramCount}
             RETURNING id, uuid, email, name, age, gender, bio, location, city, locality, country, interests, preferences,
                profile_picture, relationship_goal, respect_commitment, conflict_resolution, identity_verification_willing, character_bio,
                status_message, gender_verified, ${verifiedSql()} AS is_verified, privacy_settings, language, languages, avatar_key, sound_enabled,
                show_online, read_receipts, safe_mode, onboarding_complete, opener_message, match_mood, match_purpose, naughty_mode, is_earner, name_changed_at`,
            values
        );

        const updatedProfile = serializeUser(result.rows[0]);
        if (gender !== undefined) recomputeVerificationAsync(pgPool, req.user.id);
        if (cleanedInterests !== undefined) refreshInterestCache(req.user.id, cleanedInterests);
        if (city !== undefined || age !== undefined || gender !== undefined
            || safe_mode !== undefined || language !== undefined || language_flexible !== undefined) {
            // user:{uuid}:profile is the payer AND earner scoring cache (matchmakingService, 15 min)
            mm.invalidateUserProfileCache(String(req.user.id)).catch(() => {});
        }

        if (prevEarner && (mm.normalizeLanguage(prevEarner.language) !== mm.normalizeLanguage(result.rows[0].language)
            || !!prevEarner.language_flexible !== !!(language_flexible ?? prevEarner.language_flexible))) {
            const surfaces = mm.eligibleSurfaces(prevEarner);
            const oldLang = mm.normalizeLanguage(prevEarner.language);
            const queued = surfaces.length && (await Promise.all(
                surfaces.map(s => redisClient.zScore(`matchmaking:${s}:${oldLang}`, String(req.user.id)).catch(() => null))
            )).some(v => v !== null);
            if (queued) {
                await mm.dequeueEarner(prevEarner).catch(() => {});
                const fresh = await mm.loadEarnerData(req.user.id).catch(() => null);
                if (fresh) await mm.guardedSystemEnqueue(fresh).catch(() => {});
            }
        }

        // Invalidate call caps cache so call:initiate picks up the new values immediately
        if (audio_calls_enabled !== undefined || video_calls_enabled !== undefined) {
            redisClient.del(`user_caps:${req.user.id}`).catch(() => {});
        }

        // Update session in Redis. RETURNING id is the integer PK — keep the session id as the uuid,
        // and keep the existing TTL so a profile edit doesn't shorten a 7-day session to 1 day.
        const token = req.cookies.authToken;
        const sessionData = { ...req.user, ...updatedProfile, id: req.user.id };
        await patchSession(redisClient, token, sessionData);

        res.status(200).json({
            message: 'Profile updated successfully',
            profile: updatedProfile
        });
    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Required fields shared by the completion route and the backfill script.
const ONBOARDING_REQUIRED = ['gender', 'age', 'country', 'city', 'language'];

// POST /api/profile/onboarding-complete
// Accepts the final wizard data, saves everything + sets onboarding_complete in one transaction.
// If already complete: returns the current user unchanged (profile edits go through PUT).
// Keep in sync with backfill-onboarding-complete.js.
// Referral bonus is gated on the flag transition so double-calls can't award it twice.
router.post('/onboarding-complete', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot complete onboarding' });
    try {
        const { gender, age, dob, country, city, locality, language, referralCode, match_mood, match_purpose, tosVersion } = req.body;
        const tos = typeof tosVersion === 'string' && tosVersion.trim().length <= 20 ? tosVersion.trim() : null;
        if (process.env.ONBOARDING_REQUIRE_TERMS === 'true' && !tos) {
            return res.status(422).json({ error: 'Accept the terms to continue', missing: ['tosVersion'] });
        }

        // Optional: the wizard's Vibe + purpose picks (ignored when not a known option)
        const mood = VALID_MATCH_MOODS.includes(match_mood) ? match_mood : null;
        const purpose = VALID_MATCH_PURPOSES.includes(match_purpose) ? match_purpose : null;

        // Validate required fields
        const incoming = { gender, age, country, city, language };
        const missing = ONBOARDING_REQUIRED.filter(f => !incoming[f]);
        if (missing.length > 0) {
            return res.status(422).json({ error: 'Required fields missing', missing });
        }
        const parsedAge = parseAge(age);
        if (parsedAge === null) {
            return res.status(422).json({ error: 'Required fields missing', missing: ['age'] });
        }

        const location = `${city}, ${country}`;
        const isEarner = mm.isEarner(gender);
        // Conditional update — IS NOT TRUE matches both false AND null (null ? false in SQL).
        // This is the idempotency gate and also handles rows where the column was added without
        // NOT NULL DEFAULT false (null rows can now complete onboarding).
        const result = await pgPool.query(
            `UPDATE users
             SET gender = $1, age = $2, dob = COALESCE($14::date, dob), country = $3, city = $4, language = $5,
                 location = $6, onboarding_complete = true, is_earner = $8,
                 locality = $9, onboarding_draft = NULL, updated_at = NOW(),
                 match_mood = COALESCE($10, match_mood), match_purpose = COALESCE($11, match_purpose),
                 relationship_goal = COALESCE(relationship_goal, $12),
                 age_confirmed_at = COALESCE(age_confirmed_at, NOW()),
                 tos_version = COALESCE($13::varchar, tos_version),
                 tos_accepted_at = CASE WHEN $13::varchar IS NOT NULL THEN NOW() ELSE tos_accepted_at END
             WHERE uuid = $7 AND onboarding_complete IS NOT TRUE
             RETURNING id, uuid, email, name, age, gender, bio, profile_picture, location, city, locality, country,
                 interests, preferences, account_type, premium_tier, created_at, relationship_goal,
                 gender_verified, ${verifiedSql()} AS is_verified, privacy_settings,
                 language, languages, avatar_key, sound_enabled, show_online, read_receipts,
                 safe_mode, onboarding_complete, is_earner`,
            [gender, parsedAge, country, city, language, location, req.user.id, isEarner, locality || null, mood, purpose, PURPOSE_TO_GOAL[purpose] || null, tos, dob || null]
        );

        const wasJustCompleted = result.rowCount > 0;

        let updated;
        if (wasJustCompleted) {
            updated = serializeUser(result.rows[0]);
            recomputeVerificationAsync(pgPool, req.user.id);
        } else {
            // Already complete — return current state, ignore incoming data.
            // The frontend should close the wizard using the returned user.
            const existing = await pgPool.query(
                `SELECT id, uuid, email, name, age, gender, bio, profile_picture, location, city, locality, country,
                        interests, preferences, account_type, premium_tier, created_at, relationship_goal,
                        gender_verified, ${verifiedSql()} AS is_verified, privacy_settings,
                        language, languages, avatar_key, sound_enabled, show_online, read_receipts,
                        safe_mode, onboarding_complete
                 FROM users WHERE uuid = $1`,
                [req.user.id]
            );
            if (existing.rows.length === 0) return res.status(404).json({ error: 'User not found' });
            updated = serializeUser(existing.rows[0]);
        }

        // Keep the session id as the uuid (RETURNING id is the integer PK, which made authMiddleware
        // rewrite the session again on the next request) and keep the remaining TTL.
        const token = req.cookies.authToken;
        const sessionData = { ...req.user, ...updated, id: req.user.id };
        await patchSession(redisClient, token, sessionData);

        // Referral bonus: only when the flag actually flipped this request.
        // Logged on failure so lost bonuses are traceable.
        const REFERRAL_SIGNUP_COINS = 50;
        if (wasJustCompleted && referralCode && typeof referralCode === 'string' && referralCode.trim().length === 6) {
            pgPool.query(
                `SELECT uuid FROM users WHERE referral_code = $1 AND uuid <> $2 LIMIT 1`,
                [referralCode.trim().toUpperCase(), req.user.id]
            ).then(async ref => {
                if (ref.rows.length > 0) {
                    // Free bonus = promotional coins (₹0 cash to earners), credited once per referred user with a ledger row.
                    const client = await pgPool.connect();
                    try {
                        await client.query('BEGIN');
                        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`referral_signup:${req.user.id}`]);
                        const dup = await client.query(
                            `SELECT 1 FROM coin_ledger WHERE reason = 'referral_signup_bonus' AND reference_id = $1 LIMIT 1`,
                            [String(req.user.id)]
                        );
                        if (!dup.rowCount) {
                            const bal = await client.query(
                                `UPDATE users SET promotional_coin_balance = COALESCE(promotional_coin_balance, 0) + $1,
                                    promo_expires_at = GREATEST(COALESCE(promo_expires_at, NOW()), NOW() + INTERVAL '7 days')
                                 WHERE uuid = $2 RETURNING promotional_coin_balance`,
                                [REFERRAL_SIGNUP_COINS, ref.rows[0].uuid]
                            );
                            await client.query(
                                `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
                                 VALUES ($1, $2, 'referral_signup_bonus', $3, $4)`,
                                [ref.rows[0].uuid, REFERRAL_SIGNUP_COINS, bal.rows[0].promotional_coin_balance, String(req.user.id)]
                            );
                        }
                        await client.query('COMMIT');
                    } catch (e) {
                        await client.query('ROLLBACK').catch(() => {});
                        throw e;
                    } finally {
                        client.release();
                    }
                }
            }).catch(err => console.error('[referral bonus] failed for user', req.user.id, ':', err.message));
        }

        res.status(200).json({ user: updated });
    } catch (error) {
        console.error('Onboarding complete error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ---------------------------------------------------------------------------
// Onboarding draft (resume the wizard after a refresh)
// ---------------------------------------------------------------------------
function sanitizeOnboardingDraft(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const str = v => (typeof v === 'string' ? v.slice(0, 100) : '');
    const strArr = (v) => (Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 20).map(x => x.slice(0, 100)) : []);
    const step = Number.isInteger(raw.step) && raw.step >= 1 && raw.step <= 7 ? raw.step : 1;
    return {
        step,
        langPhase: raw.langPhase === 2 ? 2 : 1,
        gender: str(raw.gender),
        dob: str(raw.dob),
        age: str(String(raw.age ?? '')),
        country: str(raw.country),
        city: str(raw.city),
        localities: strArr(raw.localities),
        primaryLang: str(raw.primaryLang),
        extraLangs: strArr(raw.extraLangs),
        purpose: str(raw.purpose),
        mood: str(raw.mood),
        referralCode: str(raw.referralCode).slice(0, 6),
        noReferral: raw.noReferral === true,
    };
}

// GET /api/profile/onboarding-draft
router.get('/onboarding-draft', authenticate, async (req, res) => {
    if (req.isGuest) return res.json({ draft: null });
    try {
        const { rows } = await pgPool.query(
            'SELECT onboarding_draft, onboarding_complete FROM users WHERE uuid = $1',
            [req.user.id]
        );
        if (!rows.length || coerceBool(rows[0].onboarding_complete)) return res.json({ draft: null });
        res.json({ draft: rows[0].onboarding_draft || null });
    } catch (error) {
        console.error('Onboarding draft read error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /api/profile/onboarding-draft
router.put('/onboarding-draft', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot save onboarding progress' });
    const draft = sanitizeOnboardingDraft(req.body);
    if (!draft) return res.status(400).json({ error: 'Invalid draft' });
    try {
        await pgPool.query(
            'UPDATE users SET onboarding_draft = $1 WHERE uuid = $2 AND onboarding_complete IS NOT TRUE',
            [JSON.stringify(draft), req.user.id]
        );
        res.status(204).end();
    } catch (error) {
        console.error('Onboarding draft save error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/profile/stats - Get platform statistics (MUST be before /:userId route)
router.get('/stats', authenticate, async (req, res) => {
    try {
        // Check Redis cache first (cache for 60 seconds)
        const cacheKey = 'platform:stats';
        const cached = await redisClient.get(cacheKey);

        if (cached) {
            return res.status(200).json(JSON.parse(cached));
        }

        // Count total registered users (non-guest)
        const totalUsersResult = await pgPool.query(
            'SELECT COUNT(*) as count FROM users WHERE (is_guest = FALSE OR is_guest IS NULL)'
        );
        const totalUsers = parseInt(totalUsersResult.rows[0].count);

        // Count users currently available on the strangers page
        let activeNow = 0;
        try {
            activeNow = await redisClient.sCard('strangers:available');
        } catch (err) {
            console.error('Error counting active users:', err);
        }

        const stats = {
            totalUsers,
            activeNow,
            timestamp: Date.now()
        };

        // Cache for 60 seconds
        await redisClient.setEx(cacheKey, 60, JSON.stringify(stats));

        res.status(200).json(stats);

    } catch (error) {
        console.error('Get stats error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/profile/room-stats - People online in the caller's Discover room, excluding the caller
router.get('/room-stats', authenticate, async (req, res) => {
    try {
        const me = String(req.user.id);
        const roomId = await redisClient.get(`cluster:assign:${me}`);
        if (!roomId) return res.status(200).json({ online: 0 });
        const cacheKey = `room:stats:${roomId}`;
        let members = await redisClient.get(cacheKey).then(v => (v ? JSON.parse(v) : null)).catch(() => null);
        if (!members) {
            members = await redisClient.sInter(['strangers:available', `cluster:${roomId}`]);
            redisClient.setEx(cacheKey, 15, JSON.stringify(members)).catch(() => {});
        }
        res.status(200).json({ online: members.filter(id => id !== me).length });
    } catch (error) {
        console.error('Get room stats error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/profile/share/:userId - Public profile (no auth required)
router.get('/share/:userId', optionalAuthenticate, async (req, res) => {
    const { userId } = req.params;
    // Share links carry the user's uuid (the column this query filters on)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        return res.status(400).json({ error: 'Invalid user ID' });
    }

    try {
        const result = await pgPool.query(
            `SELECT uuid, name, age, gender, bio, profile_picture, privacy_settings,
                    location, city, country, interests, languages, language, created_at, status_message,
                    is_earner, match_mood, match_purpose, avatar_key,
                    relationship_goal, respect_commitment, conflict_resolution,
                    identity_verification_willing, character_bio, ${verifiedSql()} AS is_verified, gender_verified, verification_status,
                    (voice_intro_url IS NOT NULL) AS has_voice_intro
             FROM users WHERE uuid = $1 AND (is_flagged = FALSE OR is_flagged IS NULL)
               AND COALESCE(account_status, 'active') <> 'deleted'`,
            [userId]
        );

        // Logged-in viewers who are blocked either way get the same "not found" as a missing user.
        if (result.rows.length === 0 || (req.user && !req.isGuest && await blockedEitherWay(req.user.id, userId))) {
            return res.status(404).json({ error: 'User not found' });
        }

        const profile = applyPrivacyMasks(serializeUser(result.rows[0]));
        // Questionnaire and matching-preference fields are only shown when the owner
        // has explicitly opted to share them (privacy_settings.shareQuestionnaire = true).
        // Everything else falls back to null so the share link never leaks internal prefs.
        const ps = profile.privacy_settings || {};
        const QUESTIONNAIRE_FIELDS = [
            'match_mood', 'match_purpose',
            'relationship_goal', 'respect_commitment', 'conflict_resolution',
            'identity_verification_willing', 'character_bio',
        ];
        if (!ps.shareQuestionnaire) {
            for (const f of QUESTIONNAIRE_FIELDS) profile[f] = undefined;
        }
        delete profile.privacy_settings;
        res.status(200).json({ profile });

    } catch (error) {
        console.error('Get shared profile error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/profile/locations — all unique countries + cities across the entire user base
// Used to populate the country/city filter dropdowns in Discover.
// NOTE: MUST be registered before the '/:userId' route below — otherwise Express
// matches '/locations' as '/:userId' and the integer `id = 'locations'` query 500s.
router.get('/locations', authenticate, async (req, res) => {
    try {
        const result = await pgPool.query(`
            SELECT country,
                   TRIM(SPLIT_PART(location, ',', 1)) AS city
            FROM users
            WHERE (is_guest = FALSE OR is_guest IS NULL)
              AND country IS NOT NULL AND country <> ''
            ORDER BY country, city
        `);

        const countriesSet = new Set();
        const citiesByCountry = {};

        result.rows.forEach(({ country, city }) => {
            countriesSet.add(country);
            if (city) {
                if (!citiesByCountry[country]) citiesByCountry[country] = new Set();
                citiesByCountry[country].add(city);
            }
        });

        const countries = Array.from(countriesSet).sort();
        const citiesMap = {};
        countries.forEach(c => {
            citiesMap[c] = citiesByCountry[c] ? Array.from(citiesByCountry[c]).sort() : [];
        });

        res.json({ countries, citiesByCountry: citiesMap });
    } catch (err) {
        console.error('Locations fetch error:', err);
        res.status(500).json({ error: 'Failed to fetch locations' });
    }
});

// GET /api/profile/viewers — premium: who viewed my profile (last 30 days)
router.get('/viewers', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;
        // Same "active premium" rule as GET /api/payments/status: a paid tier that hasn't expired.
        const userResult = await pgPool.query(
            `SELECT (COALESCE(premium_tier, 'free') <> 'free' AND premium_expires_at > NOW()) AS premium_active
             FROM users WHERE uuid = $1`,
            [userId]
        );
        const isPremium = userResult.rows[0].premium_active === true;
        const countResult = await pgPool.query(
            `SELECT COUNT(DISTINCT viewer_uuid)::int AS total
             FROM profile_views
             WHERE viewed_uuid = $1 AND viewed_at > NOW() - INTERVAL '30 days'`,
            [userId]
        );
        const totalViewers = countResult.rows[0]?.total || 0;
        if (!isPremium) return res.json({ locked: true, total: totalViewers });
        const viewersResult = await pgPool.query(
            `SELECT DISTINCT ON (pv.viewer_uuid)
                    pv.viewer_uuid AS id,
                    u.uuid, u.name, u.profile_picture, u.privacy_settings, u.show_online,
                    u.gender, u.gender_verified, u.is_earner, ${verifiedSql('u.')} AS is_verified,
                    pv.viewed_at AS last_viewed_at
             FROM profile_views pv
             JOIN users u ON u.uuid = pv.viewer_uuid
             WHERE pv.viewed_uuid = $1 AND pv.viewed_at > NOW() - INTERVAL '30 days'
             ORDER BY pv.viewer_uuid, pv.viewed_at DESC
             LIMIT 50`,
            [userId]
        );
        // Block filter fails closed (500) rather than listing a blocked viewer.
        const visible = await blockService.filterBlocked(pgPool, redisClient, userId, viewersResult.rows, v => v.id);
        const viewer = await viewerContext(pgPool, req);
        const viewers = visible.map(v => ({ ...serializePublicSummary(v, viewer), last_viewed_at: v.last_viewed_at }));
        res.json({ locked: false, total: totalViewers, viewers });
    } catch (err) {
        console.error('[profile/viewers]', err.message);
        res.status(500).json({ error: 'Failed to fetch viewers' });
    }
});

// GET /api/profile/data-export — the signed-in user's own data as a JSON download (data-access request).
const dataExportLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 3,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many export requests, try again later' },
});

router.get('/data-export', authenticate, dataExportLimiter, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guest accounts have no data to export' });
    const id = req.user.id;
    try {
        const [profile, photos, following, followers, coinLedger, calls, flagsFiled, photoReportsFiled] = await Promise.all([
            pgPool.query(
                `SELECT uuid, name, email, phone_number, age, gender, bio, character_bio, status_message, opener_message,
                        interests, preferences, location, city, locality, country, language, languages, privacy_settings,
                        relationship_goal, account_type, is_earner, profile_picture, voice_intro_url,
                        tos_version, tos_accepted_at, age_confirmed_at, created_at
                 FROM users WHERE uuid = $1`, [id]),
            pgPool.query('SELECT id, photo_url, is_private, is_primary, moderation_status FROM user_photos WHERE user_uuid = $1 ORDER BY sort_order', [id]),
            pgPool.query('SELECT following_uuid AS user_uuid, created_at FROM user_follows WHERE follower_uuid = $1', [id]),
            pgPool.query('SELECT follower_uuid AS user_uuid, created_at FROM user_follows WHERE following_uuid = $1', [id]),
            pgPool.query('SELECT change, reason, balance_after, reference_id, created_at FROM coin_ledger WHERE user_uuid = $1 ORDER BY id DESC LIMIT 2000', [id]),
            pgPool.query(
                `SELECT id, call_type, status, started_at, ended_at, duration_seconds, coins_charged,
                        CASE WHEN caller_uuid = $1 THEN 'caller' ELSE 'receiver' END AS role
                 FROM call_sessions WHERE caller_uuid = $1 OR receiver_uuid = $1 ORDER BY created_at DESC LIMIT 2000`, [id]),
            pgPool.query('SELECT flagged_user_uuid, reason, status, created_at FROM user_flags WHERE flagger_uuid = $1', [id]),
            pgPool.query('SELECT photo_id, reason, status, created_at FROM photo_reports WHERE reporter_uuid = $1', [id]),
        ]);
        res.setHeader('Content-Disposition', 'attachment; filename="bloop-data-export.json"');
        res.json({
            exportedAt: new Date().toISOString(),
            profile: profile.rows[0] || null,
            photos: photos.rows,
            following: following.rows,
            followers: followers.rows,
            coinLedger: coinLedger.rows,
            calls: calls.rows,
            reportsFiled: { users: flagsFiled.rows, photos: photoReportsFiled.rows },
        });
    } catch (err) {
        console.error('[profile/data-export]', err.message);
        res.status(500).json({ error: 'Export failed' });
    }
});

// GET /api/profile/:userId - Get another user's public profile
const PROFILE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The uuid guard runs before authenticate so static GET routes registered below
// (/earner-preferences, /preferences, /interests, and the public /cities) fall through untouched.
router.get('/:userId',
    (req, res, next) => (PROFILE_UUID_RE.test(req.params.userId) ? next() : next('route')),
    authenticate,
    async (req, res) => {
        const { userId } = req.params;
        const isSelf = userId === req.user.id;
        try {
            if (!isSelf && await blockedEitherWay(req.user.id, userId)) {
                return res.status(404).json({ error: 'User not found' });
            }

            const result = await pgPool.query(
                `SELECT id, uuid, name, age, gender, bio, profile_picture, privacy_settings, location, city, country, interests,
                        languages, language, created_at, status_message, is_earner, premium_tier, show_online, coins_per_min, avg_call_rating, total_calls,
                        avatar_key, match_mood, match_purpose,
                        flag_count, is_flagged, total_session_time,
                        COALESCE(like_count, 0)::int AS likes_count,
                        (SELECT COUNT(*)::int FROM user_follows WHERE following_uuid = users.uuid) AS follower_count,
                        (SELECT COUNT(*)::int FROM user_follows WHERE follower_uuid = users.uuid) AS following_count,
                        relationship_goal, respect_commitment, conflict_resolution,
                        identity_verification_willing, character_bio, ${verifiedSql()} AS is_verified, gender_verified, verification_status,
                        earner_tier, account_status, safe_mode, naughty_mode,
                        audio_available, video_available, chat_available,
                        premium_messages, premium_messages_forced_off, premium_messages_forced_off_until,
                        voice_intro_url, voice_intro_duration_sec,
                        (SELECT COUNT(*)::int FROM user_photos WHERE user_uuid = users.uuid) AS photo_count,
                        (SELECT COUNT(*)::int FROM blocked_users WHERE blocked_uuid = users.uuid) AS times_blocked
                 FROM users WHERE uuid = $1`,
                [userId]
            );

            if (result.rows.length === 0 || result.rows[0].account_status === 'deleted') {
                return res.status(404).json({ error: 'User not found' });
            }

            const profile = serializeUser(result.rows[0]);
            const viewerIsEarner = mm.isEarner(req.user.gender);

            if (!isSelf) applyPrivacyMasks(profile);

            // Online pill: hidden when the user turned off "show online" (ghost mode).
            profile.is_online = profile.show_online === false && !isSelf
                ? false
                : await presence.isOnline(redisClient, profile.uuid).catch(() => false);
            delete profile.show_online;
            // Tier is a public badge for earners only.
            profile.is_earner = !!profile.is_earner;
            // Voice intros are for logged-in (non-guest) viewers only.
            if (req.isGuest && !isSelf) {
                profile.voice_intro_url = null;
                profile.voice_intro_duration_sec = null;
            }

            // Append premium messaging section for earner profiles.
            // Only included when the viewed user is an earner; neutral for payers.
            const pcs = require('../services/premiumChatService');
            if (mm.isEarner(profile.gender)) {
                const { effectiveEnabled, reasonCode } = pcs.resolveEarnerEffectiveState(profile);
                profile.premiumMessaging = {
                    available: effectiveEnabled,
                    effectiveEnabled,
                    cost_coins: 1,
                    cost_paise: 50,
                    reason_code: reasonCode,
                };
            }

            // Strip internal admin fields from public response.
            delete profile.premium_messages;
            delete profile.premium_messages_forced_off;
            delete profile.premium_messages_forced_off_until;
            delete profile.premium_tier;
            delete profile.account_status;
            if (!profile.is_earner) {
                delete profile.earner_tier;
                delete profile.coins_per_min;
            }
            delete profile.total_session_time;
            // Moderation signals are not for other users. times_blocked stays for earners only —
            // CallOverlay warns an earner when the payer has been blocked by other creators.
            delete profile.flag_count;
            delete profile.is_flagged;
            if (!viewerIsEarner) delete profile.times_blocked;

            // Soft verification gate — unverified viewers see a blurred teaser, not a hard block.
            // Photos endpoint keeps the hard 403.
            let gated = false;
            let gateVerification = null;
            if (userId !== req.user.id) {
                try {
                    // Same cheap-first check as requireVerifiedToView: skip the full recompute for verified viewers.
                    const v = (await isVerified(pgPool, req.user.id)) ? { status: 'verified' } : await recomputeVerification(pgPool, req.user.id);
                    if (v?.status !== 'verified') {
                        const inCall = await pgPool.query(
                            `SELECT 1 FROM call_sessions
                             WHERE status IN ('ringing', 'active')
                               AND ((caller_uuid = $1 AND receiver_uuid = $2) OR (caller_uuid = $2 AND receiver_uuid = $1))
                             LIMIT 1`,
                            [req.user.id, userId]
                        );
                        if (inCall.rowCount === 0) {
                            gated = true;
                            const { stored_status, ...verification } = v || {};
                            gateVerification = verification;
                        }
                    }
                } catch (err) {
                    // Fail closed: serve the teaser when we can't confirm the viewer is verified.
                    console.error('[profile] verification gate:', err.message);
                    gated = true;
                }
            }

            if (gated) {
                const teaser = {};
                for (const k of TEASER_FIELDS) teaser[k] = profile[k];
                return res.status(200).json({
                    profile: teaser,
                    gated: true,
                    verification: gateVerification,
                });
            }

            // Record a profile view only when the full profile was served
            // (one per viewer per day via the unique daily index).
            if (!req.isGuest && !isSelf) {
                pgPool.query(
                    `INSERT INTO profile_views (viewer_uuid, viewed_uuid)
                     VALUES ($1, $2)
                     ON CONFLICT DO NOTHING`,
                    [req.user.id, profile.uuid]
                ).catch(err => console.error('Record profile view error:', err.message));
            }

            res.status(200).json({ profile });

        } catch (error) {
            console.error('Get user profile error:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    });

// ---------------------------------------------------------------------------
// Account removal — shared by DELETE /api/profile and the phone-number reclaim in authRoutes
// ---------------------------------------------------------------------------

/**
 * Locks the user row and returns { status, code, error } when the account still has money or a live
 * call in flight (open withdrawal / commission payout, ringing or active call, paid subscription that
 * would keep billing), else null. Must run inside the transaction that anonymises the account.
 */
async function accountRemovalBlocker(client, uuid) {
    const { rows: [u] } = await client.query(
        `SELECT premium_tier, premium_expires_at, razorpay_subscription_id, paddle_subscription_id
         FROM users WHERE uuid = $1 FOR UPDATE`,
        [uuid]
    );
    if (!u) return { status: 404, code: 'NOT_FOUND', error: 'User not found' };
    const { rows: [b] } = await client.query(
        `SELECT EXISTS (SELECT 1 FROM withdrawal_requests WHERE user_uuid = $1 AND status IN ('pending', 'processing')) AS withdrawal,
                EXISTS (SELECT 1 FROM commission_withdrawals WHERE referrer_uuid = $1 AND status IN ('pending', 'approved')) AS commission,
                EXISTS (SELECT 1 FROM call_sessions WHERE (caller_uuid = $1 OR receiver_uuid = $1) AND status IN ('ringing', 'active')) AS live_call`,
        [uuid]
    );
    if (b.live_call) return { status: 409, code: 'ACTIVE_CALL', error: 'Finish your current call before removing this account.' };
    if (b.withdrawal || b.commission) {
        return { status: 409, code: 'PAYOUT_IN_PROGRESS', error: 'A payout is still being processed. Try again once it has completed.' };
    }
    const subscribed = (u.razorpay_subscription_id || u.paddle_subscription_id)
        && u.premium_tier && u.premium_tier !== 'free'
        && u.premium_expires_at && new Date(u.premium_expires_at) > new Date();
    if (subscribed) return { status: 409, code: 'SUBSCRIPTION_ACTIVE', error: 'Cancel your premium subscription first so it stops billing.' };
    return null;
}

// Owner decision 6: everything a deletion forfeits, valued exactly as a withdrawal would value it.
// Used by GET /deletion-preview (the confirmation screen) and re-checked inside the delete transaction.
async function forfeitBreakdown(db, uuid) {
    const { rows: [u] } = await db.query(
        `SELECT u.coin_balance, u.promotional_coin_balance, u.earner_wallet_paise, u.earner_tier,
                u.unpaid_audio_minutes, u.unpaid_video_minutes, u.payer_referral_inr_balance,
                COALESCE((SELECT commission_balance_inr FROM referral_codes WHERE owner_uuid = u.uuid LIMIT 1), 0) AS referral_commission_inr,
                COALESCE((SELECT SUM(amount_paise) FROM withdrawal_requests
                          WHERE user_uuid = u.uuid AND status IN ('pending', 'processing')), 0)::bigint AS pending_withdrawal_paise
         FROM users u WHERE u.uuid = $1`,
        [uuid]
    );
    if (!u) return null;
    const rates = require('../services/tierService').effectivePayRates(u.earner_tier);
    const audioMin = Number(u.unpaid_audio_minutes) || 0;
    const videoMin = Number(u.unpaid_video_minutes) || 0;
    const unpaidEarningsPaise = Math.round(audioMin * rates.audioPaisePerMin) + Math.round(videoMin * rates.videoPaisePerMin)
        + Math.max(0, Number(u.earner_wallet_paise) || 0);
    const referralPaise = Math.round((Number(u.payer_referral_inr_balance) + Number(u.referral_commission_inr)) * 100) || 0;
    const breakdown = {
        coins: Math.max(0, Number(u.coin_balance) || 0),
        promoCoins: Math.max(0, Number(u.promotional_coin_balance) || 0),
        unpaidEarningsPaise,
        unpaidMinutes: { audio: audioMin, video: videoMin },
        referralBalancePaise: Math.max(0, referralPaise),
        pendingWithdrawalPaise: Number(u.pending_withdrawal_paise) || 0,
    };
    breakdown.hasValue = breakdown.coins > 0 || breakdown.promoCoins > 0 || breakdown.unpaidEarningsPaise > 0
        || breakdown.referralBalancePaise > 0 || breakdown.pendingWithdrawalPaise > 0;
    return breakdown;
}

// GET /api/profile/deletion-preview — what deleting this account would forfeit (confirmation screen).
router.get('/deletion-preview', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guest accounts cannot be deleted' });
    try {
        const breakdown = await forfeitBreakdown(pgPool, req.user.id);
        if (!breakdown) return res.status(404).json({ error: 'User not found' });
        res.json(breakdown);
    } catch (err) {
        console.error('[profile/deletion-preview]', err.message);
        res.status(500).json({ error: 'Could not load your balances — try again' });
    }
});

/**
 * Scrubs every personal field and ends the account's social footprint, inside the caller's transaction.
 * The row itself, ledgers and call history stay (financial audit trail). Returns what afterAccountRemoval
 * needs to clean up outside the database.
 */
async function anonymiseAccount(client, uuid) {
    const earnerData = await mm.loadEarnerData(uuid).catch(() => null); // before availability flags are cleared
    const scrubbed = await client.query(
        `UPDATE users u SET
            name = 'Deleted user',
            email = 'deleted+' || u.uuid || '@deleted.invalid',
            password_hash = NULL, google_id = NULL,
            phone_number = NULL, phone_verified = FALSE, email_verified = FALSE,
            bio = NULL, character_bio = NULL, status_message = NULL, opener_message = NULL,
            profile_picture = NULL, avatar_key = NULL, interests = '[]', preferences = '{}',
            location = NULL, city = NULL, locality = NULL, public_key = NULL,
            saved_upi_id = NULL, saved_bank_account = NULL, saved_ifsc_code = NULL, saved_account_holder_name = NULL,
            voice_intro_url = NULL, voice_intro_key = NULL, voice_intro_duration_sec = NULL,
            audio_available = FALSE, video_available = FALSE, chat_available = FALSE,
            show_online = FALSE, free_trial_granted = TRUE, account_status = 'deleted', updated_at = NOW()
         FROM (SELECT voice_intro_key, profile_picture FROM users WHERE uuid = $1) old
         WHERE u.uuid = $1
         RETURNING old.voice_intro_key AS old_key, old.profile_picture AS old_picture`,
        [uuid]
    );
    if (scrubbed.rowCount !== 1) throw new Error(`anonymiseAccount: user ${uuid} not found`);
    const oldAvatarId = photoStorage.cloudinaryIdFromUrl(scrubbed.rows[0].old_picture);
    // A deleted owner's referral code must stop working and stop earning.
    await client.query('UPDATE referral_codes SET is_active = FALSE WHERE owner_uuid = $1', [uuid]);
    const gallery = await client.query('DELETE FROM user_photos WHERE user_uuid = $1 RETURNING cloudinary_id', [uuid]);
    const live = await client.query(
        'SELECT cloudinary_id FROM photo_requests WHERE earner_uuid = $1 AND cloudinary_id IS NOT NULL',
        [uuid]
    );
    const photoIds = [...gallery.rows, ...live.rows].map(r => r.cloudinary_id).filter(Boolean);
    if (oldAvatarId?.startsWith('bloop_profiles/')) photoIds.push(oldAvatarId);
    // No more pushes to old devices; paid threads are closed on this side (the counterparty keeps their copy
    // until they delete it too), and social DMs (ephemeral anyway) go now rather than after the 24h sweep.
    await client.query('DELETE FROM device_tokens WHERE user_uuid = $1', [uuid]);
    await client.query('UPDATE premium_chat_threads SET payer_deleted_at = COALESCE(payer_deleted_at, NOW()) WHERE payer_uuid = $1', [uuid]);
    await client.query('UPDATE premium_chat_threads SET earner_deleted_at = COALESCE(earner_deleted_at, NOW()) WHERE earner_uuid = $1', [uuid]);
    await client.query('DELETE FROM conversations WHERE user1_uuid = $1 OR user2_uuid = $1', [uuid]);
    return { voiceKey: scrubbed.rows[0].old_key || null, photoIds, earnerData };
}

/** Post-commit cleanup for an anonymised account: media, matchmaking, presence, every session and socket. */
async function afterAccountRemoval(uuid, removed) {
    removeVoiceIntro(removed.voiceKey);
    removeAccountPhotos(uuid, removed.photoIds);
    if (removed.earnerData && mm.isEarner(removed.earnerData.gender)) {
        await mm.dequeueEarner(removed.earnerData).catch(err => console.error('[account-removal] dequeue failed:', err.message));
    }
    mm.invalidateEarnerEligibility(uuid);
    mm.invalidateUserProfileCache(String(uuid)).catch(() => {});
    // Take the account out of presence and matchmaking (mirrors logout cleanup)
    await Promise.all([
        redisClient.del([
            `user_status:${uuid}:login_time`, `user_caps:${uuid}`,
            `stranger:session:${uuid}`, `matchmaking:earner:active:${uuid}`,
        ]),
        redisClient.set(`user_status:${uuid}:show_online`, 'false'),
        redisClient.sRem('strangers:available', String(uuid)),
        redisClient.zRem('earner:online_since', String(uuid)),
        presence.forceOffline(redisClient, uuid),
    ].map(p => Promise.resolve(p).catch(err => console.error('[account-removal] redis cleanup:', err.message))));
    // Revoke every session on every device and kick live sockets with 'auth:revoked'.
    await revokeAllSessions(redisClient, uuid, { io });
    io?.in(`user:${uuid}`).disconnectSockets(true);
    io?.in(`user_${uuid}`).disconnectSockets(true);
}

// DELETE /api/profile - Delete user account
const deleteAccountLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

router.delete('/', authenticate, deleteAccountLimiter, async (req, res) => {
    const { password, confirm } = req.body || {};

    try {
        if (req.isGuest) {
            return res.status(403).json({ error: 'Guest accounts cannot be deleted' });
        }

        const result = await pgPool.query(
            'SELECT password_hash FROM users WHERE uuid = $1',
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        const { password_hash } = result.rows[0];
        if (password_hash) {
            if (!password) {
                return res.status(400).json({ error: 'Password required to delete account' });
            }
            const bcrypt = require('bcryptjs');
            if (!(await bcrypt.compare(password, password_hash))) {
                return res.status(401).json({ error: 'Invalid password' });
            }
        } else if (confirm !== 'DELETE') {
            // Google / passwordless accounts confirm by typing DELETE
            return res.status(400).json({ error: 'Type DELETE to confirm' });
        }

        // Anonymize instead of DELETE: coin_purchases has no ON DELETE (a hard delete 500s for every
        // paying user), and coin_ledger / razorpay_transactions cascade (wiping the GST audit trail).
        // Keeping the row preserves the ledger; every personal field is scrubbed and login becomes impossible.
        // Refused (409) while a payout, live call or paid subscription is still in flight.
        const uid = req.user.id;
        let removed;
        try {
            removed = await withTransaction(pgPool, async client => {
                const blocker = await accountRemovalBlocker(client, uid);
                if (blocker) throw Object.assign(new Error(blocker.error), { clientStatus: blocker.status, clientCode: blocker.code });
                // Owner decision 6: anything of value is only forfeited with an explicit acknowledgement,
                // re-checked here under the user-row lock taken by accountRemovalBlocker.
                const breakdown = await forfeitBreakdown(client, uid);
                if (breakdown?.hasValue && req.body?.acknowledgeForfeit !== true) {
                    throw Object.assign(new Error('Confirm that you understand these balances will be lost.'), {
                        clientStatus: 409, clientCode: 'FORFEIT_CONFIRMATION_REQUIRED', clientBody: { breakdown },
                    });
                }
                return anonymiseAccount(client, uid);
            });
        } catch (txErr) {
            if (txErr.clientStatus) return res.status(txErr.clientStatus).json({ error: txErr.message, code: txErr.clientCode, ...(txErr.clientBody || {}) });
            throw txErr;
        }
        // Media, presence, matchmaking and sessions go after the commit, best-effort (failures are logged, not fatal).
        await afterAccountRemoval(uid, removed);
        // The explicit del covers this device's session if it predates the session index.
        await redisClient.del(`session:${req.cookies.authToken}`);
        const isProduction = process.env.NODE_ENV === 'production';
        res.clearCookie('authToken', { httpOnly: true, secure: isProduction, sameSite: isProduction ? 'strict' : 'lax' });

        res.status(200).json({ message: 'Account deleted successfully' });

    } catch (error) {
        console.error('Delete account error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/profile/upload-photo - Upload profile photo to Cloudinary
// multipart/form-data, field "photo". (The old JSON photoUrl path is gone: it stored any URL.)
const photoUploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 20,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many photo uploads, try again later' },
});

router.post('/upload-photo', authenticate, photoUploadLimiter, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot upload photos' });
    if (!getCloudinary()) return res.status(503).json({ error: 'Photo storage is not configured' });
    if (!req.headers['content-type']?.includes('multipart/form-data')) {
        return res.status(400).json({ error: 'Upload a photo file (multipart/form-data, field "photo")' });
    }
    let uploaded = null;
    try {
        const file = await receiveImage(req, res, 'photo');
        if (!file) return res.status(400).json({ error: 'No photo file provided' });
        const clean = await sanitizeImage(file.buffer);

        const prev = await pgPool.query('SELECT profile_picture FROM users WHERE uuid = $1', [req.user.id]);
        uploaded = await photoStorage.uploadToCloudinary(clean, { folder: 'bloop_profiles', kind: 'profile' });
        const finalUrl = photoStorage.deliveryUrl(uploaded);
        await pgPool.query(
            'UPDATE users SET profile_picture = $1, updated_at = NOW() WHERE uuid = $2',
            [finalUrl, req.user.id]
        );
        const newId = uploaded.public_id;
        uploaded = null;

        // Drop the avatar this replaces — only if it is one of ours, not a gallery photo copied to the avatar.
        const oldId = photoStorage.cloudinaryIdFromUrl(prev.rows[0]?.profile_picture);
        if (oldId && oldId.startsWith('bloop_profiles/') && oldId !== newId) photoStorage.destroyPhoto(oldId);

        res.status(200).json({ message: 'Profile photo updated successfully', photoUrl: finalUrl });
    } catch (error) {
        if (uploaded) photoStorage.destroyPhoto(uploaded.public_id);
        const mapped = uploadErrorToHttp(error);
        if (mapped) return res.status(mapped.status).json({ error: mapped.error });
        console.error('Upload photo error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Best-effort: destroy the images an account owns (profile photo, gallery, live photos), on Cloudinary or R2.
function removeAccountPhotos(userId, storageIds = []) {
    for (const id of new Set([`bloop_profiles/user_${userId}`, ...storageIds])) photoStorage.destroyPhoto(id);
}

// ---------------------------------------------------------------------------
// Voice intro — R2 when configured, Cloudinary otherwise.
// voice_intro_key is stored as "r2:<key>" or "cloudinary:<public_id>" so delete knows where to go.
// ---------------------------------------------------------------------------
// Matches the recorder (3–10 s). Longer clips (MediaRecorder often yields ~10.0–10.2 s) are
// truncated to VOICE_MAX_SEC by ffmpeg, never rejected; only clips under VOICE_MIN_SEC are.
const VOICE_MIN_SEC = 3;
const VOICE_MAX_SEC = 10;

const voiceLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 15,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many voice uploads, try again later' },
});

async function storeVoiceIntro(buffer, userId) {
    const r2 = require('../utils/r2storage');
    if (r2.isR2Configured()) {
        const { url, key } = await r2.uploadAudioClip(buffer, userId, {
            folder: 'voice_intros', ext: 'm4a', contentType: 'audio/mp4',
            // Short, revalidatable cache so a deleted/replaced clip stops serving within the hour.
            cacheControl: 'public, max-age=3600',
        });
        return { url, key: `r2:${key}` };
    }
    const cloudinary = getCloudinary();
    if (!cloudinary) return null;
    const result = await new Promise((resolve, reject) => {
        cloudinary.uploader.upload_stream(
            { resource_type: 'video', folder: 'bloop_voice', public_id: `voice_${userId}_${require('crypto').randomUUID()}`, format: 'm4a' },
            (err, r) => (err ? reject(err) : resolve(r))
        ).end(buffer);
    });
    return { url: result.secure_url, key: `cloudinary:${result.public_id}` };
}

async function removeVoiceIntro(storedKey) {
    if (!storedKey) return;
    try {
        const [provider, ...rest] = storedKey.split(':');
        const key = rest.join(':');
        if (provider === 'r2') await require('../utils/r2storage').deleteObject(key);
        else if (provider === 'cloudinary') await getCloudinary()?.uploader.destroy(key, { resource_type: 'video' });
    } catch (err) {
        console.error('[voice-intro] failed to delete old clip', storedKey, err.message);
    }
}

// POST /api/profile/voice-intro — multipart/form-data, field "audio"
router.post('/voice-intro', authenticate, voiceLimiter, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot add a voice intro' });
    try {
        const multer = require('multer');
        const upload = multer({
            storage: multer.memoryStorage(),
            limits: { fileSize: 2 * 1024 * 1024 },
            fileFilter: (_req, file, cb) => {
                if (file.mimetype.startsWith('audio/') && file.mimetype !== 'video/webm') return cb(new Error('Audio only'));
                cb(null, true);
            },
        }).single('audio');
        await new Promise((resolve, reject) => upload(req, res, (err) => (err ? reject(err) : resolve())));
        if (!req.file) return res.status(400).json({ error: 'No audio provided' });

        const { transcodeToM4a } = require('../utils/audioTranscode');
        let transcoded;
        try {
            transcoded = await transcodeToM4a(req.file.buffer, { maxSeconds: VOICE_MAX_SEC });
        } catch (decodeErr) {
            if (/ENOENT/.test(decodeErr.message)) throw decodeErr; // ffmpeg missing is our fault, not a bad upload
            console.error('[voice-intro POST] transcode failed:', decodeErr.message);
            return res.status(422).json({ error: 'Could not read that audio file' });
        }
        const { buffer, durationSec } = transcoded;
        if (durationSec < VOICE_MIN_SEC) {
            return res.status(422).json({ error: `Voice intro must be at least ${VOICE_MIN_SEC} seconds` });
        }

        const stored = await storeVoiceIntro(buffer, req.user.id);
        if (!stored) return res.status(503).json({ error: 'Voice storage is not configured' });

        const duration = Math.min(VOICE_MAX_SEC, Math.round(durationSec));
        let prev;
        try {
            prev = await pgPool.query(
                `UPDATE users u SET voice_intro_url = $1, voice_intro_key = $2, voice_intro_duration_sec = $3, updated_at = NOW()
                 FROM (SELECT voice_intro_key FROM users WHERE uuid = $4) old
                 WHERE u.uuid = $4
                 RETURNING old.voice_intro_key AS old_key`,
                [stored.url, stored.key, duration, req.user.id]
            );
        } catch (dbErr) {
            // The clip is already stored — don't leave an orphan nobody references.
            removeVoiceIntro(stored.key);
            throw dbErr;
        }
        if (!prev.rowCount) {
            removeVoiceIntro(stored.key);
            return res.status(404).json({ error: 'User not found' });
        }
        removeVoiceIntro(prev.rows[0]?.old_key);

        res.json({ voice_intro_url: stored.url, voice_intro_duration_sec: duration });
    } catch (err) {
        console.error('[voice-intro POST]', err.message);
        const status = /Audio only|File too large/.test(err.message) ? 400 : 500;
        res.status(status).json({ error: status === 400 ? err.message : 'Upload failed' });
    }
});

// DELETE /api/profile/voice-intro
router.delete('/voice-intro', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot add a voice intro' });
    try {
        const prev = await pgPool.query(
            `UPDATE users u SET voice_intro_url = NULL, voice_intro_key = NULL, voice_intro_duration_sec = NULL, updated_at = NOW()
             FROM (SELECT voice_intro_key FROM users WHERE uuid = $1) old
             WHERE u.uuid = $1
             RETURNING old.voice_intro_key AS old_key`,
            [req.user.id]
        );
        removeVoiceIntro(prev.rows[0]?.old_key);
        res.json({ success: true });
    } catch (err) {
        console.error('[voice-intro DELETE]', err.message);
        res.status(500).json({ error: 'Delete failed' });
    }
});

// POST /api/profile/:userId/voice-intro/report { reason } — report someone's voice intro.
// One report per reporter per clip (a re-recorded clip can be reported again). Reports are
// reviewed by admins (GET /api/admin/voice-intros/reported), who can remove the clip.
const VOICE_REPORT_REASONS = ['inappropriate', 'harassment', 'spam', 'not_their_voice', 'other'];
router.post('/:userId/voice-intro/report', authenticate, async (req, res) => {
    const { userId } = req.params;
    const reason = req.body?.reason;
    if (req.isGuest) return res.status(403).json({ error: 'Sign up to report', code: 'GUEST' });
    if (!PROFILE_UUID_RE.test(String(userId))) return res.status(400).json({ error: 'Invalid user id' });
    if (userId === req.user.id) return res.status(400).json({ error: 'Cannot report your own voice intro' });
    if (!VOICE_REPORT_REASONS.includes(reason)) {
        return res.status(400).json({ error: `reason must be one of: ${VOICE_REPORT_REASONS.join(', ')}`, code: 'INVALID_REASON' });
    }
    try {
        if (await blockedEitherWay(req.user.id, userId)) return res.status(404).json({ error: 'User not found' });
        const { rows } = await pgPool.query(
            `SELECT COALESCE(voice_intro_key, voice_intro_url) AS clip_key FROM users
             WHERE uuid = $1 AND voice_intro_url IS NOT NULL AND COALESCE(account_status, 'active') <> 'deleted'`,
            [userId]
        );
        if (!rows.length) return res.status(404).json({ error: 'Voice intro not found', code: 'NO_VOICE_INTRO' });
        const ins = await pgPool.query(
            `INSERT INTO voice_intro_reports (reporter_uuid, reported_uuid, clip_key, reason)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (reporter_uuid, clip_key) DO NOTHING`,
            [req.user.id, userId, rows[0].clip_key, reason]
        );
        if (ins.rowCount === 0) return res.status(409).json({ error: 'Already reported', code: 'ALREADY_REPORTED' });
        res.status(201).json({ success: true });
    } catch (err) {
        console.error('[voice-intro report]', err.message);
        res.status(500).json({ error: 'Report failed' });
    }
});

// GET /api/profile/matches - Get potential matches based on preferences
router.get('/matches/suggestions', authenticate, matchLimiter, async (req, res) => {
    try {
        const { limit = 500 } = req.query;
        // scope=room ? Discover: only people in the caller's room, ranked, with reply status.
        const roomScope = req.query.scope === 'room';

        // Cache per user for 30 seconds — this endpoint is 11+ DB+Redis calls
        const cacheKey = `matches:${req.user.id}${roomScope ? ':room' : ''}`;
        try {
            const cached = await redisClient.get(cacheKey);
            if (cached) return res.status(200).json(JSON.parse(cached));
        } catch (_) {}

        let minAge = 18;
        let maxAge = 100;
        let genderPref = 'any';
        let currentUserLanguage = null;
        let currentUserLanguageFlexible = false;
        let currentUserCity = null;

        // For guest users, use default preferences; for regular users, fetch from database
        if (!req.isGuest) {
            const userResult = await pgPool.query(
                'SELECT age, gender, preferences, location, city, language, language_flexible FROM users WHERE uuid = $1',
                [req.user.id]
            );

            if (userResult.rows.length === 0) {
                return res.status(404).json({ error: 'User not found' });
            }

            const user = userResult.rows[0];
            const prefs = typeof user.preferences === 'string' ?
                JSON.parse(user.preferences) : user.preferences || {};
            minAge = prefs.minAge || 18;
            maxAge = prefs.maxAge || 100;
            genderPref = prefs.genderPreference || 'any';
            currentUserLanguage = user.language || null;
            currentUserLanguageFlexible = !!user.language_flexible;
            currentUserCity = user.city || (user.location || '').split(',')[0].trim() || null;
        }

        // id is the uuid — every consumer (friend request, chat, block, profile link) takes uuids.
        // Only card fields + what the serializer needs (privacy, ghost mode, verified rule) are read.
        const SELECT_COLS = `uuid AS id, uuid, name, age, gender, bio, profile_picture, privacy_settings, show_online,
            location, city, country, interests, last_login,
            relationship_goal, respect_commitment, conflict_resolution,
            identity_verification_willing, character_bio,
            gender_verified, ${verifiedSql()} AS is_verified, language, avatar_key, is_earner,
            audio_available, video_available, chat_available,
            audio_calls_enabled, video_calls_enabled, safe_mode,
            coins_per_min, avg_call_rating, total_calls, account_type,
            voice_intro_url, voice_intro_duration_sec,
            (SELECT COUNT(*) FROM user_photos WHERE user_uuid = users.uuid) AS photo_count`;

        // Blocks hide both people from each other (either direction). Fails closed: a lookup
        // error is a 500, never a list that might include someone blocked.
        const blockedIds = req.isGuest
            ? new Set()
            : await blockService.getBlockedIds(pgPool, redisClient, req.user.id);
        const viewer = await viewerContext(pgPool, req);

        const buildExcludeClause = (params) => {
            let clause = '';
            if (!req.isGuest) {
                clause += ` AND uuid != $${params.length + 1}`;
                params.push(req.user.id);
                if (blockedIds.size) {
                    clause += ` AND NOT (uuid = ANY($${params.length + 1}::uuid[]))`;
                    params.push([...blockedIds]);
                }
            }
            return clause;
        };

        // interests is JSONB (already an array); older rows may hold a JSON string.
        const parseMatches = (rows) => rows.map(match => serializeUser(match));

        // -- Stranger discovery: source of truth is strangers:available --------
        // Everyone with Bloop open is in it. Discover (scope=room) narrows it to the
        // caller's room (sockets: CLUSTER_CAP people per room) so cost stays bounded.
        let activeMatches = [];

        try {
            const roomId = roomScope ? await redisClient.get(`cluster:assign:${req.user.id}`).catch(() => null) : null;
            const availableMembers = roomId
                ? await redisClient.sInter(['strangers:available', `cluster:${roomId}`])
                : await redisClient.sMembers('strangers:available');

            // ZMSCORE only the listed people instead of pulling the whole (never-pruned)
            // presence:last_active ZSET on every request
            // presence:guests is likewise read with HMGET for just these ids (was HGETALL of every guest)
            const [lastActiveScores, guestVals] = availableMembers.length
                ? await Promise.all([
                    redisClient.zmScore('presence:last_active', availableMembers),
                    redisClient.hmGet('presence:guests', availableMembers).catch(() => []),
                ])
                : [[], []];
            const lastActiveMap = new Map();
            availableMembers.forEach((id, i) => {
                if (lastActiveScores[i] != null) lastActiveMap.set(id, new Date(lastActiveScores[i]).toISOString());
            });

            const availableIds = availableMembers
                .filter(s => s && s !== String(req.user?.id) && !blockedIds.has(s));

            if (availableIds.length > 0) {
                const params = [minAge, maxAge];
                let q = `SELECT ${SELECT_COLS} FROM users WHERE age BETWEEN $1 AND $2 AND (is_guest = FALSE OR is_guest IS NULL) AND COALESCE(account_status, 'active') <> 'deleted' AND uuid = ANY($3) AND uuid NOT IN (SELECT reported_user_uuid FROM safety_reports WHERE status <> 'dismissed' AND created_at > NOW() - INTERVAL '30 days' GROUP BY reported_user_uuid HAVING COUNT(DISTINCT reporter_uuid) >= 3)`;
                params.push(availableIds);
                q += buildExcludeClause(params);
                if (genderPref !== 'any') { q += ` AND gender = $${params.length + 1}`; params.push(genderPref); }
                // Discover ranks by shared language instead of hiding everyone else (rooms are small).
                if (!roomScope && !currentUserLanguageFlexible && currentUserLanguage) {
                    q += ` AND (language IS NULL OR language = '' OR language = $${params.length + 1})`;
                    params.push(currentUserLanguage);
                }
                const result = await pgPool.query(q, params);
                activeMatches = parseMatches(result.rows).map(m => ({
                    ...m,
                    is_online: true,
                    last_active: lastActiveMap.get(m.uuid) || lastActiveMap.get(String(m.id)) || m.last_login || null,
                }));
            }

            // Add guest strangers (those also in strangers:available)
            const existingIds = new Set(activeMatches.map(m => String(m.id)));
            for (const [i, idStr] of availableMembers.entries()) {
                const jsonStr = guestVals[i];
                if (!jsonStr || idStr === String(req.user.id) || existingIds.has(idStr) || blockedIds.has(idStr)) continue;
                try {
                    const g = JSON.parse(jsonStr);
                    activeMatches.push({
                        id: idStr, uuid: idStr, name: g.name || 'Guest',
                        age: g.age || null, gender: g.gender || 'unknown',
                        bio: 'Browsing as a guest', profile_picture: null,
                        country: g.country || null,
                        location: [g.city, g.country].filter(Boolean).join(', ') || null,
                        interests: [], last_login: g.created_at || null,
                        is_guest: true, is_online: true,
                        last_active: lastActiveMap.get(idStr) || null,
                    });
                } catch (_) {}
            }
        } catch (err) {
            // Not an empty room: surface the failure (and don't cache it) so the client can say so.
            console.error('[strangers] discovery error:', err);
            return res.status(500).json({ error: 'Failed to load people' });
        }

        // Offline people are never listed: everyone above is in strangers:available (has Bloop open).

        let stats = null;
        if (roomScope && activeMatches.length) {
            try {
                const chatRules = require('../services/chatRules');
                const ids = activeMatches.map(m => String(m.uuid || m.id));
                const [statuses, inCall] = await Promise.all([
                    chatRules.getChatStatuses(redisClient, ids),
                    redisClient.mGet(ids.map(id => `call:user:${id}:active`)).catch(() => ids.map(() => null)),
                ]);
                const norm = (s) => (s || '').toString().trim().toLowerCase();
                const myLang = norm(currentUserLanguage);
                const myCity = norm(currentUserCity);
                activeMatches = activeMatches.map((m, i) => {
                    const st = statuses.get(ids[i]) || {};
                    const female = chatRules.isFemale(m.gender);
                    const chat_status = inCall[i] ? 'busy' : (female && st.away) ? 'away' : (st.replyingNow ? 'active' : 'online');
                    const city = norm(m.city || (m.location || '').split(',')[0]);
                    const rank =
                        (myLang && norm(m.language) === myLang ? 3 : 0) +
                        (myCity && city === myCity ? 2 : 0) +
                        (m.voice_intro_url ? 2 : 0) +
                        (m.is_verified ? 1 : 0) +
                        (chat_status === 'active' ? 2 : 0) -
                        (chat_status === 'away' ? 5 : 0) -
                        (chat_status === 'busy' ? 3 : 0) -
                        (m.is_guest ? 2 : 0) +
                        Math.random(); // fairness: shuffle people who score the same
                    return { ...m, chat_status, avg_reply_secs: female ? st.avgReplySecs : null, _rank: rank };
                }).sort((a, b) => b._rank - a._rank).map(({ _rank, ...m }) => m);
                const females = activeMatches.filter(m => chatRules.isFemale(m.gender));
                stats = {
                    online: activeMatches.length,
                    earnersOnline: females.length,
                    earnersReplying: females.filter(m => m.chat_status === 'active' || m.chat_status === 'online').length,
                };
            } catch (err) {
                console.error('[strangers] ranking error:', err.message);
            }
        } else if (activeMatches.length) {
            try {
                const ids = activeMatches.map(m => String(m.uuid || m.id));
                const inCall = await redisClient.mGet(ids.map(id => `call:user:${id}:active`));
                activeMatches = activeMatches.map((m, i) => inCall[i] ? { ...m, chat_status: 'busy' } : m);
            } catch (err) {
                console.error('[strangers] busy lookup error:', err.message);
            }
        }

        // Privacy masks, ghost mode, moderation stripping and the unverified teaser, last (ranking above
        // needs the raw language/city). The cache key is per viewer, so caching the result is safe.
        activeMatches = activeMatches.map(m => serializePublicSummary(m, viewer));
        const responsePayload = stats ? { matches: activeMatches, stats } : { matches: activeMatches };
        // Short TTL — strangers list changes with every join/leave
        redisClient.setEx(cacheKey, 10, JSON.stringify(responsePayload)).catch(() => {});
        res.status(200).json(responsePayload);

    } catch (error) {
        console.error('Get matches error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/profile/flag/:userId - Flag a user as spam/scam
const flagLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    max: 10,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many reports today, try again tomorrow' },
});

router.post('/flag/:userId', authenticate, flagLimiter, async (req, res) => {
    const { userId } = req.params;
    const { reason, description } = req.body;

    try {
        if (!reason) {
            return res.status(400).json({ error: 'Reason required' });
        }

        if (!PROFILE_UUID_RE.test(String(userId))) return res.status(400).json({ error: 'Invalid user id' });
        if (userId == req.user.id) {
            return res.status(400).json({ error: 'Cannot flag yourself' });
        }
        if (typeof reason !== 'string' || reason.length > 60) return res.status(400).json({ error: 'Invalid reason' });

        // Check if user already flagged this person
        const existingFlag = await pgPool.query(
            'SELECT id FROM user_flags WHERE flagger_uuid = $1 AND flagged_user_uuid = $2',
            [req.user.id, userId]
        );

        if (existingFlag.rows.length > 0) {
            return res.status(400).json({ error: 'You have already flagged this user' });
        }

        // Insert flag
        await pgPool.query(
            'INSERT INTO user_flags (flagger_uuid, flagged_user_uuid, reason, description) VALUES ($1, $2, $3, $4)',
            [req.user.id, userId, reason, description || '']
        );

        // Flags only queue the account for admin review; nothing here bans. A flag
        // from an account under a day old is stored but not counted, so throwaway accounts can't build a case.
        const reporter = await pgPool.query(`SELECT created_at < NOW() - INTERVAL '1 day' AS counts FROM users WHERE uuid = $1`, [req.user.id]);
        const weight = reporter.rows[0]?.counts === true ? 1 : 0;
        const flagResult = await pgPool.query(
            `UPDATE users
             SET flag_count = flag_count + $2,
                 is_flagged = CASE WHEN flag_count + $2 >= 3 THEN true ELSE is_flagged END
             WHERE uuid = $1
             RETURNING flag_count, is_flagged, account_status`,
            [userId, weight]
        );

        const flagCount = flagResult.rows[0].flag_count;
        console.log(`User ${userId} flagged. Total flags: ${flagCount}`);

        res.status(200).json({
            message: 'Report received',
            flagCount: flagCount,
            isFlagged: flagResult.rows[0].is_flagged,
            status: flagResult.rows[0].account_status
        });

    } catch (error) {
        console.error('Flag user error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/profile/like/:userId - Like a user
router.post('/like/:userId', authenticate, async (req, res) => {
    const { userId } = req.params;

    try {
        if (userId == req.user.id) {
            return res.status(400).json({ error: 'Cannot like yourself' });
        }
        if (!PROFILE_UUID_RE.test(String(userId)) || await blockedEitherWay(req.user.id, userId)) {
            return res.status(404).json({ error: 'User not found' });
        }

        // One statement: the count only moves when the like row was actually inserted, so a
        // double tap (or two racing requests) can't 500 on the unique key or double-count.
        let likeResult;
        try {
            likeResult = await pgPool.query(
                `WITH ins AS (
                    INSERT INTO user_likes (liker_uuid, liked_user_uuid) VALUES ($1, $2)
                    ON CONFLICT (liker_uuid, liked_user_uuid) DO NOTHING
                    RETURNING liked_user_uuid
                 )
                 UPDATE users SET like_count = COALESCE(like_count, 0) + 1
                 WHERE uuid = (SELECT liked_user_uuid FROM ins)
                 RETURNING like_count`,
                [req.user.id, userId]
            );
        } catch (err) {
            if (err.code === '23503') return res.status(404).json({ error: 'User not found' }); // FK: no such user
            throw err;
        }

        if (likeResult.rowCount === 0) {
            return res.status(400).json({ error: 'You have already liked this user' });
        }

        if (io) io.to(`user:${userId}`).emit('notification:new', { type: 'like' });

        res.status(200).json({
            message: 'User liked successfully',
            likeCount: likeResult.rows[0].like_count
        });

    } catch (error) {
        console.error('Like user error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /api/profile/public-key - Store user's E2EE public key (called once after registration)
router.put('/public-key', authenticate, async (req, res) => {
    const { publicKey } = req.body;

    if (!publicKey || typeof publicKey !== 'string' || publicKey.length > 100) {
        return res.status(400).json({ error: 'Invalid public key' });
    }

    try {
        await pgPool.query(
            'UPDATE users SET public_key = $1 WHERE uuid = $2',
            [publicKey, req.user.id]
        );
        res.json({ success: true });
    } catch (error) {
        console.error('Store public key error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/profile/public-key/:userId - Fetch another user's public key for E2EE key exchange
router.get('/public-key/:userId', authenticate, async (req, res) => {
    const targetId = req.params.userId;
    if (!PROFILE_UUID_RE.test(String(targetId || ''))) {
        return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (targetId === req.user.id) {
        return res.status(400).json({ error: 'Cannot look up your own key this way' });
    }
    try {
        // Filter out deleted/banned accounts and respect mutual-block visibility.
        const result = await pgPool.query(
            `SELECT public_key FROM users
             WHERE uuid = $1
               AND COALESCE(account_status, 'active') NOT IN ('deleted', 'banned')`,
            [targetId]
        );
        if (!result.rows[0]) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Block either way: treat as not found (identical to profile visibility rules).
        if (await blockedEitherWay(req.user.id, targetId)) {
            return res.status(404).json({ error: 'User not found' });
        }

        if (!result.rows[0].public_key) {
            return res.status(404).json({ error: 'User has no public key — E2EE not available' });
        }

        res.json({ publicKey: result.rows[0].public_key });
    } catch (error) {
        console.error('Get public key error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PATCH /api/profile/availability — toggle audio/video/chat availability (earners only)
router.patch('/availability', authenticate, async (req, res) => {
    const { audio_available, video_available, chat_available } = req.body;
    const updates = [];
    const params = [];
    // Track which surfaces are being toggled in each direction for mm sync
    const turningOn = [];
    const turningOff = [];
    let idx = 1;

    if (typeof audio_available === 'boolean') {
        updates.push(`audio_available = $${idx++}`);
        params.push(audio_available);
        (audio_available ? turningOn : turningOff).push('audio');
    }
    if (typeof video_available === 'boolean') {
        updates.push(`video_available = $${idx++}`);
        params.push(video_available);
        (video_available ? turningOn : turningOff).push('video');
    }
    if (typeof chat_available === 'boolean') {
        updates.push(`chat_available = $${idx++}`);
        params.push(chat_available);
        (chat_available ? turningOn : turningOff).push('chat');
    }

    if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update' });

    params.push(req.user.id);

    try {
        if (turningOn.length) {
            const { rows: [gate] } = await pgPool.query(
                `SELECT onboarding_complete, gender_verified, gender_suspended FROM users WHERE uuid = $1`,
                [req.user.id]
            );
            if (!gate) return res.status(404).json({ error: 'User not found' });
            if (!gate.onboarding_complete) {
                return res.status(403).json({ code: 'ONBOARDING_INCOMPLETE', error: 'Finish setting up your profile before going online.' });
            }
            if (gate.gender_suspended) {
                return res.status(403).json({ code: 'VERIFICATION_REVIEW', error: 'Your account verification is under review.' });
            }
            // Policy switch: earners must be gender-verified before taking calls (off until the verification flow is final).
            if (process.env.REQUIRE_GENDER_VERIFIED_TO_GO_ONLINE === 'true' && !gate.gender_verified) {
                return res.status(403).json({ code: 'GENDER_VERIFICATION_REQUIRED', error: 'Verify your profile before going online.' });
            }
        }

        // Guest check done in SQL — handles stale Redis sessions after guest?registered upgrades.
        // The WHERE clause excludes guest rows so the UPDATE affects 0 rows for guests.
        const result = await pgPool.query(
            `UPDATE users SET ${updates.join(', ')}, updated_at = NOW()
             WHERE uuid = $${idx} AND is_earner = TRUE AND (is_guest = FALSE OR is_guest IS NULL)${turningOn.length > 0 ? ' AND onboarding_complete IS TRUE AND language IS NOT NULL' : ''}
             RETURNING id, uuid, name, profile_picture, gender, language, premium_tier,
                total_calls, avg_call_rating,
                audio_available, video_available, chat_available, language_flexible`,
            params
        );
        if (!result.rows.length) {
            return res.status(403).json({ error: turningOn.length > 0 ? 'Finish setting up your profile before going online' : 'Cannot update availability' });
        }

        const earnerData = result.rows[0];

        // Invalidate call caps cache — chat_available is checked by the call:initiate socket handler
        redisClient.del(`user_caps:${req.user.id}`).catch(() => {});
        mm.invalidateEarnerEligibility(req.user.id);

        const earnerData2 = earnerData;
        // Online-since stamp feeds the max-online-hours sweep in sockets/index.js
        if (earnerData.audio_available || earnerData.video_available || earnerData.chat_available) {
            redisClient.zAdd('earner:online_since', { score: Date.now(), value: String(req.user.id) }, { NX: true }).catch(() => {});
        } else {
            redisClient.zRem('earner:online_since', String(req.user.id)).catch(() => {});
        }
        if (mm.isEarner(earnerData.gender)) {
            // Surfaces toggled OFF: remove from those sorted sets immediately so availability changes take effect at once
            // rather than waiting for the next disconnect/reconnect or 5-min sweeper
            if (turningOff.length) {
                mm.dequeueEarner(earnerData, turningOff).catch(err =>
                    console.error('[availability] dequeueEarner error:', err.message)
                );
            }
            // Surfaces toggled ON: enqueue (onEarnerAvailable guards against active calls and paused state)
            if (turningOn.length) {
                mm.onEarnerAvailable(earnerData).catch(err =>
                    console.error('[availability] onEarnerAvailable error:', err.message)
                );
                // Notify followers of this earner (favorites were merged into follows)
                Promise.all([
                    pgPool.query(
                        `SELECT f.follower_uuid AS payer_uuid, u.name AS payer_name
                         FROM user_follows f JOIN users u ON u.uuid = f.follower_uuid
                         WHERE f.following_uuid = $1`,
                        [req.user.id]
                    ),
                    // No fallback: if blocks can't be read, nobody is notified (fail closed).
                    blockService.getBlockedIds(pgPool, redisClient, req.user.id),
                ])
                    .then(([favs, blocked]) => {
                        const { emitToUser } = require('../emitter');
                        const pushService = require('../services/pushService');
                        favs.rows
                            .filter(({ payer_uuid }) => !blocked.has(String(payer_uuid)))
                            .forEach(({ payer_uuid, payer_name }) => {
                                emitToUser(payer_uuid, 'notification:earner_online', {
                                    earnerId: req.user.id,
                                    earnerName: earnerData.name,
                                    earnerPicture: earnerData.profile_picture || null,
                                    surfaces: turningOn,
                                });
                                pushService
                                    .notifyFavoriteOnline(payer_uuid, payer_name || '', earnerData.name, req.user.id, redisClient)
                                    .catch(() => {});
                            });
                    })
                    .catch(() => {});
            }
        }

        // Sync stranger discovery pool — earners visible to payers when any surface is on
        const anyOn = earnerData.audio_available || earnerData.video_available || earnerData.chat_available;
        if (anyOn) {
            redisClient.sAdd('strangers:available', String(req.user.id)).catch(() => {});
            redisClient.set(`stranger:session:${req.user.id}`, '1', { EX: 7200 }).catch(() => {});
        } else {
            redisClient.sRem('strangers:available', String(req.user.id)).catch(() => {});
            redisClient.del(`stranger:session:${req.user.id}`).catch(() => {});
        }
        redisClient.del('platform:stats').catch(() => {});

        res.json({
            audio_available: earnerData.audio_available,
            video_available: earnerData.video_available,
            chat_available: earnerData.chat_available,
        });
    } catch (error) {
        console.error('Availability update error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// -- Earner economy settings ------------------------------------------------


// -- Earner Preferences -------------------------------------------------------
// PUT /api/profile/earner-preferences — earner sets their mood + purpose (what they offer callers)
router.put('/earner-preferences', authenticate, async (req, res) => {
    if (!mm.isEarner(req.user.gender)) {
        return res.status(403).json({ error: 'Only earners can set earner preferences' });
    }
    const { moodTag, purpose } = req.body;
    if (moodTag && !mm.VALID_MOODS.includes(moodTag)) {
        return res.status(400).json({ error: `moodTag must be one of: ${mm.VALID_MOODS.join(', ')}` });
    }
    if (purpose && !mm.VALID_PURPOSES.includes(purpose)) {
        return res.status(400).json({ error: `purpose must be one of: ${mm.VALID_PURPOSES.join(', ')}` });
    }
    try {
        await pgPool.query(
            `INSERT INTO earner_mood(earner_uuid, mood_tag, purpose, safe_mode_compatible, updated_at)
             VALUES($1, $2, $3, TRUE, NOW())
             ON CONFLICT(earner_uuid) DO UPDATE
               SET mood_tag             = EXCLUDED.mood_tag,
                   purpose              = EXCLUDED.purpose,
                   safe_mode_compatible = TRUE,
                   updated_at           = NOW()`,
            [req.user.id, moodTag || null, purpose || 'open']
        );
        mm.invalidateUserProfileCache(String(req.user.id)).catch(() => {});
        res.json({
            success:      true,
            moodTag:      moodTag || null,
            moodLabel:    mm.MOOD_LABELS[moodTag]      || null,
            purpose:      purpose || 'open',
            purposeLabel: mm.PURPOSE_LABELS[purpose || 'open'] || null,
        });
    } catch (err) {
        console.error('[profile/earner-preferences]', err.message);
        res.status(500).json({ error: 'Failed to save earner preferences' });
    }
});

// GET /api/profile/earner-preferences — earner fetches their saved mood + purpose
router.get('/earner-preferences', authenticate, async (req, res) => {
    if (!mm.isEarner(req.user.gender)) {
        return res.status(403).json({ error: 'Only earners can view earner preferences' });
    }
    try {
        const { rows } = await pgPool.query(
            `SELECT mood_tag, purpose FROM earner_mood WHERE earner_uuid = $1`,
            [req.user.id]
        );
        const moodTag = rows[0]?.mood_tag || null;
        const purpose = rows[0]?.purpose  || 'open';
        res.json({
            moodTag,
            moodLabel:    mm.MOOD_LABELS[moodTag] || null,
            purpose,
            purposeLabel: mm.PURPOSE_LABELS[purpose] || null,
            validMoods:     mm.VALID_MOODS,
            moodLabels:     mm.MOOD_LABELS,
            validPurposes:  mm.VALID_PURPOSES,
            purposeLabels:  mm.PURPOSE_LABELS,
        });
    } catch (err) {
        console.error('[profile/earner-preferences GET]', err.message);
        res.status(500).json({ error: 'Failed to fetch earner preferences' });
    }
});

// -- Payer Preferences ------------------------------------------------------


// POST /api/profile/interests — set user's interest tags (replaces existing set)
// users.interests (JSON text) is the single store; the Redis set mirrors it for matchmaking.
router.post('/interests', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot set interests' });
    const tags = cleanInterests(req.body?.tags);
    if (tags === null) {
        return res.status(400).json({ error: `Up to ${MAX_INTERESTS} interests from: ${VALID_INTEREST_TAGS.join(', ')}`, code: 'INVALID_INTERESTS' });
    }
    try {
        await pgPool.query('UPDATE users SET interests = $1, updated_at = NOW() WHERE uuid = $2', [JSON.stringify(tags), req.user.id]);
        refreshInterestCache(req.user.id, tags);
        res.json({ success: true, tags });
    } catch (err) {
        console.error('[profile/interests]', err.message);
        res.status(500).json({ error: 'Failed to save interests' });
    }
});

// GET /api/profile/interests — get user's current interest tags
router.get('/interests', authenticate, async (req, res) => {
    if (req.isGuest) return res.json({ tags: [], validTags: VALID_INTEREST_TAGS });
    try {
        const { rows } = await pgPool.query('SELECT interests FROM users WHERE uuid = $1', [req.user.id]);
        const { interests } = serializeUser(rows[0] || { interests: [] });
        res.json({ tags: Array.isArray(interests) ? interests : [], validTags: VALID_INTEREST_TAGS });
    } catch (err) {
        console.error('[profile/interests GET]', err.message);
        res.status(500).json({ error: 'Failed to fetch interests' });
    }
});

// -- Photo Gallery ------------------------------------------------------------

const { LIVE_PHOTO } = require('../services/runtimeConfig');
// Earner credit in paise, valued at the non-call rate (CHAT_COINS_PER_RUPEE: 1 coin = 50p)
function livePhotoEarnPaise() { return Math.round(LIVE_PHOTO.EARN * 100 / require('../config/currency').CHAT_COINS_PER_RUPEE); }
const MAX_PHOTOS = 6;
const UNLOCK_DURATION_SECS = 86400; // 24 hours

// Live photo requests stay on Cloudinary and are delivered through a signed URL.
function uploadPhotoToCloudinary(fileBuffer, folder) {
    return photoStorage.uploadToCloudinary(fileBuffer, { folder, kind: 'gallery' });
}

// Generate a Cloudinary signed URL that expires after UNLOCK_DURATION_SECS.
function signedPhotoUrl(cloudinary, cloudinaryId) {
    return cloudinary.url(cloudinaryId, {
        sign_url: true,
        type: 'upload',
        expires_at: Math.floor(Date.now() / 1000) + UNLOCK_DURATION_SECS,
    });
}

const photoReportLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many reports, try again later' },
});
const PHOTO_REPORT_AUTOHIDE_AT = 3;

// POST /api/profile/photos — earner uploads a gallery photo (multipart/form-data, field: photo)
router.post('/photos', authenticate, photoUploadLimiter, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests cannot upload photos' });
    if (!photoStorage.isPhotoStorageConfigured()) return res.status(503).json({ error: 'Photo storage is not configured' });
    let stored = null;
    try {
        // Cheap early reject before any image work; the authoritative check runs under the lock below.
        const early = await pgPool.query('SELECT COUNT(*)::int AS n FROM user_photos WHERE user_uuid = $1', [req.user.id]);
        if (early.rows[0].n >= MAX_PHOTOS) return res.status(400).json({ error: `Maximum ${MAX_PHOTOS} photos allowed` });

        const file = await receiveImage(req, res, 'photo');
        if (!file) return res.status(400).json({ error: 'No photo provided' });
        const clean = await sanitizeImage(file.buffer);
        const moderation = await screenImage(clean);
        stored = await photoStorage.storeGalleryPhoto(clean);

        const client = await pgPool.connect();
        let row;
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`user_photos:${req.user.id}`]);
            const { rows: [{ n }] } = await client.query('SELECT COUNT(*)::int AS n FROM user_photos WHERE user_uuid = $1', [req.user.id]);
            if (n >= MAX_PHOTOS) throw Object.assign(new Error(`Maximum ${MAX_PHOTOS} photos allowed`), { clientStatus: 400 });
            const isFirst = n === 0;
            const ins = await client.query(
                `INSERT INTO user_photos(user_uuid, photo_url, cloudinary_id, sort_order, is_primary, moderation_status)
                 VALUES($1,$2,$3,(SELECT COALESCE(MAX(sort_order)+1,0) FROM user_photos WHERE user_uuid=$1),$4,$5)
                 RETURNING id, photo_url, sort_order, is_primary, moderation_status`,
                [req.user.id, stored.url, stored.storageId, isFirst, moderation]
            );
            if (isFirst && moderation === 'approved') {
                await client.query('UPDATE users SET profile_picture = $1 WHERE uuid = $2', [stored.url, req.user.id]);
            }
            await client.query('COMMIT');
            row = ins.rows[0];
        } catch (txErr) {
            await client.query('ROLLBACK').catch(() => {});
            throw txErr;
        } finally {
            client.release();
        }
        const storageId = stored.storageId;
        stored = null;

        res.json({ ...row, thumb_url: photoStorage.thumbUrl(storageId, row.photo_url) });
    } catch (err) {
        // The file is already in storage but has no row — don't leave an orphan.
        if (stored) photoStorage.destroyPhoto(stored.storageId);
        if (err.clientStatus) return res.status(err.clientStatus).json({ error: err.message });
        const mapped = uploadErrorToHttp(err);
        if (mapped) return res.status(mapped.status).json({ error: mapped.error });
        console.error('[profile/photos POST]', err.message);
        res.status(500).json({ error: 'Upload failed' });
    }
});

// DELETE /api/profile/photos/:photoId — earner deletes own photo
router.delete('/photos/:photoId', authenticate, async (req, res) => {
    try {
        const photo = await pgPool.query(
            'SELECT * FROM user_photos WHERE id = $1 AND user_uuid = $2',
            [parseInt(req.params.photoId), req.user.id]
        );
        if (!photo.rows.length) return res.status(404).json({ error: 'Photo not found' });
        const p = photo.rows[0];

        await pgPool.query('DELETE FROM user_photos WHERE id = $1', [p.id]);
        photoStorage.destroyPhoto(p.cloudinary_id);
        pgPool.query(
            `UPDATE photo_reports SET status = 'removed', resolved_by = 'owner', resolved_at = NOW()
             WHERE photo_id = $1 AND status = 'open'`,
            [p.id]
        ).catch(err => console.error('[profile/photos DELETE] close reports:', err.message));

        if (p.is_primary) {
            // The avatar is public everywhere, so only a public, approved photo can take over.
            const next = await pgPool.query(
                `SELECT id, photo_url FROM user_photos
                 WHERE user_uuid = $1 AND is_private = FALSE AND moderation_status = 'approved'
                 ORDER BY sort_order LIMIT 1`,
                [req.user.id]
            );
            if (next.rows.length) {
                await pgPool.query(
                    'UPDATE user_photos SET is_primary = TRUE WHERE id = $1',
                    [next.rows[0].id]
                );
                await pgPool.query(
                    'UPDATE users SET profile_picture = $1 WHERE uuid = $2',
                    [next.rows[0].photo_url, req.user.id]
                );
            } else {
                await pgPool.query('UPDATE users SET profile_picture = NULL WHERE uuid = $1', [req.user.id]);
            }
        }

        res.json({ success: true });
    } catch (err) {
        console.error('[profile/photos DELETE]', err.message);
        res.status(500).json({ error: 'Delete failed' });
    }
});

// PATCH /api/profile/photos/:photoId/primary — earner sets a photo as primary
router.patch('/photos/:photoId/primary', authenticate, async (req, res) => {
    try {
        const photo = await pgPool.query(
            'SELECT * FROM user_photos WHERE id = $1 AND user_uuid = $2',
            [parseInt(req.params.photoId), req.user.id]
        );
        if (!photo.rows.length) return res.status(404).json({ error: 'Photo not found' });
        const p = photo.rows[0];
        // The primary photo is copied to profile_picture, which anyone can see.
        if (p.is_private) return res.status(400).json({ error: 'A private photo can’t be your main photo' });
        if (p.moderation_status !== 'approved') return res.status(400).json({ error: 'This photo is waiting for review' });

        await withTransaction(pgPool, async client => {
            await client.query('UPDATE user_photos SET is_primary = FALSE WHERE user_uuid = $1', [req.user.id]);
            await client.query('UPDATE user_photos SET is_primary = TRUE WHERE id = $1', [p.id]);
            await client.query('UPDATE users SET profile_picture = $1 WHERE uuid = $2', [p.photo_url, req.user.id]);
        });

        res.json({ success: true });
    } catch (err) {
        console.error('[profile/photos PATCH primary]', err.message);
        res.status(500).json({ error: 'Failed to set primary' });
    }
});

// PATCH /api/profile/photos/:photoId/privacy — earner marks a photo public or private (D35).
// Private photos show a blurred preview to everyone and unlock only in-call, per photo.
router.patch('/photos/:photoId/privacy', authenticate, async (req, res) => {
    const isPrivate = !!req.body.is_private;
    try {
        const cur = await pgPool.query(
            'SELECT id, photo_url, cloudinary_id, is_primary, is_private FROM user_photos WHERE id = $1 AND user_uuid = $2',
            [parseInt(req.params.photoId), req.user.id]
        );
        if (!cur.rows.length) return res.status(404).json({ error: 'Photo not found' });
        const p = cur.rows[0];
        if (isPrivate && p.is_primary) {
            return res.status(400).json({ error: 'Pick a different main photo before making this one private' });
        }

        let nextUrl = p.photo_url;
        if (isPrivate !== p.is_private) {
            try {
                nextUrl = (await photoStorage.setPrivateDelivery(p.cloudinary_id, p.photo_url, isPrivate)) || p.photo_url;
            } catch (moveErr) {
                console.error('[profile/photos PATCH privacy] delivery change failed:', moveErr.message);
                return res.status(502).json({ error: 'Failed to update photo privacy' });
            }
        }
        const result = await pgPool.query(
            'UPDATE user_photos SET is_private = $1, photo_url = $2 WHERE id = $3 RETURNING id, is_private',
            [isPrivate, nextUrl, p.id]
        );
        res.json({ success: true, is_private: result.rows[0].is_private });
    } catch (err) {
        console.error('[profile/photos PATCH privacy]', err.message);
        res.status(500).json({ error: 'Failed to update photo privacy' });
    }
});

// POST /api/profile/photos/:photoId/report — report a gallery photo { reason }
// Three open reports from accounts older than a day pull the photo from view until an admin reviews it.
router.post('/photos/:photoId/report', authenticate, photoReportLimiter, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Sign in to report a photo' });
    const photoId = parseInt(req.params.photoId, 10);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!Number.isInteger(photoId) || !reason || reason.length > 60) return res.status(400).json({ error: 'Invalid report' });
    try {
        const found = await pgPool.query('SELECT user_uuid, cloudinary_id FROM user_photos WHERE id = $1', [photoId]);
        if (!found.rows.length) return res.status(404).json({ error: 'Photo not found' });
        const { user_uuid: ownerId, cloudinary_id: storageId } = found.rows[0];
        if (ownerId === req.user.id) return res.status(400).json({ error: 'You can’t report your own photo' });

        const ins = await pgPool.query(
            `INSERT INTO photo_reports (photo_id, owner_uuid, reporter_uuid, storage_id, reason)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (photo_id, reporter_uuid) DO NOTHING`,
            [photoId, ownerId, req.user.id, storageId, reason]
        );
        if (ins.rowCount) {
            const { rows: [{ n }] } = await pgPool.query(
                `SELECT COUNT(*)::int AS n FROM photo_reports r JOIN users u ON u.uuid = r.reporter_uuid
                 WHERE r.photo_id = $1 AND r.status = 'open' AND u.created_at < NOW() - INTERVAL '1 day'`,
                [photoId]
            );
            if (n >= PHOTO_REPORT_AUTOHIDE_AT) {
                await pgPool.query(
                    `UPDATE user_photos SET moderation_status = 'pending' WHERE id = $1 AND moderation_status = 'approved'`,
                    [photoId]
                );
            }
        }
        res.json({ success: true });
    } catch (err) {
        console.error('[profile/photos report POST]', err.message);
        res.status(500).json({ error: 'Report failed' });
    }
});

// PATCH /api/profile/photos/reorder — earner reorders photos { order: [id1, id2, ...] }
router.patch('/photos/reorder', authenticate, async (req, res) => {
    const { order } = req.body;
    if (!Array.isArray(order) || !order.length) {
        return res.status(400).json({ error: 'order array required' });
    }
    try {
        await Promise.all(
            order.map((id, idx) =>
                pgPool.query(
                    'UPDATE user_photos SET sort_order = $1 WHERE id = $2 AND user_uuid = $3',
                    [idx, parseInt(id), req.user.id]
                )
            )
        );
        res.json({ success: true });
    } catch (err) {
        console.error('[profile/photos PATCH reorder]', err.message);
        res.status(500).json({ error: 'Reorder failed' });
    }
});

// Photo visibility gate (D21): everyone (default) / friends-only / followers-only.
// Checked before the coin-unlock gate — a payer who can't see the gallery at all
// never reaches the unlock-cost prompt.
async function photoVisibilityAllowed(client, earnerId, payerId) {
    const { rows } = await client.query('SELECT privacy_settings FROM users WHERE uuid = $1', [earnerId]);
    const visibility = rows[0]?.privacy_settings?.photo_visibility || 'everyone';
    if (visibility === 'everyone') return true;
    if (visibility === 'nobody') return false;
    if (visibility === 'friends') {
        const { rows: fr } = await client.query(
            `SELECT 1 FROM friend_requests
             WHERE status = 'accepted'
               AND ((sender_uuid = $1 AND receiver_uuid = $2) OR (sender_uuid = $2 AND receiver_uuid = $1))`,
            [earnerId, payerId]
        );
        return fr.length > 0;
    }
    if (visibility === 'followers') {
        const { rows: fl } = await client.query(
            'SELECT 1 FROM user_follows WHERE follower_uuid = $1 AND following_uuid = $2',
            [payerId, earnerId]
        );
        return fl.length > 0;
    }
    return true;
}

// GET /api/profile/:userId/photos — payer views a gallery (locked or unlocked)
router.get('/:userId/photos', authenticate, requireVerifiedToView, async (req, res) => {
    const earnerId = req.params.userId;
    const payerId = req.user.id;
    const isOwner = payerId === earnerId;
    try {
        if (!isOwner && await blockedEitherWay(payerId, earnerId)) return res.status(404).json({ error: 'User not found' });
        if (!isOwner && !(await photoVisibilityAllowed(pgPool, earnerId, payerId))) {
            return res.json({ count: 0, unlocked: false, hidden: true });
        }
        const photos = await pgPool.query(
            `SELECT id, photo_url, cloudinary_id, sort_order, is_primary, is_private, moderation_status FROM user_photos WHERE user_uuid = $1 ORDER BY sort_order`,
            [earnerId]
        );
        if (!photos.rows.length) return res.json({ count: 0, unlocked: isOwner });

        // Owner always gets full access (no coin gate for own photos)
        if (isOwner) {
            const result = photos.rows.map(p => {
                const url = photoStorage.viewUrl(p.cloudinary_id, p.photo_url);
                return {
                    id: p.id,
                    sortOrder: p.sort_order,
                    isPrimary: p.is_primary,
                    isPrivate: p.is_private,
                    moderationStatus: p.moderation_status,
                    photo_url: url,
                    signedUrl: url,
                    thumb_url: photoStorage.thumbUrl(p.cloudinary_id, p.photo_url),
                };
            });
            return res.json({ count: result.length, unlocked: true, photos: result });
        }

        // Photos held for review (reports / moderation queue) are visible to their owner only.
        photos.rows = photos.rows.filter(p => p.moderation_status === 'approved');
        if (!photos.rows.length) return res.json({ count: 0, unlocked: false });

        // D35: private photos are no longer unlocked for 24h via a gallery-wide coin spend —
        // each one unlocks only during an active call, per photo, with the earner's approval.
        // Public photos (is_private = false) are always visible here, subject to the D21 gate above.
        const cloudinary = getCloudinary();
        const result = photos.rows.map(p => p.is_private
            ? { id: p.id, sortOrder: p.sort_order, isPrimary: p.is_primary, isPrivate: true, blurred: true, photo_url: null, signedUrl: null }
            : {
                id: p.id, sortOrder: p.sort_order, isPrimary: p.is_primary, isPrivate: false,
                signedUrl: cloudinary && p.cloudinary_id && !photoStorage.isR2Id(p.cloudinary_id) ? signedPhotoUrl(cloudinary, p.cloudinary_id) : p.photo_url,
                thumb_url: photoStorage.thumbUrl(p.cloudinary_id, p.photo_url),
            });

        res.json({ count: result.length, unlocked: true, photos: result });
    } catch (err) {
        console.error('[profile/:userId/photos GET]', err.message);
        res.status(500).json({ error: 'Failed to fetch gallery' });
    }
});

// The old 24h gallery-wide coin unlock (POST /:userId/photos/unlock) is superseded by the
// in-call, per-photo unlock flow (D35) — see sockets/index.js `photo:unlock_request` /
// `photo:unlock_respond`. photo_unlocks table kept for historical ledger rows only.

// -- Live Photo Requests ------------------------------------------------------

// POST /api/profile/photo-requests — payer requests a live photo from an earner
router.post('/photo-requests', authenticate, async (req, res) => {
    const { earnerId } = req.body;
    if (!earnerId) return res.status(400).json({ error: 'earnerId required' });
    const payerId = String(req.user.id);
    // earnerId is the earner's uuid (was parseInt'd ? NaN, so the insert failed after the charge)
    const eid = String(earnerId);
    if (!PROFILE_UUID_RE.test(eid)) return res.status(400).json({ error: 'Invalid earnerId' });
    if (payerId === eid) return res.status(400).json({ error: 'Cannot request own photo' });
    if (req.isGuest) return res.status(403).json({ error: 'Sign up to request a photo', code: 'GUEST_UPGRADE_REQUIRED' });

    try {
        if (await blockedEitherWay(payerId, eid)) return res.status(404).json({ error: 'User not found' });
        // Deduct + request + ledger commit together — the payer is never charged for a request
        // that wasn't recorded.
        const outcome = await withTransaction(pgPool, async client => {
            // Only a live earner account can be asked: the earner credit on fulfil must never land on a payer,
            // and a banned/deleted account can never answer, so the payer would just wait out the refund.
            const earner = await client.query(
                `SELECT 1 FROM users WHERE uuid = $1 AND is_earner = TRUE
                   AND COALESCE(account_status, 'active') NOT IN ('deleted', 'banned')`,
                [eid]
            );
            if (!earner.rows.length) return { status: 404 };

            const deduct = await client.query(
                `UPDATE users SET coin_balance = coin_balance - $1 WHERE uuid = $2 AND coin_balance >= $1 RETURNING coin_balance, name, profile_picture`,
                [LIVE_PHOTO.COST, payerId]
            );
            if (!deduct.rows.length) return { status: 402 };
            const payer = deduct.rows[0];

            const ins = await client.query(
                `INSERT INTO photo_requests(payer_uuid, earner_uuid, coins_spent, status)
                 VALUES($1,$2,$3,'pending') RETURNING id, requested_at`,
                [payerId, eid, LIVE_PHOTO.COST]
            );
            const { id: requestId, requested_at } = ins.rows[0];

            await client.query(
                `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid, reference_id)
                 VALUES ($1,$2,'live_photo_request',$3,$4,$5)`,
                [payerId, -LIVE_PHOTO.COST, payer.coin_balance, eid, `photo_request:${requestId}`]
            );
            return { status: 200, requestId, requested_at, payer };
        });
        if (outcome.status === 404) return res.status(404).json({ error: 'Earner not found' });
        if (outcome.status === 402) return res.status(402).json({ error: 'Insufficient coins' });
        const { requestId, requested_at, payer } = outcome;

        if (io) {
            io.to(`user:${eid}`).emit('photo:request', {
                requestId,
                payerName: payer.name,
                payerPic: payer.profile_picture,
                coinsOffered: LIVE_PHOTO.EARN,
                timeoutSecs: 60,
                requestedAt: requested_at,
            });
        }

        res.json({ requestId, status: 'pending', requestedAt: requested_at });
    } catch (err) {
        console.error('[photo-requests POST]', err.message);
        res.status(500).json({ error: 'Request failed' });
    }
});

// GET /api/profile/photo-requests/pending — earner polls for pending requests (socket fallback)
router.get('/photo-requests/pending', authenticate, async (req, res) => {
    try {
        const rows = await pgPool.query(
            `SELECT pr.id, pr.payer_uuid, pr.coins_spent, pr.requested_at,
                    u.name AS payer_name, u.profile_picture AS payer_pic
             FROM photo_requests pr
             JOIN users u ON u.uuid = pr.payer_uuid
             WHERE pr.earner_uuid = $1 AND pr.status = 'pending'
               AND pr.requested_at > NOW() - INTERVAL '60 seconds'`,
            [req.user.id]
        );
        // Fails closed (500) rather than surfacing a blocked payer's request.
        const requests = await blockService.filterBlocked(pgPool, redisClient, req.user.id, rows.rows, r => r.payer_uuid);
        res.json({ requests });
    } catch (err) {
        console.error('[photo-requests/pending GET]', err.message);
        res.status(500).json({ error: 'Failed to fetch pending requests' });
    }
});

// POST /api/profile/photo-requests/:id/fulfill — earner fulfills a live photo request
router.post('/photo-requests/:id/fulfill', authenticate, async (req, res) => {
    const requestId = parseInt(req.params.id);
    try {
        const reqRow = await pgPool.query(
            `SELECT * FROM photo_requests WHERE id = $1 AND earner_uuid = $2 AND status = 'pending'
               AND requested_at > NOW() - INTERVAL '60 seconds'`,
            [requestId, req.user.id]
        );
        if (!reqRow.rows.length) {
            return res.status(404).json({ error: 'Request not found, expired, or already handled' });
        }
        const pr = reqRow.rows[0];

        const file = await receiveImage(req, res, 'photo');
        if (!file) return res.status(400).json({ error: 'No photo provided' });

        const uploadResult = await uploadPhotoToCloudinary(await sanitizeImage(file.buffer), 'bloop_live');

        const expiresAt = new Date(Date.now() + UNLOCK_DURATION_SECS * 1000);

        // status='pending' guard: if the expiry timer refunded (or it was declined) during the
        // upload, don't credit the earner for a request the payer got their coins back for.
        // Status flip and earner credit commit together; credit goes to the withdrawable wallet.
        const fulfilled = await withTransaction(pgPool, async client => {
            const upd = await client.query(
                `UPDATE photo_requests SET status='fulfilled', photo_url=$1, cloudinary_id=$2,
                    expires_at=$3, responded_at=NOW() WHERE id=$4 AND status='pending'`,
                [uploadResult.secure_url, uploadResult.public_id, expiresAt, requestId]
            );
            if (!upd.rowCount) return false;
            await client.query(
                `UPDATE users SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $1 WHERE uuid = $2`,
                [livePhotoEarnPaise(), req.user.id]
            );
            await client.query(
                `INSERT INTO earner_wallet_ledger (user_uuid, change, reason, balance_after)
                 SELECT $1, $2, 'photo_request', earner_wallet_paise FROM users WHERE uuid = $1`,
                [req.user.id, livePhotoEarnPaise()]
            );
            return true;
        });
        if (!fulfilled) {
            // The upload has no request row to belong to — don't leave an orphan in storage.
            photoStorage.destroyPhoto(uploadResult.public_id);
            return res.status(409).json({ error: 'Request expired or already handled' });
        }

        // Generate signed URL for payer
        const cloudinary = getCloudinary();
        const deliveryUrl = cloudinary
            ? signedPhotoUrl(cloudinary, uploadResult.public_id)
            : uploadResult.secure_url;

        if (io) {
            io.to(`user:${pr.payer_uuid}`).emit('photo:delivered', {
                requestId,
                signedUrl: deliveryUrl,
                expiresAt,
                earnerName: req.user.name,
            });
        }

        res.json({ success: true, expiresAt });
    } catch (err) {
        const mapped = uploadErrorToHttp(err);
        if (mapped) return res.status(mapped.status).json({ error: mapped.error });
        console.error('[photo-requests/:id/fulfill POST]', err.message);
        res.status(500).json({ error: 'Fulfill failed' });
    }
});

// POST /api/profile/photo-requests/:id/decline — earner declines, payer refunded
router.post('/photo-requests/:id/decline', authenticate, async (req, res) => {
    const requestId = parseInt(req.params.id);
    try {
        // Conditional status flip + refund + ledger in one transaction: a concurrent decline or the
        // expiry timer can't refund the same request twice.
        const pr = await withTransaction(pgPool, async client => {
            const flipped = await client.query(
                `UPDATE photo_requests SET status='declined', responded_at=NOW()
                 WHERE id = $1 AND earner_uuid = $2 AND status = 'pending'
                 RETURNING payer_uuid, coins_spent`,
                [requestId, req.user.id]
            );
            if (!flipped.rows.length) return null;
            const row = flipped.rows[0];
            const refund = await client.query(
                'UPDATE users SET coin_balance = coin_balance + $1 WHERE uuid = $2 RETURNING coin_balance',
                [row.coins_spent, row.payer_uuid]
            );
            if (refund.rows.length) {
                await client.query(
                    `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid, reference_id)
                     VALUES ($1,$2,'live_photo_refund',$3,$4,$5)`,
                    [row.payer_uuid, row.coins_spent, refund.rows[0].coin_balance, req.user.id, `photo_request:${requestId}`]
                );
            }
            return row;
        });
        if (!pr) return res.status(404).json({ error: 'Request not found' });

        if (io) {
            io.to(`user:${pr.payer_uuid}`).emit('photo:declined', {
                requestId,
                refundedCoins: pr.coins_spent,
            });
        }

        res.json({ success: true });
    } catch (err) {
        console.error('[photo-requests/:id/decline POST]', err.message);
        res.status(500).json({ error: 'Decline failed' });
    }
});

// POST /api/profile/:userId/view — record a profile view, send notification to viewed user
// Shared with adminRoutes (DELETE /api/admin/users/:userId/voice-intro).
router.removeVoiceIntro = removeVoiceIntro;
// Shared with authRoutes (phone-number reclaim) so both paths anonymise identically.
router.accountRemovalBlocker = accountRemovalBlocker;
router.anonymiseAccount = anonymiseAccount;
router.afterAccountRemoval = afterAccountRemoval;
// Shared with friendRoutes / followRoutes so every people list applies the same public rules.
router.serializePublicSummary = serializePublicSummary;
router.viewerContext = viewerContext;

module.exports = router;
