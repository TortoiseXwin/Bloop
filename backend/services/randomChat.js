'use strict';

const C = require('../config/matchV2');
const matchStats = require('./matchStats');

const K = {
  active: (earnerId) => `freechat:active:${earnerId}`,
  conv:   (convId) => `freechat:conv:${convId}`,
};
const CONV_TTL_SECS = 2 * 86400;

async function activeSlots(redis, earnerId) {
  return redis.zCount(K.active(earnerId), Date.now() - C.FREE_CHAT_CONFIG.ACTIVE_SECS * 1000, '+inf').catch(() => 0);
}

async function touchActive(redis, earnerId, threadId) {
  await redis.multi()
    .zAdd(K.active(earnerId), [{ score: Date.now(), value: String(threadId) }])
    .zRemRangeByScore(K.active(earnerId), 0, Date.now() - C.FREE_CHAT_CONFIG.ACTIVE_SECS * 1000)
    .expire(K.active(earnerId), C.FREE_CHAT_CONFIG.ACTIVE_SECS)
    .exec().catch(() => {});
}

async function rememberThread(redis, convId, thread) {
  await redis.multi()
    .hSet(K.conv(convId), { thread: String(thread.id), payer: String(thread.payer_uuid), earner: String(thread.earner_uuid) })
    .expire(K.conv(convId), CONV_TTL_SECS)
    .exec().catch(() => {});
}

async function getThread(pg, redis, convId) {
  const h = await redis.hGetAll(K.conv(convId)).catch(() => null);
  if (h?.thread) return { id: h.thread, payer_uuid: h.payer, earner_uuid: h.earner };
  const { rows: [t] } = await pg.query(
    `SELECT id, payer_uuid, earner_uuid FROM random_chat_threads
     WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [convId]
  );
  if (t) await rememberThread(redis, convId, t);
  return t || null;
}

async function onMessage(pg, redis, thread, senderId) {
  const role = String(senderId) === String(thread.payer_uuid) ? 'payer'
             : String(senderId) === String(thread.earner_uuid) ? 'earner' : null;
  if (!role) return;
  const { rows: [t] } = await pg.query(`
    WITH old AS (SELECT id, last_sender FROM random_chat_threads WHERE id = $1 FOR UPDATE)
    UPDATE random_chat_threads r SET
      payer_msgs = r.payer_msgs + CASE WHEN $2 = 'payer'  THEN 1 ELSE 0 END,
      earner_msgs = r.earner_msgs + CASE WHEN $2 = 'earner' THEN 1 ELSE 0 END,
      reciprocated_turns = r.reciprocated_turns + CASE WHEN old.last_sender IS NOT NULL AND old.last_sender <> $2 THEN 1 ELSE 0 END,
      first_payer_msg_at = CASE WHEN r.first_payer_msg_at IS NULL AND $2 = 'payer' THEN now() ELSE r.first_payer_msg_at END,
      earner_first_reply_secs = CASE
        WHEN r.earner_first_reply_secs IS NULL AND $2 = 'earner' AND r.first_payer_msg_at IS NOT NULL
        THEN GREATEST(0, EXTRACT(EPOCH FROM now() - r.first_payer_msg_at))::int
        ELSE r.earner_first_reply_secs END,
      last_sender = $2,
      last_message_at = now()
    FROM old WHERE r.id = old.id
    RETURNING r.payer_msgs, r.earner_msgs, r.reciprocated_turns, r.earner_first_reply_secs,
              (old.last_sender IS NOT NULL AND old.last_sender <> $2) AS turned`,
    [thread.id, role]
  );
  if (!t) return;
  touchActive(redis, thread.earner_uuid, thread.id);
  const earner = String(thread.earner_uuid);
  const signal = {};
  if (role === 'payer' && t.payer_msgs === 1 && t.earner_msgs === 0) { signal.d = 1; signal.threads = 1; }
  if (role === 'earner' && t.earner_msgs === 1
      && t.earner_first_reply_secs != null && t.earner_first_reply_secs <= C.CHAT_REPLY_WINDOW_SECS) {
    signal.a = 1; signal.d = -1;
  }
  if (t.turned) signal.turns = 1;
  if (t.turned && t.reciprocated_turns === C.GOOD_THREAD_TURNS) signal.good = 1;
  if (Object.keys(signal).length) await matchStats.recordChat(earner, signal);
}

module.exports = { K, activeSlots, touchActive, rememberThread, getThread, onMessage };