// Free-chat rules for the strangers Messages inbox and Discover.
//
// * Messaging a Female: 3 free messages per conversation until she replies.
//   After that the sender needs VIP credits (10 coins = 4 messages). No coins = cannot send.
//   Once she replies, the conversation is free for both sides.
// * Ignore tracking: a Female who leaves 3 conversations/requests unanswered for 3 min
//   within 15 min is marked Away (stops getting free requests; VIP still delivered).
// * Ephemeral: everything a user has in the inbox is deleted shortly after their last tab closes.

const { FREE_CHAT_CONFIG, VIP_MESSAGING } = require('./runtimeConfig');
const REPLY_WINDOW_MS = 3 * 60 * 1000;
const IGNORE_LIMIT = 3;
const IGNORE_WINDOW_MS = 15 * 60 * 1000;
const AWAY_TTL_SECS = 60 * 60;
const REPLYING_NOW_MS = 5 * 60 * 1000;
// A page refresh drops the socket for a second or two; only wipe after a real absence.
const WIPE_GRACE_MS = (parseInt(process.env.CHAT_WIPE_GRACE_SECS, 10) || 60) * 1000;

const isFemale = (g) => ['female', 'woman'].includes((g || '').toLowerCase());

const K = {
  credits: (conv, sender) => `vip:credit:${conv}:${sender}`,
  pending: (uid) => `reply:pending:${uid}`,
  pendingIdx: 'reply:pending:users',
  ignores: (uid) => `reply:ignores:${uid}`,
  away: (uid) => `chat:away:${uid}`,
  lastReply: (uid) => `reply:last:${uid}`,
  stats: (uid) => `reply:stats:${uid}`,
  wipeQueue: 'chat:wipe:pending',
  wipeAttempts: (uid) => `chat:wipe:attempts:${uid}`,
};

const WIPE_MAX_ATTEMPTS = 5;

// Spend one VIP credit only if one is left. Atomic, one round trip, and never creates the key
// (a bare DECR on a missing key leaves a TTL-less -1, and DECR+DEL could wipe a pack bought in between).
const SPEND_CREDIT_LUA = "local v = tonumber(redis.call('GET', KEYS[1]) or '0') if v > 0 then return redis.call('DECR', KEYS[1]) end return -1";

// Give back one spent credit (message failed to save). INCR keeps the existing TTL; if the key
// expired meanwhile, recreate it with a fresh 24h TTL so the refunded credit isn't TTL-less.
const REFUND_CREDIT_LUA = "local v = redis.call('INCR', KEYS[1]) if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], 86400) end return v";

async function refundCredit(redis, conversationId, senderId) {
  return redis.eval(REFUND_CREDIT_LUA, { keys: [K.credits(conversationId, senderId)] });
}

async function spendableCoins(pgPool, uid) {
  const { rows: [bal] } = await pgPool.query(
    'SELECT GREATEST(0, coin_balance - COALESCE(coin_hold, 0))::int AS balance FROM users WHERE uuid = $1', [uid]
  );
  return bal?.balance ?? 0;
}

// -- Sending -----------------------------------------------------------------

/**
 * Decide whether senderId may send one more message in this conversation.
 * Consumes a VIP credit when one is needed.
 * @returns {{ ok: true, vip?: boolean, awaitingReply?: boolean } | { ok: false, code: string, error: string, price?: number, messages?: number, balance?: number }}
 */
