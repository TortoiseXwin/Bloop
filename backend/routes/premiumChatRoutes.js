'use strict';

// premiumChatRoutes.js — production-ready premium 1:1 paid messaging.
//
// Economy rules enforced here:
//   1 payer-to-earner premium message = 1 coin = 50 paise = 500 micropaise (gross).
//   Earner share is tier-based (micropaise), credited to wallet balance in whole paise.
//   FIFO coin-lot expiry enforced via coin_lots table.
//   All coin arithmetic is integer-only. No floats.
//   All DB writes for one premium send happen in a single atomic transaction.

const express = require('express');
const router  = express.Router();

const pcs               = require('../services/premiumChatService');
const pushService       = require('../services/pushService');
const blockService      = require('../services/blockService');
const { encryptedMessageError } = require('../utils/encryptedMessage');
const { withTransaction } = require('../services/idempotencyService');

const EARNER_GENDERS = new Set(['female', 'woman']);
const PAYER_GENDERS  = new Set(['male',   'man']);

let pgPool, redisClient, io;
router.setDependencies = (pool, redis, socketIo) => {
  pgPool = pool; redisClient = redis; io = socketIo;
  pushService.setDependencies(pool, redis);
};

// Blocked uuids (either direction) as a text[] param for "NOT (x::text = ANY($n))" filters.
async function blockedArr(userId) {
  return [...await blockService.getBlockedIds(pgPool, redisClient, userId)];
}

// Voice intro is shown to logged-in (non-guest) viewers only.
function voiceIntro(req, row) {
  if (req.isGuest) return { voice_intro_url: null, voice_intro_duration_sec: null };
  return {
    voice_intro_url:          row.voice_intro_url ?? null,
    voice_intro_duration_sec: row.voice_intro_duration_sec ?? null,
  };
}

// True when the caller participates in the thread AND the pair is not blocked either way.
async function threadAccessible(threadId, userId) {
  const { rows: [t] } = await pgPool.query(
    `SELECT payer_uuid, earner_uuid FROM premium_chat_threads
      WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)
        AND NOT (payer_deleted_at IS NOT NULL AND earner_deleted_at IS NOT NULL)`,
    [threadId, userId]
  );
  if (!t) return false;
  const other = String(t.payer_uuid) === String(userId) ? t.earner_uuid : t.payer_uuid;
  return !(await blockService.isBlockedEitherWay(pgPool, redisClient, userId, other));
}

const { authenticate } = require('../middleware/authMiddleware');

// ── Role helpers ─────────────────────────────────────────────────────────────

function isEarner(gender) { return EARNER_GENDERS.has((gender || '').toLowerCase()); }
function isPayer(gender)  { return PAYER_GENDERS.has((gender || '').toLowerCase()); }

// ── Structured logging ───────────────────────────────────────────────────────

function trace(event, data) {
  if (process.env.MESSAGE_TRACE === '1') console.log(`[message-trace] ${event}`, data);
}

// ── Internal helpers ─────────────────────────────────────────────────────────

function messageContent(message) {
  const deleted = Boolean(message.deleted_at);
  return {
    body: deleted ? null : message.body,
    ciphertext: deleted ? null : message.ciphertext,
    nonce: deleted ? null : message.nonce,
    is_encrypted: deleted ? false : message.is_encrypted,
    is_deleted: deleted,
  };
}

async function clearThreadForEveryone(threadId, userId, removeThread) {
  return withTransaction(pgPool, async client => {
    const { rows: [thread] } = await client.query(
      `SELECT id, payer_uuid, earner_uuid FROM premium_chat_threads
        WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2) FOR UPDATE`,
      [threadId, userId]
    );
    if (!thread) return null;
    await client.query(
      `UPDATE premium_chat_messages
          SET deleted_at = COALESCE(deleted_at, NOW()), body = '[deleted]',
              ciphertext = NULL, nonce = NULL, is_encrypted = false
        WHERE thread_id = $1`,
      [threadId]
    );
    if (removeThread) {
      await client.query(
        `UPDATE premium_chat_threads
            SET payer_deleted_at = NOW(), earner_deleted_at = NOW(),
                payer_cleared_at = NOW(), earner_cleared_at = NOW()
          WHERE id = $1`,
        [threadId]
      );
    }
    return thread;
  });
}

// Builds the billing object included in every send response.
function buildBillingObject(isPremium, chargedCoins, payerBalanceAfter, tierSnapshot, appliedAt, freeMessagesRemaining) {
  return {
    pricing_mode:           isPremium ? 'premium' : 'free',
    is_premium_message:     isPremium,
    charged_coins:          chargedCoins,
    payer_balance_after_coins: payerBalanceAfter,
    earner_tier_snapshot:   tierSnapshot || null,
    premium_applied_at:     appliedAt || null,
    free_messages_remaining: freeMessagesRemaining ?? null,
  };
}

// ── GET /api/premium-chat/earners ────────────────────────────────────────────
// Returns earners who have premium messaging effectively enabled, sorted by tier.
// Used by the frontend "Premium Users" tab.

router.get('/earners', authenticate, async (req, res) => {
  if (!pcs.isFeatureEnabled()) return res.json({ earners: [] });
  const payerId = req.user.id;
  const limit   = Math.min(parseInt(req.query.limit, 10) || 20, 50);
  try {
    const { rows } = await pgPool.query(
      // Rank + LIMIT first, then run the last-preview lookup only for the page of earners returned
      // (a LATERAL join before the LIMIT would run once per eligible earner in the whole table).
      `SELECT c.*, lp.body AS last_preview
         FROM (
           SELECT
             u.uuid AS id, u.name, u.profile_picture, u.earner_tier, u.bio,
             u.premium_messages, u.premium_messages_forced_off,
             u.premium_messages_forced_off_until, u.account_status,
             u.voice_intro_url, u.voice_intro_duration_sec,
             (u.last_active_at > NOW() - INTERVAL '5 minutes') AS online,
             u.last_active_at,
             (SELECT et.sort_order FROM earner_tiers et WHERE et.tier_key = u.earner_tier) AS tier_sort
           FROM users u
           WHERE u.gender IN ('female','woman')
             AND u.earner_tier IS NOT NULL
             AND u.account_status != 'suspended'
             AND NOT (u.uuid::text = ANY($3::text[]))
           ORDER BY tier_sort DESC NULLS LAST, u.last_active_at DESC NULLS LAST
           LIMIT $1
         ) c
         LEFT JOIN LATERAL (
           SELECT pcm.body
             FROM premium_chat_messages pcm
             JOIN premium_chat_threads pct ON pct.id = pcm.thread_id
            WHERE pct.payer_uuid = $2 AND pct.earner_uuid = c.id
            ORDER BY pcm.created_at DESC LIMIT 1
         ) lp ON true
        ORDER BY c.tier_sort DESC NULLS LAST, c.last_active_at DESC NULLS LAST`,
      [limit, payerId, await blockedArr(payerId)]
    );

    const earners = rows
      .filter(row => {
        const { effectiveEnabled } = pcs.resolveEarnerEffectiveState(row);
        return effectiveEnabled;
      })
      .map(row => ({
        id:           row.id,
        name:         row.name,
        avatar:       row.profile_picture || null,
        tier:         row.earner_tier,
        bio:          row.bio || null,
        last_preview: row.last_preview || null,
        online:       row.online === true,
        cost_coins:   1,
        cost_paise:   50,
        ...voiceIntro(req, row),
      }));

    res.json({ earners });
  } catch (err) {
    console.error('[premium-chat/earners]', err.message);
    res.status(500).json({ error: 'Failed to fetch premium earners' });
  }
});

// ── GET /api/premium-chat/random-earner ──────────────────────────────────────
// Picks one random, effectively-enabled earner the payer doesn't already have a
// thread with, preferring earners who are currently online. Used by the
// "Random Chat" quick-connect button. Returns 404 if no candidate is available.

