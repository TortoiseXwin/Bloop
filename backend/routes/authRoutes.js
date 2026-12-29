const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { nanoid } = require('nanoid');
const { body } = require('express-validator');
const { validate } = require('../middleware/validate');
const { verifyTurnstile } = require('../middleware/turnstile');
const { triggerManualCleanup } = require('../services/cleanupService');
const presence = require('../services/presence');
const emailService = require('../services/emailService');
const phoneVerify = require('../services/phone');
const firebaseAdmin = require('../services/firebaseAdmin');
const { authenticate } = require('../middleware/authMiddleware');
const { requireAdmin } = require('../middleware/adminAuth');
const crypto = require('crypto');
const { recomputeVerification } = require('../services/verificationService');
const { createSession, patchSession, touchSession, destroySession, revokeAllSessions } = require('../services/sessionStore');
const { withTransaction } = require('../services/idempotencyService');
const router = express.Router();

const STATUS_KEY_TTL_S = 30 * 24 * 60 * 60;   // user_status:{id}:login_time / last_active
const GUEST_LINK_TTL_S = 3600;

// You'll need to pass these from server.js or import them
// For now, we'll expect them to be passed when mounting the router
let pgPool, redisClient, io;

// Initialize dependencies (call this from server.js)
router.setDependencies = (pool, redis, socketIo) => {
    pgPool = pool;
    redisClient = redis;
    io = socketIo;
};

// Consistent cookie options used across all auth endpoints
const isProduction = process.env.NODE_ENV === 'production';
function cookieOptions(maxAge) {
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'strict' : 'lax',
        maxAge,
    };
}

// OTPs are stored as HMAC digests so a Redis dump can't reveal live codes. Entries written
// before this change (plain `code`/`otp`) still verify until they expire.
const hashOtp = (code) => crypto.createHmac('sha256', process.env.JWT_SECRET || 'otp').update(String(code)).digest('hex');
function otpMatches(input, stored) {
    const expected = hashOtp(stored.code ?? stored.otp ?? '');   // NOTE: first line partly unclear in photo; see TODO below
    const given = hashOtp(input);
    return expected.length === given.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
// TODO: photo shows `const expected = stored.h || hashOtp(stored.code ?? stored.otp ?? '');`
// (line 50 of the original). Using that form is likely correct:
//   const expected = stored.h || hashOtp(stored.code ?? stored.otp ?? '');

// Wrong-guess budget as one atomic INCR: separate GET/SET counters let parallel guesses all read the same
// stale count. Returns which attempt this guess is (1-based); callers refuse once it exceeds their maximum.
async function nextOtpAttempt(key, ttlSeconds) {
    const [, n] = await redisClient.multi().set(key, '0', { NX: true, EX: ttlSeconds }).incr(key).exec();
    return Number(n);
}

// Session tokens are bearer credentials, so site_visits keeps only a one-way reference, never the token.
const sessionRef = (token) => crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 32);
function recordSiteVisit(visitorType, userUuid, token, ip) {
    return pgPool.query(
        'INSERT INTO site_visits (visitor_type, user_uuid, session_id, ip_address) VALUES ($1, $2, $3, $4)',
        [visitorType, userUuid, sessionRef(token), ip || 'unknown']
    ).catch(err => console.error('[site_visits] insert failed:', err.message));
}

// Sends a login code over every channel that can carry it. A phone number only counts once it is verified:
// an unverified one is just text a registrant typed, and texting it would let anyone spam a stranger's phone.
// Resolves { attempted, delivered } (channels tried / channels that accepted the code).
async function sendLoginOtp(user, code) {
    const jobs = [];
    if (emailService.isConfigured()) jobs.push(emailService.sendLoginOtpEmail(user.email, user.name || 'there', code));
    if (user.phone_verified === true && user.phone_number && phoneVerify.configuredChannels().length > 0) {
        jobs.push(phoneVerify.sendPhoneOtp(user.phone_number, code));
    }
    if (!jobs.length) return { attempted: 0, delivered: 0 };
    const results = await Promise.allSettled(jobs);
    for (const r of results) {
        if (r.status === 'rejected') console.warn('[login-otp] delivery failed:', r.reason?.code || '', r.reason?.message);
    }
    return { attempted: jobs.length, delivered: results.filter(r => r.status === 'fulfilled').length };
}
const OTP_DELIVERY_FAILED = { error: 'We could not send your sign-in code. Please try again in a moment.', code: 'OTP_DELIVERY_FAILED' };

const DISPOSABLE_EMAIL_DOMAINS = new Set([
    'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamailblock.com', 'grr.la', 'sharklasers.com',
    '10minutemail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.com', 'tmpmail.org', 'throwawaymail.com',
    'yopmail.com', 'trashmail.com', 'getnada.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'mintemail.com',
    'mohmal.com', 'emailondeck.com', 'tempinbox.com', 'spamgourmet.com', 'mailnesia.com', 'burnermail.io', 'moakt.com',
    'tempr.email', 'discard.email', 'mailcatch.com', 'mytemp.email', 'inboxkitten.com', 'spam4.me',
]);
const isDisposableEmail = (email) => DISPOSABLE_EMAIL_DOMAINS.has(String(email || '').split('@')[1]?.toLowerCase());

const COMMON_PASSWORDS = new Set([
    'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', '12345678', '123456789', '1234567890',
    '11111111', '00000000', '87654321', 'qwerty123', 'qwertyui', 'qwertyuiop', '1q2w3e4r', 'qazwsx123', 'iloveyou',
    'admin123', 'welcome1', 'welcome123', 'abc12345', 'abcd1234', 'letmein1', 'monkey123', 'dragon123', 'football1',
    'baseball1', 'bloop123', 'bloop1234', 'india123', 'india@123', 'test1234', 'changeme', 'sunshine1', 'princess1',
]);
const isCommonPassword = (pw) => COMMON_PASSWORDS.has(String(pw).toLowerCase());

// Per-account lockout: LOGIN_FAIL_MAX wrong passwords inside the window locks the email for the window.
const LOGIN_FAIL_MAX = 8;
const LOGIN_LOCK_S = 15 * 60;
const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.GeZpbmVkT0pP3QZxqjS8x3Ho6nLK'; // TODO: partly blurry in photo
async function recordLoginFailure(email) {
    const key = `login_fail:${email}`;
    try {
        const [, fails] = await redisClient.multi().set(key, '0', { NX: true, EX: LOGIN_LOCK_S }).incr(key).exec();
        if (fails >= LOGIN_FAIL_MAX) await redisClient.set(`login_lock:${email}`, '1', { EX: LOGIN_LOCK_S });
    } catch { /* lockout bookkeeping must never break the login response */ }
}

// Every login path refuses banned/deleted accounts. Expired temporary bans are lifted lazily
// so the session payload never carries a stale 'banned' status (authMiddleware rejects those).
// Returns an error message, or null when the account may sign in. Strips banned_until.
async function loginBlockedReason(user) {
    const bannedUntil = user.banned_until;
    delete user.banned_until;
    if (user.account_status === 'deleted') return 'This account has been deleted';
    if (user.account_status !== 'banned') return null;
    if (bannedUntil && new Date(bannedUntil) <= new Date()) {
        await pgPool.query(
            `UPDATE users SET account_status = 'active', banned_until = NULL WHERE uuid = $1 AND account_status = 'banned'`,
            [user.uuid]
        );
        user.account_status = 'active';
        return null;
    }
    return 'This account has been suspended';
}

// If the request still carries a guest session cookie, remember that guest against the new
// token so /convert-guest can only merge the guest this browser actually was.
async function linkPriorGuest(req, newToken) {
    const prevToken = req.cookies?.authToken;
    if (!prevToken || prevToken === newToken) return;
    try {
        const raw = await redisClient.get(`session:${prevToken}`);
        if (!raw) return;
        const prev = JSON.parse(raw);
        if (prev.account_type === 'guest' || prev.is_guest) {
            await redisClient.set(`guest_link:${newToken}`, String(prev.id || prev.uuid), { EX: GUEST_LINK_TTL_S });
        }
    } catch { /* non-fatal — conversion just won't be allowed */ }
}