async function checkSend({ pgPool, redis, conversationId, senderId, receiverId, randomThread = null }) {
  if (!senderId || String(senderId) === String(receiverId)) return { ok: true };
  const { rows: [rt] } = await pgPool.query(
    `SELECT (SELECT gender FROM users WHERE uuid = $3) AS receiver_gender,
            EXISTS (SELECT 1 FROM messages WHERE conversation_id = $1 AND sender_uuid = $3) AS replied,
            (SELECT COUNT(*) FROM messages WHERE conversation_id = $1 AND sender_uuid = $2) AS sent,
            (SELECT COUNT(*) FROM random_threads WHERE conversation_id = $1 AND payer_uuid = $2) >= $4 AS random_capped,
            EXISTS (SELECT 1 FROM friend_requests WHERE status = 'accepted'
                    AND ((sender_uuid = $2 AND receiver_uuid = $3) OR (sender_uuid = $3 AND receiver_uuid = $2))) AS friends`,
    [conversationId, senderId, receiverId, FREE_CHAT_CONFIG.FREE_CHAT_PAIR_CAP_MSGS]
  );
  if (!isFemale(rt?.receiver_gender) || rt.replied || rt.random_capped) {
    return { ok: false, status: 400, code: 'NOT_NEEDED', error: 'This chat is free — no VIP messages needed.' };
  }
  if (rt.friends) return { ok: true };

  // As soon as she has replied, the conversation is free for both sides.
  if (rt?.replied) return { ok: true };

  if (Number(rt?.sent || 0) < FREE_CHAT_CONFIG.FREE_CHAT_PAIR_CAP_MSGS) {
    const left = await redis.eval(SPEND_CREDIT_LUA, { keys: [K.credits(conversationId, senderId)] }).catch(() => -1);
    if (left >= 0) return { ok: true, vip: true, awaitingReply: true };
    const balance = await spendableCoins(pgPool, senderId);
    return {
      ok: false, code: balance < VIP_MESSAGING.VIP_PACK_COINS ? 'NO_COINS' : 'NEED_VIP',
      error: "You've used the 3 free messages. Buy 4 VIP messages to continue.",
      price: VIP_MESSAGING.VIP_PACK_COINS, messages: VIP_MESSAGING.VIP_PACK_MSGS, balance,
    };
  }

  // Spendable balance (coin_balance minus coin_hold) — same rule the debit enforces,
  // so the sheet never offers "Pay 10 coins" for a purchase that will fail.
  const left = await redis.eval(SPEND_CREDIT_LUA, { keys: [K.credits(conversationId, senderId)] }).catch(() => -1);
  if (left >= 0) return { ok: true, vip: true, awaitingReply: true };

  const balance = await spendableCoins(pgPool, senderId);
  if (balance < VIP_MESSAGING.VIP_PACK_COINS) {
    return { ok: false, code: 'NO_COINS', error: "She hasn't replied yet. Send VIP messages to continue.", price: VIP_MESSAGING.VIP_PACK_COINS, messages: VIP_MESSAGING.VIP_PACK_MSGS, balance };
  }
  return { ok: false, code: 'VIP_REQUIRED', error: "She hasn't replied yet. Send VIP messages to continue.", price: VIP_MESSAGING.VIP_PACK_COINS, messages: VIP_MESSAGING.VIP_PACK_MSGS, balance };
}