router.get('/random-earner', authenticate, async (req, res) => {
  if (!pcs.isFeatureEnabled()) return res.status(404).json({ error: 'No one available right now' });
  if (!isPayer(req.user.gender)) {
    return res.status(403).json({ error: 'Only payers can start a random chat' });
  }
  const payerId = req.user.id;
  try {
    const { rows } = await pgPool.query(
      `SELECT
         u.uuid AS id, u.name, u.profile_picture, u.earner_tier, u.bio,
         u.premium_messages, u.premium_messages_forced_off,
         u.premium_messages_forced_off_until, u.account_status,
         u.voice_intro_url, u.voice_intro_duration_sec,
         (u.last_active_at > NOW() - INTERVAL '5 minutes') AS online
       FROM users u
       LEFT JOIN premium_chat_threads pct
              ON pct.earner_uuid = u.uuid AND pct.payer_uuid = $1
       WHERE u.gender IN ('female','woman')
         AND u.earner_tier IS NOT NULL
         AND u.account_status != 'suspended'
         AND pct.id IS NULL
         AND NOT (u.uuid::text = ANY($2::text[]))
       ORDER BY (u.last_active_at > NOW() - INTERVAL '5 minutes') DESC, RANDOM()
       LIMIT 25`,
      [payerId, await blockedArr(payerId)]
    );

    const candidate = rows.find(row => pcs.resolveEarnerEffectiveState(row).effectiveEnabled);
    if (!candidate) {
      return res.status(404).json({ error: 'No one available right now' });
    }

    res.json({
      earner: {
        id:         candidate.id,
        name:       candidate.name,
        avatar:     candidate.profile_picture || null,
        tier:       candidate.earner_tier,
        bio:        candidate.bio || null,
        online:     candidate.online === true,
        cost_coins: 1,
        cost_paise: 50,
        ...voiceIntro(req, candidate),
      },
    });
  } catch (err) {
    console.error('[premium-chat/random-earner]', err.message);
    res.status(500).json({ error: 'Failed to find a random earner' });
  }
});

// ── GET /api/premium-chat/threads ────────────────────────────────────────────

router.get('/threads', authenticate, async (req, res) => {
  const userId = req.user.id;
  try {
    const { rows } = await pgPool.query(
      `WITH my_threads AS (
         SELECT t.id, t.payer_uuid, t.earner_uuid, t.last_message_at,
                t.payer_last_read_at, t.earner_last_read_at,
                t.expires_at, t.earner_muted_at, t.payer_muted_at,
                CASE WHEN t.payer_uuid = $1 THEN t.payer_cleared_at ELSE t.earner_cleared_at END AS my_cleared_at
           FROM premium_chat_threads t
          WHERE (t.payer_uuid = $1 OR t.earner_uuid = $1)
            AND (CASE WHEN t.payer_uuid = $1 THEN t.payer_deleted_at ELSE t.earner_deleted_at END) IS NULL
            AND NOT ((CASE WHEN t.payer_uuid = $1 THEN t.earner_uuid ELSE t.payer_uuid END)::text = ANY($2::text[]))
          ORDER BY t.last_message_at DESC NULLS LAST
          LIMIT 50
       ),
       unread AS (
         SELECT pm.thread_id,
                COUNT(*)::int AS cnt
           FROM premium_chat_messages pm
           JOIN my_threads mt ON mt.id = pm.thread_id
          WHERE pm.sender_uuid != $1
            AND pm.deleted_at IS NULL
            AND pm.created_at > COALESCE(mt.my_cleared_at, '-infinity'::timestamptz)
            AND pm.created_at > COALESCE(
                  CASE WHEN mt.payer_uuid = $1 THEN mt.payer_last_read_at
                       ELSE mt.earner_last_read_at END,
                  '-infinity'::timestamptz)
          GROUP BY pm.thread_id
       )
       SELECT
         t.id,
         t.payer_uuid, t.earner_uuid, t.last_message_at,
         CASE WHEN t.payer_uuid = $1 THEN e.uuid     ELSE p.uuid     END AS other_id,
         CASE WHEN t.payer_uuid = $1 THEN e.name     ELSE p.name     END AS other_name,
         CASE WHEN t.payer_uuid = $1 THEN e.profile_picture ELSE p.profile_picture END AS other_avatar,
         CASE WHEN t.payer_uuid = $1 THEN e.age      ELSE p.age      END AS other_age,
         CASE WHEN t.payer_uuid = $1 THEN e.location ELSE p.location END AS other_location,
         CASE WHEN t.payer_uuid = $1 THEN e.country  ELSE p.country  END AS other_country,
         e.earner_tier,
         CASE WHEN t.payer_uuid = $1 AND NOT $3::boolean THEN e.voice_intro_url END AS voice_intro_url,
         CASE WHEN t.payer_uuid = $1 AND NOT $3::boolean THEN e.voice_intro_duration_sec END AS voice_intro_duration_sec,
         (CASE WHEN t.payer_uuid = $1 THEN e.last_active_at ELSE p.last_active_at END > NOW() - INTERVAL '5 minutes') AS other_online,
         t.expires_at,
         t.earner_muted_at,
         t.payer_muted_at,
         m.body AS last_body,
         m.ciphertext AS last_ciphertext, m.nonce AS last_nonce, m.is_encrypted AS last_is_encrypted,
         m.sender_uuid AS last_sender_id,
         COALESCE(u.cnt, 0) AS unread_count
       FROM my_threads t
       JOIN users p ON p.uuid = t.payer_uuid
       JOIN users e ON e.uuid = t.earner_uuid
       LEFT JOIN LATERAL (
         SELECT body, ciphertext, nonce, is_encrypted, sender_uuid FROM premium_chat_messages
          WHERE thread_id = t.id AND deleted_at IS NULL
            AND created_at > COALESCE(t.my_cleared_at, '-infinity'::timestamptz)
          ORDER BY created_at DESC LIMIT 1
       ) m ON true
       LEFT JOIN unread u ON u.thread_id = t.id
       ORDER BY t.last_message_at DESC NULLS LAST`,
      [userId, await blockedArr(userId), !!req.isGuest]
    );
    res.json({ threads: rows });
  } catch (err) {
    console.error('[premium-chat/threads]', err.message);
    res.status(500).json({ error: 'Failed to fetch threads' });
  }
});

// ── GET /api/premium-chat/random-connections ─────────────────────────────────
// Payer-only. Returns only the earners this payer connected with via the
// "Random Chat" button (is_random_connect = TRUE), with tier/online/last-message
// info, so the "Bloop Users" tab can show established connections instead of a
// full earner directory.

router.get('/random-connections', authenticate, async (req, res) => {
  if (!isPayer(req.user.gender)) return res.json({ connections: [] });
  const payerId = req.user.id;
  try {
    const { rows } = await pgPool.query(
      `WITH rc AS (
         SELECT t.id, t.last_message_at, t.payer_last_read_at, t.earner_uuid, t.payer_cleared_at
           FROM premium_chat_threads t
          WHERE t.payer_uuid = $1 AND t.is_random_connect = TRUE
            AND t.payer_deleted_at IS NULL
            AND NOT (t.earner_uuid::text = ANY($2::text[]))
          ORDER BY t.last_message_at DESC NULLS LAST
          LIMIT 50
       ),
       unread AS (
         SELECT pm.thread_id, COUNT(*)::int AS cnt
           FROM premium_chat_messages pm
           JOIN rc ON rc.id = pm.thread_id
          WHERE pm.sender_uuid != $1
            AND pm.deleted_at IS NULL
            AND pm.created_at > COALESCE(rc.payer_last_read_at, '-infinity'::timestamptz)
            AND pm.created_at > COALESCE(rc.payer_cleared_at, '-infinity'::timestamptz)
          GROUP BY pm.thread_id
       )
       SELECT
         t.id, t.last_message_at,
         e.uuid AS earner_uuid, e.name, e.profile_picture, e.earner_tier,
         e.voice_intro_url, e.voice_intro_duration_sec,
         (e.last_active_at > NOW() - INTERVAL '5 minutes') AS online,
         m.body AS last_body,
         COALESCE(u.cnt, 0) AS unread_count
       FROM rc t
       JOIN users e ON e.uuid = t.earner_uuid
       LEFT JOIN LATERAL (
         SELECT body FROM premium_chat_messages
          WHERE thread_id = t.id AND deleted_at IS NULL
            AND created_at > COALESCE(t.payer_cleared_at, '-infinity'::timestamptz)
          ORDER BY created_at DESC LIMIT 1
       ) m ON true
       LEFT JOIN unread u ON u.thread_id = t.id
       ORDER BY t.last_message_at DESC NULLS LAST`,
      [payerId, await blockedArr(payerId)]
    );

    const connections = rows.map(row => ({
      thread_id:    row.id,
      earner_uuid:  row.earner_uuid,
      name:         row.name,
      avatar:       row.profile_picture || null,
      tier:         row.earner_tier,
      online:       row.online === true,
      last_body:    row.last_body || null,
      unread_count: row.unread_count,
      last_message_at: row.last_message_at,
      ...voiceIntro(req, row),
    }));

    res.json({ connections });
  } catch (err) {
    console.error('[premium-chat/random-connections]', err.message);
    res.status(500).json({ error: 'Failed to fetch random chat connections' });
  }
});

