const express = require('express');
const router = express.Router();
const { recomputeVerificationAsync } = require('../services/verificationService');
const blockService = require('../services/blockService');
const { withTransaction } = require('../services/idempotencyService');
const mm = require('../services/matchmakingService');

// Dependencies will be set from server.js
let pgPool, redisClient, io;

// Initialize dependencies
router.setDependencies = (pool, redis, ioInstance) => {
    pgPool = pool;
    redisClient = redis;
    io = ioInstance || null;
};

const { authenticate } = require('../middleware/authMiddleware');

// POST /api/safety/report - Report a user or incident
// One open report per reporter -> target; the flag threshold counts distinct reporters, so one
// person can't flag an account alone by repeating reports.
const REPORT_FLAG_THRESHOLD = 3;
const REPORT_REASON_MAX = 255;     // VARCHAR(255)
const REPORT_CATEGORY_MAX = 100;   // VARCHAR(100)
const REPORT_DESCRIPTION_MAX = 2000;
const isPositiveInt = (v) => /^\d{1,9}$/.test(String(v)) && Number(v) > 0;

router.post('/report', authenticate, async (req, res) => {
    const { reportedUserId, reason, description, category, incidentDate } = req.body || {};

    // Validate input (400, before any DB work)
    if (!reportedUserId || !reason || !category) {
        return res.status(400).json({ error: 'Missing required fields' });
    }
    if (!blockService.isValidUserId(reportedUserId)) {
        return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (reportedUserId === req.user.id) {
        return res.status(400).json({ error: 'Cannot report yourself' });
    }
    if (typeof reason !== 'string' || !reason.trim() || reason.length > REPORT_REASON_MAX
        || typeof category !== 'string' || !category.trim() || category.length > REPORT_CATEGORY_MAX) {
        return res.status(400).json({ error: 'Invalid reason or category' });
    }
    if (description != null && (typeof description !== 'string' || description.length > REPORT_DESCRIPTION_MAX)) {
        return res.status(400).json({ error: `Description must be text of at most ${REPORT_DESCRIPTION_MAX} characters` });
    }
    let incidentAt = new Date();
    if (incidentDate != null && incidentDate !== '') {
        incidentAt = new Date(incidentDate);
        if (Number.isNaN(incidentAt.getTime())) return res.status(400).json({ error: 'Invalid incident date' });
    }

    try {
        // Cap reports per user per day so the form can't be used for brigading
        const rlKey = `report_rl:${req.user.id}`;
        const [, sentToday] = await redisClient.multi().set(rlKey, '0', { NX: true, EX: 86400 }).incr(rlKey).exec();
        if (sentToday > 10) return res.status(429).json({ error: 'You have reached the daily report limit' });

        const outcome = await withTransaction(pgPool, async (client) => {
            const target = await client.query('SELECT 1 FROM users WHERE uuid = $1', [reportedUserId]);
            if (!target.rowCount) return { status: 404 };

            // Serialize concurrent reports for the same pair so the dedupe check can't race.
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`safety_report:${req.user.id}:${reportedUserId}`]);
            const ins = await client.query(
                `INSERT INTO safety_reports
                 (reporter_uuid, reported_user_uuid, reason, description, category, incident_date, status, created_at)
                 SELECT $1, $2, $3, $4, $5, $6, 'pending', NOW()
                 WHERE NOT EXISTS (
                     SELECT 1 FROM safety_reports
                     WHERE reporter_uuid = $1 AND reported_user_uuid = $2 AND status <> 'dismissed')
                 ON CONFLICT (reporter_uuid, reported_user_uuid) WHERE status <> 'dismissed' DO NOTHING
                 RETURNING id, reporter_uuid, reported_user_uuid, reason, category, status, created_at`,
                [req.user.id, reportedUserId, reason.trim(), description || null, category.trim(), incidentAt]
            );
            if (!ins.rowCount) return { status: 409 };

            // Durable count from the DB (survives Redis restarts): distinct reporters, open reports only.
            const countResult = await client.query(
                `SELECT COUNT(DISTINCT reporter_uuid)::int AS reporters FROM safety_reports
                 WHERE reported_user_uuid = $1 AND status <> 'dismissed'`,
                [reportedUserId]
            );
            if (countResult.rows[0].reporters >= REPORT_FLAG_THRESHOLD) {
                // Only an active account moves to flagged - never overwrite banned / deleted.
                await client.query(
                    `UPDATE users SET account_status = 'flagged'
                     WHERE uuid = $1 AND COALESCE(account_status, 'active') = 'active'`,
                    [reportedUserId]
                );
            }
            return { status: 201, report: ins.rows[0] };
        });

        if (outcome.status === 404) return res.status(404).json({ error: 'User not found' });
        if (outcome.status === 409) {
            return res.status(409).json({ error: 'You have already reported this user', code: 'ALREADY_REPORTED' });
        }
        mm.invalidateEarnerEligibility(reportedUserId);
        // Return only an acknowledgment - never reflect flag counts, account status,
        // or report metadata back to the reporter.
        res.status(201).json({ message: 'Report submitted successfully' });
    } catch (error) {
        console.error('Report error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

const GENDER_MIN_CALL_SECONDS = 60; // shorter calls can't support a gender claim
const GENDER_VOTES_REQUIRED = 5;

// True when callId is an ended audio/video call of at least GENDER_MIN_CALL_SECONDS between this payer and the earner.
async function payerHadCallWithEarner(db, payerUuid, earnerUuid, callId) {
    const r = await db.query(
        `SELECT 1 FROM call_sessions
         WHERE id = $1 AND caller_uuid = $2 AND receiver_uuid = $3 AND status = 'ended'
           AND call_type IN ('audio', 'video') AND duration_seconds >= $4`,
        [String(callId), payerUuid, earnerUuid, GENDER_MIN_CALL_SECONDS]
    );
    return r.rowCount > 0;
}

// POST /api/safety/report-gender
// Payer reports an earner as male. Opens a 5-vote investigation if none is active. The reporter must have
// had a real call with the earner; the verdict at 5 votes is reviewed by an admin, never auto-applied.
router.post('/report-gender', authenticate, async (req, res) => {
    const { earnerUserId, callId } = req.body || {};
    if (!earnerUserId || !callId || !blockService.isValidUserId(earnerUserId) || (typeof callId !== 'string' && typeof callId !== 'number')) return res.status(400).json({ error: 'Missing fields' });
    if (req.isGuest) return res.status(403).json({ error: 'Create an account to report' });
    // Only payers report an earner's gender (a rival earner who called her must not be able to open a case)
    if (req.user.is_earner) return res.status(403).json({ error: 'Only payers can report an earner' });

    // Re-check DB status - the session cache may be stale if the account was banned/deleted after login.
    const statusCheck = await pgPool.query(
        `SELECT account_status FROM users WHERE uuid = $1`, [req.user.id]
    ).catch(() => ({ rows: [] }));
    if (!statusCheck.rows.length || ['banned', 'deleted'].includes(statusCheck.rows[0].account_status)) {
        return res.status(403).json({ error: 'Account unavailable' });
    }

    const client = await pgPool.connect();
    try {
        if (!(await payerHadCallWithEarner(client, req.user.id, earnerUserId, callId))) {
            return res.status(403).json({ error: 'You can only report an earner you had a call with' });
        }

        // One gender report per payer per day, so the flow can't be used for harassment
        const rlKey = `gender_report_rl:${req.user.id}`;
        const [, reports] = await redisClient.multi().set(rlKey, '0', { NX: true, EX: 86400 }).incr(rlKey).exec();
        if (reports > 1) return res.status(429).json({ error: 'You can file one gender report per day' });

        await client.query('BEGIN');

        // Confirm the reporter is a payer (not is_earner) and the target is an active earner.
        const earnerRow = await client.query(
            `SELECT id, gender_investigation_active, gender_suspended FROM users
             WHERE uuid = $1 AND is_earner = TRUE FOR UPDATE`,
            [earnerUserId]
        );
        if (!earnerRow.rowCount) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Earner not found' });
        }
        const earner = earnerRow.rows[0];

        if (earner.gender_suspended) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: 'Earner already suspended' });
        }

        if (earner.gender_investigation_active) {
            // Investigation already open - just acknowledge, don't open another.
            await client.query('ROLLBACK');
            return res.json({ status: 'investigation_already_active' });
        }

        // Open a new investigation.
        await client.query(
            `INSERT INTO gender_investigations (earner_uuid, triggered_by_uuid, call_id)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [earnerUserId, req.user.id, String(callId)]
        );
        await client.query(
            `UPDATE users SET gender_investigation_active = TRUE WHERE uuid = $1`,
            [earnerUserId]
        );

        await client.query('COMMIT');
        res.json({ status: 'investigation_opened' });
    } catch (err) {
        await client.query('ROLLBACK').catch(rbErr => console.error('[gender-report] rollback failed:', rbErr.message));
        console.error('[gender-report]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// POST /api/safety/gender-vote
// Called after a call ends when the earner is under investigation.
// Payer votes female or male. At 5 votes, auto-resolves.
router.post('/gender-vote', authenticate, async (req, res) => {
    const { earnerUserId, callId, vote } = req.body || {};
    if (!earnerUserId || !callId || !blockService.isValidUserId(earnerUserId) || !['female', 'male'].includes(vote)
        || (typeof callId !== 'string' && typeof callId !== 'number')) {
        return res.status(400).json({ error: 'Missing or invalid fields' });
    }
    if (req.isGuest) return res.status(403).json({ error: 'Create an account to vote' });

    // Re-check DB status - the session cache may be stale if the account was banned/deleted after login.
    const statusCheck = await pgPool.query(
        `SELECT account_status FROM users WHERE uuid = $1`, [req.user.id]
    ).catch(() => ({ rows: [] }));
    if (!statusCheck.rows.length || ['banned', 'deleted'].includes(statusCheck.rows[0].account_status)) {
        return res.status(403).json({ error: 'Account unavailable' });
    }

    const client = await pgPool.connect();
    try {
        // Only a payer who really spoke with the earner may vote; the duration comes from the call row, not the client
        if (!(await payerHadCallWithEarner(client, req.user.id, earnerUserId, callId))) {
            return res.status(403).json({ error: 'Only payers who had a call with this earner can vote' });
        }
        const callRow = await client.query('SELECT duration_seconds FROM call_sessions WHERE id = $1', [String(callId)]);
        const callDurationSeconds = callRow.rows[0]?.duration_seconds ?? null;

        await client.query('BEGIN');

        const invRow = await client.query(
            `SELECT id, votes_collected, votes_male FROM gender_investigations
             WHERE earner_uuid = $1 AND resolved = FALSE LIMIT 1 FOR UPDATE`,
            [earnerUserId]
        );
        if (!invRow.rowCount) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'No active investigation' });
        }
        const inv = invRow.rows[0];
        if (inv.votes_collected >= GENDER_VOTES_REQUIRED) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: 'Voting is closed; an admin is reviewing this case' });
        }

        // One vote per payer per investigation.
        const voteIns = await client.query(
            `INSERT INTO gender_investigation_votes
                (investigation_id, voter_uuid, call_id, vote, call_duration_s)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (investigation_id, voter_uuid) DO NOTHING`,
            [inv.id, req.user.id, String(callId), vote, callDurationSeconds || null]
        );
        // Repeat voter: the vote row was skipped, so the tallies must not move either.
        if (!voteIns.rowCount) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: 'Already voted' });
        }

        // Increment in place - concurrent votes would otherwise overwrite each other's counts.
        const tally = await client.query(
            `UPDATE gender_investigations
             SET votes_collected = votes_collected + 1, votes_male = votes_male + $1
             WHERE id = $2
             RETURNING votes_collected, votes_male`,
            [vote === 'male' ? 1 : 0, inv.id]
        );
        const newVotesCollected = tally.rows[0].votes_collected;
        const newVotesMale      = tally.rows[0].votes_male;

        // At 5 votes: a clear majority of "female" clears the earner; otherwise the case goes to an admin
        // (review_required) and nothing changes for the earner until a human decides.
        let resolvedEarnerUuid = null;
        if (newVotesCollected === GENDER_VOTES_REQUIRED) {
            if (newVotesMale >= 3) {
                await client.query('UPDATE gender_investigations SET review_required = TRUE WHERE id = $1', [inv.id]);
            } else {
                await client.query(
                    `UPDATE gender_investigations
                     SET resolved = TRUE, resolved_at = NOW(), outcome = 'cleared' WHERE id = $1`,
                    [inv.id]
                );
                const upd = await client.query(
                    `UPDATE users SET gender_investigation_active = FALSE WHERE uuid = $1 RETURNING uuid`,
                    [earnerUserId]
                );
                resolvedEarnerUuid = upd.rows[0]?.uuid;
            }
        }

        await client.query('COMMIT');
        if (resolvedEarnerUuid) recomputeVerificationAsync(pgPool, resolvedEarnerUuid);
        res.json({ status: 'vote_recorded', votes_collected: newVotesCollected, votes_male: newVotesMale });
    } catch (err) {
        await client.query('ROLLBACK').catch(rbErr => console.error('[gender-vote] rollback failed:', rbErr.message));
        console.error('[gender-vote]', err.message);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// POST /api/safety/block - Block a user (mutual invisibility; separate from reporting)
// Body: { blockedUserId | userId, reason? }
router.post('/block', authenticate, async (req, res) => {
    const targetId = req.body?.blockedUserId ?? req.body?.userId;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 255) : null; // blocked_users.reason is VARCHAR(255)

    try {
        if (!blockService.isValidUserId(targetId)) {
            return res.status(400).json({ error: 'Valid user ID required' });
        }
        if (targetId === req.user.id) {
            return res.status(400).json({ error: 'Cannot block yourself' });
        }
        const exists = await pgPool.query('SELECT 1 FROM users WHERE uuid = $1', [targetId]);
        if (!exists.rowCount) {
            return res.status(404).json({ error: 'User not found' });
        }

        const { created } = await blockService.blockUser(pgPool, redisClient, req.user.id, targetId, { reason, io });
        res.status(200).json({ message: 'User blocked successfully', blocked: true, alreadyBlocked: !created });

    } catch (error) {
        if (error.status) return res.status(error.status).json({ error: error.message });
        console.error('Block user error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// DELETE /api/safety/block/:userId - Unblock a user
router.delete('/block/:userId', authenticate, async (req, res) => {
    const { userId } = req.params;

    try {
        if (!blockService.isValidUserId(userId)) {
            return res.status(400).json({ error: 'Valid user ID required' });
        }
        const { removed } = await blockService.unblockUser(pgPool, redisClient, req.user.id, userId, { io });
        if (!removed) {
            return res.status(404).json({ error: 'User not in blocked list' });
        }
        res.status(200).json({ message: 'User unblocked successfully' });

    } catch (error) {
        console.error('Unblock user error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/safety/blocked - Users I blocked: { blockedUsers: [{ id (uuid), name, profile_picture, blocked_at }] }
router.get('/blocked', authenticate, async (req, res) => {
    try {
        const blockedUsers = await blockService.listBlockedByMe(pgPool, req.user.id);
        res.status(200).json({ blockedUsers });
    } catch (error) {
        console.error('Get blocked users error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/safety/check-in - Safety check-in for dates
router.post('/check-in', authenticate, async (req, res) => {
    const { location, scheduledTime, contactId } = req.body || {};

    try {
        if (!location || !scheduledTime) {
            return res.status(400).json({ error: 'Location and scheduled time required' });
        }
        if (typeof location !== 'string' || location.length > 255 || Number.isNaN(new Date(scheduledTime).getTime())) {
            return res.status(400).json({ error: 'Invalid location or scheduled time' });
        }
        // The emergency contact must be one of this user's own (not another user's row id)
        if (contactId != null && contactId !== '') {
            if (!isPositiveInt(contactId)) return res.status(400).json({ error: 'Invalid contact' });
            const own = await pgPool.query('SELECT 1 FROM emergency_contacts WHERE id = $1 AND user_uuid = $2', [contactId, req.user.id]);
            if (!own.rowCount) return res.status(404).json({ error: 'Contact not found' });
        }

        const result = await pgPool.query(
            `INSERT INTO safety_checkins
             (user_uuid, location, scheduled_time, contact_id, status, created_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             RETURNING id, location, scheduled_time, status`,
            [req.user.id, location, scheduledTime, contactId || null, 'pending']
        );

        const checkIn = result.rows[0];

        res.status(201).json({
            message: 'Safety check-in created successfully',
            checkIn
        });

    } catch (error) {
        console.error('Check-in error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /api/safety/check-in/:checkInId - Update check-in status
router.put('/check-in/:checkInId', authenticate, async (req, res) => {
    const { checkInId } = req.params;
    const { status } = req.body || {};

    try {
        if (!['completed', 'cancelled', 'emergency'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }
        if (!isPositiveInt(checkInId)) return res.status(404).json({ error: 'Check-in not found' });

        // safety_checkins.status CHECK only allows pending | resolved | escalated, so the API's
        // completed / cancelled / emergency map onto those (the old direct write failed the constraint on every call).
        const dbStatus = status === 'emergency' ? 'escalated' : 'resolved';
        const result = await pgPool.query(
            `UPDATE safety_checkins
             SET status = $1, updated_at = NOW()
             WHERE id = $2 AND user_uuid = $3
             RETURNING id, status, updated_at`,
            [dbStatus, checkInId, req.user.id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Check-in not found' });
        }

        const checkIn = { ...result.rows[0], status };

        // If emergency, notify emergency contacts (implementation would go here)
        if (status === 'emergency') {
            // TODO: Trigger emergency notification system
            console.log(`EMERGENCY: User ${req.user.id} triggered emergency alert`);
        }

        res.status(200).json({
            message: 'Check-in status updated successfully',
            checkIn
        });

    } catch (error) {
        console.error('Update check-in error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/safety/tips - Get role-specific safety guide
router.get('/tips', authenticate, async (req, res) => {
    const earnerTips = [
        {
            category: 'Why You\'re Here',
            icon: 'purpose',
            tips: [
                'You earn coins for your time in conversation - that is the full transaction',
                'Every caller is a customer. Warmth is a skill; attachment is a liability',
                'Your value is your time. Protect it like it\'s your income - because it is'
            ]
        },
        {
            category: 'Stay Emotionally Grounded',
            icon: 'heart',
            tips: [
                'End any call that makes you uncomfortable. No explanation required',
                'Guilt, pressure, or "you\'re the only one who gets me" - that\'s manipulation, not connection',
                'Repeat callers who want exclusivity are overstepping. You owe nothing outside the call',
                'You can be warm and professional at the same time - the best companions are both'
            ]
        },
        {
            category: 'Spot a Scam',
            icon: 'warning',
            tips: [
                'Never share your real name, number, location, or any social media - ever',
                'Anyone asking to move the conversation off Bloop is a red flag. Report them',
                'No caller will ever legitimately ask you to send money, no matter the story',
                '"I love you already" after one call is love bombing - a classic setup. Stay grounded',
                'Outside payments mean fraud or blackmail. Always. No exceptions'
            ]
        },
        {
            category: 'Protect Your Account',
            icon: 'shield',
            tips: [
                'Never share your password or OTP - Bloop support will never ask for it',
                'Block freely. It does not affect your earnings, rank, or visibility to other callers',
                'Report first, ask questions later. Reports are confidential and reviewed by our team'
            ]
        }
    ];

    const payerTips = [
        {
            category: 'Why You\'re Here',
            icon: 'purpose',
            tips: [
                'Bloop is for real conversations - not a dating app, not a relationship platform',
                'Companions are here professionally. Warmth on a call is not personal interest',
                'Respect their time - they showed up for you, coins make that possible'
            ]
        },
        {
            category: 'Stay Emotionally Grounded',
            icon: 'heart',
            tips: [
                'Enjoy the connection without expecting it to become something more',
                'Seeking out one companion to fill an emotional void is a pattern worth noticing in yourself',
                'No companion is obligated to respond outside a call or build a relationship with you',
                'The best callers engage with curiosity, not neediness - it makes for far better conversations'
            ]
        },
        {
            category: 'Spot a Scam',
            icon: 'warning',
            tips: [
                'All payments happen through coins in the app - never pay anyone outside Bloop',
                'Requests for bank transfers, UPI, or gift cards are scams. Report immediately',
                'Fast intimacy followed by a money request is a textbook pattern. Do not engage',
                'Never share your phone number, address, or financial details during a call',
                'If someone contacts you outside the app claiming to be a companion, do not respond'
            ]
        },
        {
            category: 'Protect Your Account',
            icon: 'shield',
            tips: [
                'Never share your password or OTP - Bloop support will never ask for it',
                'If a call feels scripted or like it\'s probing for information, end it and report',
                'Report companions who ask you to pay outside the app - this protects everyone on the platform'
            ]
        }
    ];

    res.status(200).json({ tips: req.user.is_earner ? earnerTips : payerTips });
});

// GET /api/safety/resources - Get safety resources
router.get('/resources', authenticate, async (req, res) => {
    const resources = [
        {
            name: 'Report a User',
            description: 'If someone made you uncomfortable, threatened you, or behaved suspiciously, report them. Reports are reviewed by our team and the person is never told who reported them.',
            action: 'report'
        },
        {
            name: 'Block a User',
            description: 'Blocking someone removes them from your matches permanently. They cannot call you, message you, or see your profile. Blocking has no effect on your account standing or earnings.',
            action: 'block'
        },
        {
            name: 'Contact Support',
            description: 'If you have been scammed, harassed, or have an urgent account concern, reach out to our support team. We respond within 24 hours.',
            action: 'support'
        },
        {
            name: 'iCall - Online Counselling',
            description: 'Free, confidential psychological support for anyone experiencing distress. Available in English and Hindi.',
            website: 'https://icallhelpline.org',
            phone: '9152987821'
        },
        {
            name: 'Vandrevala Foundation Helpline',
            description: '24/7 free mental health support helpline.',
            phone: '1860-2662-345'
        }
    ];

    res.status(200).json({ resources });
});

module.exports = router;
