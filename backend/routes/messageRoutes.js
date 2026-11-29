const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');
const { getTier } = require('../config/earnerTiers');

const filterContent = require('../middleware/contentFilter');
const pushService = require('../services/pushService');
const chatRules = require('../services/chatRules');
const presence = require('../services/presence');
const blockService = require('../services/blockService');
const randomChat = require('../services/randomChat');
const { FREE_CHAT_CONFIG, PREMIUM_MSG } = require('../services/runtimeConfig');
const { encryptedMessageError } = require('../utils/encryptedMessage');

// Dependencies will be set from server.js
let pgPool, redisClient, io;
const messageTraceEnabled = process.env.MESSAGE_TRACE === '1';

const traceMessage = (event, payload = {}) => {
    if (!messageTraceEnabled) return;
    console.log(`[message-trace] ${event}`, payload);
};

// Initialize dependencies
router.setDependencies = (pool, redis, socketIo) => {
    pgPool = pool;
    redisClient = redis;
    io = socketIo;
    pushService.setDependencies(pool, redis);
};

const { authenticate } = require('../middleware/authMiddleware');

const ALLOWED_MESSAGE_TYPES = new Set(['text', 'game_invite']); // 'system' is server-generated only
const isPositiveInt = (v) => /^\d{1,9}$/.test(String(v)) && Number(v) > 0;

// Random-chat conversations keep the other person's photo hidden until FREE_CHAT_CONFIG.REVEAL_MSGS messages.
async function shouldHideRandomPicture(db, conversationId) {
    const { rows: [r] } = await db.query(
        `SELECT EXISTS (SELECT 1 FROM random_chat_threads WHERE conversation_id = $1) AS is_random,
                (SELECT COUNT(*)::int FROM messages WHERE conversation_id = $1) AS n`,
        [conversationId]
    );
    return !!r?.is_random && r.n < FREE_CHAT_CONFIG.REVEAL_MSGS;
}

const conversationsLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
    message: { error: 'Too many requests, please slow down' },
    skipFailedRequests: true,
});