// ── GET /api/premium-chat/threads/:threadId/messages ─────────────────────────

router.get('/threads/:threadId/messages', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  const limit    = Math.min(parseInt(req.query.limit, 10) || 50, 200);
  const offset   = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  try {
    if (isNaN(threadId) || !(await threadAccessible(threadId, userId))) {
      return res.status(403).json({ error: 'Not a participant' });
    }
    const { rows } = await pgPool.query(
      `SELECT m.id, m.sender_uuid, m.sender_uuid AS sender_id, m.body, m.coins_charged, m.created_at,
              m.client_message_id,
              m.premium_earner_tier_snapshot,
              m.premium_earner_credit_micropaise,
              m.premium_pricing_applied_at,
              m.deleted_at,
              m.edited_at,
              m.retain_until,
              m.ciphertext,
              m.nonce,
              m.is_encrypted,
              u.name AS sender_name
         FROM premium_chat_messages m
         JOIN users u ON u.uuid = m.sender_uuid
        WHERE m.thread_id = $1
          AND m.created_at > COALESCE((
            SELECT CASE WHEN payer_uuid = $2 THEN payer_cleared_at ELSE earner_cleared_at END
              FROM premium_chat_threads
             WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)
          ), '-infinity'::timestamptz)
          AND EXISTS (
            SELECT 1 FROM premium_chat_threads
             WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)
          )
        ORDER BY m.created_at DESC
        LIMIT $3 OFFSET $4`,
      [threadId, userId, limit, offset]
    );
    if (rows.length === 0) {
      // Distinguish "no messages" from "not a participant"
      const { rows: [t] } = await pgPool.query(
        `SELECT id FROM premium_chat_threads WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)`,
        [threadId, userId]
      );
      if (!t) return res.status(403).json({ error: 'Not a participant' });
    }
    // Mask body of soft-deleted messages
    const masked = rows.map(r => r.deleted_at
      ? { ...r, body: null, ciphertext: null, nonce: null, is_encrypted: false, is_deleted: true }
      : r);
    res.json({ messages: masked.reverse() });
  } catch (err) {
    console.error('[premium-chat/messages]', err.message);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// ── POST /api/premium-chat/threads/:threadId/read ────────────────────────────
// Resets the unread counter for the requesting user on this thread.

router.post('/threads/:threadId/read', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });
  try {
    const { rows: [thread] } = await pgPool.query(
      `SELECT id, payer_uuid, earner_uuid FROM premium_chat_threads
        WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)`,
      [threadId, userId]
    );
    if (!thread) return res.status(403).json({ error: 'Not a participant' });

    const col = thread.payer_uuid === userId ? 'payer_last_read_at' : 'earner_last_read_at';
    const readAt = new Date().toISOString();
    const otherUserId = thread.payer_uuid === userId ? thread.earner_uuid : thread.payer_uuid;
    // Batch: update read timestamp + check reader's opt-out in one round-trip
    const [, { rows: [readerPref] }] = await Promise.all([
      pgPool.query(`UPDATE premium_chat_threads SET ${col} = $1 WHERE id = $2`, [readAt, threadId]),
      pgPool.query(`SELECT hide_read_receipts FROM users WHERE uuid = $1`, [userId]),
    ]);
    if (io && !readerPref?.hide_read_receipts) {
      io.to(`user:${otherUserId}`).emit('premium_chat:read_receipt', { threadId, readAt });
    }
    res.json({ unread_count: 0 });
  } catch (err) {
    console.error('[premium-chat/read]', err.message);
    res.status(500).json({ error: 'Failed to mark as read' });
  }
});

// ── GET /api/premium-chat/threads/:threadId/pricing ──────────────────────────
// Authoritative pre-send pricing endpoint. Frontend calls this on thread open
// and whenever it receives a chat:premium_status_updated event.

router.get('/threads/:threadId/pricing', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });

  try {
    // Verify participant
    const { rows: [thread] } = await pgPool.query(
      `SELECT t.id, t.payer_uuid, t.earner_uuid
         FROM premium_chat_threads t
        WHERE t.id = $1 AND (t.payer_uuid = $2 OR t.earner_uuid = $2)
          AND NOT (t.payer_deleted_at IS NOT NULL AND t.earner_deleted_at IS NOT NULL)`,
      [threadId, userId]
    );
    if (!thread) return res.status(403).json({ error: 'Not a participant' });

    // Non-payer callers always see free
    if (!isPayer(req.user.gender) || thread.payer_uuid !== userId) {
      return res.json({
        conversation_id:    threadId,
        pricing_mode:       'free',
        premium_active:     false,
        cost_coins:         0,
        cost_paise:         0,
        payer_balance_coins: null,
        can_send:           true,
        insufficient_coins: false,
        reason_code:        'earner_sender',
        effective_at:       new Date().toISOString(),
      });
    }

    // Try Redis cache
    const cached = await pcs.getConvPricingCache(redisClient, threadId, userId);
    if (cached) {
      trace('premium:pricing:cache_hit', { threadId, payerId: userId });
      return res.json(cached);
    }
    trace('premium:pricing:cache_miss', { threadId, payerId: userId });

    // Load earner state
    const { rows: [earnerRow] } = await pgPool.query(
      `SELECT id, earner_tier, account_status, premium_messages,
              premium_messages_forced_off, premium_messages_forced_off_until
         FROM users WHERE uuid = $1`,
      [thread.earner_uuid]
    );

    const { effectiveEnabled, reasonCode } = pcs.resolveEarnerEffectiveState(earnerRow || {});

    // Upsert and return quota row in a single round-trip.
    const { rows: [quotaRow] } = await pgPool.query(
      `INSERT INTO payer_earner_chat_quota(payer_uuid, earner_uuid, free_used)
       VALUES($1,$2,0) ON CONFLICT (payer_uuid,earner_uuid) DO UPDATE SET free_used = payer_earner_chat_quota.free_used
       RETURNING free_used`,
      [userId, thread.earner_uuid]
    );
    const freeMessagesRemaining = Math.max(0, pcs.FREE_PAIR_QUOTA - Number(quotaRow?.free_used ?? 0));
    const withinFreeQuota       = freeMessagesRemaining > 0;
    const isPremiumMessage      = effectiveEnabled && !withinFreeQuota;

    // Payer's spendable balance — the same coin_balance − coin_hold the send path gates on.
    // Bundle position decides whether the next send charges (send path charges only at bundle start).
    const [{ rows: [balRow] }, { rows: [bRow] }] = await Promise.all([
      pgPool.query(
        `SELECT GREATEST(0, coin_balance - coin_hold)::int AS balance FROM users WHERE uuid = $1`,
        [userId]
      ),
      pgPool.query(`SELECT bundle_messages_used FROM premium_chat_threads WHERE id = $1`, [threadId]),
    ]);
    const payerBalance = Number(balRow?.balance ?? 0);
    const nextCost     = (isPremiumMessage && Number(bRow?.bundle_messages_used ?? 0) === 0) ? pcs.BUNDLE_COST_COINS : 0;

    const pricing = {
      conversation_id:       threadId,
      pricing_mode:          isPremiumMessage ? 'premium' : 'free',
      premium_active:        effectiveEnabled,
      cost_coins:            nextCost,
      cost_paise:            nextCost * 50,
      free_messages_remaining: effectiveEnabled ? freeMessagesRemaining : null,
      payer_balance_coins:   payerBalance,
      can_send:              payerBalance >= nextCost,
      insufficient_coins:    payerBalance < nextCost,
      recipient_earner_id:   thread.earner_uuid,
      recipient_earner_tier: earnerRow?.earner_tier || null,
      reason_code:           effectiveEnabled && withinFreeQuota ? 'free_quota' : reasonCode,
      effective_at:          new Date().toISOString(),
    };

    await pcs.setConvPricingCache(redisClient, threadId, userId, pricing);
    res.json(pricing);
  } catch (err) {
    console.error('[premium-chat/pricing]', err.message);
    res.status(500).json({ error: 'Failed to fetch pricing' });
  }
});

