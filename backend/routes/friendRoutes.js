const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');

let pgPool, redisClient;

router.setDependencies = (pool, redis) => {
  pgPool = pool;
  redisClient = redis;
};

const { authenticate } = require('../middleware/authMiddleware');
const presence = require('../services/presence');
const blockService = require('../services/blockService');
const { verifiedSql } = require('../services/verificationService');
const { serializePublicSummary, viewerContext } = require('./profileRoutes');
const leoProfanity = require('leo-profanity');
const { moderateMessage, detectContactInfo } = require('../utils/moderateMessage');

const MAX_REQUEST_MESSAGE_LEN = 300;
const MAX_LIST_ROWS = 200;
const isPositiveInt = (v) => /^\d{1,9}$/.test(String(v)) && Number(v) > 0;

// Blocked pairs (either direction) are invisible to each other: same response as a missing user.
const blockedArr = async (userId) => [...(await blockService.getBlockedIds(pgPool, redisClient, userId))];

// Request row: the other user's public summary + the request fields (id stays the request id).
const toRequestItem = (r, viewer) => ({
  ...serializePublicSummary(r, viewer),
  id: r.id,
  ...(r.sender_uuid ? { sender_uuid: r.sender_uuid } : { receiver_uuid: r.receiver_uuid }),
  status: r.status,
  message: r.message,
  created_at: r.created_at,
});

const friendsLimiter = rateLimit({
  max: 30,
  windowMs: 60 * 1000,
  keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
  message: { error: 'Too many requests, please slow down' },
  skipFailedRequests: true,
});

