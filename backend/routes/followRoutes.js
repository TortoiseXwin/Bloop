const express = require('express');
const router = express.Router();
const blockService = require('../services/blockService');
const presence = require('../services/presence');
const mm = require('../services/matchmakingService');
const { verifiedSql } = require('../services/verificationService');
const { serializePublicSummary, viewerContext } = require('./profileRoutes');

let pgPool, redisClient, io;
router.setDependencies = (pool, redis, socketIo) => { pgPool = pool; redisClient = redis; io = socketIo; };

const { authenticate } = require('../middleware/authMiddleware');

// Follow is the single "follow / favorite" concept (user_follows, uuid pair PK).
// Blocked pairs (either direction) can't follow and are hidden from each other's lists.

// POST /api/follow/:userId
router.post('/:userId', authenticate, async (req, res) => {
  const followingId = req.params.userId;
  if (!blockService.isValidUserId(followingId)) return res.status(400).json({ error: 'Invalid user id' });
  if (followingId === req.user.id) return res.status(400).json({ error: 'Cannot follow yourself' });

  try {
    const [target, blocked] = await Promise.all([
      pgPool.query('SELECT is_earner FROM users WHERE uuid = $1', [followingId]),
      blockService.isBlockedEitherWay(pgPool, redisClient, req.user.id, followingId),
    ]);
    // A block looks exactly like a missing user — never reveal it.
    if (!target.rowCount || blocked) return res.status(404).json({ error: 'User not found' });

    const ins = await pgPool.query(
      `INSERT INTO user_follows(follower_uuid, following_uuid) VALUES($1,$2)
       ON CONFLICT (follower_uuid, following_uuid) DO NOTHING`,
      [req.user.id, followingId]
    );

    // Only a new follow notifies — re-follow / double-tap must not spam.
    if (ins.rowCount > 0) {
      // Payer following an earner is a strong positive matchmaking signal (was /calls/favorite).
      if (target.rows[0].is_earner && mm.isPayer(req.user.gender)) {
        mm.updateEarnerBehavioralScore(String(followingId), 1.0)
          .catch(err => console.error('[follow] behavioral score update failed:', err.message));
      }
      // The follow itself is committed; a failed notification must never fail the request.
      try {
        const text = `${req.user.name} started following you`;
        const notif = await pgPool.query(
          `INSERT INTO notifications(user_uuid, type, from_user_uuid, message)
           VALUES($1,'follow',$2,$3)
           RETURNING id, type, from_user_uuid, message AS text, is_read, created_at`,
          [followingId, req.user.id, text]
        );

        if (io && notif.rows[0]) {
          io.to(`user:${followingId}`).emit('notification:new', {
            ...notif.rows[0],
            message: text,
            from_user_name: req.user.name,
            from_user_picture: req.user.profile_picture ?? null,
          });
        }
      } catch (notifErr) {
        console.error('[follow] notification failed (non-fatal):', notifErr.message);
      }
    }

    res.json({ success: true, isFollowing: true });
  } catch (err) {
    console.error('Follow error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/follow/:userId
router.delete('/:userId', authenticate, async (req, res) => {
  const followingId = req.params.userId;
  if (!blockService.isValidUserId(followingId)) return res.status(400).json({ error: 'Invalid user id' });
  try {
    await pgPool.query(
      `DELETE FROM user_follows WHERE follower_uuid=$1 AND following_uuid=$2`,
      [req.user.id, followingId]
    );
    res.json({ success: true, isFollowing: false });
  } catch (err) {
    console.error('Unfollow error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/follow/ids — uuids of everyone I follow: { ids: [uuid] }
router.get('/ids', authenticate, async (req, res) => {
  try {
    const [result, blocked] = await Promise.all([
      pgPool.query(`SELECT following_uuid AS id FROM user_follows WHERE follower_uuid = $1`, [req.user.id]),
      blockService.getBlockedIds(pgPool, redisClient, req.user.id),
    ]);
    res.json({ ids: result.rows.map(r => String(r.id)).filter(id => !blocked.has(id)) });
  } catch (err) {
    console.error('Follow ids error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/follow/status/:userId
router.get('/status/:userId', authenticate, async (req, res) => {
  const targetId = req.params.userId;
  if (!blockService.isValidUserId(targetId)) return res.status(400).json({ error: 'Invalid user id' });
  try {
    if (await blockService.isBlockedEitherWay(pgPool, redisClient, req.user.id, targetId)) {
      return res.status(404).json({ error: 'User not found' });
    }
    const [followResult, countResult] = await Promise.all([
      pgPool.query(
        `SELECT 1 FROM user_follows WHERE follower_uuid=$1 AND following_uuid=$2`,
        [req.user.id, targetId]
      ),
      pgPool.query(
        `SELECT
           COUNT(*) FILTER (WHERE following_uuid=$1) AS follower_count,
           COUNT(*) FILTER (WHERE follower_uuid=$1) AS following_count
         FROM user_follows
         WHERE follower_uuid=$1 OR following_uuid=$1`,
        [targetId]
      ),
    ]);
    res.json({
      isFollowing: followResult.rowCount > 0,
      followerCount: parseInt(countResult.rows[0]?.follower_count || 0),
      followingCount: parseInt(countResult.rows[0]?.following_count || 0),
    });
  } catch (err) {
    console.error('Follow status error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Shared list query: `col` is the column holding the OTHER user's uuid.
async function listFollowRows(userId, direction, viewer) {
  const isGuest = viewer.isGuest;
  const [joinCol, whereCol] = direction === 'followers'
    ? ['follower_uuid', 'following_uuid']
    : ['following_uuid', 'follower_uuid'];
  const blocked = await blockService.getBlockedIds(pgPool, redisClient, userId);
  const result = await pgPool.query(
    `SELECT u.uuid AS id, u.uuid, u.name, u.gender, u.profile_picture, u.privacy_settings, u.show_online,
            u.gender_verified, ${verifiedSql('u.')} AS is_verified, u.is_earner,
            u.audio_available, u.video_available, u.chat_available,
            u.voice_intro_url, u.voice_intro_duration_sec,
            uf.created_at
       FROM user_follows uf
       JOIN users u ON u.uuid = uf.${joinCol}
      WHERE uf.${whereCol} = $1
        AND NOT (u.uuid::text = ANY($2::text[]))
      ORDER BY uf.created_at DESC
      LIMIT 50`,
    [userId, [...blocked]]
  );
  const online = await presence.batchIsOnline(redisClient, result.rows.map(r => String(r.id)));
  // Public summary = privacy masks, ghost mode, unverified teaser; then the follow fields.
  return result.rows.map(r => ({
    ...serializePublicSummary({ ...r, is_online: online.get(String(r.id)) === true }, viewer),
    created_at: r.created_at,
    // Voice intro: earners only, logged-in (non-guest) viewers only
    voice_intro_url:          (!isGuest && r.is_earner) ? (r.voice_intro_url ?? null) : null,
    voice_intro_duration_sec: (!isGuest && r.is_earner) ? (r.voice_intro_duration_sec ?? null) : null,
  }));
}

// GET /api/follow/followers — { followers: [{ id (uuid), name, profile_picture, is_verified, is_earner, is_online, ... }] }
router.get('/followers', authenticate, async (req, res) => {
  try {
    res.json({ followers: await listFollowRows(req.user.id, 'followers', await viewerContext(pgPool, req)) });
  } catch (err) {
    console.error('Followers list error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/follow/following — { following: [same shape] }
router.get('/following', authenticate, async (req, res) => {
  try {
    res.json({ following: await listFollowRows(req.user.id, 'following', await viewerContext(pgPool, req)) });
  } catch (err) {
    console.error('Following list error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
