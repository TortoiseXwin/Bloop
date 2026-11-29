const express = require('express');
const router = express.Router();
const push   = require('../services/pushService');
const blockService = require('../services/blockService');

let pgPool, redisClient;
router.setDependencies = (pool, redis) => {
    pgPool = pool;
    redisClient = redis;
    push.setDependencies(pool, redis);
};

const { authenticate } = require('../middleware/authMiddleware');

// GET /api/notifications
router.get('/', authenticate, async (req, res) => {
  try {
    const blocked = await blockService.getBlockedIds(pgPool, redisClient, req.user.id);
    const result = await pgPool.query(
      `SELECT n.id, n.type, n.from_user_uuid,
              COALESCE(n.message, '') AS text,
              n.is_read, n.created_at,
              u.name AS from_user_name,
              u.profile_picture AS from_user_picture
       FROM notifications n
       LEFT JOIN users u ON u.uuid = n.from_user_uuid
       WHERE n.user_uuid = $1
         AND (n.from_user_uuid IS NULL OR NOT (n.from_user_uuid::text = ANY($2::text[])))
       ORDER BY n.created_at DESC
       LIMIT 50`,
      [req.user.id, [...blocked]]
    );
    const unreadCount = result.rows.filter(r => !r.is_read).length;
    res.json({ notifications: result.rows, unreadCount });
  } catch (err) {
    console.error('Notifications fetch error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/notifications/read-all
router.put('/read-all', authenticate, async (req, res) => {
  try {
    await pgPool.query(
      `UPDATE notifications SET is_read = true WHERE user_uuid = $1 AND is_read = false`,
      [req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Read-all error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/notifications/:id/read  (numeric ids only, so a non-numeric path is never cast to an integer in SQL)
router.put('/:id(\\d{1,9})/read', authenticate, async (req, res) => {
  try {
    await pgPool.query(
      `UPDATE notifications SET is_read = true WHERE id = $1 AND user_uuid = $2`,
      [parseInt(req.params.id, 10), req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Read notification error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/notifications/vapid-public-key
// Returns the VAPID public key so the frontend can subscribe to push.
router.get('/vapid-public-key', (req, res) => {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return res.status(503).json({ error: 'Push notifications not configured' });
  res.json({ publicKey: key });
});

// POST /api/notifications/device-token
// Saves or updates the caller's FCM or web-push token.
// For platform='web', also stores in Redis for real-time call push delivery.
router.post('/device-token', authenticate, async (req, res) => {
  const { token, platform } = req.body || {};
  if (!token || !platform) return res.status(400).json({ error: 'token and platform required' });
  if (!['fcm', 'web'].includes(platform)) return res.status(400).json({ error: 'platform must be fcm or web' });
  if (typeof token !== 'string' || token.length > 4096) return res.status(400).json({ error: 'Invalid token' });
  if (platform === 'web') {
    // The server later POSTs to the subscription's endpoint, so it must be a real browser push service
    let sub = null;
    try { sub = JSON.parse(token); } catch { /* rejected just below */ }
    if (!push.isAllowedPushSubscription(sub)) return res.status(400).json({ error: 'Invalid web push subscription' });
  }

  try {
    await pgPool.query(
      `INSERT INTO device_tokens(user_uuid, token, platform, created_at, updated_at)
       VALUES($1, $2, $3, NOW(), NOW())
       ON CONFLICT (user_uuid, platform)
       DO UPDATE SET token = EXCLUDED.token, updated_at = NOW()`,
      [req.user.id, token, platform]
    );
    // Dual-write to Redis for low-latency call push delivery
    if (platform === 'web' && redisClient) {
      let sub;
      try { sub = JSON.parse(token); } catch { sub = null; }
      if (sub) await push.saveWebPushSub(req.user.id, sub, redisClient).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[notifications] device-token save error:', err);
    res.status(500).json({ error: 'Failed to save token' });
  }
});

// DELETE /api/notifications/device-token
// Removes the caller's push token (called on logout or permission revoked).
router.delete('/device-token', authenticate, async (req, res) => {
  const { platform } = req.body || {};
  try {
    const query = platform
      ? `DELETE FROM device_tokens WHERE user_uuid = $1 AND platform = $2`
      : `DELETE FROM device_tokens WHERE user_uuid = $1`;
    const params = platform ? [req.user.id, platform] : [req.user.id];
    await pgPool.query(query, params);
    if ((!platform || platform === 'web') && redisClient) {
      await push.removeWebPushSub(req.user.id, redisClient).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[notifications] device-token delete error:', err);
    res.status(500).json({ error: 'Failed to remove token' });
  }
});

// DELETE /api/notifications/:id — numeric only: this used to also swallow DELETE /host-online-alert
// (registered below it), which then failed with an integer-cast error.
router.delete('/:id(\\d{1,9})', authenticate, async (req, res) => {
  try {
    await pgPool.query(
      `DELETE FROM notifications WHERE id = $1 AND user_uuid = $2`,
      [parseInt(req.params.id, 10), req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Delete notification error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/notifications/host-online-alert
// Register this user to be notified when any host comes online.
// The registration expires in 12 hours and is cleared once the push fires.
router.post('/host-online-alert', authenticate, async (req, res) => {
  if (!redisClient) return res.status(503).json({ error: 'Not available' });
  try {
    // ZSET scored by registration time: each member expires 12 h after it signed up
    // (the go_live reader ignores/trims older scores). The key TTL is only a backstop
    // for when nobody re-registers.
    await redisClient.multi()
      .zAdd('host:notify:waitlist', { score: Date.now(), value: String(req.user.id) })
      .expire('host:notify:waitlist', 43200)
      .exec();
    res.json({ success: true });
  } catch (err) {
    console.error('[host-online-alert] register error:', err.message);
    res.status(500).json({ error: 'Failed to register' });
  }
});

// DELETE /api/notifications/host-online-alert
// Cancel a pending host-online notification request.
router.delete('/host-online-alert', authenticate, async (req, res) => {
  if (!redisClient) return res.status(503).json({ error: 'Not available' });
  try {
    await redisClient.zRem('host:notify:waitlist', String(req.user.id));
    res.json({ success: true });
  } catch (err) {
    console.error('[host-online-alert] cancel error:', err.message);
    res.status(500).json({ error: 'Failed to cancel' });
  }
});

module.exports = router;