// ── POST /api/premium-chat/threads/:earnerId/messages ────────────────────────
// Payer sends a message to an earner. Creates the thread on first message.
// Charges 1 coin when premium is active; free otherwise.

router.post('/threads/:earnerId/messages', authenticate, async (req, res) => {
  const sender            = req.user;
  const earnerId          = req.params.earnerId;
  const { body, client_message_id, source, ciphertext = null, nonce = null } = req.body;
  const isRandomConnect   = source === 'random';
  const isEncrypted       = !!(ciphertext && nonce);
  const encryptionError   = encryptedMessageError({ ciphertext, nonce, body });
  if (encryptionError) return res.status(400).json({ code: 'ENCRYPTION_REQUIRED', error: encryptionError });

  // ── Validation ──────────────────────────────────────────────────────────
  if (!client_message_id || !pcs.isValidUUID(client_message_id)) {
    return res.status(400).json({ error: 'client_message_id must be a valid UUID v4' });
  }
  if (!isPayer(sender.gender)) {
    return res.status(403).json({ error: 'Only payers can initiate messages' });
  }
  if (!pcs.isValidUUID(earnerId)) {
    return res.status(400).json({ error: 'Invalid earnerId' });
  }

  // ── Rate limit (before any DB work) ─────────────────────────────────────
  // threadId unknown yet — global (per-payer) limit here; the per-conversation
  // limit is checked inside the transaction once the real threadId is known.
  // Redis failure is non-fatal (checkGlobalRateLimit allows).
  const globalRL = await pcs.checkGlobalRateLimit(redisClient, sender.id);
  if (!globalRL.allowed) {
    trace('premium:send:rate_limited', { payerId: sender.id, code: 'GLOBAL_RATE_LIMIT' });
    if (io) io.to(`user:${sender.id}`).emit('chat:premium_send_rejected', {
      client_message_id,
      code:          'GLOBAL_RATE_LIMIT',
      required_coins: 1,
      payer_balance_coins: 0,
      topup_required: false,
      reason:        'Rate limit exceeded',
    });
    return res.status(429).json({ error: 'Rate limit exceeded', code: 'GLOBAL_RATE_LIMIT' });
  }

  // ── Idempotency pre-check (outside transaction) ─────────────────────────
  try {
    const { rows: [existing] } = await pgPool.query(
      `SELECT m.id, m.thread_id, m.body, m.coins_charged, m.created_at,
              m.client_message_id, m.ciphertext, m.nonce, m.is_encrypted, m.deleted_at, m.premium_earner_tier_snapshot,
              m.premium_earner_credit_micropaise, m.premium_pricing_applied_at,
              u.name AS sender_name
         FROM premium_chat_messages m
         JOIN users u ON u.uuid = m.sender_uuid
        WHERE m.sender_uuid = $1 AND m.client_message_id = $2`,
      [sender.id, client_message_id]
    );
    if (existing) {
      trace('premium:send:idempotent_hit', { payerId: sender.id, client_message_id });
      return res.status(200).json({
        success: true,
        already_processed: true,
        message: {
          threadId:   existing.thread_id,
          messageId:  existing.id,
          senderId:   sender.id,
          senderName: existing.sender_name,
          body:       existing.body,
          ...messageContent(existing),
          createdAt:  existing.created_at,
          coinsCharged: existing.coins_charged,
          clientMessageId: existing.client_message_id,
        },
        billing: buildBillingObject(
          existing.coins_charged > 0,
          existing.coins_charged,
          null,
          existing.premium_earner_tier_snapshot,
          existing.premium_pricing_applied_at
        ),
      });
    }
  } catch (err) {
    console.error('[premium-chat/idempotency-check]', err.message);
  }

  // Fast pre-flight checks before opening a transaction.
  // Blocked either way: same response as a missing earner.
  try {
    if (await blockService.isBlockedEitherWay(pgPool, redisClient, sender.id, earnerId)) {
      return res.status(404).json({ error: 'Earner not found' });
    }
  } catch { /* non-fatal: proceed to transaction */ }

  trace('premium:send:attempt', { payerId: sender.id, earnerId });

  // Per-conversation rate limit runs before BEGIN so a slow Redis never holds a pg client or the thread advisory lock.
  let rlThreadKey = `new:${earnerId}`;
  try {
    const t = await pgPool.query('SELECT id FROM premium_chat_threads WHERE payer_uuid = $1 AND earner_uuid = $2', [sender.id, earnerId]);
    if (t.rows[0]) rlThreadKey = t.rows[0].id;
  } catch { /* non-fatal: fall back to the pair key */ }
  const convRL = await pcs.checkConvRateLimit(redisClient, sender.id, rlThreadKey);
  if (!convRL.allowed) {
    trace('premium:send:rate_limited', { payerId: sender.id, code: 'CONV_RATE_LIMIT' });
    if (io) io.to(`user:${sender.id}`).emit('chat:premium_send_rejected', {
      client_message_id,
      conversation_id: rlThreadKey,
      code:           'CONV_RATE_LIMIT',
      required_coins: 1,
      payer_balance_coins: 0,
      topup_required: false,
      reason:         'Per-conversation rate limit exceeded',
    });
    return res.status(429).json({ error: 'Per-conversation rate limit exceeded', code: 'CONV_RATE_LIMIT' });
  }

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    // Load earner — FOR SHARE to prevent concurrent earner row changes.
    const { rows: [earner] } = await client.query(
      `SELECT id, uuid, gender, name, earner_tier, account_status,
              premium_messages, premium_messages_forced_off,
              premium_messages_forced_off_until
         FROM users WHERE uuid = $1 FOR SHARE`,
      [earnerId]
    );
    if (!earner || !isEarner(earner.gender)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Earner not found' });
    }
    if (earner.account_status && earner.account_status !== 'active') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Earner is not available' });
    }

    // Upsert thread — is_random_connect only set on initial creation.
    const { rows: [thread] } = await client.query(
      `INSERT INTO premium_chat_threads (payer_uuid, earner_uuid, last_message_at, is_random_connect)
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (payer_uuid, earner_uuid) DO UPDATE SET last_message_at = NOW()
       RETURNING id`,
      [sender.id, earnerId, isRandomConnect]
    );
    const threadId = thread.id;

    // Serialise concurrent sends on THIS thread (per-thread lock, not per-payer).
    await client.query('SELECT pg_advisory_xact_lock($1)', [threadId]);

    // Idempotency re-check inside transaction (race condition safety).
    const { rows: [dupMsg] } = await client.query(
      `SELECT id, body, ciphertext, nonce, is_encrypted, deleted_at, coins_charged, created_at,
              premium_earner_tier_snapshot, premium_pricing_applied_at
         FROM premium_chat_messages
        WHERE thread_id = $1 AND sender_uuid = $2 AND client_message_id = $3`,
      [threadId, sender.id, client_message_id]
    );
    if (dupMsg) {
      await client.query('COMMIT');
      return res.status(200).json({
        success: true,
        already_processed: true,
        message: {
          threadId, messageId: dupMsg.id, senderId: sender.id,
          senderName: sender.name, body: dupMsg.body,
          ...messageContent(dupMsg),
          createdAt: dupMsg.created_at, coinsCharged: dupMsg.coins_charged,
          clientMessageId: client_message_id,
        },
        billing: buildBillingObject(
          dupMsg.coins_charged > 0, dupMsg.coins_charged, null,
          dupMsg.premium_earner_tier_snapshot, dupMsg.premium_pricing_applied_at
        ),
      });
    }

    // ── Bundle billing: free quota tracked per payer-earner pair (lifetime) ──
    // Ensure a quota row exists for this pair, then lock it.
    await client.query(
      `INSERT INTO payer_earner_chat_quota (payer_uuid, earner_uuid, free_used)
       VALUES($1, $2, 0) ON CONFLICT (payer_uuid, earner_uuid) DO NOTHING`,
      [sender.id, earnerId]
    );
    const { rows: [quotaRow] } = await client.query(
      `SELECT free_used FROM payer_earner_chat_quota
        WHERE payer_uuid = $1 AND earner_uuid = $2 FOR UPDATE`,
      [sender.id, earnerId]
    );
    const freeUsed = Number(quotaRow.free_used);

    // Read current bundle position.
    const { rows: [threadRow] } = await client.query(
      `SELECT bundle_messages_used FROM premium_chat_threads WHERE id = $1 FOR UPDATE`,
      [threadId]
    );
    const bundleUsed = Number(threadRow?.bundle_messages_used ?? 0);

    // Premium off for this earner (her toggle, admin force-off, feature/tier flag) → message is
    // free, exactly as the pricing endpoint tells the payer. Never charge or advance counters then.
    const { effectiveEnabled } = pcs.resolveEarnerEffectiveState(earner);
    const withinFreeQuota = !effectiveEnabled || freeUsed < pcs.FREE_PAIR_QUOTA;
    const startingNewBundle = effectiveEnabled && !withinFreeQuota && bundleUsed === 0;

    // ── Bundle charge path (before any DB write) ─────────────────────────
    let lotResult = null;
    let payerBalanceAfter = null;
    if (startingNewBundle) {
      // users.coin_balance (minus any live-call hold) is the spendable balance. coin_lots is
      // FIFO bookkeeping that calls/gifts/spend never debit, so the two can disagree: gate on
      // coin_balance (proper 402, never a CHECK-violation 500) and allocate whatever lots exist.
      const { rows: [payerRow] } = await client.query(
        `SELECT coin_balance, coin_hold FROM users WHERE uuid = $1 FOR UPDATE`,
        [sender.id]
      );
      const spendable = Math.max(0, Number(payerRow?.coin_balance ?? 0) - Number(payerRow?.coin_hold ?? 0));
      if (spendable < pcs.BUNDLE_COST_COINS) {
        await client.query('ROLLBACK');
        trace('premium:send:insufficient', { payerId: sender.id, threadId });

        const rejPayload = {
          conversation_id: threadId,
          client_message_id,
          code:            'INSUFFICIENT_COINS',
          required_coins:  pcs.BUNDLE_COST_COINS,
          payer_balance_coins: spendable,
          topup_required:  true,
          reason:          'Insufficient coins for next bundle',
        };
        if (io) io.to(`user:${sender.id}`).emit('chat:premium_send_rejected', rejPayload);

        return res.status(402).json({
          error:  'Insufficient coins',
          code:   'INSUFFICIENT_COINS',
          required_coins: pcs.BUNDLE_COST_COINS,
          payer_balance_coins: spendable,
          topup_required: true,
        });
      }

      // Deduct from coin_balance first so ledger records the accurate post-deduction balance.
      lotResult = await pcs.spendCoinsFIFO(client, sender.id, pcs.BUNDLE_COST_COINS, { allowPartial: true });
      const { rows: [payerAfterRow] } = await client.query(
        `UPDATE users SET coin_balance = coin_balance - $1 WHERE uuid = $2 RETURNING coin_balance`,
        [pcs.BUNDLE_COST_COINS, sender.id]
      );
      payerBalanceAfter = Number(payerAfterRow.coin_balance);

      const { rows: [ledgerRow] } = await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid)
         VALUES($1,$2,'premium_chat_bundle',$3,$4)
         RETURNING id`,
        [sender.id, -pcs.BUNDLE_COST_COINS, payerBalanceAfter, earnerId]
      );
      await pcs.recordLotAllocations(client, lotResult.usedLots, ledgerRow.id);

      // Credit earner flat rate for this bundle (flat 1000 micropaise = 100 paise = 2 coins)
      // to the withdrawable wallet — same wallet + ledger pattern as call earnings.
      // premium_message_earned is the reason /wallet/summary buckets as message earnings.
      // The premium_message_earnings row below is reporting only; no payout path reads it.
      const earnerCreditPaise = pcs.BUNDLE_EARNER_CREDIT_MICROPAISE / 10;
      await client.query(
        `UPDATE users SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $1 WHERE uuid = $2`,
        [earnerCreditPaise, earnerId]
      );
      await client.query(
        `INSERT INTO earner_wallet_ledger(user_uuid, change, reason, balance_after)
         SELECT $1, $2, 'premium_message_earned', earner_wallet_paise FROM users WHERE uuid = $1`,
        [earnerId, earnerCreditPaise]
      );
    }

    // Earnings ledger row for the bundle is linked to first message of bundle).
    // messageId inserted below; we'll do a deferred insert after message insert.

    // ── Insert message ────────────────────────────────────────────────────
    const appliedAt     = startingNewBundle ? new Date().toISOString() : null;
    const coinsCharged  = startingNewBundle ? pcs.BUNDLE_COST_COINS : 0;
    const { rows: [msg] } = await client.query(
      `INSERT INTO premium_chat_messages
         (thread_id, sender_uuid, body, coins_charged, client_message_id,
          premium_earner_tier_snapshot, premium_pricing_applied_at,
          ciphertext, nonce, is_encrypted)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, created_at`,
      [threadId, sender.id, isEncrypted ? '[E2EE]' : body.trim(), coinsCharged, client_message_id,
       earner.earner_tier, appliedAt, ciphertext, nonce, isEncrypted]
    );
    const messageId = msg.id;

    // Earnings ledger (one row per bundle charge, not per message).
    if (startingNewBundle) {
      const earnerCreditMp = pcs.BUNDLE_EARNER_CREDIT_MICROPAISE;
      const grossMp        = pcs.BUNDLE_COST_COINS * 500;
      const platformMp     = grossMp - earnerCreditMp;
      const taxableBase    = Math.floor((platformMp * 100) / 118);
      const gstMp          = platformMp - taxableBase;
      await client.query(
        `INSERT INTO premium_message_earnings
           (message_id, thread_id, payer_uuid, earner_uuid, earner_tier_snapshot,
            gross_coin_cost, gross_value_micropaise, earner_share_bps,
            earner_credit_micropaise, platform_commission_micropaise,
            platform_taxable_base_micropaise, platform_gst_micropaise)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [messageId, threadId, sender.id, earnerId, earner.earner_tier,
         pcs.BUNDLE_COST_COINS, grossMp,
         Math.round(earnerCreditMp / grossMp * 10000),
         earnerCreditMp, platformMp, taxableBase, gstMp]
      );
    }

    // ── Update counters and thread timestamp ───────────────────────────────
    if (!effectiveEnabled) {
      // Free message while premium is off — doesn't consume the pair's free quota
    } else if (withinFreeQuota) {
      await client.query(
        `UPDATE payer_earner_chat_quota SET free_used = free_used + 1
          WHERE payer_uuid = $1 AND earner_uuid = $2`,
        [sender.id, earnerId]
      );
    } else {
      const newBundleUsed = (bundleUsed + 1) % pcs.BUNDLE_SIZE; // resets to 0 after BUNDLE_SIZE messages
      await client.query(
        `UPDATE premium_chat_threads SET bundle_messages_used = $1 WHERE id = $2`,
        [newBundleUsed, threadId]
      );
    }

    await client.query(
      `UPDATE premium_chat_threads
          SET last_message_at = NOW(), expires_at = NOW() + INTERVAL '1 year',
              payer_deleted_at = NULL, earner_deleted_at = NULL
        WHERE id = $1`,
      [threadId]
    );

    // ── Post-commit state for response ────────────────────────────────────
    const newFreeUsed       = withinFreeQuota && effectiveEnabled ? freeUsed + 1 : freeUsed;
    const newBundleUsed2    = withinFreeQuota ? bundleUsed : (bundleUsed + 1) % pcs.BUNDLE_SIZE;
    const freeRemaining     = Math.max(0, pcs.FREE_PAIR_QUOTA - newFreeUsed);
    const bundleRemaining   = withinFreeQuota ? pcs.BUNDLE_SIZE : pcs.BUNDLE_SIZE - newBundleUsed2;

    await client.query('COMMIT');

    // ── Post-commit socket events ─────────────────────────────────────────
    const now = new Date().toISOString();
    const msgPayload = {
      threadId, messageId, senderId: sender.id, senderName: sender.name,
      body: isEncrypted ? '[E2EE]' : body.trim(), createdAt: msg.created_at, coinsCharged,
      clientMessageId: client_message_id,
      ciphertext, nonce, is_encrypted: isEncrypted,
    };
    if (io) {
      io.to(`user:${earnerId}`).emit('premium_chat:message', msgPayload);
      io.to(`user:${sender.id}`).emit('premium_chat:message', msgPayload);
    }

    if (startingNewBundle && io) {
      io.to(`user:${sender.id}`).emit('wallet:balance_updated', {
        user_uuid:        sender.id,
        new_balance_coins: payerBalanceAfter,
        delta_coins:      -pcs.BUNDLE_COST_COINS,
        reason:           'premium_chat_bundle',
        conversation_id:  threadId,
        message_id:       messageId,
        occurred_at:      now,
      });

      const earnerWithdrawable = await pcs.getEarnerWithdrawablePaise(pgPool, earnerId)
        .catch(() => ({ withdrawablePaise: 0, residueMicropaise: 0 }));
      io.to(`user:${earnerId}`).emit('earner:premium_earnings_credited', {
        message_id:       messageId,
        thread_id:        threadId,
        payer_uuid:       sender.id,
        tier_snapshot:    earner.earner_tier,
        credited_micropaise: pcs.BUNDLE_EARNER_CREDIT_MICROPAISE,
        new_withdrawable_paise: earnerWithdrawable.withdrawablePaise,
        occurred_at:      now,
      });
    }

    await pcs.invalidateConvPricingCache(redisClient, threadId, sender.id);

    const isActuallyFirst = freeUsed === 0 && !startingNewBundle;
    if (isActuallyFirst) {
      // Check earner hasn't muted this thread before pushing
      pgPool.query(
        `SELECT earner_muted_at FROM premium_chat_threads WHERE id = $1`,
        [threadId]
      ).then(({ rows: [t] }) => {
        if (!t?.earner_muted_at) pushService.notifyPremiumChatMessage(earnerId, sender.name, sender.id, redisClient).catch(() => {});
      }).catch(() => {});
    }

    trace('premium:send:committed', {
      payerId: sender.id, earnerId, threadId, messageId,
      withinFreeQuota, startingNewBundle, coinsCharged,
    });

    return res.status(201).json({
      success: true,
      message: {
        threadId, messageId, senderId: sender.id, senderName: sender.name,
        body: isEncrypted ? '[E2EE]' : body.trim(), createdAt: msg.created_at, coinsCharged,
        clientMessageId: client_message_id, ciphertext, nonce, is_encrypted: isEncrypted,
      },
      billing: {
        pricing_mode:      withinFreeQuota ? 'free' : 'bundle',
        is_premium_message: !withinFreeQuota,
        charged_coins:     coinsCharged,
        payer_balance_after_coins: payerBalanceAfter,
        earner_tier_snapshot: earner.earner_tier,
        applied_at:        appliedAt,
        free_messages_used: newFreeUsed,
        free_messages_remaining: freeRemaining,
        bundle_messages_used: newBundleUsed2,
        bundle_messages_remaining: bundleRemaining,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[premium-chat/send]', { payerId: sender.id, earnerId, err: err.message });
    res.status(500).json({ error: 'Failed to send message' });
  } finally {
    client.release();
  }
});

