'use strict';

const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');
const { authenticate } = require('../middleware/authMiddleware');
const presence = require('../services/presence');
const blockService = require('../services/blockService');
const chatRules = require('../services/chatRules');
const matchStats = require('../services/matchStats');
const randomChat = require('../services/randomChat');
const mm = require('../services/matchmakingService');
const C = require('../config/matchV2');
const { FREE_CHAT_CONFIG } = require('../services/runtimeConfig');

let pgPool, redisClient;
router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLICY = 'free-chat-uniform-v1';

const randomLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: () => FREE_CHAT_CONFIG.RATE_PER_HOUR,
  keyGenerator: (req) => String(req.user?.id ?? 'anonymous'),
  message: { error: 'You\'ve started a lot of chats this hour. Try again a bit later.', code: 'RATE_LIMITED' },
  skipFailedRequests: true,
});

const langSet = (row) => new Set(
  [row?.language, ...(row?.languages || [])].filter(Boolean).map(l => String(l).trim().toLowerCase())
);

router.post('/', authenticate, randomLimiter, async (req, res) => {
  const payerId = String(req.user.id);
  if (!mm.isPayer(req.user.gender)) return res.status(403).json({ error: 'Random chat is for members starting a conversation', code: 'NOT_PAYER' });

  try {
    const online = await presence.listOnline(redisClient);
    const ids = online.filter(id => id !== payerId && UUID_RE.test(id));
    const noOne = () => res.status(404).json({ error: 'Nobody is free to chat right now. Try again in a minute.', code: 'NO_ONE_AVAILABLE' });
    if (!ids.length) return noOne();

    const [{ rows: [payer] }, blockedRaw] = await Promise.all([
      pgPool.query('SELECT language, languages FROM users WHERE uuid = $1', [payerId]),
      // Fails closed: without the block set a blocked pair could be matched into a new thread.
      blockService.getBlockedIds(pgPool, redisClient, payerId).catch(err => {
        console.error('[random-chat] block set unavailable:', err.message);
        return null;
      }),
    ]);
    if (!blockedRaw) return res.status(503).json({ error: 'Could not start a chat. Try again.' });
    const blocked = new Set([...blockedRaw].map(String));

    const { rows } = await pgPool.query(
      `SELECT u.uuid, u.name, u.gender, u.age, u.city, u.language, u.languages
       FROM users u
       WHERE u.uuid = ANY($1::uuid[])
         AND lower(u.gender) IN ('female', 'woman')
         AND u.account_status = 'active'
         AND (u.banned_until IS NULL OR u.banned_until < NOW())
         AND u.gender_suspended = false
         AND (u.age IS NULL OR u.age >= 18)
         AND (SELECT COUNT(DISTINCT sr.reporter_uuid) FROM safety_reports sr
              WHERE sr.reported_user_uuid = u.uuid AND sr.status <> 'dismissed'
              AND sr.created_at > NOW() - INTERVAL '30 days') < 3
         AND NOT EXISTS (SELECT 1 FROM random_chat_threads t
              WHERE t.payer_uuid = $2 AND t.earner_uuid = u.uuid
              AND t.created_at > NOW() - make_interval(days => $3))
         AND NOT EXISTS (SELECT 1 FROM conversations c
              WHERE (c.user1_uuid = u.uuid AND c.user2_uuid = $2)
                 OR (c.user2_uuid = u.uuid AND c.user1_uuid = $2))`,
      [ids, payerId, C.FREE_CHAT_CONFIG.REMATCH_DAYS]
    );

    const payerLangs = langSet(payer);
    let pool = rows.filter(r => !blocked.has(String(r.uuid)));
    if (payerLangs.size) pool = pool.filter(r => { const s = langSet(r); return !s.size || [...s].some(l => payerLangs.has(l)); });
    if (!pool.length) return noOne();

    const checks = await Promise.all(pool.map(async r => {
      const id = String(r.uuid);
      const [away, inCall, slots] = await Promise.all([
        chatRules.isAway(redisClient, id),
        redisClient.exists(`matchmaking:earner:active:${id}`).catch(() => 0),
        randomChat.activeSlots(redisClient, id),
      ]);
      return !away && !inCall && slots < FREE_CHAT_CONFIG.SLOTS;
    }));
    pool = pool.filter((_, i) => checks[i]);

    if (pool.length) {
      const stats = await matchStats.loadStats(pool.map(r => String(r.uuid))).catch(() => new Map());
      pool = pool.filter(r => {
        const s = stats.get(String(r.uuid));
        const a = Number(s?.chat_a) || 0, d = Number(s?.chat_d) || 0;
        return a + d < C.FREE_CHAT_CONFIG.MIN_SAMPLES || a / (a + d) >= C.FREE_CHAT_CONFIG.MIN_REPLY_RATE;
      });
    }
    if (!pool.length) return noOne();

    const pick = pool[Math.floor(Math.random() * pool.length)];
    const earnerId = String(pick.uuid);
    const [u1, u2] = payerId < earnerId ? [payerId, earnerId] : [earnerId, payerId];

    const { rows: [conv] } = await pgPool.query(
      `INSERT INTO conversations (user1_uuid, user2_uuid, created_at) VALUES ($1, $2, NOW())
       ON CONFLICT (user1_uuid, user2_uuid) DO UPDATE SET user1_uuid = EXCLUDED.user1_uuid
       RETURNING id`,
      [u1, u2]
    );
    const { rows: [thread] } = await pgPool.query(
      `INSERT INTO random_chat_threads (conversation_id, payer_uuid, earner_uuid)
       VALUES ($1, $2, $3) RETURNING id, payer_uuid, earner_uuid`,
      [conv.id, payerId, earnerId]
    );
    await Promise.all([
      randomChat.rememberThread(redisClient, conv.id, thread),
      randomChat.touchActive(redisClient, earnerId, thread.id),
    ]);

    logDecision(conv.id, payerId, pool, earnerId).catch(err => console.error('[random-chat] log:', err.message));

    res.status(201).json({
      conversationId: conv.id,
      random: true,
      otherUser: {
        id: earnerId, uuid: earnerId, name: pick.name, gender: pick.gender,
        age: pick.age, city: pick.city, profile_picture: null,
      },
    });
  } catch (err) {
    console.error('[random-chat]', err.message);
    res.status(500).json({ error: 'Could not start a chat. Try again.' });
  }
});

async function logDecision(conversationId, payerId, pool, chosenId) {
  const { rows: [d] } = await pgPool.query(
    `INSERT INTO match_decision (conversation_id, surface, payer_uuid, policy_version, supply_count, candidate_count)
     VALUES ($1, 'free_chat', $2, $3, $4, $5) RETURNING id`,
    [conversationId, payerId, POLICY, pool.length, pool.length]
  );
  const p = 1 / pool.length;
  const vals = [], params = [];
  pool.forEach((r, i) => {
    const o = i * 4;
    vals.push(`($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4})`);
    params.push(d.id, String(r.uuid), p, String(r.uuid) === chosenId);
  });
  await pgPool.query(
    `INSERT INTO match_candidate (decision_id, earner_uuid, propensity, rung) VALUES ${vals.join(',')}`,
    params
  );
}

module.exports = router;