// GET /api/auth/admin-stats - Get total visitor count and registered members (admin only)
router.get('/admin-stats', requireAdmin, async (req, res) => {
    try {
        // Count total site visits
        const visitsResult = await pgPool.query('SELECT COUNT(*) as total_visitors FROM site_visits');
        const totalVisitors = parseInt(visitsResult.rows[0].total_visitors) || 0;

        // Count registered members (non-guest users with emails)
        const membersResult = await pgPool.query(
            "SELECT COUNT(*) as total_members FROM users WHERE account_type != 'guest' AND email IS NOT NULL"
        );
        const totalMembers = parseInt(membersResult.rows[0].total_members) || 0;

        // Count guest users
        const guestsResult = await pgPool.query(
            "SELECT COUNT(*) as total_guests FROM users WHERE account_type = 'guest'"
        );
        const totalGuests = parseInt(guestsResult.rows[0].total_guests) || 0;

        // Get breakdown by visitor type
        const visitorBreakdown = await pgPool.query(`
            SELECT
                visitor_type,
                COUNT(*) as count
            FROM site_visits
            GROUP BY visitor_type
        `);

        // Get recent visits (last 24 hours)
        const recentVisits = await pgPool.query(`
            SELECT COUNT(*) as recent_visits
            FROM site_visits
            WHERE created_at > NOW() - INTERVAL '24 hours'
        `);

        res.status(200).json({
            totalVisitors,
            totalMembers,
            totalGuests,
            visitorBreakdown: visitorBreakdown.rows,
            recentVisits: parseInt(recentVisits.rows[0].recent_visits) || 0,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Get admin stats error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

const TOS_VERSION = process.env.TOS_VERSION || '2026-11';
const VALID_GENDERS = ['male', 'man', 'female', 'woman', 'non-binary', 'other'];

// POST /api/auth/register - Register new user
// Accepts optional `referralCode` in the body (on frontend passes it from ?ref= URL param).
router.post('/register', verifyTurnstile, validate([
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('name').trim().isLength({ min: 1, max: 100 }).withMessage('Name is required (max 100 chars)'),
    // age, gender, country are collected in the post-signup onboarding wizard — optional here
    body('age').optional().isInt({ min: 18, max: 120 }).withMessage('Must be 18 or older'),
    body('gender').optional().isIn(VALID_GENDERS).withMessage('Invalid gender value'),
    body('country').optional().trim(),
]), async (req, res) => {
    const {
        email, password, name, age, gender, country: rawCountry, city, preferences, bio, location,
        interests, profile_picture, relationshipGoal, respectWomen, conflictResolution, verifyIdentity,
        language, avatar_key, referralCode, phone_number, tosAccepted
    } = req.body;
    const country = rawCountry || '';   // TODO: unclear in photo
    // Validate phone format if provided (E.164: +<digits>)
    const safePhone = phone_number && /^\+\d{7,15}$/.test(String(phone_number).trim())
        ? String(phone_number).trim() : null;
    const resolvedLocation = city ? `${city}, ${country}` : (location || null);

    // Normalise the referral code early so we can validate before touching the DB.
    const normalizedCode = referralCode && typeof referralCode === 'string'
        ? referralCode.trim().toUpperCase()
        : null;

    try {
        // Validate input — age/gender/country are optional at registration (collected in onboarding)
        if (!email || !password || !name) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        if (isDisposableEmail(email)) {
            return res.status(400).json({ error: 'Please use a permanent email address.' });
        }
        if (isCommonPassword(password)) {
            return res.status(400).json({ error: 'That password is too common. Choose a stronger one.' });
        }

        // Terms acceptance is recorded when sent; REQUIRE_TOS_ACCEPT=true makes it mandatory once the signup form sends it.
        if (process.env.REQUIRE_TOS_ACCEPT === 'true' && tosAccepted !== true) {
            return res.status(400).json({ error: 'Please accept the Terms of Use and Privacy Policy to continue.' });
        }

        // COPPA / legal age enforcement — only if age was provided at registration.
        if (age && parseInt(age) < 18) {
            return res.status(403).json({ error: 'You must be 18 or older to use Bloop.' });
        }

        // Generate character bio from safety questions
        let characterBio = '';
        if (relationshipGoal || respectWomen || conflictResolution || verifyIdentity) {
            const goalMap = {
                'serious': 'Looking for a serious relationship',
                'dating': 'Interested in casual dating',
                'friends': 'Here to make friends',
                'unsure': "Exploring what I'm looking for"
            };
            const conflictMap = {
                'calm-discussion': 'I handle conflicts through calm discussion and understanding',
                'compromise': 'I believe in finding middle ground and compromise',
                'need-space': 'I prefer to take space and revisit issues later',
                'avoid': 'I tend to avoid conflicts when possible'
            };
            const verifyMap = {
                'yes': 'Open to identity verification',
                'maybe': 'May verify identity later',
                'no': 'Prefer to stay anonymous'
            };
            const parts = [];
            if (relationshipGoal) parts.push(goalMap[relationshipGoal] || relationshipGoal);
            if (respectWomen === 'yes') parts.push('Committed to treating everyone with respect');
            if (conflictResolution) parts.push(conflictMap[conflictResolution] || conflictResolution);
            if (verifyIdentity) parts.push(verifyMap[verifyIdentity] || verifyIdentity);

            characterBio = parts.join('. ') + '.';
        }

        // Check if user already exists
        const existingUser = await pgPool.query(
            'SELECT id FROM users WHERE email = $1',
            [email]
        );
        if (existingUser.rows.length > 0) {
            return res.status(409).json({ error: 'User already exists' });
        }

        // Validate referral code before opening a DB transaction (fail fast).
        let referralOwnerId = null;
        let referralType = null;
        // New user's role is fixed here and reused for the is_earner insert below
        const newUserIsEarner = ['female', 'woman'].includes((gender || '').toLowerCase());
        if (normalizedCode) {
            const codeRow = await pgPool.query(
                `SELECT rc.owner_uuid, u.is_earner AS owner_is_earner
                 FROM referral_codes rc
                 JOIN users u ON u.uuid = rc.owner_uuid
                 WHERE rc.code = $1 AND rc.is_active = TRUE`,
                [normalizedCode]
            );
            if (codeRow.rows.length === 0) {
                return res.status(400).json({ error: 'Invalid or inactive referral code' });
            }
            referralOwnerId = codeRow.rows[0].owner_uuid;

            // Roles come from is_earner, not gender strings.
            const referrerIsEarner = codeRow.rows[0].owner_is_earner === true;
            referralType = referrerIsEarner === newUserIsEarner ? 'same_group' : 'cross';
        }

        // Hash password
        const saltRounds = 10;
        const hashedPassword = await bcrypt.hash(password, saltRounds);

        // Prepare interests JSON
        const interestsJSON = interests && Array.isArray(interests) && interests.length > 0
            ? JSON.stringify(interests)
            : null;

        // ── Atomic registration (+ optional referral wiring) ─────────────────
        const client = await pgPool.connect();
        let newUser;
        try {
            await client.query('BEGIN');

            // Insert new user — include referred_by_code, referral_type, and phone if provided.
            const insertResult = await client.query(
                `INSERT INTO users (email, password_hash, name, age, gender, country, bio, location, interests, profile_picture, preferences, relationship_goal, respect_commitment, conflict_resolution, identity_verification_willing, character_bio, gender_verified, language, avatar_key, referred_by_code, phone_number, referral_type, is_earner, tos_version, tos_accepted_at, age_confirmed_at, created_at, uuid)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, FALSE, $17, $18, $19, $20, $21, $22, $23, CASE WHEN $23::varchar IS NOT NULL THEN NOW() END, CASE WHEN $4::int IS NOT NULL THEN NOW() END, NOW(), gen_random_uuid())
                 RETURNING id, uuid, email, name, age, gender, country, bio, location, interests, profile_picture, relationship_goal, respect_commitment, conflict_resolution, identity_verification_willing, character_bio, gender_verified, language, avatar_key, onboarding_complete, email_verified, phone_verified`,
                [
                    email,
                    hashedPassword,
                    name,
                    age || null,
                    gender || null,
                    country,
                    bio || null,
                    resolvedLocation,
                    interestsJSON,
                    profile_picture || null,
                    JSON.stringify(preferences || {}),
                    relationshipGoal || null,
                    respectWomen || null,
                    conflictResolution || null,
                    verifyIdentity || null,
                    characterBio || null,
                    language || 'English',
                    avatar_key || null,
                    normalizedCode || null,   // referred_by_code
                    safePhone,
                    referralType || null,     // 'cross', 'same_group', or null
                    newUserIsEarner,          // is_earner
                    tosAccepted === true ? TOS_VERSION : null,
                ]
            );
            newUser = insertResult.rows[0];

            if (referralOwnerId) {
                // No coins at signup (D33): the referee's 50 promo coins are granted at first purchase or
                // first earnings by commissionService.grantRefereeRewardIfDue.
                await client.query(
                    `UPDATE referral_codes SET uses = uses + 1 WHERE code = $1`,
                    [normalizedCode]
                );

                // Auto-accept friendship between referrer and new user (regardless of roles)
                await client.query(
                    `INSERT INTO friend_requests (sender_uuid, receiver_uuid, status, message, created_at, updated_at)
                     VALUES ($1, $2, 'accepted', 'Connected via referral', NOW(), NOW())
                     ON CONFLICT (sender_uuid, receiver_uuid) DO NOTHING`,
                    [referralOwnerId, newUser.uuid]
                );

                // Mark any unmatched click from same IP as converted
                await client.query(
                    `UPDATE referral_clicks SET converted=TRUE, converted_user_uuid=$1, converted_at=NOW()
                     WHERE id = (
                         SELECT id FROM referral_clicks
                         WHERE referral_code=$2 AND converted=FALSE
                         ORDER BY clicked_at DESC LIMIT 1
                     )`,
                    [newUser.uuid, normalizedCode]
                ).catch(() => {});

                // Notify referrer (non-fatal if notifications table not ready)
                await client.query(
                    `INSERT INTO notifications (user_uuid, type, message, created_at)
                     VALUES ($1, 'referral_signup', $2, NOW())`,
                    [referralOwnerId, "Someone joined Bloop using your referral link — you're now connected as friends."]
                ).catch(() => {});
            }

            const commitResult = await client.query('COMMIT');
            if (commitResult.command === 'ROLLBACK') {
                throw new Error('Transaction was silently rolled back - a swallowed error aborted it');
            }
        } catch (txErr) {
            await client.query('ROLLBACK').catch(() => {});
            throw txErr;
        } finally {
            client.release();
        }
        // ── End of transaction ────────────────────────────────────────────────

        // Set Redis priority-match hint for earner/payer cross-referrals (7-day TTL).
        // Payer gets first shot at the referring earner; earner referrer gets first shot at new payer earner
        if (referralOwnerId && referralType === 'cross') {
            // 'cross' means the two roles differ, so the referrer is the opposite of the new user
            const referrerIsEarner = !newUserIsEarner;
            if (!newUserIsEarner && referrerIsEarner) {
                // New payer → priority match with the earner who referred them
                await redisClient.set(
                    `matchmaking:priority:${newUser.uuid}`,
                    String(referralOwnerId),
                    { EX: 604800 }
                ).catch(() => {});
            } else if (newUserIsEarner && !referrerIsEarner) {
                // New earner → payer referrer gets priority match with them
                await redisClient.set(
                    `matchmaking:priority:${referralOwnerId}`,
                    String(newUser.uuid),
                    { EX: 604800 }
                ).catch(() => {});
            }
        }

        // Parse interests for response
        try {
            newUser.interests = interests || [];
        } catch (e) {
            newUser.interests = [];
        }

        // Generate JWT token
        const token = jwt.sign(
            { id: newUser.uuid, email: newUser.email, account_type: 'user' },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        // Store session in Redis so /verify works immediately after register
        const loginTime = Date.now();
        await createSession(redisClient, token, { ...newUser, id: newUser.uuid, loginTime, account_type: 'user' }, 7 * 24 * 60 * 60);
        await revokeAllSessions(redisClient, newUser.uuid, { exceptToken: token, io });
        await linkPriorGuest(req, token);

        recordSiteVisit('user', newUser.uuid, token, req.ip);

        // Set httpOnly cookie
        res.cookie('authToken', token, cookieOptions(7 * 24 * 60 * 60 * 1000));

        // Send welcome email non-blocking - registration succeeds even if email fails
        const { sendWelcomeEmail } = require('../services/emailService');
        sendWelcomeEmail(newUser.email, newUser.name).catch(() => {});

        res.status(201).json({
            message: 'User registered successfully',
            user: newUser,
            loginTime,
            ...(referralOwnerId ? { referralApplied: true } : {}),
        });
    } catch (error) {
        if (error.code === '23505') return res.status(409).json({ error: 'User already exists' }); // lost a race on the unique email
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/login - User login
router.post('/login', verifyTurnstile, validate([
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('password').notEmpty().withMessage('Password required'),
]), async (req, res) => {
    const { email, password } = req.body;

    try {
        if (await redisClient.get(`login_lock:${email}`)) {
            return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in 15 minutes or reset your password.' });
        }

        // Find user
        const result = await pgPool.query(
            'SELECT id, uuid, email, name, age, gender, password_hash, account_type, gender_verified, premium_tier, country, location, language, avatar_key, profile_picture, phone_number, ' +
            'email_verified, phone_verified, onboarding_complete, account_status, banned_until FROM users WHERE email = $1',   // TODO: blurry/cut off in photo
            [email]
        );

        const user = result.rows[0];

        // One generic answer (and a dummy compare for unknown emails) so the response and its timing
        // don't reveal whether an address is registered. Google/phone-only accounts have no hash.
        const passwordMatch = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
        if (!user || !user.password_hash || !passwordMatch) {
            await recordLoginFailure(email);
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        redisClient.del(`login_fail:${email}`).catch(() => {});

        // Remove password hash before any further use
        delete user.password_hash;

        const blocked = await loginBlockedReason(user);
        if (blocked) return res.status(403).json({ error: blocked });

        // --- OTP step ---
        // Sent via email (if a provider is configured) and/or the verified phone (WhatsApp -> SMS fallback).
        // Delivery is awaited: a code that never left the building must not look like success.
        const hasEmailOtp = emailService.isConfigured();
        const hasPhoneOtp = user.phone_verified === true && !!user.phone_number && phoneVerify.configuredChannels().length > 0;
        if (hasEmailOtp || hasPhoneOtp) {
            const otpCode = String(crypto.randomInt(100000, 1000000));
            const otpKey = `otp:login:${user.email}`;
            await Promise.all([
                redisClient.setEx(otpKey, 600, JSON.stringify({ h: hashOtp(otpCode), userId: user.uuid, attempts: 0 })),
                redisClient.del(`otp:login_attempts:${user.email}`),
            ]);
            const { delivered } = await sendLoginOtp(user, otpCode);
            if (!delivered) {
                await redisClient.del(otpKey).catch(err => console.error('[login] could not clear undelivered OTP:', err.message));
                return res.status(502).json(OTP_DELIVERY_FAILED);
            }

            const maskedEmail = user.email.replace(/(.{2}).+(@.+)/, '$1***$2');
            const maskedPhone = user.phone_number
                ? user.phone_number.replace(/(\+\d{2})\d+(\d{4})/, '$1****$2')
                : null;
            return res.status(200).json({ otpRequired: true, maskedEmail, maskedPhone });
        }

        // Nothing can carry a code. Outside production that's the dev/local fallback below; in production it is a
        // misconfiguration and must not silently drop the second factor.
        if (isProduction && process.env.ALLOW_LOGIN_WITHOUT_OTP !== 'true') {
            console.error('[login] refused: no OTP channel is configured (set RESEND_API_KEY / BREVO_API_KEY, or ALLOW_LOGIN_WITHOUT_OTP=true to accept password-only sign-in)');
            return res.status(503).json({ error: 'Sign-in is temporarily unavailable. Please try again later.', code: 'LOGIN_UNAVAILABLE' });
        }

        // No OTP channel configured - issue the session directly (dev/local fallback)
        await pgPool.query('UPDATE users SET last_login = NOW() WHERE uuid = $1', [user.uuid]);
        const loginTime = Date.now();
        const token = jwt.sign(
            { id: user.uuid, email: user.email, account_type: user.account_type },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );
        await Promise.all([
            createSession(redisClient, token, { ...user, id: user.uuid, loginTime }, 86400),
            redisClient.set(`user_status:${user.uuid}:login_time`, loginTime.toString(), { EX: STATUS_KEY_TTL_S }),
            linkPriorGuest(req, token),
        ]);
        await revokeAllSessions(redisClient, user.uuid, { exceptToken: token, io });

        recordSiteVisit('user', user.uuid, token, req.ip);

        pgPool.query(`UPDATE users SET last_active_at = NOW() WHERE uuid = $1`, [user.uuid]).catch(() => {});
        res.cookie('authToken', token, cookieOptions(24 * 60 * 60 * 1000));
        res.status(200).json({ message: 'Login successful', user });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/login/resend-otp { email } - reissue the sign-in code for a login that already passed
// the password step (the pending otp:login key proves that). Unknown/expired -> same generic 400.
router.post('/login/resend-otp', validate([
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
]), async (req, res) => {
    const { email } = req.body;
    const otpKey = `otp:login:${email}`;
    try {
        const raw = await redisClient.get(otpKey);
        if (!raw) return res.status(400).json({ error: 'Code expired. Please sign in again.' });
        const cooldownKey = `otp:login_resend:${email}`;
        if (!(await redisClient.set(cooldownKey, '1', { NX: true, EX: 30 }))) {
            const wait = Math.max(1, await redisClient.ttl(cooldownKey));
            return res.status(429).json({ error: `Please wait ${wait}s before resending`, retryAfter: wait });
        }

        const { userId } = JSON.parse(raw);
        const { rows } = await pgPool.query('SELECT email, name, phone_number, phone_verified FROM users WHERE uuid = $1', [userId]);
        const user = rows[0];
        if (!user) return res.status(400).json({ error: 'Code expired. Please sign in again.' });

        const otpCode = String(crypto.randomInt(100000, 1000000));
        await redisClient.setEx(otpKey, 600, JSON.stringify({ h: hashOtp(otpCode), userId, attempts: 0 }));
        // The wrong-guess counter is deliberately NOT reset here: one sign-in challenge gets one budget, however often it is resent.
        const { delivered } = await sendLoginOtp(user, otpCode);
        if (!delivered) {
            await redisClient.del(cooldownKey).catch(err => console.error('[login/resend-otp] could not clear cooldown:', err.message));
            return res.status(502).json(OTP_DELIVERY_FAILED);
        }

        res.json({ success: true });
    } catch (err) {
        console.error('[login/resend-otp]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/login/verify-otp - verify email OTP and issue JWT
// normalizeEmail matches /login, which keys the pending code by the normalized address
router.post('/login/verify-otp', validate([
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
]), async (req, res) => {
    const { email, otp } = req.body;

    if (!email || !otp || !/^\d{6}$/.test(String(otp))) {
        return res.status(400).json({ error: 'Email and 6-digit OTP are required' });
    }

    try {
        const otpKey = `otp:login:${email}`;
        const stored = await redisClient.get(otpKey);
        if (!stored) {
            return res.status(400).json({ error: 'Code expired or not found. Please sign in again.' });
        }

        const storedOtp = JSON.parse(stored);
        const { userId } = storedOtp;

        const attemptsKey = `otp:login_attempts:${email}`;
        if (await nextOtpAttempt(attemptsKey, 600) > 5) {
            await redisClient.del([otpKey, attemptsKey]);
            return res.status(429).json({ error: 'Too many failed attempts. Please sign in again.' });
        }

        if (!otpMatches(otp, storedOtp)) {
            return res.status(401).json({ error: 'Incorrect code. Please try again.' });
        }

        // Single use: only the request whose DEL actually removed the code may sign in
        if ((await redisClient.del(otpKey)) !== 1) {
            return res.status(400).json({ error: 'Code expired or not found. Please sign in again.' });
        }
        await redisClient.del(attemptsKey);

        const result = await pgPool.query(
            'SELECT id, uuid, email, name, age, gender, account_type, gender_verified, premium_tier, country, location, language, avatar_key, profile_picture, onboarding_complete, ' +
            'email_verified, phone_verified, account_status, banned_until FROM users WHERE uuid = $1',   // TODO: partly cut off in photo
            [userId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }
        const user = result.rows[0];
        const blocked = await loginBlockedReason(user);
        if (blocked) return res.status(403).json({ error: blocked });

        await pgPool.query('UPDATE users SET last_login = NOW() WHERE uuid = $1', [user.uuid]);

        const loginTime = Date.now();
        const token = jwt.sign(
            { id: user.uuid, email: user.email, account_type: user.account_type },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        await Promise.all([
            createSession(redisClient, token, { ...user, id: user.uuid, loginTime }, 86400),
            redisClient.set(`user_status:${user.uuid}:login_time`, loginTime.toString(), { EX: STATUS_KEY_TTL_S }),
            linkPriorGuest(req, token),
        ]);
        await revokeAllSessions(redisClient, user.uuid, { exceptToken: token, io });

        recordSiteVisit('user', user.uuid, token, req.ip);

        pgPool.query(`UPDATE users SET last_active_at = NOW() WHERE uuid = $1`, [user.uuid]).catch(() => {});
        res.cookie('authToken', token, cookieOptions(24 * 60 * 60 * 1000));
        res.status(200).json({ message: 'Login successful', user });

    } catch (error) {
        console.error('Login OTP verify error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/guest - Guest login (limited access)
router.post('/guest', verifyTurnstile, async (req, res) => {
    try {
        const { name, age, gender, country, city, language, avatar_key } = req.body;
        if (name != null && (typeof name !== 'string' || name.trim().length > 100)) {
            return res.status(400).json({ error: 'Invalid name' });
        }
        if (age != null && age !== '' && !Number.isInteger(Number(age))) {
            return res.status(400).json({ error: 'Invalid age' });
        }

        // COPPA / legal age enforcement — hard block
        if (age && parseInt(age) < 18) {
            return res.status(403).json({ error: 'You must be 18 or older to use Bloop.' });
        }

        // Use provided name verbatim; otherwise auto-generate Guest_<7-char-nanoid>
        const randomId = nanoid(7);
        const guestName = (name && name.trim())
            ? name.trim()
            : `Guest_${randomId}`;

        // Unique email for guest (schema-required; not user-facing)
        const guestEmail = `guest_${randomId}_${Date.now()}@temp.guest`;

        // Insert guest user into database for messaging support
        const guestAge = age || 25;
        const guestGender = gender || 'male';
        const guestCountry = country || 'Unknown';
        const guestLocation = city ? `${city}, ${guestCountry}` : null;

        const result = await pgPool.query(
            `INSERT INTO users (email, password_hash, name, age, gender, country, location, is_guest, account_type, gender_verified, language, avatar_key, created_at, last_login, uuid)
             VALUES ($1, NULL, $2, $3, $4, $5, $6, TRUE, 'guest', FALSE, $7, $8, NOW(), NOW(), gen_random_uuid())
             RETURNING id, uuid, email, name, age, gender, country, location, gender_verified, language, avatar_key`,
            [guestEmail, guestName, guestAge, guestGender, guestCountry, guestLocation, language || 'English', avatar_key || null]
        );

        const guestUser = result.rows[0];
        const loginTime = Date.now();

        // Add additional guest properties
        guestUser.email = null;
        guestUser.account_type = 'guest';
        guestUser.loginTime = loginTime;
        guestUser.is_guest = true;
        if (city) guestUser.city = city;

        // Generate JWT token for guest
        const token = jwt.sign(
            { id: guestUser.uuid, account_type: 'guest' },
            process.env.JWT_SECRET,
            { expiresIn: '1h' }
        );

        // Store session in Redis for logout/heartbeat/verify
        await createSession(redisClient, token, { ...guestUser, id: guestUser.uuid, loginTime }, 3600);

        recordSiteVisit('guest', guestUser.uuid, token, req.ip);

        // Set httpOnly cookie
        res.cookie('authToken', token, cookieOptions(60 * 60 * 1000));

        res.status(200).json({
            message: 'Guest session created',
            user: guestUser,
            loginTime,
            limitations: 'Guest account. Register for permanent access and more features.'
        });

    } catch (error) {
        console.error('Guest login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/convert-guest
// Called right after a guest signs up or logs in. Re-assigns all their
// conversations and messages to the new real user ID, then removes the guest row.
// Body: { guestId }   (sent by the frontend before clearing guest session)
router.post('/convert-guest', async (req, res) => {
    const { guestId } = req.body;
    const token = req.cookies.authToken;

    if (!guestId || !token) {
        return res.status(400).json({ error: 'guestId and auth token required' });
    }

    let newUserId;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        newUserId = decoded.id;
    } catch {
        return res.status(401).json({ error: 'Invalid session' });
    }

    if (newUserId === guestId) {
        return res.status(400).json({ error: 'Cannot convert to same user' });
    }

    // Ownership: only the guest this browser was signed in as when it logged in/registered
    // (recorded by linkPriorGuest against this token) may be merged. GETDEL = single use.
    const linkKey = `guest_link:${token}`;
    const linkedGuestId = await redisClient.getDel(linkKey).catch(() => null);
    if (!linkedGuestId || linkedGuestId !== String(guestId)) {
        return res.status(403).json({ error: 'This guest session does not belong to you' });
    }

    const convClient = await pgPool.connect();
    try {
        // Verify the guest exists
        const guestCheck = await convClient.query(
            "SELECT uuid FROM users WHERE uuid = $1 AND account_type = 'guest'",
            [guestId]
        );
        if (guestCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Guest session not found' });
        }

        await convClient.query('BEGIN');

        // Find guest conversations whose other participant already has a real conversation
        // with the target user — these are duplicates; merge messages into the real one then drop.
        const guestConvs = await convClient.query(
            `SELECT id, user1_uuid, user2_uuid FROM conversations
             WHERE user1_uuid = $1 OR user2_uuid = $1`,
            [guestId]
        );

        for (const conv of guestConvs.rows) {
            const otherId = conv.user1_uuid === guestId ? conv.user2_uuid : conv.user1_uuid;
            // Look for an existing real conversation between newUser and this other participant
            const existing = await convClient.query(
                `SELECT id FROM conversations
                 WHERE (user1_uuid = $1 AND user2_uuid = $2)
                    OR (user1_uuid = $2 AND user2_uuid = $1)`,
                [newUserId, otherId]
            );
            if (existing.rows.length > 0) {
                // Merge messages into the existing conversation, then delete the guest one
                await convClient.query(
                    'UPDATE messages SET conversation_id = $1 WHERE conversation_id = $2',
                    [existing.rows[0].id, conv.id]
                );
                await convClient.query('DELETE FROM conversations WHERE id = $1', [conv.id]);
            }
        }

        // Re-assign remaining guest conversations to the real user
        await convClient.query(
            'UPDATE conversations SET user1_uuid = $1 WHERE user1_uuid = $2',
            [newUserId, guestId]
        );
        await convClient.query(
            'UPDATE conversations SET user2_uuid = $1 WHERE user2_uuid = $2',
            [newUserId, guestId]
        );

        // Re-assign messages
        await convClient.query(
            'UPDATE messages SET sender_uuid = $1 WHERE sender_uuid = $2',
            [newUserId, guestId]
        );
        await convClient.query(
            'UPDATE messages SET receiver_uuid = $1 WHERE receiver_uuid = $2',
            [newUserId, guestId]
        );

        // Safety: remove any self-conversations that slipped through
        await convClient.query(
            'DELETE FROM conversations WHERE user1_uuid = user2_uuid'
        );

        // Delete guest user row inside the transaction for atomicity
        await convClient.query('DELETE FROM users WHERE uuid = $1', [guestId]);

        await convClient.query('COMMIT');

        // Clean up Redis presence after commit
        await Promise.all([
            presence.forceOffline(redisClient, guestId),
            redisClient.hDel('presence:guests', String(guestId)),
            // Guest row is gone — drop its sessions. No io: don't emit auth:revoked into the
            // browser that is mid-transition to the new account.
            revokeAllSessions(redisClient, guestId),
        ].map(p => p.catch(() => {})));

        console.log(`✅ Guest ${guestId} converted → ${newUserId}`);
        res.status(200).json({ message: 'Guest session merged successfully' });

    } catch (error) {
        await convClient.query('ROLLBACK').catch(() => {});
        console.error('Guest conversion error:', error);
        res.status(500).json({ error: 'Conversion failed' });
    } finally {
        convClient.release();
    }
});

// POST /api/auth/logout - User logout
router.post('/logout', async (req, res) => {
    try {
        const token = req.cookies.authToken;

        if (!token) {
            // Clear cookie anyway
            res.clearCookie('authToken', cookieOptions(0));
            return res.status(200).json({ message: 'Logged out successfully' });
        }

        // Get session data to calculate session time
        const sessionData = await redisClient.get(`session:${token}`);

        if (sessionData) {
            const session = JSON.parse(sessionData);
            const userId = session.id;
            const loginTime = session.loginTime || Date.now();
            const sessionDuration = Math.floor((Date.now() - loginTime) / 1000); // in seconds

            // Handle guest users - immediate cleanup (skip if already converted via /convert-guest)
            if (session.account_type === 'guest' || session.is_guest) {
                const alreadyConverted = await pgPool.query(
                    "SELECT 1 FROM users WHERE uuid = $1 AND account_type = 'guest'",
                    [userId]
                );

                if (alreadyConverted.rows.length === 0) {
                    // Guest row already removed by /convert-guest - nothing to clean up
                    console.log(`ℹ️ Guest ${userId} already converted, skipping data cleanup`);
                } else {
                    console.log(`🗑️ Guest user ${userId} logging out - deleting all messages immediately`);

                    // Delete all messages sent or received by this guest user
                    const deletedMessages = await pgPool.query(
                        'DELETE FROM messages WHERE sender_uuid = $1 OR receiver_uuid = $1',
                        [userId]
                    );

                    // Delete all conversations involving this guest user
                    const deletedConversations = await pgPool.query(
                        'DELETE FROM conversations WHERE user1_uuid = $1 OR user2_uuid = $1',
                        [userId]
                    );

                    // Delete all friend requests involving this guest user
                    await pgPool.query(
                        'DELETE FROM friend_requests WHERE sender_uuid = $1 OR receiver_uuid = $1',
                        [userId]
                    );

                    // Set last_login to NULL to mark as offline
                    await pgPool.query(
                        'UPDATE users SET last_login = NULL WHERE uuid = $1',
                        [userId]
                    );

                    console.log(`✅ Deleted ${deletedMessages.rowCount} messages and ${deletedConversations.rowCount} conversations for guest user ${userId}`);
                }
            } else {
                // For regular users, update total session time and clear last_login to mark as offline
                await pgPool.query(
                    'UPDATE users SET total_session_time = total_session_time + $1, last_login = NULL WHERE uuid = $2',
                    [sessionDuration, userId]
                );
            }

            // Clear DB last_active_at so DB-based online queries immediately show offline.
            // Also turn off earner availability so they don't auto-appear live on next login.
            await pgPool.query(
                `UPDATE users
                 SET last_active_at = NOW() - INTERVAL '10 minutes',
                     audio_available = false,
                     video_available = false,
                     chat_available  = false
                 WHERE uuid = $1`,
                [userId]
            ).catch(() => {});

            // Clean up Redis — independent commands, sent as one pipelined batch
            const [, , , , showOnlineRaw] = await Promise.all([
                redisClient.del(`user_status:${userId}:login_time`),
                // Force offline on logout — removes from global:online regardless of open socket count.
                // The socket will also fire disconnect shortly after, which is a no-op for an already
                // offline user (markSocketGone returns isOffline=true but finds nothing to remove).
                presence.forceOffline(redisClient, userId),
                redisClient.hDel('presence:guests', String(userId)),
                // Remove from stranger/earner matchmaking pools
                redisClient.sRem('strangers:available', String(userId)).catch(() => {}),
                io ? redisClient.get(`user_status:${userId}:show_online`).catch(() => null) : null,
                redisClient.del([`stranger:session:${userId}`, `matchmaking:earner:active:${userId}`]).catch(() => {}),
            ]);

            // Immediately broadcast offline to all status-watchers so other clients don't
            // have to wait for the socket disconnect event (which fires asynchronously).
            if (io) {
                if (showOnlineRaw !== 'false') {
                    io.to(`status-watchers:${userId}`).emit('user_status_change', { userId, status: 'offline' });
                }
            }
        }

        // Delete session from Redis (and from the user's session index)
        const sessUserId = sessionData ? JSON.parse(sessionData).id : null;
        await destroySession(redisClient, token, sessUserId);

        // Clear httpOnly cookie
        res.clearCookie('authToken', cookieOptions(0));

        res.status(200).json({ message: 'Logged out successfully' });

    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/auth/verify - Verify session token
router.get('/verify', async (req, res) => {
    try {
        const token = req.cookies?.authToken;

        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        // Check session in Redis
        const session = await redisClient.get(`session:${token}`);

        if (!session) {
            return res.status(401).json({ error: 'Invalid or expired session' });
        }

        const user = JSON.parse(session);
        if (user.account_status === 'banned' || user.account_status === 'deleted') {
            return res.status(401).json({ error: 'Invalid or expired session' });
        }
        // Older guest sessions may lack account_type — guests never touch the DB here
        const isGuest = user.account_type === 'guest' || user.is_guest === true;

        // Re-read onboarding_complete from the DB when:
        //   - the cached session pre-dates the column (undefined), or
        //   - the cached value is false — catches the case where the user finished
        //     onboarding on another device and this device still has the old cached value.
        // Only registered (non-guest) users go through onboarding.
        if (user.onboarding_complete !== true && user.id && !isGuest) {
            try {
                const row = await pgPool.query(
                    'SELECT onboarding_complete FROM users WHERE uuid = $1',
                    [user.id]
                );
                if (row.rows.length > 0) {
                    // Coerce 0/1 (MySQL TINYINT) to real booleans; leave null/undefined as-is
                    // so a missing value doesn't accidentally look like false to the guard.
                    const dbVal = row.rows[0].onboarding_complete;
                    if (dbVal === true || dbVal === 1) user.onboarding_complete = true;
                    else if (dbVal === false || dbVal === 0) user.onboarding_complete = false;
                    // else: leave undefined — the helper's === false check won't trigger

                    // Only patch the cache when we got a definitive true; don't cache
                    // null/undefined back or we'd suppress future DB reads that would correct it.
                    if (user.onboarding_complete === true) {
                        await patchSession(redisClient, token, user);
                    }
                }
            } catch (dbErr) {
                // DB read failed — return the cached session as-is without patching
                console.error('[verify] onboarding_complete lookup failed:', dbErr.message);
            }
        }

        // Always read verification flags and the profile photo from the DB — they can change from
        // another device (email link, photo upload) or a call ending, and the cached session would be stale.
        if (user.id && !isGuest) {
            try {
                const vRow = await pgPool.query(
                    'SELECT email_verified, phone_verified, phone_number, verification_status, profile_picture FROM users WHERE uuid = $1',
                    [user.id]
                );
                const v = vRow.rows[0];
                if (v && (v.email_verified !== user.email_verified || v.phone_verified !== user.phone_verified
                    || v.phone_number !== user.phone_number || v.verification_status !== user.verification_status
                    || v.profile_picture !== user.profile_picture)) {
                    Object.assign(user, v);
                    await patchSession(redisClient, token, user);
                }
            } catch { /* non-fatal */ }
        }

        res.status(200).json({
            valid: true,
            user
        });

    } catch (error) {
        const isRedisError = error?.message?.includes('closed') || error?.message?.includes('ECONNREFUSED');
        console.error('Verify error:', error);
        res.status(isRedisError ? 503 : 500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/heartbeat - Update user activity
router.post('/heartbeat', async (req, res) => {
    try {
        const token = req.cookies?.authToken;

        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const session = await redisClient.get(`session:${token}`);
        if (!session) {
            return res.status(401).json({ error: 'Invalid session' });
        }

        const user = JSON.parse(session);

        // Update last_active — online presence (global:online) is managed by socket events only
        const writes = [];
        if (user.id) {
            writes.push(
                redisClient.set(`user_status:${user.id}:last_active`, Date.now().toString(), { EX: STATUS_KEY_TTL_S }),
                redisClient.zAdd('presence:last_active', { score: Date.now(), value: String(user.id) }),
            );
        }

        // Heartbeat updates Redis only — no DB write, and no payload rewrite: loginTime stays the
        // real login time so logout's total_session_time is correct. Sliding expiry back to the
        // session's original length (never shortens a 7/30-day session).
        if (user.id) {
            writes.push(touchSession(redisClient, token, user));
        }
        // Independent writes — one pipelined round trip
        await Promise.all(writes);

        res.status(200).json({ success: true });
    } catch (error) {
        console.error('Heartbeat error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/gender-verify/send-otp - send a 6-digit OTP to the signed-in user's email
router.post('/gender-verify/send-otp', async (req, res) => {
    const token = req.cookies.authToken;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });

    try {
        const session = await redisClient.get(`session:${token}`);
        if (!session) return res.status(401).json({ error: 'Session expired' });

        const user = JSON.parse(session);

        if (user.is_guest || user.account_type === 'guest') {
            return res.status(403).json({ error: 'Guest accounts cannot verify gender' });
        }
        // The session copy of the email can be stale after an email change — send to (and later
        // verify) the address that is on the account right now
        const fresh = (await pgPool.query('SELECT email, name FROM users WHERE uuid = $1', [user.id])).rows[0];
        user.email = fresh?.email || null;
        if (!user.email) {
            return res.status(400).json({ error: 'No email address on this account' });
        }
        if (user.gender_verified) {
            return res.status(400).json({ error: 'Gender already verified' });
        }
        if (!emailService.isConfigured() && isProd()) {
            return res.status(503).json({ error: 'Email verification is not available right now.' });
        }

        // Rate limit: max 3 OTP sends per 10 minutes per user
        const rlKey = `otp:gender_rl:${user.id}`;
        const rlCount = await redisClient.get(rlKey);
        if (rlCount && parseInt(rlCount) >= 3) {
            return res.status(429).json({ error: 'Too many requests. Please wait 10 minutes.' });
        }

        // Generate and store OTP
        const code = String(crypto.randomInt(100000, 1000000));
        // Increment rate-limit counter (TTL 10 minutes) — INCR+EXPIRE in one MULTI so the
        // counter can never be left without a TTL
        await Promise.all([
            redisClient.setEx(`otp:gender:${user.id}`, 600, JSON.stringify({ h: hashOtp(code), attempts: 0, email: user.email })),
            redisClient.del(`otp:gender_attempts:${user.id}`),
            redisClient.multi().incr(rlKey).expire(rlKey, 600).exec(),
        ]);

        if (!emailService.isConfigured()) {
            // Dev only (prod returned 503 above): no provider, so surface the code to exercise the flow
            console.warn(`[gender-verify/send-otp] DEV OTP for ${user.email}: ${code}`);
            return res.status(200).json({ message: 'Verification code sent', emailDelivered: false, devOtp: code });
        }
        try {
            await emailService.sendGenderOtpEmail(user.email, user.name || fresh.name || 'there', code);
        } catch (sendErr) {
            console.error('[gender-verify/send-otp] email delivery failed:', sendErr.code || '', sendErr.message);
            // Don't leave a dead code behind or burn the user's send quota for an email we never sent
            await Promise.all([redisClient.del(`otp:gender:${user.id}`)
                .catch(err => console.error('[gender-verify/send-otp] cleanup after failed send:', err.message)), redisClient.decr(rlKey)]);
            return res.status(sendErr.code === 'EMAIL_NOT_CONFIGURED' ? 503 : 502).json({
                error: "We couldn't send the verification email right now. Please try again in a few minutes.",
                code: 'EMAIL_SEND_FAILED',
            });
        }

        res.status(200).json({ message: 'Verification code sent' });
    } catch (error) {
        console.error('Gender OTP send error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/gender-verify/verify-otp - validate the emailed OTP. It proves email ownership only, so it
// sets email_verified; gender_verified comes from earner call history (verificationService), never from this.
router.post('/gender-verify/verify-otp', async (req, res) => {
    const token = req.cookies.authToken;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });

    const { code } = req.body;
    if (!code || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: 'Invalid code format' });
    }

    try {
        const session = await redisClient.get(`session:${token}`);
        if (!session) return res.status(401).json({ error: 'Session expired' });

        const user = JSON.parse(session);
        const otpKey = `otp:gender:${user.id}`;
        const stored = await redisClient.get(otpKey);

        if (!stored) {
            return res.status(400).json({ error: 'No verification code found. Please request a new one.' });
        }

        const storedOtp = JSON.parse(stored);

        const attemptsKey = `otp:gender_attempts:${user.id}`;
        const attempt = await nextOtpAttempt(attemptsKey, 600);
        if (attempt > 5) {
            await redisClient.del([otpKey, attemptsKey]);
            return res.status(400).json({ error: 'Too many incorrect attempts. Request a new code.' });
        }

        if (!otpMatches(code, storedOtp)) {
            const remaining = 5 - attempt;
            return res.status(400).json({ error: `Incorrect code. ${remaining} attempt${remaining !== 1 ? 's' : ''} remaining.` });
        }

        // Single use: only the request whose DEL actually removed the code may proceed
        if ((await redisClient.del(otpKey)) !== 1) {
            return res.status(400).json({ error: 'No verification code found. Please request a new one.' });
        }
        await redisClient.del(attemptsKey);

        // Code matches — verify only the address the code was sent to (an email change since then voids it)
        const upd = storedOtp.email
            ? await pgPool.query('UPDATE users SET email_verified = TRUE WHERE uuid = $1 AND email = $2', [user.id, storedOtp.email])
            : await pgPool.query('UPDATE users SET email_verified = TRUE WHERE uuid = $1', [user.id]);
        if (upd.rowCount === 0) {
            await redisClient.del(otpKey);
            return res.status(400).json({ error: 'Your email changed since this code was sent. Request a new code.' });
        }
        await recomputeVerification(pgPool, user.id);

        // Keep the session's remaining TTL (don't cut a 7/30-day session to 1 day)
        const updatedUser = { ...user, email_verified: true };
        await Promise.all([
            redisClient.del(otpKey),
            patchSession(redisClient, token, updatedUser),
        ]);

        res.status(200).json({ user: updatedUser });
    } catch (error) {
        console.error('Gender OTP verify error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/cleanup - Manually trigger cleanup job
router.post('/cleanup', requireAdmin, async (req, res) => {
    // Runs the destructive daily job (guest/notification/expiry deletes) on demand: super-admin only, and audited.
    if (req.admin?.role && req.admin.role !== 'super') {
        return res.status(403).json({ error: `The '${req.admin.role}' admin role cannot do this` });
    }
    try {
        const result = await triggerManualCleanup();
        await require('./adminRoutes').recordAdminAction(pgPool, req, { action: 'manual_cleanup', targetType: 'job', targetId: 'cleanup' })
            .catch(err => console.error('[audit] manual cleanup NOT recorded:', err.message));
        res.status(200).json(result);
    } catch (error) {
        console.error('Manual cleanup error:', error);
        res.status(500).json({ error: 'Cleanup failed' });
    }
});

// ── Google OAuth ─────────────────────────────────────────────────────────────
// GET /api/auth/google  →  redirect user to Google consent screen
// OAuth 'state': one-time Redis record (CSRF protection) that also carries the current
// guest uuid — the SameSite=strict cookie isn't sent on Google's cross-site redirect back,
// so linkPriorGuest alone can't see the guest session in the callback.
const OAUTH_STATE_TTL_S = 600;
router.get('/google', async (req, res) => {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) {
        console.error('[google-oauth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI are not all set');
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/auth?error=google_unavailable`);
    }
    const state = crypto.randomBytes(24).toString('hex');
    let guestId = null;
    try {
        const prevToken = req.cookies?.authToken;
        const raw = prevToken ? await redisClient.get(`session:${prevToken}`) : null;
        const prev = raw ? JSON.parse(raw) : null;
        if (prev && (prev.account_type === 'guest' || prev.is_guest)) guestId = String(prev.id || prev.uuid);
        await redisClient.set(`oauth_state:${state}`, JSON.stringify({ guestId }), { EX: OAUTH_STATE_TTL_S });
    } catch (err) {
        console.error('[google-oauth] state store failed:', err.message);
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
        return res.redirect(`${frontendUrl}/auth?error=google_failed`);
    }
    const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI,
        response_type: 'code',
        scope: 'openid email profile',
        access_type: 'offline',
        prompt: 'select_account',
        state,
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

// GET /api/auth/google/callback  →  exchange code for user, issue JWT
router.get('/google/callback', async (req, res) => {
    const { code, state } = req.query;
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (!code) return res.redirect(`${frontendUrl}/auth?error=google_no_code`);

    try {
        // One-time state check — rejects forged/replayed callbacks.
        const stateRaw = typeof state === 'string' ? await redisClient.getDel(`oauth_state:${state}`) : null;
        if (!stateRaw) return res.redirect(`${frontendUrl}/auth?error=google_failed`);
        const { guestId: stateGuestId } = JSON.parse(stateRaw);

        // Exchange code for tokens
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code,
                client_id: process.env.GOOGLE_CLIENT_ID,
                client_secret: process.env.GOOGLE_CLIENT_SECRET,
                redirect_uri: process.env.GOOGLE_REDIRECT_URI,
                grant_type: 'authorization_code',
            }),
            signal: AbortSignal.timeout(8000),
        });
        const tokens = await tokenRes.json();
        if (!tokens.access_token) throw new Error('No access token');

        // Fetch Google user info
        const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${tokens.access_token}` },
            signal: AbortSignal.timeout(8000),
        });
        const googleUser = await userInfoRes.json();
        const { email, name, picture, id: googleId } = googleUser;

        // Only a Google-verified address proves ownership; without it we must not link to or create an account.
        const googleVerifiedEmail = googleUser.verified_email === true || googleUser.email_verified === true;
        if (!email || !googleId || !googleVerifiedEmail) return res.redirect(`${frontendUrl}/auth?error=google_email_unverified`);

        // Find existing user or create new (an existing google_id match wins over an email match)
        let user = null;
        const existing = await pgPool.query(
            'SELECT id, uuid, email, name, age, gender, account_type, gender_verified, premium_tier, country, location, language, avatar_key, profile_picture, onboarding_complete, email_verified, phone_verified, account_status, banned_until, google_id, password_hash FROM users WHERE email = $1 OR google_id = $2 ORDER BY (google_id = $2) DESC NULLS LAST LIMIT 1',
            [email, googleId]
        );

        if (existing.rows.length > 0) {
            user = existing.rows[0];
            if (!user.google_id) {
                // Linking by email: if that address was never verified, whoever registered it with a password
                // may not be its owner, so drop the password and let Google be the only way in.
                const takeover = user.email_verified !== true && !!user.password_hash;
                await pgPool.query(
                    `UPDATE users SET google_id = $1${takeover ? ', password_hash = NULL' : ''} WHERE uuid = $2`,
                    [googleId, user.uuid]
                );
                if (takeover) user.password_hash = null;
            }
        } else {
            // Create new user — onboarding wizard will fill in gender/age/location.
            // users.id is SERIAL — let Postgres assign it (a nanoid here failed every new Google sign-up).
            const inserted = await pgPool.query(
                `INSERT INTO users (email, name, profile_picture, google_id, account_type, onboarding_complete, uuid)
                 VALUES ($1, $2, $3, $4, 'registered', false, gen_random_uuid()) RETURNING *`,
                [email, name, picture || null, googleId]
            );
            user = inserted.rows[0];
        }
        // SELECT * — never let the hash into the session payload
        delete user.password_hash;

        const blocked = await loginBlockedReason(user);
        if (blocked) return res.redirect(`${frontendUrl}/auth?error=account_blocked`);

        if (!user.email_verified && user.email === email) {   // TODO: '!' not clearly visible in photo
            await pgPool.query('UPDATE users SET email_verified = TRUE WHERE uuid = $1', [user.uuid]);
            user.email_verified = true;
            await recomputeVerification(pgPool, user.uuid);
        }

        const token = jwt.sign(
            { id: user.uuid, email: user.email, account_type: user.account_type || 'registered' },
            process.env.JWT_SECRET,
            { expiresIn: '30d' }
        );

        const loginTime = Date.now();
        await createSession(redisClient, token, { ...user, id: user.uuid, loginTime }, 30 * 24 * 60 * 60);
        await revokeAllSessions(redisClient, user.uuid, { exceptToken: token, io });
        if (stateGuestId) {
            await redisClient.set(`guest_link:${token}`, stateGuestId, { EX: GUEST_LINK_TTL_S }).catch(() => {});
        } else {
            await linkPriorGuest(req, token);
        }

        res.cookie('authToken', token, cookieOptions(30 * 24 * 60 * 60 * 1000));

        // Redirect to frontend — session cookie is set so /verify works immediately
        res.redirect(`${frontendUrl}/home`);
    } catch (err) {
        console.error('[google-oauth]', err.message);
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
        res.redirect(`${frontendUrl}/auth?error=google_failed`);
    }
});

// ── Email verification (magic link) ──────────────────────────────────────────
// POST /api/auth/verify-email/send
// Sends a magic-link email to the authenticated user's address.
// Rate-limited: one send per 60 s per user.
const isProd = () => process.env.NODE_ENV === 'production';
router.post('/verify-email/send', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Create an account to verify your email' });
    const userId = req.user.id;
    const cooldownKey = `email_verify_cooldown:${userId}`;
    let token = null;
    try {
        // Read from the DB, not the session — the session copy can be stale
        const row = await pgPool.query('SELECT email, name, email_verified FROM users WHERE uuid = $1', [userId]);
        const user = row.rows[0];
        if (!user) return res.status(404).json({ error: 'User not found' });
        if (!user.email) return res.status(400).json({ error: 'Add an email address to your account first' });
        if (user.email_verified) return res.json({ alreadyVerified: true });

        // Atomic cooldown claim (SET NX EX) — concurrent requests can't both pass an EXISTS check
        if (!(await redisClient.set(cooldownKey, '1', { NX: true, EX: 60 }))) {
            const wait = Math.max(1, await redisClient.ttl(cooldownKey));
            return res.status(429).json({ error: `Please wait ${wait}s before resending`, retryAfter: wait });
        }

        const dailyKey = `email_verify_daily:${userId}`;
        const [, sendsToday] = await redisClient.multi().set(dailyKey, '0', { NX: true, EX: 86400 }).incr(dailyKey).exec();
        if (sendsToday > 10) {
            await redisClient.del(cooldownKey);
            return res.status(429).json({ error: 'Too many verification emails today. Try again tomorrow.' });
        }

        // Token is bound to the address it was sent to, so a later email change invalidates it
        token = nanoid(48);
        await redisClient.setEx(`email_verify_token:${token}`, 86400, JSON.stringify({ userId, email: user.email }));

        await emailService.sendEmailVerificationEmail(user.email, user.name || 'there', token);
        res.json({ success: true, maskedEmail: user.email.replace(/^(.{2}).*(@.*)$/, '$1***$2') });
    } catch (err) {
        console.error('[verify-email/send] delivery failed:', err.message);
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        if (isProd() && token) {
            // Local/dev: email provider not usable — hand the link back so the flow can still be exercised
        }
        if (!isProd() && token) {
            const devLink = `${frontendUrl}/verify-email?token=${encodeURIComponent(token)}`;
            console.warn('[verify-email/send] DEV link:', devLink);
            return res.json({ success: true, emailDelivered: false, devLink });
        }
        if (token) await redisClient.del(`email_verify_token:${token}`).catch(() => {});
        await redisClient.del(cooldownKey).catch(() => {});
        res.status(502).json({ error: "We couldn't send the email right now. Please try again in a few minutes." });
    }
});
// TODO: the 'catch' block of /verify-email/send is partly unreadable in the photos (rotated, small print);
// the dev-link / cleanup branches above are a best-effort reconstruction.

// Shared by the magic-link redirect and the JSON endpoint. Returns 'success' | 'expired' | 'invalid'.
async function confirmEmailToken(token) {
    if (typeof token !== 'string' || token.length > 128) return 'invalid';
    // GETDEL (Redis 6.2): read + consume in one atomic step so a link can't be redeemed twice
    const raw = await redisClient.getDel(`email_verify_token:${token}`);
    if (!raw) return 'expired';

    let userId, email;
    try { ({ userId, email } = JSON.parse(raw)); } catch { userId = raw; }

    const result = email
        ? await pgPool.query('UPDATE users SET email_verified = TRUE WHERE uuid = $1 AND email = $2', [userId, email])
        : await pgPool.query('UPDATE users SET email_verified = TRUE WHERE uuid = $1', [userId]);
    if (result.rowCount === 0) return 'invalid';

    await recomputeVerification(pgPool, userId);
    return 'success';
}

// POST /api/auth/verify-email/confirm { token } - used by the /verify-email page. The token IS the auth.
router.post('/verify-email/confirm', async (req, res) => {
    try {
        const status = await confirmEmailToken(req.body?.token);
        res.status(status === 'success' ? 200 : status === 'expired' ? 410 : 400).json({ status });
    } catch (err) {
        console.error('[verify-email/confirm POST]', err.message);
        res.status(500).json({ status: 'error' });
    }
});

// GET /api/auth/verify-email/confirm?token=... — kept for links already sent out.
router.get('/verify-email/confirm', async (req, res) => {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    try {
        const status = await confirmEmailToken(req.query.token);
        res.redirect(`${frontendUrl}/email_verified?status=${status}`);
    } catch (err) {
        console.error('[verify-email/confirm]', err.message);
        res.redirect(`${frontendUrl}/email_verified?status=error`);
    }
});

// ── Phone verification (SMS OTP) ─────────────────────────────────────────────
// POST /api/auth/verify-phone/send
// Sends a 6-digit OTP. The number is only saved to the account once the OTP is confirmed,
// so sending to a new number never un-verifies the current one.

// Accepts "9876543210", "+91 98765-43210", "098765 43210" ... -> "+919876543210", or null if not a real number.
const DEFAULT_PHONE_COUNTRY = (process.env.DEFAULT_PHONE_COUNTRY || 'IN').toUpperCase();
function normalizePhone(raw, country) {
    const region = /^[A-Za-z]{2}$/.test(country || '') ? country.toUpperCase() : DEFAULT_PHONE_COUNTRY;
    const { parsePhoneNumberFromString } = require('libphonenumber-js');
    const parsed = parsePhoneNumberFromString(String(raw ?? '').trim(), region);
    return parsed && parsed.isValid() ? parsed.number : null;
}

// SMS pumping guard: only these countries may receive OTPs (PHONE_ALLOWED_COUNTRIES=IN,US or *).
const PHONE_ALLOWED = (process.env.PHONE_ALLOWED_COUNTRIES || 'IN').split(',').map(c => c.trim().toUpperCase()).filter(Boolean);
function phoneCountryAllowed(e164) {
    if (PHONE_ALLOWED.includes('*')) return true;
    const { parsePhoneNumberFromString } = require('libphonenumber-js');
    const country = parsePhoneNumberFromString(e164)?.country;
    return !!country && PHONE_ALLOWED.includes(country);
}
const COUNTRY_NOT_SUPPORTED = { error: 'Phone numbers from this country are not supported yet.', code: 'COUNTRY_NOT_SUPPORTED' };

// FREE_TRIAL_COINS - amount granted to a payer on first phone verification.
const FREE_TRIAL_COINS = 100;

// Marks `phone` as verified on userId. If another account holds this verified number (the SIM changed hands),
// that account is anonymised IN THE SAME TRANSACTION: the number can never open two accounts, and the previous
// holder's personal data, media, matchmaking presence and every session are gone. Refused (409 PHONE_IN_USE)
// when that account still has a payout, live call or paid subscription in flight. Financial rows stay for audit.
async function applyVerifiedPhone(userId, phone) {
    const profile = require('./profileRoutes');
    const result = await withTransaction(pgPool, async (client) => {
        const removed = [];
        const { rows: holders } = await client.query(
            'SELECT uuid FROM users WHERE phone_number = $1 AND phone_verified = TRUE AND uuid <> $2 ORDER BY uuid FOR UPDATE',
            [phone, userId]
        );
        for (const { uuid: oldUuid } of holders) {
            const blocker = await profile.accountRemovalBlocker(client, oldUuid);
            if (blocker && blocker.status !== 404) {
                throw Object.assign(new Error('This number is linked to another account that cannot be closed right now. Please contact support.'),
                    { clientStatus: 409, clientCode: 'PHONE_IN_USE' });
            }
            removed.push({ uuid: oldUuid, ...(await profile.anonymiseAccount(client, oldUuid)) });
        }

        // Lock the user row so a concurrent verify can't double-grant
        const { rows: [currentUser] } = await client.query(
            'SELECT free_trial_granted, phone_verified, is_earner FROM users WHERE uuid = $1 FOR UPDATE',
            [userId]
        );
        if (!currentUser) throw Object.assign(new Error('User not found'), { clientStatus: 404, clientCode: 'NOT_FOUND' });

        try {
            await client.query('UPDATE users SET phone_number = $1, phone_verified = TRUE WHERE uuid = $2', [phone, userId]);
        } catch (e) {
            if (e.code === '23505') {
                throw Object.assign(new Error('This number was just verified on another account. Please try again.'),
                    { clientStatus: 409, clientCode: 'PHONE_IN_USE' });
            }
            throw e;
        }

        let trialCoinsGranted = false;
        if (currentUser.is_earner === false && !currentUser.phone_verified && !currentUser.free_trial_granted) {
            await client.query(
                `UPDATE users
                 SET promotional_coin_balance = COALESCE(promotional_coin_balance, 0) + $1,
                     promo_expires_at = NOW() + INTERVAL '7 days',
                     free_trial_granted = TRUE
                 WHERE uuid = $2`,
                [FREE_TRIAL_COINS, userId]
            );
            await client.query(
                `INSERT INTO coin_ledger (user_uuid, change, reason, balance_after)
                 SELECT $1, $2, 'phone_verify_trial', COALESCE(promotional_coin_balance, 0)
                 FROM users WHERE uuid = $1`,
                [userId, FREE_TRIAL_COINS]
            );
            trialCoinsGranted = true;
        }

        // Same client: a separate pool connection can't see the uncommitted phone_verified
        // and would block on this transaction's row lock if it tried to update the row
        const verification = await recomputeVerification(client, userId);
        return { verification, trialCoinsGranted, removed };
    });

    for (const r of result.removed) {
        console.info(`[verify-phone] number reclaimed: previous account ${r.uuid} anonymised`);
        await profile.afterAccountRemoval(r.uuid, r)
            .catch(err => console.error('[verify-phone] post-commit cleanup of reclaimed account FAILED (revoke its sessions manually):', r.uuid, err.message));
    }
    return result;
}

router.post('/verify-phone/send', authenticate, async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Create an account to verify your phone' });
    const userId = req.user.id;
    const cooldownKey = `phone_verify_cooldown:${userId}`;
    const dailyKey = `phone_verify_daily:${userId}`;
    const otpKey = `otp:phone_verify:${userId}`;
    let reserved = false;
    let cooling = false;
    try {
        const row = await pgPool.query('SELECT phone_verified, phone_number FROM users WHERE uuid = $1', [userId]);
        const user = row.rows[0];
        if (!user) return res.status(404).json({ error: 'User not found' });

        const rawPhone = req.body.phone_number || user.phone_number;
        if (!rawPhone) {
            return res.status(400).json({ error: 'Enter your phone number', code: 'INVALID_PHONE' });
        }
        const phone = normalizePhone(rawPhone, req.body.country);
        if (!phone) {
            return res.status(400).json({
                error: "That doesn't look like a valid phone number. Check the country and number.",
                code: 'INVALID_PHONE',
            });
        }
        if (user.phone_verified && phone === user.phone_number) return res.json({ alreadyVerified: true });
        if (!phoneCountryAllowed(phone)) return res.status(400).json(COUNTRY_NOT_SUPPORTED);

        // Note: we do NOT block the OTP send if this phone is already on another account.
        // The collision is resolved at confirm time (old account is anonymised). Blocking
        // here would reveal account existence and prevent legitimate SIM re-use.

        // Atomic cooldown claim (SET NX EX) — concurrent requests can't both pass an EXISTS check
        if (!(await redisClient.set(cooldownKey, '1', { NX: true, EX: 60 }))) {
            const wait = Math.max(1, await redisClient.ttl(cooldownKey));
            return res.status(429).json({ error: `Please wait ${wait}s before resending`, retryAfter: wait });
        }
        cooling = true;

        // SET NX EX + INCR in one MULTI: the daily counter always carries its 24 h TTL
        // (a separate INCR/EXPIRE could leave it TTL-less if the process died in between)
        const [, sendsToday] = await redisClient.multi()
            .set(dailyKey, '0', { NX: true, EX: 86400 })
            .incr(dailyKey)
            .exec();
        if (sendsToday > 10) {
            await Promise.all([redisClient.decr(dailyKey), redisClient.del(cooldownKey)]);
            cooling = false;
            return res.status(429).json({ error: 'Too many OTP requests today. Try again tomorrow.' });
        }
        reserved = true;

        // 10 min TTL, max 3 attempts
        const otp = String(crypto.randomInt(100000, 1000000));
        await Promise.all([
            redisClient.setEx(otpKey, 600, JSON.stringify({ h: hashOtp(otp), attempts: 0, phone })),
            redisClient.del(`otp:phone_verify_attempts:${userId}`),
        ]);

        const maskedPhone = phone.slice(0, 3) + '*****' + phone.slice(-3);
        try {
            const { channel } = await phoneVerify.sendPhoneOtp(phone, otp);
            res.json({ success: true, maskedPhone, phone, smsDelivered: true, channel });
        } catch (otpErr) {
            if (!isProd()) {
                // Dev only: no channel delivered/configured. Keep the OTP usable so the flow can be tested.
                console.warn(`[verify-phone/send] DEV OTP for ${phone}: ${otp} (delivery failed: ${otpErr.code} ${otpErr.message})`);
                return res.json({ success: true, maskedPhone, phone, smsDelivered: false, smsError: otpErr.userMessage, devOtp: otp });
            }
            // Delivery failed: don't burn the user's cooldown/daily quota or leave a dead OTP behind
            reserved = false;
            cooling = false;
            await Promise.all([redisClient.del(otpKey), redisClient.decr(dailyKey).catch(() => {}), redisClient.del(cooldownKey).catch(() => {})]);
            const known = otpErr instanceof phoneVerify.PhoneOtpError;
            return res.status(known ? otpErr.status : 502).json({
                error: known ? otpErr.userMessage : 'We could not send your code. Please try again in a moment.',
                code: known ? otpErr.code : 'SMS_FAILED',
            });
        }
    } catch (err) {
        console.error('[verify-phone/send]', err.message);
        if (reserved) await redisClient.decr(dailyKey).catch(() => {});
        if (cooling) await redisClient.del(cooldownKey).catch(() => {});
        res.status(500).json({ error: 'Failed to send OTP' });
    }
});

// POST /api/auth/verify-phone/confirm
// Validates the OTP and marks phone as verified.
router.post('/verify-phone/confirm', authenticate, async (req, res) => {
    try {
        const { id: userId } = req.user;
        const { otp } = req.body;
        if (!otp || !/^\d{6}$/.test(String(otp))) {
            return res.status(400).json({ error: 'OTP must be 6 digits' });
        }

        const otpKey = `otp:phone_verify:${userId}`;
        const raw = await redisClient.get(otpKey);
        if (!raw) return res.status(400).json({ error: 'OTP expired or not found. Please resend.' });

        const stored = JSON.parse(raw);

        const attemptsKey = `otp:phone_verify_attempts:${userId}`;
        const attempt = await nextOtpAttempt(attemptsKey, 600);
        if (attempt > 3) {
            await redisClient.del([otpKey, attemptsKey]);
            return res.status(429).json({ error: 'Too many attempts. Please request a new OTP.' });
        }

        if (!otpMatches(otp, stored)) {
            return res.status(400).json({ error: 'Incorrect OTP', attemptsLeft: Math.max(0, 3 - attempt) });
        }

        // Single use: only the request whose DEL actually removed the code may proceed
        if ((await redisClient.del(otpKey)) !== 1) return res.status(400).json({ error: 'OTP expired or not found. Please resend.' });
        await redisClient.del(attemptsKey);

        const { verification, trialCoinsGranted } = await applyVerifiedPhone(userId, stored.phone);

        const token = req.cookies?.authToken;
        if (token) {
            const rawSess = await redisClient.get(`session:${token}`);
            if (rawSess) {
                await patchSession(redisClient, token, {
                    ...JSON.parse(rawSess),
                    phone_number: stored.phone,
                    phone_verified: true,
                    verification_status: verification?.status,
                });
            }
        }

        res.json({ success: true, verification, trialCoinsGranted, trialCoinsAmount: trialCoinsGranted ? FREE_TRIAL_COINS : 0 });
    } catch (err) {
        if (err.clientStatus) return res.status(err.clientStatus).json({ error: err.message, code: err.clientCode });
        console.error('[verify-phone/confirm]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ── Phone verification (Firebase Phone Auth) ─────────────────────────────────
// GET /api/auth/verification-status - role-specific status + met/unmet checklist
// POST /api/auth/change-password - password accounts only (Google sign-ins have no password_hash)
const changePasswordLimiter = require('express-rate-limit').rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

router.post('/change-password', authenticate, changePasswordLimiter, validate([
    body('currentPassword').isString().notEmpty().withMessage('Current password is required'),
    body('newPassword').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
]), async (req, res) => {
    if (req.isGuest) return res.status(403).json({ error: 'Guests have no password' });
    try {
        const { currentPassword, newPassword } = req.body;
        const { rows } = await pgPool.query('SELECT password_hash FROM users WHERE uuid = $1', [req.user.id]);
        const hash = rows[0]?.password_hash;
        if (!hash) return res.status(400).json({ error: 'This account signs in with Google and has no password' });

        if (!(await bcrypt.compare(currentPassword, hash))) {
            return res.status(401).json({ error: 'Current password is incorrect' });
        }
        if (currentPassword === newPassword) {
            return res.status(400).json({ error: 'New password must be different' });
        }
        if (isCommonPassword(newPassword)) {
            return res.status(400).json({ error: 'That password is too common. Choose a stronger one.' });
        }

        await pgPool.query(
            'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE uuid = $2',
            [await bcrypt.hash(newPassword, 10), req.user.id]
        );
        // Sign out every other device; this one stays logged in
        await revokeAllSessions(redisClient, req.user.id, { exceptToken: req.sessionToken, io });
        res.status(200).json({ message: 'Password updated' });
    } catch (error) {
        console.error('Change password error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ── Password reset (emailed single-use link) ─────────────────────────────────
const RESET_TOKEN_TTL_S = 30 * 60;
const resetTokenKey = (token) => `pw_reset:${crypto.createHash('sha256').update(String(token)).digest('hex')}`;
const RESET_GENERIC = { success: true, message: 'If an account exists for that email, a reset link is on its way.' };

// POST /api/auth/forgot-password { email, cfTurnstileToken } - same answer whether or not the email exists
router.post('/forgot-password', verifyTurnstile, validate([
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
]), async (req, res) => {
    const { email } = req.body;
    try {
        const ipKey = `pw_reset_ip:${req.ip || 'unknown'}`;
        const [, ipCount] = await redisClient.multi().set(ipKey, '0', { NX: true, EX: 3600 }).incr(ipKey).exec();
        if (ipCount > 20) return res.status(429).json({ error: 'Too many reset requests. Try again later.' });
        // Per-email cooldown applies to unknown emails too, so timing/429s don't reveal registration
        if (!(await redisClient.set(`pw_reset_cooldown:${email}`, '1', { NX: true, EX: 60 }))) {
            return res.json(RESET_GENERIC);
        }

        const { rows } = await pgPool.query(
            `SELECT uuid, name, password_hash, account_status FROM users WHERE email = $1 AND (is_guest = FALSE OR is_guest IS NULL)`,
            [email]
        );
        const user = rows[0];
        if (!user || user.account_status === 'deleted') return res.json(RESET_GENERIC);

        const token = nanoid(48);
        await redisClient.setEx(resetTokenKey(token), RESET_TOKEN_TTL_S, JSON.stringify({ userId: user.uuid, email }));
        try {
            await emailService.sendPasswordResetEmail(email, user.name || 'there', token);
        } catch (err) {
            console.error('[forgot-password] delivery failed:', err.message);
            if (!isProd()) {
                const devLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${encodeURIComponent(token)}`;
                console.warn('[forgot-password] DEV link:', devLink);
                return res.json({ ...RESET_GENERIC, emailDelivered: false, devLink });
            }
        }

        res.json(RESET_GENERIC);
    } catch (err) {
        console.error('[forgot-password]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/reset-password { token, newPassword } - single-use; signs out every device
router.post('/reset-password', validate([
    body('token').isString().isLength({ min: 20, max: 128 }).withMessage('Invalid reset link'),
    body('newPassword').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
]), async (req, res) => {
    const { token, newPassword } = req.body;
    try {
        if (isCommonPassword(newPassword)) {
            return res.status(400).json({ error: 'That password is too common. Choose a stronger one.' });
        }

        const raw = await redisClient.getDel(resetTokenKey(token));
        if (!raw) return res.status(410).json({ error: 'This reset link has expired or was already used. Request a new one.', code: 'RESET_EXPIRED' });

        const { userId, email } = JSON.parse(raw);
        const result = await pgPool.query(
            `UPDATE users SET password_hash = $1, updated_at = NOW()
             WHERE uuid = $2 AND email = $3 AND COALESCE(account_status, 'active') <> 'deleted'`,
            [await bcrypt.hash(newPassword, 10), userId, email]
        );
        if (result.rowCount === 0) return res.status(410).json({ error: 'This reset link is no longer valid. Request a new one.', code: 'RESET_EXPIRED' });

        await Promise.all([
            revokeAllSessions(redisClient, userId, { io }),
            redisClient.del([`login_fail:${email}`, `login_lock:${email}`]),
        ]);
        res.json({ success: true, message: 'Password updated. Sign in with your new password.' });
    } catch (err) {
        console.error('[reset-password]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ── Phone login (passwordless SMS OTP) ───────────────────────────────────────
// Any account with a verified phone number can sign in with it. A number with no account gets one created
// (already phone-verified) and is sent to onboarding. Send is protected by Turnstile + a 60 s per-number cooldown.
const PHONE_LOGIN_OTP_TTL = 600;
const PHONE_LOGIN_MAX_ATTEMPTS = 5;
const PHONE_LOGIN_SESSION_SECS = 30 * 24 * 60 * 60;
const PHONE_LOGIN_COLS = 'id, uuid, email, name, age, gender, account_type, gender_verified, premium_tier, country, ' +
    'location, language, avatar_key, profile_picture, onboarding_complete, email_verified, phone_verified, phone_number, is_earner, verification_status, ' +
    'account_status, banned_until';
const INVALID_PHONE_MSG = "That doesn't look like a valid phone number. Check the country and number.";

// POST /api/auth/login/phone/send { phone_number, country, cfTurnstileToken }
router.post('/login/phone/send', verifyTurnstile, async (req, res) => {
    const phone = normalizePhone(req.body?.phone_number, req.body?.country);
    if (!phone) return res.status(400).json({ error: INVALID_PHONE_MSG, code: 'INVALID_PHONE' });
    if (!phoneCountryAllowed(phone)) return res.status(400).json(COUNTRY_NOT_SUPPORTED);

    const cooldownKey = `phone_login_cooldown:${phone}`;
    const otpKey = `otp:phone_login:${phone}`;
    let cooling = false;
    try {
        // Atomic cooldown claim (SET NX EX): parallel requests for one number can't both pass an
        // EXISTS check and each trigger a paid SMS. Checked before the daily caps so an early
        // resend tap doesn't burn one of the day's 5 sends.
        if (!(await redisClient.set(cooldownKey, '1', { NX: true, EX: 60 }))) {
            const wait = Math.max(1, await redisClient.ttl(cooldownKey));
            return res.status(429).json({ error: `Please wait ${wait}s before requesting another code`, retryAfter: wait });
        }
        cooling = true;

        // Daily caps per number and per IP so one actor can't run up SMS spend
        const dayKeys = [`phone_login_daily:${phone}`, `phone_login_daily_ip:${req.ip || 'unknown'}`];
        const caps = [5, 30];
        const counts = await Promise.all(dayKeys.map(async (k) => {
            const [, n] = await redisClient.multi().set(k, '0', { NX: true, EX: 86400 }).incr(k).exec();
            return n;
        }));
        if (counts.some((n, i) => n > caps[i])) {
            return res.status(429).json({ error: 'Too many code requests today. Try again tomorrow.' });
        }

        const code = String(crypto.randomInt(100000, 1000000));
        await Promise.all([
            redisClient.setEx(otpKey, PHONE_LOGIN_OTP_TTL, JSON.stringify({ h: hashOtp(code), attempts: 0 })),
            redisClient.del(`otp:phone_login_attempts:${phone}`),
        ]);

        const maskedPhone = phone.slice(0, 3) + '*****' + phone.slice(-3);
        try {
            const { channel } = await phoneVerify.sendPhoneOtp(phone, code);
            res.json({ success: true, maskedPhone, smsDelivered: true, channel });
        } catch (otpErr) {
            if (!isProd()) {
                console.warn(`[login/phone/send] DEV OTP for ${phone}: ${code} (delivery failed: ${otpErr.code} ${otpErr.message})`);
                return res.json({ success: true, maskedPhone, smsDelivered: false, smsError: otpErr.userMessage, devOtp: code });
            }
            cooling = false;
            await redisClient.del([otpKey, cooldownKey]);
            const known = otpErr instanceof phoneVerify.PhoneOtpError;
            return res.status(known ? otpErr.status : 502).json({
                error: known ? otpErr.userMessage : 'We could not send your code. Please try again in a moment.',
                code: known ? otpErr.code : 'SMS_FAILED',
            });
        }
    } catch (err) {
        console.error('[login/phone/send]', err.message);
        if (cooling) await redisClient.del(cooldownKey).catch(() => {});
        res.status(500).json({ error: 'Failed to send the code' });
    }
});

// POST /api/auth/login/phone/verify { phone_number, country, otp }
router.post('/login/phone/verify', async (req, res) => {
    const phone = normalizePhone(req.body?.phone_number, req.body?.country);
    const otp = String(req.body?.otp ?? '');
    if (!phone || !/^\d{6}$/.test(otp)) return res.status(400).json({ error: 'Enter your number and the 6-digit code' });

    const otpKey = `otp:phone_login:${phone}`;
    const lockKey = `phone_login_lock:${phone}`;
    let locked = false;
    try {
        const raw = await redisClient.get(otpKey);
        if (!raw) return res.status(400).json({ error: 'Code expired or not found. Request a new code.' });

        const stored = JSON.parse(raw);
        const attemptsKey = `otp:phone_login_attempts:${phone}`;
        const attempt = await nextOtpAttempt(attemptsKey, PHONE_LOGIN_OTP_TTL);
        if (attempt > PHONE_LOGIN_MAX_ATTEMPTS) {
            await redisClient.del([otpKey, attemptsKey]);
            return res.status(429).json({ error: 'Too many wrong attempts. Request a new code.' });
        }

        if (!otpMatches(otp, stored)) {
            return res.status(401).json({
                error: 'Incorrect code. Please try again.',
                attemptsLeft: Math.max(0, PHONE_LOGIN_MAX_ATTEMPTS - attempt),
            });
        }

        // Single use: only the request whose DEL actually removed the code may sign in. Then serialise per
        // number so a double-submit can't create two accounts.
        if ((await redisClient.del(otpKey)) !== 1) {
            return res.status(400).json({ error: 'Code expired or not found. Request a new code.' });
        }
        await redisClient.del(attemptsKey);
        locked = !!(await redisClient.set(lockKey, '1', { NX: true, EX: 15 }));
        if (!locked) return res.status(409).json({ error: 'Sign-in already in progress. Please wait a moment.' });

        const lookup = (col, val) => pgPool.query(`SELECT ${PHONE_LOGIN_COLS} FROM users WHERE ${col} = $1`, [val]);
        let isNewUser = false;
        let { rows } = await pgPool.query(
            `SELECT ${PHONE_LOGIN_COLS} FROM users
             WHERE phone_number = $1 AND phone_verified = TRUE AND (is_guest = FALSE OR is_guest IS NULL)
             ORDER BY created_at ASC LIMIT 1`,
            [phone]
        );
        let user = rows[0];
        if (!user) {
            let newUuid;
            try {
                const created = await pgPool.query(
                    `INSERT INTO users (name, phone_number, phone_verified, account_type, onboarding_complete, created_at, uuid)
                     VALUES ($1, $2, TRUE, 'registered', FALSE, NOW(), gen_random_uuid()) RETURNING uuid`,
                    [`User_${nanoid(5)}`, phone]
                );
                newUuid = created.rows[0].uuid;
                isNewUser = true;
            } catch (e) {
                if (e.code !== '23505') throw e;
                // Lost the race to another request for the same number: sign into that account instead
                ({ rows } = await pgPool.query(
                    `SELECT ${PHONE_LOGIN_COLS} FROM users WHERE phone_number = $1 AND phone_verified = TRUE ORDER BY created_at ASC LIMIT 1`, [phone]));
                newUuid = rows[0]?.uuid;
            }
            ({ rows } = await lookup('uuid', newUuid));
            user = rows[0];
        }

        const blocked = await loginBlockedReason(user);
        if (blocked) return res.status(403).json({ error: blocked });

        await pgPool.query('UPDATE users SET last_login = NOW() WHERE uuid = $1', [user.uuid]);

        const loginTime = Date.now();
        const token = jwt.sign(
            { id: user.uuid, email: user.email, account_type: user.account_type || 'registered' },
            process.env.JWT_SECRET,
            { expiresIn: '30d' }
        );
        await Promise.all([
            createSession(redisClient, token, { ...user, id: user.uuid, loginTime }, PHONE_LOGIN_SESSION_SECS),
            redisClient.set(`user_status:${user.uuid}:login_time`, loginTime.toString(), { EX: STATUS_KEY_TTL_S }),
            linkPriorGuest(req, token),
        ]);
        await revokeAllSessions(redisClient, user.uuid, { exceptToken: token, io });
        recordSiteVisit('user', user.uuid, token, req.ip);
        pgPool.query('UPDATE users SET last_active_at = NOW() WHERE uuid = $1', [user.uuid]).catch(() => {});

        res.cookie('authToken', token, cookieOptions(PHONE_LOGIN_SESSION_SECS * 1000));
        res.status(200).json({ message: 'Login successful', user, isNewUser });
    } catch (err) {
        console.error('[login/phone/verify]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        if (locked) await redisClient.del(lockKey).catch(() => {});
    }
});

router.get('/verification-status', authenticate, async (req, res) => {
    try {
        const verification = await recomputeVerification(pgPool, req.uuid ?? req.user.id);
        if (!verification) return res.status(404).json({ error: 'User not found' });
        const { stored_status, ...body } = verification;
        res.json(body);
    } catch (err) {
        console.error('[verification-status]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.get('/online-count', async (req, res) => {
    try {
        const count = await presence.getOnlineCount(redisClient);
        res.set('Cache-Control', 'public, max-age=15').json({ count });
    } catch (err) {
        console.error('[online-count]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;

        