// ── POST /api/premium-chat/threads/:threadId/reply ───────────────────────────
// Earner replies (always free). Includes idempotency via client_message_id.

router.post('/threads/:threadId/reply', authenticate, async (req, res) => {
  const sender   = req.user;
  const threadId = parseInt(req.params.threadId, 10);
  const { body, client_message_id, ciphertext = null, nonce = null } = req.body;
  const isEncrypted = !!(ciphertext && nonce);
  const encryptionError = encryptedMessageError({ ciphertext, nonce, body });
  if (encryptionError) return res.status(400).json({ code: 'ENCRYPTION_REQUIRED', error: encryptionError });

  if (!isEarner(sender.gender)) return res.status(403).json({ error: 'Only earners can reply here' });
  if (!client_message_id || !pcs.isValidUUID(client_message_id)) {
    return res.status(400).json({ error: 'client_message_id must be a valid UUID v4' });
  }

  try {
    const result = await withTransaction(pgPool, async client => {
      const { rows: [thread] } = await client.query(
        `SELECT id, payer_uuid FROM premium_chat_threads WHERE id = $1 AND earner_uuid = $2 FOR UPDATE`,
        [threadId, sender.id]
      );
      if (!thread || await blockService.isBlockedEitherWay(pgPool, redisClient, sender.id, thread.payer_uuid)) return null;

      const { rows: [existing] } = await client.query(
        `SELECT id, body, ciphertext, nonce, is_encrypted, deleted_at, created_at FROM premium_chat_messages
          WHERE thread_id = $1 AND sender_uuid = $2 AND client_message_id = $3`,
        [threadId, sender.id, client_message_id]
      );
      if (existing) {
        return {
          payerId: thread.payer_uuid,
          duplicate: true,
          payload: {
            threadId, messageId: existing.id, senderId: sender.id, senderName: sender.name,
            ...messageContent(existing), createdAt: existing.created_at, coinsCharged: 0,
            clientMessageId: client_message_id,
          },
        };
      }

      const { rows: [msg] } = await client.query(
        `INSERT INTO premium_chat_messages
           (thread_id, sender_uuid, body, coins_charged, client_message_id, ciphertext, nonce, is_encrypted)
         VALUES ($1, $2, $3, 0, $4, $5, $6, $7) RETURNING id, created_at`,
        [threadId, sender.id, '[E2EE]', client_message_id, ciphertext, nonce, isEncrypted]
      );
      await client.query(
        `UPDATE premium_chat_threads
            SET last_message_at = NOW(), expires_at = NOW() + INTERVAL '1 year',
                payer_deleted_at = NULL, earner_deleted_at = NULL
          WHERE id = $1`,
        [threadId]
      );
      return {
        payerId: thread.payer_uuid,
        payload: {
          threadId, messageId: msg.id, senderId: sender.id, senderName: sender.name,
          body: '[E2EE]', createdAt: msg.created_at, coinsCharged: 0, clientMessageId: client_message_id,
          ciphertext, nonce, is_encrypted: true,
        },
      };
    });

    if (!result) return res.status(403).json({ error: 'Not a participant' });
    const { payload } = result;
    if (result.duplicate) return res.json({ success: true, already_processed: true, message: payload });

    if (io) {
      io.to(`user:${result.payerId}`).emit('premium_chat:message', payload);
      io.to(`user:${sender.id}`).emit('premium_chat:message', payload);
      // Deliver receipt: payer's socket receives it; earner acks delivery immediately
      io.to(`user:${result.payerId}`).emit('premium_chat:delivered', { threadId, messageId: payload.messageId, deliveredAt: payload.createdAt });
    }

    res.status(201).json({ success: true, message: payload });
  } catch (err) {
    console.error('[premium-chat/reply]', err.message);
    res.status(500).json({ error: 'Failed to send reply' });
  }
});