/** Charge 10 coins and grant 4 VIP messages for this conversation. */
async function buyVipPack({ pgPool, redis, conversationId, senderId }) {
  const { rows: [conv] } = await pgPool.query(
    'SELECT user1_uuid, user2_uuid FROM conversations WHERE id = $1 AND (user1_uuid = $2 OR user2_uuid = $2)',
    [conversationId, senderId]
  );
  if (!conv) return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Access denied' };
  const receiverId = conv.user1_uuid === senderId ? conv.user2_uuid : conv.user1_uuid;

  const { rows: [rt] } = await pgPool.query(
    `SELECT (SELECT gender FROM users WHERE uuid = $3) AS receiver_gender,
            EXISTS (SELECT 1 FROM messages WHERE conversation_id = $1 AND sender_uuid = $3) AS replied,
            EXISTS (SELECT 1 FROM random_threads WHERE conversation_id = $1 AND payer_uuid = $2
                    AND (SELECT COUNT(*) FROM messages WHERE conversation_id = $1 AND sender_uuid = $2) >= $4) AS random_capped`,
    [conversationId, senderId, receiverId, FREE_CHAT_CONFIG.FREE_CHAT_PAIR_CAP_MSGS]
  );
  if (!isFemale(rt?.receiver_gender) || rt.replied || rt.random_capped) {
    return { ok: false, status: 400, code: 'NOT_NEEDED', error: 'This chat is free — no VIP messages needed.' };
  }

  // Debit and its ledger row commit together. Coins held for a live call aren't spendable
  // (and would trip CHECK coin_hold <= coin_balance).
  const creditKey = K.credits(conversationId, senderId);
  const client = await pgPool.connect();
  let deduct;
  let credits;
  let granted = false;
  try {
    await client.query('BEGIN');
    // Serialise purchases per conversation (same lock the send path takes) and refuse to
    // charge again while paid credits remain — a double-tap, retry or second tab must not
    // buy two packs.
    await client.query('SELECT pg_advisory_xact_lock($1)', [conversationId]);
    const existing = parseInt(await redis.get(creditKey), 10) || 0;
    if (existing > 0) {
      await client.query('ROLLBACK');
      const { rows: [u] } = await pgPool.query('SELECT coin_balance FROM users WHERE uuid = $1', [senderId]);
      return { ok: true, credits: existing, balance: u?.coin_balance ?? 0, alreadyHad: true };
    }
    const { rows: [deduct] } = await client.query(
      `UPDATE users SET coin_balance = coin_balance - $2
       WHERE uuid = $1 AND coin_balance - coin_hold >= $2
       RETURNING coin_balance`,
      [senderId, VIP_MESSAGING.VIP_PACK_COINS]
    );
    if (!deduct) {
      await client.query('ROLLBACK');
      return { ok: false, status: 402, code: 'NO_COINS', error: `You need ${VIP_MESSAGING.VIP_PACK_COINS} coins.`, price: VIP_MESSAGING.VIP_PACK_COINS };
    }
    await client.query(
      `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, from_user_uuid)
       VALUES($1, $2, 'vip_messages', $3, $4)`,
      [senderId, -VIP_MESSAGING.VIP_PACK_COINS, deduct.coin_balance, receiverId]
    );
    // Grant credits before COMMIT, still under the lock: if Redis fails the debit rolls back,
    // so a user can never be charged without getting the messages. INCRBY+EXPIRE in one
    // MULTI so paid credits can't be left without a TTL.
    [credits] = await redis.multi().incrBy(creditKey, VIP_MESSAGING.VIP_PACK_MSGS).expire(creditKey, 86400).exec();
    granted = true;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    // COMMIT itself failed after the grant — take the credits back so they aren't free.
    if (granted) await redis.decrBy(creditKey, VIP_MESSAGING.VIP_PACK_MSGS).catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return { ok: true, credits, balance: deduct.coin_balance };
}

// -- Reply / ignore tracking -------------------------------------------------

async function markAwaitingReply(redis, recipientId, convKey) {
  await Promise.all([
    redis.zAdd(K.pending(recipientId), [{ score: Date.now(), value: String(convKey) }], { NX: true }).catch(() => {}),
    redis.sAdd(K.pendingIdx, String(recipientId)).catch(() => {}),
  ]);
}

// Runs on every message send. Independent commands are batched (3 round trips instead of 7).
async function markReplied(redis, uid, convKey) {
  const [since] = await Promise.all([
    redis.zScore(K.pending(uid), String(convKey)).catch(() => null),
    redis.set(K.lastReply(uid), String(Date.now()), { EX: 3600 }).catch(() => {}),
    redis.del(K.away(uid)).catch(() => {}),
  ]);
  if (since == null) return;
  const [_, prev] = await Promise.all([
    redis.zRem(K.pending(uid), String(convKey)).catch(() => {}),
    redis.hGetAll(K.stats(uid)).catch(() => ({})),
  ]);
  const secs = Math.max(1, Math.round((Date.now() - since) / 1000));
  const avg = prev.avg ? Math.round(Number(prev.avg) * 0.7 + secs * 0.3) : secs;
  await redis.multi()
    .hSet(K.stats(uid), { avg: String(avg), n: String((parseInt(prev.n, 10) || 0) + 1) })
    .expire(K.stats(uid), 86400)
    .exec()
    .catch(() => {});
}

async function sweepIgnores(redis) {
  const now = Date.now();
  const users = await redis.sMembers(K.pendingIdx).catch(() => []);
  // Users are swept concurrently and each user's independent commands are batched, so the
  // whole sweep is ~5 pipelined round trips instead of up to 7 sequential ones per user.
  // Items scores are stored <= now, so trimming the window before alongside the ZADD is equivalent.
  await Promise.all(users.map(async (uid) => {
    const [expired] = await Promise.all([
      redis.zRangeByScore(K.pending(uid), 0, now - REPLY_WINDOW_MS).catch(() => []),
      redis.zRemRangeByScore(K.ignores(uid), 0, now - IGNORE_WINDOW_MS).catch(() => {}),
    ]);
    if (expired.length) {
      // Record only the entries this run removed; another worker sweeping the same user at the
      // same instant would otherwise count each ignore twice and mark her Away early.
      const removed = await Promise.all(expired.map((c) => redis.zRem(K.pending(uid), c).catch(() => 0)));
      const claimed = expired.filter((_, i) => removed[i] === 1);
      if (claimed.length) {
        await redis.zAdd(K.ignores(uid), claimed.map((c, i) => ({ score: now + i, value: `${c}:${now}` }))).catch(() => {});
      }
    }
    const [recent, remaining] = await Promise.all([
      redis.zCard(K.ignores(uid)).catch(() => 0),
      redis.zCard(K.pending(uid)).catch(() => 0),
    ]);
    if (recent >= IGNORE_LIMIT) await redis.set(K.away(uid), '1', { EX: AWAY_TTL_SECS }).catch(() => {});
    if (!remaining) await redis.sRem(K.pendingIdx, uid).catch(() => {});
  }));
}

/** @returns {Promise>} */
async function getChatStatuses(redis, uids) {
  const out = new Map();
  if (!uids.length) return out;
  const now = Date.now();
  // One pipelined batch (was two sequential round trips).
  const [aways, lasts, avgs] = await Promise.all([
    redis.mGet(uids.map((u) => K.away(u))).catch(() => uids.map(() => null)),
    redis.mGet(uids.map((u) => K.lastReply(u))).catch(() => uids.map(() => null)),
    Promise.all(uids.map((u) => redis.hGet(K.stats(u), 'avg').catch(() => null))),
  ]);
  uids.forEach((u, i) => {
    out.set(String(u), {
      away: !!aways[i],
      replyingNow: !!lasts[i] && now - parseInt(lasts[i], 10) < REPLYING_NOW_MS,
      avgReplySecs: avgs[i] ? parseInt(avgs[i], 10) : null,
    });
  });
  return out;
}

async function isAway(redis, uid) {
  return !!(await redis.get(K.away(uid)).catch(() => null));
}

// -- Ephemeral wipe ----------------------------------------------------------

async function scheduleWipe(redis, uid) {
  await redis.zAdd(K.wipeQueue, [{ score: Date.now() + WIPE_GRACE_MS, value: String(uid) }]).catch(() => {});
}

async function cancelWipe(redis, uid) {
  await redis.zRem(K.wipeQueue, String(uid)).catch(() => {});
}

/** Delete every conversation (and, via cascade, every message) the user is part of. */
async function wipeUser(pgPool, redis, io, uid) {
  const { rows } = await pgPool.query(
    `DELETE FROM conversations WHERE user1_uuid = $1 OR user2_uuid = $1
     RETURNING id, user1_uuid, user2_uuid`,
    [uid]
  );
  // Redis cleanup for every conversation goes out as one pipelined batch (was 2 round trips each).
  const cleanup = [redis.del([K.pending(uid), K.ignores(uid)]).catch(() => {})];
  for (const c of rows) {
    const other = c.user1_uuid === uid ? c.user2_uuid : c.user1_uuid;
    io?.to(`user:${other}`).emit('chat:conversation_wiped', { conversationId: c.id });
    cleanup.push(
      redis.sRem(K.pendingIdx, String(c.id)).catch(() => {}),
      redis.del([K.credits(c.id, uid), K.credits(c.id, other)]).catch(() => {}),
    );
  }
  await Promise.all(cleanup);
  return rows.length;
}

async function runDueWipes(pgPool, redis, io, presence) {
  const due = await redis.zRangeByScore(K.wipeQueue, 0, Date.now()).catch(() => []);
  for (const uid of due) {
    // ZREM doubles as a claim: if another instance already took this entry, skip it.
    const claimed = await redis.zRem(K.wipeQueue, uid).catch(() => 0);
    if (!claimed) continue;
    const online = await presence?.isOnline(redis, uid).catch(() => false);
    if (online) continue;
    try {
      const n = await wipeUser(pgPool, redis, io, uid);
      if (n) console.log(`[chat-wipe] removed ${n} conversation(s) for ${uid}`);
      await redis.del(K.wipeAttempts(uid)).catch(() => {});
    } catch (err) {
      const [attempts] = await redis.multi()
        .incr(K.wipeAttempts(uid))
        .expire(K.wipeAttempts(uid), 3600)
        .exec()
        .catch(() => [WIPE_MAX_ATTEMPTS]);
      if (attempts >= WIPE_MAX_ATTEMPTS) {
        console.error(`[chat-wipe] giving up on ${uid} after ${attempts} attempts:`, err.message);
        await redis.del(K.wipeAttempts(uid)).catch(() => {});
        continue;
      }
      console.error(`[chat-wipe] attempt ${attempts} failed for ${uid}, retrying:`, err.message);
      // The claim above removed the entry; put it back with a growing delay.
      redis.zAdd(K.wipeQueue, [{ score: Date.now() + attempts * 15_000, value: uid }]).catch(() => {});
    }
  }
}

module.exports = {
  REPLY_WINDOW_MS,
  VIP_MESSAGING,
  isFemale, checkSend, buyVipPack, refundCredit,
  markAwaitingReply, markReplied, sweepIgnores, getChatStatuses, isAway,
  scheduleWipe, cancelWipe, wipeUser, runDueWipes,
};