// POST /api/friends/request — Send friend request
router.post('/request', authenticate, async (req, res) => {
  const { receiverId, message } = req.body;
  const senderId = req.user.id;

  try {
    if (!receiverId) {
      return res.status(400).json({ error: 'Receiver ID is required' });
    }
    if (!blockService.isValidUserId(receiverId)) {
      return res.status(400).json({ error: 'Invalid receiver ID' });
    }
    if (senderId === receiverId) {
      return res.status(400).json({ error: 'Cannot send friend request to yourself' });
    }

    // The intro note is user content like a chat message: same size cap, profanity and contact-info rules.
    if (message !== undefined && message !== null && message !== '') {
      if (typeof message !== 'string') {
        return res.status(400).json({ error: 'Invalid message' });
      }
      if (message.length > MAX_REQUEST_MESSAGE_LEN) {
        return res.status(400).json({ error: `Message must be at most ${MAX_REQUEST_MESSAGE_LEN} characters` });
      }
      if (leoProfanity.check(message) || moderateMessage(message).flagged) {
        return res.status(400).json({ error: 'Your message contains content that violates our community guidelines.' });
      }
      if (detectContactInfo(message)) {
        return res.status(400).json({ error: 'Sharing phone numbers, links or other contact details is not allowed.', code: 'CONTACT_INFO_BLOCKED' });
      }
    }

    // Missing user and blocked pair look identical
    const [receiverRow, blocked] = await Promise.all([
      pgPool.query('SELECT 1 FROM users WHERE uuid = $1', [receiverId]),
      blockService.isBlockedEitherway(pgPool, redisClient, senderId, receiverId),
    ]);
    if (!receiverRow.rowCount || blocked) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check if request already exists
    const existingRequest = await pgPool.query(
      'SELECT id, status, sender_uuid FROM friend_requests WHERE (sender_uuid = $1 AND receiver_uuid = $2) OR (sender_uuid = $2 AND receiver_uuid = $1)',
      [senderId, receiverId]
    );
    if (existingRequest.rows.length > 0) {
      // Both directions can hold a row: an accepted/pending one in either wins over a stale rejected one.
      if (existingRequest.rows.some(r => r.status === 'accepted')) {
        return res.status(409).json({ error: 'You are already friends' });
      }
      if (existingRequest.rows.some(r => r.status === 'pending')) {
        return res.status(409).json({ error: 'Friend request already sent' });
      }

      // Reopen our own-direction row if there is one: re-pointing the other row would collide with it on the unique key.
      const request = existingRequest.rows.find(r => String(r.sender_uuid) === String(senderId)) || existingRequest.rows[0];
      // 'rejected' or 'cancelled' reopen by updating the existing row so the
      // unique constraint on (sender_uuid, receiver_uuid) is never violated.
      if (request.status === 'rejected' || request.status === 'cancelled') {
        const updated = await pgPool.query(
          `UPDATE friend_requests
           SET sender_uuid = $1, receiver_uuid = $2, status = 'pending',
               message = $3, updated_at = NOW()
           WHERE id = $4 AND status IN ('rejected', 'cancelled')
           RETURNING id, sender_uuid, receiver_uuid, status, message, created_at`,
          [senderId, receiverId, message || null, request.id]
        );
        if (!updated.rowCount) {
          return res.status(409).json({ error: 'Friend request already sent' });
        }
        require('../emitter').emitFriendRequest(receiverId, {
          requestId: updated.rows[0].id,
          senderId,
          senderName: req.user.name,
          senderPicture: req.user.profile_picture || null,
        });
        return res.status(201).json({
          message: 'Friend request sent successfully',
          request: updated.rows[0],
        });
      }
    }

    // No prior request: create fresh
    const result = await pgPool.query(
      `INSERT INTO friend_requests (sender_uuid, receiver_uuid, message, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'pending', NOW(), NOW())
       RETURNING id, sender_uuid, receiver_uuid, status, message, created_at`,
      [senderId, receiverId, message || null]
    );

    require('../emitter').emitFriendRequest(receiverId, {
      requestId: result.rows[0].id,
      senderId,
      senderName: req.user.name,
      senderPicture: req.user.profile_picture || null,
    });

    res.status(201).json({
      message: 'Friend request sent successfully',
      request: result.rows[0],
    });
  } catch (error) {
    // Two simultaneous sends (or a reopen racing an insert) hit the (sender, receiver) unique key.
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Friend request already sent' });
    }
    console.error('Send friend request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/friends/requests/received — Get received friend requests
router.get('/requests/received', authenticate, async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await pgPool.query(
      `SELECT fr.id, fr.sender_uuid, fr.status, fr.message, fr.created_at,
              u.uuid, u.name, u.age, u.gender, u.profile_picture, u.bio, u.location,
              u.privacy_settings, u.gender_verified, u.is_earner, ${verifiedSql('u.')} AS is_verified
       FROM friend_requests fr
       JOIN users u ON fr.sender_uuid = u.uuid
       WHERE fr.receiver_uuid = $1 AND fr.status = 'pending'
         AND NOT (fr.sender_uuid::text = ANY($2::text[]))
       ORDER BY fr.created_at DESC
       LIMIT ${MAX_LIST_ROWS}`,
      [userId, await blockedArr(userId)]
    );
    const viewer = await viewerContext(pgPool, req);
    res.status(200).json({ requests: result.rows.map(r => toRequestItem(r, viewer)) });
  } catch (error) {
    console.error('Get received requests error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/friends/requests/sent — Get sent friend requests
router.get('/requests/sent', authenticate, async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await pgPool.query(
      `SELECT fr.id, fr.receiver_uuid, fr.status, fr.message, fr.created_at,
              u.uuid, u.name, u.age, u.gender, u.profile_picture, u.bio, u.location,
              u.privacy_settings, u.gender_verified, u.is_earner, ${verifiedSql('u.')} AS is_verified
       FROM friend_requests fr
       JOIN users u ON fr.receiver_uuid = u.uuid
       WHERE fr.sender_uuid = $1 AND fr.status = 'pending'
         AND NOT (fr.receiver_uuid::text = ANY($2::text[]))
       ORDER BY fr.created_at DESC
       LIMIT ${MAX_LIST_ROWS}`,
      [userId, await blockedArr(userId)]
    );
    const viewer = await viewerContext(pgPool, req);
    res.status(200).json({ requests: result.rows.map(r => toRequestItem(r, viewer)) });
  } catch (error) {
    console.error('Get sent requests error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/friends/request/:id/accept — Accept friend request
router.put('/request/:id/accept', authenticate, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  if (!isPositiveInt(id)) return res.status(404).json({ error: 'Friend request not found' });
  try {
    // Verify the request exists and is for this user
    const requestCheck = await pgPool.query(
      'SELECT sender_uuid, receiver_uuid FROM friend_requests WHERE id = $1 AND receiver_uuid = $2 AND status = $3',
      [id, userId, 'pending']
    );
    if (requestCheck.rows.length === 0 ||
        await blockService.isBlockedEitherway(pgPool, redisClient, userId, requestCheck.rows[0].sender_uuid)) {
      return res.status(404).json({ error: 'Friend request not found' });
    }

    // Accept the request still guarded by owner + pending, so a cancel/reject that landed in between wins
    const result = await pgPool.query(
      `UPDATE friend_requests
       SET status = 'accepted', updated_at = NOW()
       WHERE id = $1 AND receiver_uuid = $2 AND status = 'pending'
       RETURNING id, sender_uuid, receiver_uuid, status, updated_at`,
      [id, userId]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Friend request not found' });

    const senderId = requestCheck.rows[0].sender_uuid;
    const emitter = require('../emitter');
    emitter.emitFriendRequestResponse(senderId, {
      requestId: Number.parseInt(id, 10),
      status: 'accepted',
      responderId: userId,
      responderName: req.user.name,
    });

    // Notify both parties so they can join each other's status-watcher rooms
    // and update UI state without polling.
    emitter.emitFriendAccepted(senderId, userId, {
      requestId: Number.parseInt(id, 10),
      userIdA: senderId,
      userIdB: userId,
    });

    res.status(200).json({
      message: 'Friend request accepted',
      request: result.rows[0],
    });
  } catch (error) {
    console.error('Accept friend request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/friends/request/:id/reject — Reject friend request
router.put('/request/:id/reject', authenticate, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  if (!isPositiveInt(id)) return res.status(404).json({ error: 'Friend request not found' });
  try {
    // Verify the request exists and is for this user
    const requestCheck = await pgPool.query(
      'SELECT sender_uuid, receiver_uuid FROM friend_requests WHERE id = $1 AND receiver_uuid = $2 AND status = $3',
      [id, userId, 'pending']
    );
    if (requestCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Friend request not found' });
    }

    // Reject the request
    const result = await pgPool.query(
      `UPDATE friend_requests
       SET status = 'rejected', updated_at = NOW()
       WHERE id = $1 AND receiver_uuid = $2 AND status = 'pending'
       RETURNING id, sender_uuid, receiver_uuid, status, updated_at`,
      [id, userId]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Friend request not found' });

    require('../emitter').emitFriendRequestResponse(requestCheck.rows[0].sender_uuid, {
      requestId: Number.parseInt(id, 10),
      status: 'rejected',
      responderId: userId,
    });

    res.status(200).json({
      message: 'Friend request rejected',
      request: result.rows[0],
    });
  } catch (error) {
    console.error('Reject friend request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/friends/request/:id — Cancel sent friend request
router.delete('/request/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  if (!isPositiveInt(id)) return res.status(404).json({ error: 'Friend request not found' });
  try {
    // Cancel: remove the still-pending row. (friend_requests.status CHECK has no 'cancelled' value, so the
    // old UPDATE... SET status='cancelled' failed with a constraint violation on every call.)
    const cancelled = await pgPool.query(
      `DELETE FROM friend_requests
       WHERE id = $1 AND sender_uuid = $2 AND status = 'pending'
       RETURNING id`,
      [id, userId]
    );
    if (!cancelled.rowCount) {
      return res.status(404).json({ error: 'Friend request not found' });
    }
    res.status(200).json({ message: 'Friend request cancelled' });
  } catch (error) {
    console.error('Cancel friend request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/friends — Get all friends (accepted requests)
router.get('/', authenticate, friendsLimiter, async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await pgPool.query(
      `SELECT DISTINCT
         CASE WHEN fr.sender_uuid = $1 THEN u2.uuid ELSE u1.uuid END AS id,
         CASE WHEN fr.sender_uuid = $1 THEN u2.uuid ELSE u1.uuid END AS friend_id,
         CASE WHEN fr.sender_uuid = $1 THEN u2.name ELSE u1.name END AS name,
         CASE WHEN fr.sender_uuid = $1 THEN u2.age ELSE u1.age END AS age,
         CASE WHEN fr.sender_uuid = $1 THEN u2.gender ELSE u1.gender END AS gender,
         CASE WHEN fr.sender_uuid = $1 THEN u2.profile_picture ELSE u1.profile_picture END AS profile_picture,
         CASE WHEN fr.sender_uuid = $1 THEN u2.bio ELSE u1.bio END AS bio,
         CASE WHEN fr.sender_uuid = $1 THEN u2.location ELSE u1.location END AS location,
         CASE WHEN fr.sender_uuid = $1 THEN u2.show_online ELSE u1.show_online END AS show_online,
         CASE WHEN fr.sender_uuid = $1 THEN u2.privacy_settings ELSE u1.privacy_settings END AS privacy_settings,
         CASE WHEN fr.sender_uuid = $1 THEN u2.gender_verified ELSE u1.gender_verified END AS gender_verified,
         CASE WHEN fr.sender_uuid = $1 THEN u2.is_earner ELSE u1.is_earner END AS is_earner,
         CASE WHEN fr.sender_uuid = $1 THEN ${verifiedSql('u2.')} ELSE ${verifiedSql('u1.')} END AS is_verified,
         fr.updated_at AS friends_since,
         fr.message AS connection_message
       FROM friend_requests fr
       JOIN users u1 ON fr.sender_uuid = u1.uuid
       JOIN users u2 ON fr.receiver_uuid = u2.uuid
       WHERE (fr.sender_uuid = $1 OR fr.receiver_uuid = $1)
         AND fr.status = 'accepted'
         AND NOT (fr.sender_uuid::text = ANY($2::text[]))
         AND NOT (fr.receiver_uuid::text = ANY($2::text[]))
       ORDER BY fr.updated_at DESC`,
      [userId, await blockedArr(userId)]
    );

    // Enrich friends with real-time presence (global:online ZSET) + last active via MGET
    const visible = result.rows.filter(f => f.show_online !== false);
    const hidden = result.rows.filter(f => f.show_online === false);
    let friends;

    if (visible.length === 0) {
      friends = hidden.map(f => ({ ...f, is_online: false, last_active: null }));
    } else {
      const lastActKeys = visible.map(f => `user_status:${f.id}:last_active`);
      // Presence is a nicety: if Redis is down the list still loads, everyone shown offline.
      let onlineMap = new Map();
      let lastActVals = [];
      try {
        [onlineMap, lastActVals] = await Promise.all([
          presence.batchIsOnline(redisClient, visible.map(f => f.id)),
          redisClient.mGet(lastActKeys),
        ]);
      } catch (presenceErr) {
        console.error('[friends] presence lookup failed:', presenceErr.message);
      }

      const enriched = visible.map((friend, i) => ({
        ...friend,
        is_online: onlineMap.get(String(friend.id)) === true,
        last_active: lastActVals[i] || null,
      }));

      friends = [
        ...enriched,
        ...hidden.map(f => ({ ...f, is_online: false, last_active: null })),
      ];
    }

    const viewer = await viewerContext(pgPool, req);
    res.status(200).json({
      friends: friends.map(f => ({
        ...serializePublicSummary(f, viewer),
        friend_id: f.friend_id,
        friends_since: f.friends_since,
        connection_message: f.connection_message,
      })),
    });
  } catch (error) {
    console.error('Get friends error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/friends/:friendId — Remove friend
router.delete('/:friendId', authenticate, async (req, res) => {
  const { friendId } = req.params;
  const userId = req.user.id;
  if (!blockService.isValidUserId(friendId)) return res.status(404).json({ error: 'Friendship not found' });
  try {
    // Delete the friendship (works both ways)
    const result = await pgPool.query(
      `DELETE FROM friend_requests
       WHERE ((sender_uuid = $1 AND receiver_uuid = $2) OR (sender_uuid = $2 AND receiver_uuid = $1))
         AND status = 'accepted'
       RETURNING id`,
      [userId, friendId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Friendship not found' });
    }

    // friendId is a uuid; parseInt() would turn it into NaN / a wrong prefix number
    require('../emitter').emitFriendRemoved(userId, friendId, {
      userIdA: userId,
      userIdB: friendId,
    });

    res.status(200).json({ message: 'Friend removed successfully' });
  } catch (error) {
    console.error('Remove friend error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