// ── POST /api/premium-chat/threads/:earnerId/ensure ──────────────────────────
// Creates or retrieves the thread for the payer-earner pair and resets
// expires_at. Called by CallConnectPage before navigating to the thread view.

router.post('/threads/:earnerId/ensure', authenticate, async (req, res) => {
  if (!isPayer(req.user.gender)) {
    return res.status(403).json({ error: 'Only payers can initiate chat threads' });
  }
  const payerId  = req.user.id;
  const earnerId = req.params.earnerId;
  if (!pcs.isValidUUID(earnerId)) return res.status(400).json({ error: 'Invalid earnerId' });

  try {
    if (await blockService.isBlockedEitherWay(pgPool, redisClient, payerId, earnerId)) {
      return res.status(404).json({ error: 'Earner not found' });
    }

    const thread = await pcs.ensureThread(pgPool, payerId, earnerId);

    // Load free_used from quota table (for client meter on open).
    const { rows: [quota] } = await pgPool.query(
      `SELECT free_used FROM payer_earner_chat_quota WHERE payer_uuid = $1 AND earner_uuid = $2`,
      [payerId, earnerId]
    );
    const freeUsed = Number(quota?.free_used ?? 0);

    res.json({
      threadId:  thread.id,
      expiresAt: thread.expires_at,
      freeUsed,
      freeRemaining: Math.max(0, pcs.FREE_PAIR_QUOTA - freeUsed),
      bundleMessagesUsed: thread.bundle_messages_used,
    });
  } catch (err) {
    console.error('[premium-chat/ensure]', err.message);
    res.status(500).json({ error: 'Failed to ensure thread' });
  }
});