// GET /api/messages/conversations - Get all conversations for user
router.get('/conversations', authenticate, conversationsLimiter, async (req, res) => {
    try {
        const rawId = req.user.id;

        // NOTE: Guest-user conversation cleanup was removed from this hot path.
        // Running DELETEs on every page load (full-table scan DELETE) caused:
        //   1. Latency on every conversations fetch
        //   2. Data loss risk when last_login is NULL due to migration artifacts
        // Cleanup is now handled by cleanupService.js which runs it on a background schedule.

        // Resolve integer session id > UUID (old sessions store integer pk)
        let userId = rawId;
        if (/^\d+$/.test(String(rawId))) {
            const row = await pgPool.query('SELECT uuid FROM users WHERE id = $1', [rawId]);
            if (!row.rows.length) return res.status(404).json({ error: 'User not found' });
            userId = row.rows[0].uuid;
        }

        const result = await pgPool.query(`
            SELECT
                c.id,
                c.user1_uuid,
                c.user2_uuid,
                c.last_message_at,
                c.created_at,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.uuid
                    ELSE u1.uuid
                END as other_user_id,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.name
                    ELSE u1.name
                END as other_user_name,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.profile_picture
                    ELSE u1.profile_picture
                END as other_user_picture,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.gender
                    ELSE u1.gender
                END as other_user_gender,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.last_login
                    ELSE u1.last_login
                END as other_user_last_login,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.relationship_goal
                    ELSE u1.relationship_goal
                END as other_user_relationship_goal,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.conflict_resolution
                    ELSE u1.conflict_resolution
                END as other_user_conflict_resolution,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.is_verified
                    ELSE u1.is_verified
                END as other_user_is_verified,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.gender_verified
                    ELSE u1.gender_verified
                END as other_user_gender_verified,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.country
                    ELSE u1.country
                END as other_user_country,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.age
                    ELSE u1.age
                END as other_user_age,
                CASE
                    WHEN c.user1_uuid = $1 THEN u2.city
                    ELSE u1.city
                END as other_user_city,
                CASE
                    WHEN c.user1_uuid = $1 THEN (u2.premium_tier IS NOT NULL AND u2.premium_tier != 'free')
                    ELSE (u1.premium_tier IS NOT NULL AND u1.premium_tier != 'free')
                END as other_user_is_premium,
                m.message_text as last_message,
                m.sender_uuid as last_message_sender,
                m.created_at as last_message_time,
                mc.unread_count,
                mc.message_count,
                mc.my_message_count,
                mc.their_message_count,
                mc.has_unread_vip,
                EXISTS (SELECT 1 FROM random_chat_threads rt WHERE rt.conversation_id = c.id) as is_random
            FROM conversations c
            JOIN users u1 ON c.user1_uuid = u1.uuid
            JOIN users u2 ON c.user2_uuid = u2.uuid
            LEFT JOIN LATERAL (
                SELECT message_text, sender_uuid, created_at
                FROM messages
                WHERE conversation_id = c.id
                ORDER BY created_at DESC
                LIMIT 1
            ) m ON true
            -- One pass over the conversation's messages for all five counters (was five separate subqueries per row)
            CROSS JOIN LATERAL (
                SELECT (COUNT(*) FILTER (WHERE receiver_uuid = $1 AND is_read = FALSE))::int AS unread_count,
                    COUNT(*)::int AS message_count,
                    (COUNT(*) FILTER (WHERE sender_uuid = $1))::int AS my_message_count,
                    (COUNT(*) FILTER (WHERE sender_uuid <> $1))::int AS their_message_count,
                    COALESCE(BOOL_OR(receiver_uuid = $1 AND is_vip AND is_read = FALSE), FALSE) AS has_unread_vip
                FROM messages
                WHERE conversation_id = c.id
            ) mc
            WHERE (c.user1_uuid = $1 OR c.user2_uuid = $1)
            AND (
                (c.user1_uuid = u2.uuid AND u2.last_login IS NOT NULL) OR
                (c.user2_uuid = $1 AND u1.last_login IS NOT NULL)
            )
            -- Blocked either way: the conversation disappears for both users
            AND NOT ((CASE WHEN c.user1_uuid = $1 THEN c.user2_uuid ELSE c.user1_uuid END)::text = ANY($2::text[]))
            ORDER BY mc.unread_vip DESC, c.last_message_at DESC
        `, [userId, [...await blockService.getBlockedUuids(pgPool, redisClient, userId)]]);

        for (const row of result.rows) {
            if (row.is_random && row.message_count < FREE_CHAT_CONFIG.REVEAL_MSGS) row.other_user_picture = null;
        }

        res.status(200).json({ conversations: result.rows });
    } catch (error) {
        console.error('Get conversations error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/messages/conversation/:userId - Get or create conversation with user
router.get('/conversation/:otherUserId', authenticate, async (req, res) => {
    try {
        const rawId = req.user.id;
        const otherUuid = req.params.otherUserId;

        // Resolve my UUID regardless of whether session stores integer or UUID
        const myRow = await pgPool.query(
            /^\d+$/.test(String(rawId))
                ? 'SELECT uuid FROM users WHERE id = $1'
                : 'SELECT uuid FROM users WHERE uuid = $1',
            [rawId]
        );
        if (!myRow.rows.length) return res.status(404).json({ error: 'Authenticated user not found' });
        const myUuid = myRow.rows[0].uuid;

        if (myUuid === otherUuid) {
            return res.status(400).json({ error: 'Cannot message yourself' });
        }
        if (!blockService.isValidUserId(otherUuid)) {
            return res.status(404).json({ error: 'User not found' });
        }
        // Blocked either way looks exactly like a missing user
        if (await blockService.isBlockedEitherWay(pgPool, redisClient, myUuid, otherUuid)) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Fetch other user info
        const otherUserRow = await pgPool.query(
            'SELECT id, uuid, name, profile_picture, gender FROM users WHERE uuid = $1',
            [otherUuid]
        );
        if (!otherUserRow.rows.length) {
            return res.status(404).json({ error: 'User not found' });
        }

        const [uuid1, uuid2] = myUuid < otherUuid ? [myUuid, otherUuid] : [otherUuid, myUuid];

        let conversation = await pgPool.query(
            'SELECT * FROM conversations WHERE user1_uuid = $1 AND user2_uuid = $2',
            [uuid1, uuid2]
        );

        if (conversation.rows.length === 0) {
            // Two simultaneous opens must not trip the unique (user1_uuid, user2_uuid) constraint.
            conversation = await pgPool.query(
                `INSERT INTO conversations (user1_uuid, user2_uuid, created_at)
                 VALUES ($1, $2, NOW())
                 ON CONFLICT (user1_uuid, user2_uuid) DO NOTHING
                 RETURNING *`,
                [uuid1, uuid2]
            );
            if (conversation.rows.length === 0) {
                conversation = await pgPool.query(
                    'SELECT * FROM conversations WHERE user1_uuid = $1 AND user2_uuid = $2',
                    [uuid1, uuid2]
                );
            }
        }

        const otherUser = { ...otherUserRow.rows[0] };
        if (await shouldHideRandomPicture(pgPool, conversation.rows[0].id)) otherUser.profile_picture = null;

        res.status(200).json({
            conversationId: conversation.rows[0].id,
            conversation: conversation.rows[0],
            otherUser,
        });
    } catch (error) {
        console.error('Get/create conversation error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/messages/:conversationId - Get messages in conversation
router.get('/:conversationId', authenticate, async (req, res) => {
    try {
        if (!isPositiveInt(req.params.conversationId)) return res.status(400).json({ error: 'Invalid conversation id' });
        const conversationId = parseInt(req.params.conversationId, 10);
        const rawId = req.user.id;
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        // Resolve integer session id > UUID
        let userId = rawId;
        if (/^\d+$/.test(String(rawId))) {
            const row = await pgPool.query('SELECT uuid FROM users WHERE id = $1', [rawId]);
            if (!row.rows.length) return res.status(404).json({ error: 'User not found' });
            userId = row.rows[0].uuid;
        }

        // Verify user is part of conversation
        const conversation = await pgPool.query(
            'SELECT * FROM conversations WHERE id = $1 AND (user1_uuid = $2 OR user2_uuid = $2)',
            [conversationId, userId]
        );

        if (conversation.rows.length === 0) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const convo = conversation.rows[0];
        const otherId = String(convo.user1_uuid) === String(userId) ? convo.user2_uuid : convo.user1_uuid;
        if (await blockService.isBlockedEitherWay(pgPool, redisClient, userId, otherId)) {
            return res.status(403).json({ error: 'Access denied' });
        }

        // Get messages (includes E2EE fields - client decrypts ciphertext)
        const messages = await pgPool.query(`
            SELECT
                m.id,
                m.conversation_id,
                m.sender_uuid,
                m.receiver_uuid,
                m.message_text,
                m.message_type,
                (m.message_type = 'deleted') AS is_deleted,
                m.is_read,
                m.read_at,
                m.created_at,
                m.ciphertext,
                m.nonce,
                m.is_encrypted,
                m.is_vip,
                u.name as sender_name,
                u.profile_picture as sender_picture
            FROM messages m
            LEFT JOIN users u ON m.sender_uuid = u.uuid
            WHERE m.conversation_id = $1
            ORDER BY m.created_at DESC
            LIMIT $2 OFFSET $3
        `, [conversationId, limit, offset]);

        // Random-chat photo reveal rule applies here too (the inbox list already hides it).
        if (await shouldHideRandomPicture(pgPool, conversationId)) {
            for (const m of messages.rows) {
                if (String(m.sender_uuid) !== String(userId)) m.sender_picture = null;
            }
        }

        res.status(200).json({ messages: messages.rows.reverse() }); // Reverse to show oldest first

    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/messages/vip-pack - 10 coins for 4 VIP messages, only while the female recipient hasn't replied.
router.post('/vip-pack', authenticate, async (req, res) => {
    try {
        if (!isPositiveInt(req.body?.conversationId)) return res.status(400).json({ error: 'conversationId required' });
        const conversationId = parseInt(req.body.conversationId, 10);
        let senderId = req.user.id;
        if (/^\d+$/.test(String(senderId))) {
            const row = await pgPool.query('SELECT uuid FROM users WHERE id = $1', [senderId]);
            if (!row.rows.length) return res.status(404).json({ error: 'User not found' });
            senderId = row.rows[0].uuid;
        }
        // Never charge coins for a conversation the send path will refuse (blocked either way)
        const { rows: [convRow] } = await pgPool.query(
            'SELECT user1_uuid, user2_uuid FROM conversations WHERE id = $1 AND (user1_uuid = $2 OR user2_uuid = $2)',
            [conversationId, senderId]
        );
        if (!convRow) return res.status(403).json({ error: 'Access denied' });
        const vipOther = String(convRow.user1_uuid) === String(senderId) ? convRow.user2_uuid : convRow.user1_uuid;
        if (await blockService.isBlockedEitherWay(pgPool, redisClient, senderId, vipOther)) {
            return res.status(403).json({ error: 'Access denied' });
        }
        const result = await chatRules.buyVipPack({
            pgPool, redis: redisClient, conversationId, senderId,
        });
        if (!result.ok) {
            const { ok, status, ...body } = result;
            return res.status(status).json(body);
        }
        if (io) io.to(`user:${senderId}`).emit('coins:updated', { balance: result.balance });
        res.json({ credits: result.credits, balance: result.balance });
    } catch (error) {
        console.error('VIP pack error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/messages/send - Send a message
// Message content must be encrypted by the client.
router.post('/send', authenticate, async (req, res) => {
    try {
        const { conversationId: rawConversationId, receiverId, messageText, messageType = 'text', ciphertext = null, nonce = null } = req.body || {};
        const rawSenderId = req.user.id;
        const isEncrypted = !!(ciphertext && nonce);
        const encryptionError = encryptedMessageError({ ciphertext, nonce, body: messageText });
        if (encryptionError) return res.status(400).json({ code: 'ENCRYPTION_REQUIRED', error: encryptionError });

        // Shape/size checks first - nothing below should ever see a non-string or an oversized payload.
        if (!isPositiveInt(rawConversationId)) return res.status(400).json({ error: 'Missing required fields' });
        const conversationId = parseInt(rawConversationId, 10);
        if (typeof messageType !== 'string' || !ALLOWED_MESSAGE_TYPES.has(messageType)) {
            return res.status(400).json({ error: 'Invalid message type' });
        }
        if (messageText != null && typeof messageText !== 'string') return res.status(400).json({ error: 'Invalid message' });

        // Resolve integer session id > UUID (old sessions store integer pk)
        let senderId = rawSenderId;
        if (/^\d+$/.test(String(rawSenderId))) {
            const row = await pgPool.query('SELECT uuid FROM users WHERE id = $1', [rawSenderId]);
            if (!row.rows.length) return res.status(404).json({ error: 'Sender not found' });
            senderId = row.rows[0].uuid;
        }

        // Resolve integer receiverId > UUID (old frontend state may hold integer other_user_id)
        let resolvedReceiverId = receiverId;
        if (receiverId && /^\d+$/.test(String(receiverId))) {
            const row = await pgPool.query('SELECT uuid FROM users WHERE id = $1', [receiverId]);
            if (!row.rows.length) return res.status(404).json({ error: 'Receiver not found' });
            resolvedReceiverId = row.rows[0].uuid;
        }

        if (!receiverId) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Verify user is part of conversation
        const conversation = await pgPool.query(
            'SELECT * FROM conversations WHERE id = $1 AND (user1_uuid = $2 OR user2_uuid = $2)',
            [conversationId, senderId]
        );

        if (conversation.rows.length === 0) {
            return res.status(403).json({ error: 'Access denied' });
        }

        // Receiver must be the other member of this conversation, and not blocked either way
        const convo = conversation.rows[0];
        const otherMember = String(convo.user1_uuid) === String(senderId) ? convo.user2_uuid : convo.user1_uuid;
        if (String(otherMember) !== String(resolvedReceiverId) ||
            // [lines ~410-412 cut off in the photo; reconstructed below]
            (await blockService.isBlockedEitherWay(pgPool, redisClient, senderId, resolvedReceiverId))) {
            return res.status(403).json({ error: 'Access denied' });
        }

        // Free-message allowance: 2 free to a female until she replies, then VIP credits only.
        // The allowance check (COUNT of prior messages) and the insert that counts toward it must
        // be serialized per conversation, or two near-simultaneous sends can both read the same
        // count and both slip past the free-tier cap. An advisory lock on the conversation id
        // forces concurrent senders in the same conversation to queue instead of racing.
        // If the random-chat lookup fails we must not fall through as "not a random chat":
        // that would skip the free-message cap. Refuse the send instead and let the client retry.
        let randomThread;
        try {
            randomThread = await randomChat.getThread(pgPool, redisClient, conversationId);
        } catch (err) {
            console.error('[messages/send] random-chat lookup failed:', err.message);
            return res.status(503).json({ error: 'Temporarily unavailable, please try again' });
        }
        const client = await pgPool.connect();
        let rule;
        let message;
        let hideSenderPicture = false;
        let premiumCharge = null;
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock($1)', [conversationId]);
            rule = await chatRules.checkSend({
                pgPool: client, redis: redisClient, conversationId, senderId, receiverId: resolvedReceiverId,
                randomThread,
            });
            if (!rule.ok) {
                await client.query('ROLLBACK');
                const { ok, ...body } = rule;
                return res.status(402).json(body);
            }

            // Owner decision 3: a message to an earner with premium messages on is paid BEFORE it is
            // delivered - debit, earner credit and the message commit together, or nothing does.
            // VIP messages were already paid through the VIP pack. Rows locked in uuid order (no deadlock
            // between two users messaging each other).
            premiumCharge = null;
            if (!rule.vip) {   // Review this redundant assignment: "premiumCharge" already holds the assigned value along all execution paths.
                const { rows: parties } = await client.query(
                    `SELECT uuid, coin_balance, coin_hold, premium_messages, is_earner, earner_tier
                     FROM users WHERE uuid = ANY($1::uuid[])
                     ORDER BY uuid FOR UPDATE`,
                    [[senderId, resolvedReceiverId]]
                );
                const payer = parties.find(p => String(p.uuid) === String(senderId));
                const earner = parties.find(p => String(p.uuid) === String(resolvedReceiverId));
                if (earner?.premium_messages && earner.is_earner && payer) {
                    const msgPaise = Number(getTier(earner.earner_tier)?.messagePaisePerMsg);
                    if (!Number.isFinite(msgPaise) || msgPaise < 0) {
                        await client.query('ROLLBACK');
                        console.error(`[messages/send] invalid messagePaisePerMsg for tier ${earner.earner_tier}: ${msgPaise}`);
                        return res.status(503).json({ error: 'Messaging is temporarily unavailable, please try again' });
                    }
                    const spendable = Number(payer.coin_balance) - Number(payer.coin_hold);
                    if (!(spendable >= PREMIUM_MSG.COINS_PER_MSG)) {   // Use the opposite operator (<) instead.
                        await client.query('ROLLBACK');
                        return res.status(402).json({
                            code: 'PREMIUM_MESSAGE_NO_COINS',
                            error: `Messages to this user cost ${PREMIUM_MSG.COINS_PER_MSG} coin. Top up to send.`,
                            price: PREMIUM_MSG.COINS_PER_MSG,
                            balance: Math.max(0, spendable),
                        });
                    }
                    premiumCharge = { msgPaise };
                }
            }

            // Insert message - store ciphertext if encrypted, placeholder text otherwise
            const result = await client.query(
                `INSERT INTO messages (conversation_id, sender_uuid, receiver_uuid, message_text, message_type, ciphertext, nonce, is_encrypted, is_vip, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
                 RETURNING *`,
                [conversationId, senderId, resolvedReceiverId,
                    isEncrypted ? '[E2EE message]' : messageText,
                    messageType, isEncrypted ? ciphertext : null, isEncrypted ? nonce : null, isEncrypted, rule.vip]
            );
            message = result.rows[0];

            // Same transaction as the insert, so a failure here can't leave a saved message behind a 500.
            await client.query('UPDATE conversations SET last_message_at = NOW() WHERE id = $1', [conversationId]);

            if (premiumCharge) {
                const ref = `message:${message.id}`;
                const debit = await client.query(
                    `UPDATE users SET coin_balance = coin_balance - $2
                     WHERE uuid = $1 AND coin_balance - coin_hold >= $2
                     RETURNING coin_balance`,
                    [senderId, PREMIUM_MSG.COINS_PER_MSG]
                );
                if (debit.rowCount !== 1) throw new Error('premium message: payer balance changed under lock');
                await client.query(
                    `INSERT INTO coin_ledger (user_uuid, change, reason, balance_after, from_user_uuid, reference_id)
                     VALUES ($1, $2, 'premium_message', $3, $4, $5)`,
                    [senderId, -PREMIUM_MSG.COINS_PER_MSG, debit.rows[0].coin_balance, resolvedReceiverId, ref]
                );
                const credit = await client.query(
                    `UPDATE users SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $1
                     WHERE uuid = $2 RETURNING earner_wallet_paise`,
                    [premiumCharge.msgPaise, resolvedReceiverId]
                );
                if (credit.rowCount !== 1) throw new Error('premium message: earner not found');
                await client.query(
                    `INSERT INTO earner_wallet_ledger (user_uuid, change, reason, balance_after, reference_id)
                     VALUES ($1, $2, 'premium_message', $3, $4)`,
                    [resolvedReceiverId, premiumCharge.msgPaise, credit.rows[0].earner_wallet_paise, ref]
                );
                premiumCharge.payerBalance = debit.rows[0].coin_balance;
                premiumCharge.earnerBalance = credit.rows[0].earner_wallet_paise;
            }

            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK').catch(rbErr => console.error('[messages/send] rollback failed:', rbErr.message));
            // checkSend already spent a paid VIP credit in Redis; the message never saved, so give it back.
            if (rule?.vip) {
                await chatRules.refundCredit(redisClient, conversationId, senderId).catch(refundErr =>
                    console.error(`[messages/send] VIP credit refund FAILED conv=${conversationId} sender=${senderId}:`, refundErr.message));
            }
            throw err;
        } finally {
            client.release();
        }

        chatRules.markReplied(redisClient, senderId, conversationId).catch(() => {});
        let hideSenderPicture = false;
        if (randomThread) {
            randomChat.onMessage(pgPool, redisClient, randomThread, senderId)
                .catch(err => console.error('[random-chat] onMessage:', err.message));
            // The message is already committed: a failed count must not turn into a 500 (the client would
            // retry and double-send). Fall back to hiding the photo, the safe side of the reveal rule.
            try {
                const { rows: [mc] } = await pgPool.query('SELECT COUNT(*)::int AS n FROM messages WHERE conversation_id = $1', [conversationId]);
                hideSenderPicture = (mc?.n ?? 0) < FREE_CHAT_CONFIG.REVEAL_MSGS;
            } catch (err) {
                console.error('[messages/send] reveal count failed:', err.message);
                hideSenderPicture = true;
            }
        }
        if (rule.awaitingReply) chatRules.markAwaitingReply(redisClient, resolvedReceiverId, conversationId).catch(() => {});
        traceMessage('message-saved', {
            conversationId,
            messageId: message.id,
            senderId,
            receiverId: resolvedReceiverId,
            messageType,
        });

        // Emit real-time message via Socket.IO (sender info already in session - no extra DB query)
        if (io) {
            try {
                const fullMessage = {
                    ...message,
                    sender_name: req.user.name,
                    sender_picture: hideSenderPicture ? null : (req.user.profile_picture || null),
                };
                traceMessage('emit-receive_message', {
                    conversationId,
                    messageId: message.id,
                    senderId,
                    receiverId: resolvedReceiverId,
                    room: `user:${resolvedReceiverId}`,
                });
                io.to(`user:${resolvedReceiverId}`).emit('receive_message', {
                    conversationId,
                    message: fullMessage
                });
            } catch (emitErr) {
                // Saved already; the receiver will see it on their next fetch.
                console.error('[messages/send] socket emit failed:', emitErr.message);
            }
        }

        // Premium message was charged inside the send transaction above - tell both sides.
        if (premiumCharge && io) {
            io.to(`user:${senderId}`).emit('coins:updated', { balance: premiumCharge.payerBalance });
            io.to(`user:${resolvedReceiverId}`).emit('wallet:earned', {
                amount: premiumCharge.msgPaise,
                reason: 'premium_message',
                balance: premiumCharge.earnerBalance,
            });
        }

        res.status(201).json({ message });

        // Push notification for offline receivers - fire-and-forget
        if (redisClient) {
            presence.isOnline(redisClient, resolvedReceiverId).then(async (isOnline) => {
                if (isOnline) return; // already received via socket
                const senderName = req.user.name || 'Someone';
                await pushService.sendPush(
                    resolvedReceiverId,
                    'new_message',
                    `New message from ${senderName}`,
                    isEncrypted ? 'You have a new encrypted message' : (messageText?.slice(0, 80) || 'New message'),
                    { screen: 'messages', conversationId: String(conversationId) },
                    { actorId: senderId, redis: redisClient }
                );
            }).catch(err => console.error('[messages/push] non-fatal:', err.message));
        }

    } catch (error) {
        console.error('Send message error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /api/messages/:messageId/read - Mark message as read
router.put('/:messageId/read', authenticate, async (req, res) => {
    try {
        if (!isPositiveInt(req.params.messageId)) return res.status(404).json({ error: 'Message not found' });
        const messageId = parseInt(req.params.messageId, 10);
        const userId = req.user.id;

        // Update message (keep the original read time on repeat calls)
        const result = await pgPool.query(`
            UPDATE messages
            SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
            WHERE id = $1 AND receiver_uuid = $2
            RETURNING *
        `, [messageId, userId]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Message not found' });
        }

        // No read receipt to someone who is blocked either way
        if (io && !(await blockService.isBlockedEitherWay(pgPool, redisClient, userId, result.rows[0].sender_uuid))) {
            io.to(`user:${result.rows[0].sender_uuid}`).emit('message_read_receipt', {
                messageId,
                conversationId: result.rows[0].conversation_id,
                readAt: result.rows[0].read_at
            });
        }

        res.status(200).json({ message: result.rows[0] });
    } catch (error) {
        console.error('Mark read error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/messages/typing - Update typing indicator
router.post('/typing', authenticate, async (req, res) => {
    try {
        const { conversationId: rawConvId, isTyping: rawTyping } = req.body || {};
        const userId = req.user.id;
        if (!isPositiveInt(rawConvId)) return res.status(400).json({ error: 'Invalid conversation id' });
        const conversationId = parseInt(rawConvId, 10);
        const isTyping = !!rawTyping;

        // Emit typing indicator via Socket.IO
        if (io) {
            const conversation = await pgPool.query(
                'SELECT user1_uuid, user2_uuid FROM conversations WHERE id = $1 AND (user1_uuid = $2 OR user2_uuid = $2)',
                [conversationId, userId]
            );

            if (conversation.rows.length > 0) {
                const otherUserId = String(conversation.rows[0].user1_uuid) === String(userId)
                    ? conversation.rows[0].user2_uuid
                    : conversation.rows[0].user1_uuid;
                if (await blockService.isBlockedEitherWay(pgPool, redisClient, userId, otherUserId)) {
                    return res.status(200).json({ success: true });
                }

                io.to(`user:${otherUserId}`).emit('user_typing', {
                    conversationId,
                    userId,
                    isTyping,
                    userName: req.user.name
                });
            }
        }

        res.status(200).json({ success: true });
    } catch (error) {
        console.error('Typing indicator error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// DELETE /api/messages/conversations/:conversationId
router.delete('/conversations/:conversationId', authenticate, async (req, res) => {
    try {
        if (!isPositiveInt(req.params.conversationId)) return res.status(400).json({ error: 'Invalid conversation id' });
        const conversationId = parseInt(req.params.conversationId, 10);
        const { rows: [conversation] } = await pgPool.query(
            `DELETE FROM conversations
             WHERE id = $1 AND (user1_uuid = $2 OR user2_uuid = $2)
             RETURNING id, user1_uuid, user2_uuid`,
            [conversationId, req.user.id]
        );
        if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
        for (const userId of [conversation.user1_uuid, conversation.user2_uuid]) {
            io?.to(`user:${userId}`).emit('conversation_wiped', { conversationId, reason: 'deleted' });
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Delete conversation error:', error);
        res.status(500).json({ error: 'Failed to delete chat' });
    }
});

// DELETE /api/messages/:messageId - Delete a message
router.delete('/:messageId', authenticate, async (req, res) => {
    try {
        if (!isPositiveInt(req.params.messageId)) return res.status(404).json({ error: 'Message not found or access denied' });
        const messageId = parseInt(req.params.messageId, 10);
        const userId = req.user.id;

        // Keep the row so deleting content cannot reset message caps or billing history.
        const result = await pgPool.query(
            `UPDATE messages m
             SET message_text = 'Message deleted', message_type = 'deleted',
                 ciphertext = NULL, nonce = NULL, is_encrypted = false
             WHERE m.id = $1 AND m.sender_uuid = $2
             RETURNING m.id, m.conversation_id, m.sender_uuid, m.receiver_uuid`,
            [messageId, userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Message not found or access denied' });
        }

        const message = result.rows[0];
        for (const participant of [message.sender_uuid, message.receiver_uuid]) {
            io?.to(`user:${participant}`).emit('message_deleted', {
                conversationId: message.conversation_id,
                messageId: message.id,
            });
        }

        res.status(200).json({ message: 'Message deleted' });
    } catch (error) {
        console.error('Delete message error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