// ── GET /api/premium-chat/threads/:threadId ──────────────────────────────────
// Thread metadata for the chat view header: expiry, read timestamps, billing
// state. Participant-gated (IDOR guard).

router.get('/threads/:threadId', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });

  try {
    const { rows: [thread] } = await pgPool.query(
      `SELECT t.id, t.payer_uuid, t.earner_uuid, t.expires_at,
              t.payer_last_read_at, t.earner_last_read_at,
              t.bundle_messages_used, t.last_message_at,
              p.name AS payer_name, p.profile_picture AS payer_avatar,
              e.name AS earner_name, e.profile_picture AS earner_avatar,
              e.earner_tier, e.voice_intro_url, e.voice_intro_duration_sec,
              (e.last_active_at > NOW() - INTERVAL '5 minutes') AS partner_online
         FROM premium_chat_threads t
         JOIN users p ON p.uuid = t.payer_uuid
         JOIN users e ON e.uuid = t.earner_uuid
        WHERE t.id = $1 AND (t.payer_uuid = $2 OR t.earner_uuid = $2)`,
      [threadId, userId]
    );
    const otherId = String(thread?.payer_uuid) === String(userId) ? thread?.earner_uuid : thread?.payer_uuid;
    if (!thread || await blockService.isBlockedEitherWay(pgPool, redisClient, userId, otherId)) {
      return res.status(403).json({ error: 'Not a participant' });
    }

    const { rows: [quota] } = await pgPool.query(
      `SELECT free_used FROM payer_earner_chat_quota
        WHERE payer_uuid = $1 AND earner_uuid = $2`,
      [thread.payer_uuid, thread.earner_uuid]
    );
    const freeUsed = Number(quota?.free_used ?? 0);

    res.json({
      id:                   thread.id,
      payer_uuid:           thread.payer_uuid,
      earner_uuid:          thread.earner_uuid,
      expires_at:           thread.expires_at,
      payer_last_read_at:   thread.payer_last_read_at,
      earner_last_read_at:  thread.earner_last_read_at,
      bundle_messages_used: thread.bundle_messages_used,
      last_message_at:      thread.last_message_at,
      payer_name:           thread.payer_name,
      payer_avatar:         thread.payer_avatar,
      earner_name:          thread.earner_name,
      earner_avatar:        thread.earner_avatar,
      earner_tier:          thread.earner_tier,
      ...voiceIntro(req, thread),
      partner_online:       thread.partner_online === true,
      free_used:            freeUsed,
      free_remaining:       Math.max(0, pcs.FREE_PAIR_QUOTA - freeUsed),
    });
  } catch (err) {
    console.error('[premium-chat/thread-meta]', err.message);
    res.status(500).json({ error: 'Failed to fetch thread' });
  }
});

// ── DELETE /api/premium-chat/messages/:messageId ─────────────────────────────
// Soft-deletes a single message. Only the sender can delete their own message.
// Content is removed; both sides see "Message deleted".

router.delete('/messages/:messageId', authenticate, async (req, res) => {
  const userId    = req.user.id;
  const messageId = parseInt(req.params.messageId, 10);
  if (isNaN(messageId)) return res.status(400).json({ error: 'Invalid messageId' });

  try {
    const { rows: [msg] } = await pgPool.query(
      `UPDATE premium_chat_messages
          SET deleted_at = NOW(), body = '[deleted]', ciphertext = NULL, nonce = NULL, is_encrypted = false
        WHERE id = $1 AND sender_uuid = $2 AND deleted_at IS NULL
        RETURNING id, thread_id`,
      [messageId, userId]
    );
    if (!msg) return res.status(403).json({ error: 'Message not found or not yours' });

    // Notify both participants
    const { rows: [thread] } = await pgPool.query(
      `SELECT payer_uuid, earner_uuid FROM premium_chat_threads WHERE id = $1`,
      [msg.thread_id]
    );
    if (io && thread) {
      const payload = { messageId, threadId: msg.thread_id };
      io.to(`user:${thread.payer_uuid}`).emit('premium_chat:message_deleted', payload);
      io.to(`user:${thread.earner_uuid}`).emit('premium_chat:message_deleted', payload);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[premium-chat/delete-message]', err.message);
    res.status(500).json({ error: 'Failed to delete message' });
  }
});

// ── DELETE /api/premium-chat/threads/:threadId ───────────────────────────────
// Remove content immediately for both participants; the cleanup sweep removes the thread.

router.delete('/threads/:threadId', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });

  try {
    const thread = await clearThreadForEveryone(threadId, userId, true);
    if (!thread) return res.status(403).json({ error: 'Thread not found' });

    for (const participant of [thread.payer_uuid, thread.earner_uuid]) {
      io?.to(`user:${participant}`).emit('premium_chat:thread_deleted', { threadId });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[premium-chat/delete-thread]', err.message);
    res.status(500).json({ error: 'Failed to delete chat' });
  }
});

// ── POST /api/premium-chat/threads/:threadId/clear ───────────────────────────
// Clear content for both participants; keep the thread and deletion markers.

router.post('/threads/:threadId/clear', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });

  try {
    const thread = await clearThreadForEveryone(threadId, userId, false);
    if (!thread) return res.status(403).json({ error: 'Thread not found' });
    for (const participant of [thread.payer_uuid, thread.earner_uuid]) {
      io?.to(`user:${participant}`).emit('premium_chat:thread_cleared', { threadId });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[premium-chat/clear-thread]', err.message);
    res.status(500).json({ error: 'Failed to clear chat' });
  }
});

// ── POST /api/premium-chat/threads/:threadId/retain ──────────────────────────
// Payer pays PREMIUM_CHAT_RETENTION_COINS to retain all messages in a thread for 1 year.
// Only available when PREMIUM_CHAT_RETENTION_ENABLED=true.

router.post('/threads/:threadId/retain', authenticate, async (req, res) => {
  if (process.env.PREMIUM_CHAT_RETENTION_ENABLED !== 'true') {
    return res.status(404).json({ error: 'Retention not available' });
  }
  if (!isPayer(req.user.gender)) {
    return res.status(403).json({ error: 'Only payers can purchase message retention' });
  }
  const userId = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });

  const retentionCoins = Math.max(1, parseInt(process.env.PREMIUM_CHAT_RETENTION_COINS, 10) || 5);

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [thread] } = await client.query(
      `SELECT id, payer_uuid, earner_uuid FROM premium_chat_threads
        WHERE id = $1 AND payer_uuid = $2 FOR UPDATE`,
      [threadId, userId]
    );
    if (!thread) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Not a participant or thread not found' });
    }

    // Gate on spendable coin balance and allocate lots best-effort (see the bundle charge path).
    const { rows: [payerBefore] } = await client.query(
      `SELECT coin_balance, coin_hold FROM users WHERE uuid = $1 FOR UPDATE`,
      [userId]
    );
    const spendable = Math.max(0, Number(payerBefore?.coin_balance ?? 0) - Number(payerBefore?.coin_hold ?? 0));
    if (spendable < retentionCoins) {
      await client.query('ROLLBACK');
      return res.status(402).json({
        error: 'Insufficient coins',
        required_coins: retentionCoins,
        payer_balance_coins: spendable,
      });
    }

    // Debit first so the ledger records the real post-deduction balance.
    const lotResult = await pcs.spendCoinsFIFO(client, userId, retentionCoins, { allowPartial: true });
    const { rows: [payerRow] } = await client.query(
      `UPDATE users SET coin_balance = coin_balance - $1 WHERE uuid = $2 RETURNING coin_balance`,
      [retentionCoins, userId]
    );
    const { rows: [ledgerRow] } = await client.query(
      `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid)
       VALUES($1,$2,'premium_chat_retention',$3,$4)
       RETURNING id`,
      [userId, -retentionCoins, payerRow.coin_balance, thread.earner_uuid]
    );
    await pcs.recordLotAllocations(client, lotResult.usedLots, ledgerRow.id);

    const retainUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const { rowCount } = await client.query(
      `UPDATE premium_chat_messages SET retain_until = $1
        WHERE thread_id = $2 AND retain_until IS NULL`,
      [retainUntil, threadId]
    );
    if (rowCount === 0) {
      // Nothing left to retain (already retained, or empty thread): roll the charge back rather than bill for nothing.
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Nothing to retain in this chat', messages_retained: 0 });
    }

    await client.query('COMMIT');

    const newBalance = Number(payerRow.coin_balance);
    if (io) {
      io.to(`user:${userId}`).emit('wallet:balance_updated', {
        user_uuid: userId, new_balance_coins: newBalance,
        delta_coins: -retentionCoins, reason: 'premium_chat_retention',
        conversation_id: threadId, occurred_at: new Date().toISOString(),
      });
    }

    res.json({
      success: true,
      messages_retained: rowCount,
      retain_until: retainUntil,
      payer_balance_after_coins: newBalance,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[premium-chat/retain]', err.message);
    res.status(500).json({ error: 'Failed to purchase retention' });
  } finally {
    client.release();
  }
});

// ── PATCH /api/premium-chat/messages/:messageId ──────────────────────────────
// Edit message body. Only the sender, only within 15 minutes.

router.patch('/messages/:messageId', authenticate, async (req, res) => {
  const userId    = req.user.id;
  const messageId = parseInt(req.params.messageId, 10);
  const { body, ciphertext, nonce } = req.body;
  if (isNaN(messageId)) return res.status(400).json({ error: 'Invalid messageId' });
  const encryptionError = encryptedMessageError({ ciphertext, nonce, body });
  if (encryptionError) return res.status(400).json({ code: 'ENCRYPTION_REQUIRED', error: encryptionError });

  try {
    const { rows: [msg] } = await pgPool.query(
      `UPDATE premium_chat_messages
          SET body = '[E2EE]', ciphertext = $1, nonce = $4, is_encrypted = true, edited_at = NOW()
        WHERE id = $2 AND sender_uuid = $3
          AND created_at > NOW() - INTERVAL '15 minutes'
          AND deleted_at IS NULL
        RETURNING id, thread_id`,
      [ciphertext, messageId, userId, nonce]
    );
    if (!msg) return res.status(403).json({ error: 'Message not found, not yours, or edit window expired' });

    const { rows: [thread] } = await pgPool.query(
      `SELECT payer_uuid, earner_uuid FROM premium_chat_threads WHERE id = $1`,
      [msg.thread_id]
    );
    if (io && thread) {
      const payload = { messageId, threadId: msg.thread_id, body: '[E2EE]', ciphertext, nonce, is_encrypted: true, editedAt: new Date().toISOString() };
      io.to(`user:${thread.payer_uuid}`).emit('premium_chat:message_edited', payload);
      io.to(`user:${thread.earner_uuid}`).emit('premium_chat:message_edited', payload);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[premium-chat/edit-message]', err.message);
    res.status(500).json({ error: 'Failed to edit message' });
  }
});

// ── POST /api/premium-chat/threads/:threadId/mute ────────────────────────────
// Toggle mute for the requesting user on this thread.

router.post('/threads/:threadId/mute', authenticate, async (req, res) => {
  const userId   = req.user.id;
  const threadId = parseInt(req.params.threadId, 10);
  if (isNaN(threadId)) return res.status(400).json({ error: 'Invalid threadId' });

  try {
    const { rows: [thread] } = await pgPool.query(
      `SELECT id, payer_uuid, earner_uuid FROM premium_chat_threads
        WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)`,
      [threadId, userId]
    );
    if (!thread) return res.status(403).json({ error: 'Thread not found' });

    const col = thread.payer_uuid === userId ? 'payer_muted_at' : 'earner_muted_at';
    const { rows: [updated] } = await pgPool.query(
      `UPDATE premium_chat_threads
          SET ${col} = CASE WHEN ${col} IS NULL THEN NOW() ELSE NULL END
        WHERE id = $1
        RETURNING ${col} AS muted_at`,
      [threadId]
    );
    res.json({ muted: updated.muted_at !== null });
  } catch (err) {
    console.error('[premium-chat/mute]', err.message);
    res.status(500).json({ error: 'Failed to toggle mute' });
  }
});

// ── POST /api/premium-chat/me/read-receipts ──────────────────────────────────
// Toggle hide_read_receipts for the requesting user.

router.post('/me/read-receipts', authenticate, async (req, res) => {
  const userId = req.user.id;
  try {
    const { rows: [updated] } = await pgPool.query(
      `UPDATE users SET hide_read_receipts = NOT hide_read_receipts WHERE uuid = $1
       RETURNING hide_read_receipts`,
      [userId]
    );
    res.json({ hide_read_receipts: updated.hide_read_receipts });
  } catch (err) {
    console.error('[premium-chat/read-receipts]', err.message);
    res.status(500).json({ error: 'Failed to update preference' });
  }
});

// ── GET /api/premium-chat/config ─────────────────────────────────────────────
// Public config consumed by the frontend. No auth required.

router.get('/config', (_req, res) => {
  const retentionEnabled = process.env.PREMIUM_CHAT_RETENTION_ENABLED === 'true';
  res.json({
    free_message_quota: pcs.FREE_PAIR_QUOTA,
    retention_enabled: retentionEnabled,
    retention_days: retentionEnabled ? Math.max(1, parseInt(process.env.PREMIUM_CHAT_RETENTION_DAYS, 10) || 1) : null,
    retention_coins: retentionEnabled ? Math.max(1, parseInt(process.env.PREMIUM_CHAT_RETENTION_COINS, 10) || 5) : null,
  });
});

module.exports = router;
