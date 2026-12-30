'use strict';

const mm = require('../services/matchmakingService');
const presence = require('../services/presence');
const mmPresence = require('../services/mmPresence');
const featureFlags = require('../config/featureFlags');
const obs = require('../middleware/observability');
const {
  payerRate,
  fundedSecondsFor,
  minimumBalanceCheck,
  startFundingCheck,
  closeUnfundedCall,
  switchSplit,
  CALL_BILLING,
} = require('../services/callBillingService');
const { clearBillingTimer, registerBillingTimer, clearActivaeCallMarkers } = require('../services/cleanupService');
const pushService = require('../services/pushService');
const chatRules = require('../services/chatRules');
const sessionStore = require('../services/sessionStore');
const blockService = require('../services/blockService');
const featureSwitches = require('../services/featureSwitches');
const photoStorage = require('../utils/photoStorage');
const { runLocked } = require('../services/redisLock');
const callPause = require('../services/callPause');

const CLUSTER_CAP = 200; // people per Discover room
const CLUSTER_ASSIGN_TTL_S = 1800; // refreshed on every presence ping
const STATUS_TTL_S = 7200; // user_status:{uid}:status
const LAST_ACTIVE_TTL_S = 30 * 24 * 3600; // user_status:{uid}:last_active
const BLOCKED_ACCOUNT_STATUSES = new Set(['banned', 'deleted']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// call_sessions.id is VARCHAR(40): nanoid(20) for direct calls, 24-hex for matchmaking.
const isCallIdLike = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
// Per-socket reuse window for the block set on high-frequency relays (typing, ICE, game
// actions). Contact-starting events (call:initiate, chat requests) always read fresh.
const BLOCK_SET_LOCAL_TTL_MS = 15000;

// Per-socket flood guard: more than SOCKET_BUCKET_MAX events in SOCKET_BUCKET_MS is dropped;
// three consecutive breached windows (or a 5x burst) disconnect the socket.
const SOCKET_BUCKET_MAX = 200;
const SOCKET_BUCKET_MS = 10000;
// Offline side effects wait this long so a mobile blip doesn't flip an earner off for everyone.
const OFFLINE_DEBOUNCE_MS = 8000;
// Reconnect grace before the peer is told the other side is gone (client shows "Reconnecting...").
const PEER_GONE_DELAY_MS = 31000;
const PEER_GONE_KEY = 'call:peer_gone:due';

// Atomically read two keys and delete both prevents call:reconnect race between
// concurrent disconnect handlers. Returns [doneValue, reconnectValue].
const GET_DEL_TWO_LUA = `
local v1 = redis.call('GET', KEYS[1])
local v2 = redis.call('GET', KEYS[2])
redis.call('DEL', KEYS[1], KEYS[2])
return {v1, v2}
`;

// Per-user offline debounce timer handles cancels previous timer on rapid reconnect/disconnect.
const offlineTimers = new Map();

function setupSockets(io, { pgPool, redisClient, metrics, LEGACY_GUEST_NAME_RE, nanoid, MESSAGE_TRACE }) {
  pushService.setDependencies(pgPool);
  callPause.setClient(redisClient);
  // Cumulative socket health counters, exposed on /api/admin/metrics.
  const sockMetrics = {
    connects: 0,
    disconnects: 0,
    disconnectReasons: {},
    handlerErrors: 0,
    rateLimited: 0,
    unknownEvents: 0,
  };
  metrics.socket = sockMetrics;
  let disconnectsThisMinute = 0;

  const socketHealthTick = setInterval(() => {
    const live = io.sockets.sockets.size;
    if (disconnectsThisMinute > Math.max(50, live * 0.2)) {
      console.warn(
        `[socket-health] ${disconnectsThisMinute} disconnects in the last minute with ${live} live sockets possible outage or network event`
      );
    }
    disconnectsThisMinute = 0;
  }, 60000);
  socketHealthTick.unref?.();

  // sweepIgnores and runDueWipes are now registered in cleanupService.initCleanupService
  // so they run regardless of whether the socket layer is active.
  const chatRulesTick = null;

  // Earners left online past EARNER_MAX_ONLINE_HOURS go offline (wellbeing + stale presence);
  // an earner in a live call is skipped and picked up on the next pass.
  const EARNER_MAX_ONLINE_MS = (Number(process.env.EARNER_MAX_ONLINE_HOURS) || 12) * 3600000;
  const earnerOnlineCapTick = setInterval(async () => {
    const lock = await redisClient
      .set('earner:online_cap:lock', '1', { NX: true, EX: 50 })
      .catch(() => null);
    if (lock !== 'OK') return;
    try {
      const due = await redisClient.zRangeByScore(
        'earner:online_since',
        0,
        Date.now() - EARNER_MAX_ONLINE_MS
      );
      for (const uid of due) {
        if (await redisClient.exists(`call:user:${uid}:active`)) continue;
        const {
          rows: [earner] = [],
        } = await pgPool.query(
          `UPDATE users
           SET audio_available = false, video_available = false, chat_available = false, updated_at = NOW()
           WHERE uuid = $1 AND (audio_available OR video_available OR chat_available)
           RETURNING id, uuid, name, profile_picture, gender, language, premium_tier`,
          [uid]
        );
        await redisClient.zRem('earner:online_since', uid);
        if (!earner) continue;
        mm.dequeueEarner(earner, ['audio', 'video', 'chat']).catch(() => {});
        io.to(`user:${uid}`).emit('earner:forced_offline', { reason: 'max_online_hours' });
        emitStatusChange(uid, 'offline');
      }
    } catch (err) {
      console.error('[earner-online-cap]', err.message);
    }
  }, 60000);
  earnerOnlineCapTick.unref?.();

  // Helpers

  function traceMessage(event, payload = {}) {
    obs.socket(event, payload.userId ?? payload.payerId ?? payload.earnerId ?? payload.from ?? null);
    if (!MESSAGE_TRACE) return;
    console.log(`[message-trace] ${event}`, payload);
  }

  // Scoped status broadcast emits only to users subscribed to this userId's status.
  function emitStatusChange(userId, status) {
    const room = `status-watchers:${userId}`;
    const size = io.sockets.adapter.rooms.get(room)?.size || 0;
    metrics.broadcasts++;
    metrics.broadcastRecipients += size;
    io.to(room).emit('user_status_change', { userId, status });
  }

  // Stranger Chat: end session and notify partner
  async function endStrangerSession(uid) {
    try {
      const userId = String(uid);
      const sessionId = await redisClient.get(`stranger:active:${userId}`);
      if (!sessionId) return;
      const metaStr = await redisClient.get(`stranger:chat:${sessionId}`);
      let partnerId = null;
      if (metaStr) {
        try {
          const meta = JSON.parse(metaStr);
          partnerId = meta.user1 === userId ? meta.user2 : meta.user1;
        } catch {
          /* non-fatal */
        }
      }
      await Promise.all([
        redisClient.del(`stranger:chat:${sessionId}`),
        redisClient.del(`stranger:msgs:${sessionId}`),
        redisClient.del(`stranger:active:${userId}`),
        partnerId ? redisClient.del(`stranger:active:${partnerId}`) : Promise.resolve(),
      ]);
      if (partnerId) {
        io.to(`user:${partnerId}`).emit('stranger:chat_ended', { reason: 'partner_left' });
        const partnerOnPage = await redisClient.get(`stranger:session:${partnerId}`).catch(() => null);
        if (partnerOnPage) {
          await redisClient.sAdd('strangers:available', partnerId).catch(() => {});
        }
      }
      redisClient.del('platform:stats').catch(() => {});
    } catch {
      /* non-fatal */
    }
  }

  // Server-side billing start
  // Triggered from the call:answer socket handler: the earner's WebRTC answer confirms both
  // sides are actively negotiating, so this is the earliest safe point to register billing.
  // Firing on call:offer (the payer's SDP offer) was premature: the earner hadn't answered yet,
  // so a failed ICE negotiation left a ringing call stuck as 'active' and billed the payer.
  // The conditional ringing -> active UPDATE is the once-only guard: exactly one caller
  // (this or the REST route) flips the row and registers billing. A row with no receiver
  // (matchmaking match not yet completed) never starts.
  async function startCallBilling(callId) {
    // Owner decision 2: a paid call only goes live if the payer can still fund a minute.
    const funding = await startFundingCheck(pgPool, callId);
    if (!funding.ok) {
      const closed = await closeUnfundedCall(pgPool, callId);
      if (closed && io) {
        const payload = { callId, reason: 'insufficient_coins' };
        io.to(`user:${closed.caller_uuid}`).emit('call:end', payload);
        io.to(`user:${closed.receiver_uuid}`).emit('call:end', payload);
      }
      return;
    }

    const { rows } = await pgPool.query(
      `UPDATE call_sessions
       SET status = 'active', started_at = COALESCE(started_at, NOW())
       WHERE id = $1 AND status = 'ringing' AND receiver_uuid IS NOT NULL
       RETURNING caller_uuid, receiver_uuid, call_type, mode, locked_rate_coins`,
      [callId]
    );
    const sess = rows[0];
    if (!sess) return; // already active or ended
    const { caller_uuid, receiver_uuid, call_type, mode, locked_rate_coins } = sess;

    // Track active call per user for disconnect reconnect grace key
    if (receiver_uuid) {
      await Promise.all([
        redisClient.set(`call:user:${caller_uuid}:active`, callId, { EX: 7200 }),
        redisClient.set(`call:user:${receiver_uuid}:active`, callId, { EX: 7200 }),
      ]).catch(() => {});
    }

    if (call_type === 'chat') return; // chat is billed per-message

    // Broadcast busy status so friend-presence shows earner as unavailable
    if (receiver_uuid && io) {
      io.to(`status-watchers:${receiver_uuid}`).emit('user_status_change', {
        userId: receiver_uuid,
        status: 'busy',
      });
    }

    const { rows: br } = await pgPool.query(
      'SELECT u.coin_balance, u.promotional_coin_balance FROM users u WHERE u.uuid = $1',
      [caller_uuid]
    );
    if (!br[0]) return;

    const coinBalance = br[0].coin_balance || 0;
    const promoBalance = br[0].promotional_coin_balance || 0;

    let endAt;
    let rateCoinsPerMin = 0;
    let affordableMinutes = 0;
    let promoSecs = 0;

    if (mode === 'earner_free') {
      endAt = Date.now() + CALL_BILLING.EARNER_FREE_MAX_SECS * 1000;
      affordableMinutes = CALL_BILLING.EARNER_FREE_MAX_SECS / 60;
    } else if (mode === 'timepass') {
      const { rows: tp } = await pgPool.query(
        `SELECT s.daily_limit_mins, COALESCE(u.minutes_used, 0) AS minutes_used
         FROM earner_free_connect_settings s
         LEFT JOIN free_connect_usage u
           ON u.earner_uuid = s.earner_uuid AND u.usage_date = CURRENT_DATE
         WHERE s.earner_uuid = $1 AND s.enabled = TRUE`,
        [receiver_uuid]
      );
      const remainingMins = tp[0] ? Math.max(0, tp[0].daily_limit_mins - tp[0].minutes_used) : 0;
      endAt = Date.now() + Math.max(remainingMins, 1) * 60000;
      affordableMinutes = remainingMins;
    } else {
      // Same rate and per-second funding settlement uses (rate locked at queue entry; promo uncapped).
      rateCoinsPerMin = payerRate(call_type, locked_rate_coins);
      const fundedSecs = fundedSecondsFor({
        rate: rateCoinsPerMin,
        regularBalance: coinBalance,
        promoBalance,
      });
      affordableMinutes = Math.min(40, Math.floor(fundedSecs / 60));
      endAt = Date.now() + Math.max(fundedSecs, 30) * 1000 + 30_000;
      promoSecs = fundedSecondsFor({
        rate: rateCoinsPerMin,
        regularBalance: 0,
        promoBalance,
      });
      endAt = Math.min(endAt, Date.now() + CALL_BILLING.CALL_MAX_SECS * 1000 + 30_000);
    }

    await pgPool.query(
      `UPDATE call_sessions
       SET billing_end_at = $1
       WHERE id = $2 AND status = 'active' AND billing_end_at IS NULL`,
      [new Date(endAt), callId]
    ).catch((err) => console.error('[call:offer] billing end_at:', err.message));

    await redisClient.zAdd('call:billing_watchlist', { score: endAt, value: callId });
    registerBillingTimer(callId, endAt - Date.now());

    const billingPayload = {
      callId,
      affordableMinutes,
      rateCoinsPerMin,
      endsAt: endAt,
      promoCoins: promoBalance,
      promoSecs,
    };
    io.to(`user:${caller_uuid}`).emit('call:billing_info', billingPayload);
    if (io && receiver_uuid) {
      io.to(`user:${receiver_uuid}`).emit('call:billing_info', billingPayload);
    }

    console.log(
      `[call:offer] billing started callId=${callId} callerId=${caller_uuid} mode=${mode} endAt=${new Date(endAt).toISOString()}`
    );
  }

  // Socket.IO Authentication Middleware
  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie || '';
      const match = cookieHeader.match(/(?:^|;\s*)authToken=([^;]+)/);
      const token = match ? decodeURIComponent(match[1]) : null;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const session = await redisClient.get(`session:${token}`);
      if (!session) {
        return next(new Error('Session expired or invalid'));
      }

      const user = JSON.parse(session);

      if (BLOCKED_ACCOUNT_STATUSES.has(user.account_status)) {
        return next(new Error('Account unavailable'));
      }

      // Resolve integer session id -> UUID (old sessions store integer pk)
      if (/^\d+$/.test(String(user.id))) {
        const cacheKey = `id_to_uuid:${user.id}`;
        let uuid = await redisClient.get(cacheKey).catch(() => null);
        if (!uuid) {
          const row = await pgPool.query('SELECT uuid FROM users WHERE id = $1', [user.id]);
          uuid = row.rows[0]?.uuid || null;
          if (uuid) redisClient.setEx(cacheKey, 86400, uuid).catch(() => {});
        }
        if (uuid) user.id = uuid;
      }

      if (user.is_guest && typeof user.name === 'string' && LEGACY_GUEST_NAME_RE.test(user.name)) {
        const newName = `Guest_${nanoid(7)}`;
        try {
          await pgPool.query('UPDATE users SET name = $1 WHERE uuid = $2', [newName, user.id]);
          user.name = newName;
          await sessionStore.patchSession(redisClient, token, user);
          console.log(`[guest-normalize] ${user.id} -> ${newName}`);
        } catch (e) {
          console.error('[guest-normalize] failed:', e.message);
        }
      }

      socket.data.user = user;
      socket.data.userId = user.id;
      socket.data.token = token;
      next();
    } catch (err) {
      console.error('[socket:auth]', err.message);
      next(new Error('Socket authentication failed'));
    }
  });

  // Connection handler

  // Pending call:peer_gone checks live in a Redis ZSET (member `callId|droppedUserId|peerId`, score due
  // time) so they survive a restart and run on whichever instance is up. ZREM is the claim, so two
  // instances never both fire one. Cancelled on clean call:end.
  async function clearPeerGoneTimers(callId) {
    const members = await redisClient.zRange(PEER_GONE_KEY, 0, -1).catch(() => []);
    const mine = members.filter((m) => m.startsWith(`${callId}|`));
    if (mine.length) await redisClient.zRem(PEER_GONE_KEY, mine).catch(() => {});
  }

  async function resolvePeerGone(member) {
    const [callId, droppedUserId, peerId] = member.split('|');
    const reconnected = await redisClient.get(`call:reconnect:done:${droppedUserId}`).catch(() => null);
    if (reconnected) return;
    const {
      rows: [live] = [],
    } = await pgPool
      .query("SELECT 1 FROM call_sessions WHERE id = $1 AND status = 'active'", [callId])
      .catch(() => ({ rows: [{}] })); // DB unavailable: still tell the peer
    if (!live) return;
    // Both sides gone: nobody is left to hang up, so settle now. The billing sweeper owns the
    // settlement (it also emits call:force_end to both parties).
    if (!(await presence.isOnline(redisClient, peerId))) {
      await redisClient.zAdd('call:billing_watchlist', { score: Date.now(), value: callId }).catch(() => {});
      return;
    }
    io.to(`user:${peerId}`).emit('call:peer_gone', { callId });
  }

  const peerGoneTick = setInterval(async () => {
    try {
      const due = await redisClient.zRangeByScore(PEER_GONE_KEY, 0, Date.now());
      for (const member of due) {
        if ((await redisClient.zRem(PEER_GONE_KEY, member)) !== 1) continue; // another instance claimed it
        resolvePeerGone(member).catch((err) => console.error('[peer-gone]', err.message));
      }
    } catch {
      /* Redis unavailable: retried next tick */
    }
  }, 5000);
  peerGoneTick.unref?.();

  // A hard-killed instance never runs its disconnect handlers, so also look for billed calls whose
  // participant has been offline past the grace and feed them into the same peer-gone path.
  const OFFLINE_SEEN_GRACE_MS = 35000;
  const deadParticipantTick = setInterval(
    () =>
      runLocked(redisClient, 'lock:dead_participant_tick', 12, async () => {
        try {
          const callIds = (await redisClient.zRange('call:billing_watchlist', 0, 499)) || [];
          for (const callId of callIds) {
            const raw = await redisClient.get(`call:participants:${callId}`).catch(() => null);
            if (!raw) continue;
            let pair;
            try {
              pair = JSON.parse(raw).map(String);
            } catch {
              continue;
            }
            if (pair.length !== 2) continue;
            for (const uid of pair) {
              const seenKey = `call:offline_seen:${callId}:${uid}`;
              if (await presence.isOnline(redisClient, uid)) {
                await redisClient.del(seenKey).catch(() => {});
                continue;
              }
              const first = await redisClient
                .set(seenKey, String(Date.now()), { NX: true, EX: 120 })
                .catch(() => null);
              if (first) continue;
              const since = Number(await redisClient.get(seenKey).catch(() => 0)) || Date.now();
              if (Date.now() - since < OFFLINE_SEEN_GRACE_MS) continue;
              const peerId = pair.find((id) => id !== uid);
              await redisClient
                .zAdd(
                  PEER_GONE_KEY,
                  { score: Date.now(), value: `${callId}|${uid}|${peerId}` },
                  { NX: true }
                )
                .catch(() => {});
            }
          }
        } catch {
          /* non-fatal */
        }
      }),
    15000
  );
  deadParticipantTick.unref?.();

  async function emitEarnerQueueState(userId, enqueued) {
    if (enqueued) {
      io.to(`user:${userId}`).emit('matchmaking:state', { phase: 'searching', reason: 'queued' });
      return;
    }
    const [active, resting, dqFor] = await Promise.all([
      redisClient.exists(`matchmaking:earner:active:${userId}`).catch(() => 0),
      redisClient.exists(`earner:rest:${userId}`).catch(() => 0),
      mmPresence.getDequeuedFor(redisClient, userId),
    ]);
    if (active) return;
    io.to(`user:${userId}`).emit(
      'matchmaking:state',
      resting ? { phase: 'paused', reason: 'auto_paused' } : { phase: 'idle', reason: dqFor || 'unavailable' }
    );
  }

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);
    sockMetrics.connects++;

    // Every handler runs through this wrapper: a throw or rejected promise is counted and logged
    // here instead of surfacing as an unhandled rejection.
    const rawOn = socket.on.bind(socket);
    socket.on = (event, fn) =>
      rawOn(event, (...args) => {
        const fail = (err) => {
          sockMetrics.handlerErrors++;
          console.error(`[socket:${event}]`, err?.message);
        };
        try {
          const out = fn(...args);
          if (out && typeof out.catch === 'function') out.catch(fail);
        } catch (err) {
          fail(err);
        }
      });

    // socket.use() rejections surface as an 'error' event; without a listener Socket.IO prints a stack.
    socket.on('error', () => {});

    let bucketCount = 0;
    let bucketStart = Date.now();
    let breaches = 0;

    socket.use((packet, next) => {
      const now = Date.now();
      if (now - bucketStart > SOCKET_BUCKET_MS) {
        breaches = bucketCount > SOCKET_BUCKET_MAX ? breaches + 1 : 0;
        bucketCount = 0;
        bucketStart = now;
      }
      bucketCount++;
      if (bucketCount > SOCKET_BUCKET_MAX) {
        sockMetrics.rateLimited++;
        if (breaches >= 2 || bucketCount > SOCKET_BUCKET_MAX * 5) socket.disconnect(true);
        return next(new Error('rate_limited'));
      }
      if (socket.listenerCount(packet[0]) === 0) {
        sockMetrics.unknownEvents++;
        return next(new Error('unknown_event'));
      }
      if (packet[1] == null) packet[1] = {}; // handlers destructure their payload
      next();
    });

    const lastEventAt = {};
    function throttled(key, ms) {
      const now = Date.now();
      if (now - (lastEventAt[key] || 0) < ms) return true;
      lastEventAt[key] = now;
      return false;
    }

    // Join the user room immediately so sessionStore.revokeAllSessions can reach
    // this socket even before the client emits user_online.
    if (socket.data.userId) socket.join(`user:${socket.data.userId}`);

    // Blocking (mutual invisibility)
    // Every user-to-user relay below checks this and silently drops the event, or reports
    // the other user as unavailable. blockService caches the set in Redis (blocks:{uuid});
    // relays additionally reuse it per socket for BLOCK_SET_LOCAL_TTL_MS.
    let blockedCache = null; // { ids: Set<string>, at: number }
    async function getMyBlockedIds(fresh = false) {
      const me = socket.data.userId;
      if (!me) return new Set();
      if (!fresh && blockedCache && Date.now() - blockedCache.at < BLOCK_SET_LOCAL_TTL_MS) {
        return blockedCache.ids;
      }
      const ids = await blockService.getBlockedIds(pgPool, redisClient, me);
      blockedCache = { ids, at: Date.now() };
      return ids;
    }

    // Fails closed: if the block set cannot be read, the contact is dropped.
    async function isBlockedWith(otherId, fresh = false) {
      if (!otherId || String(otherId) === String(socket.data.userId)) return false;
      try {
        return (await getMyBlockedIds(fresh)).has(String(otherId));
      } catch (err) {
        console.error('[socket:block-check]', err.message);
        return true;
      }
    }

    // Fixed-window per-user rate limit. SET NX EX seeds the window atomically with the INCR,
    // so a crash between INCR and EXPIRE can't leave a TTL-less key that rate-limits forever.
    // Returns true when over the limit. Redis unavailable allowed through.
    async function overRateLimit(name, limit, windowSecs = 60) {
      const rlKey = `rl:${name}:${socket.data.userId}`;
      try {
        const [, count] = await redisClient
          .multi()
          .set(rlKey, '0', { NX: true, EX: windowSecs })
          .incr(rlKey)
          .exec();
        return count > limit;
      } catch {
        return false; /* Redis unavailable allow through */
      }
    }

    // block:changed is emitted by blockService to both users' rooms; this hook sees it on every
    // socket of either user, on whichever node holds the socket. On a block: drop the cached
    // block set, end any stranger chat between the pair, and end their active call through the
    // normal client end path (call:end / /calls/end settles billing up to now).
    socket.onAnyOutgoing((event, payload) => {
      if (event !== 'block:changed') return;
      blockedCache = null;
      const me = socket.data.userId ? String(socket.data.userId) : null;
      const other = payload?.userId ? String(payload.userId) : null;
      if (!payload?.blocked || !me || !other || other === me) return;
      (async () => {
        const sessionId = await redisClient.get(`stranger:active:${me}`).catch(() => null);
        if (sessionId) {
          const metaStr = await redisClient.get(`stranger:chat:${sessionId}`).catch(() => null);
          let meta = null;
          try {
            meta = metaStr ? JSON.parse(metaStr) : null;
          } catch {
            meta = null;
          }
          if (meta && [String(meta.user1), String(meta.user2)].includes(other)) {
            await endStrangerSession(me);
          }
        }
        const callId = await redisClient.get(`call:user:${me}:active`).catch(() => null);
        if (callId && (await getCallPeer(callId)) === other) {
          socket.emit('call:end', { callId, reason: 'blocked' });
        }
      })().catch((err) => console.error('[socket:block-changed]', err.message));
    });

    // conversationId -> other participant uuid (null if not this user's conversation).
    const conversationPeers = new Map();
    async function loadConversationPeers(conversationIds) {
      const me = socket.data.userId;
      const missing = [...new Set(conversationIds.map(String))].filter(
        (id) => /^\d+$/.test(id) && !conversationPeers.has(id)
      );
      if (me && missing.length) {
        const { rows } = await pgPool.query(
          `SELECT id, CASE WHEN user1_uuid = $2 THEN user2_uuid ELSE user1_uuid END AS peer
           FROM conversations
           WHERE id = ANY($1::int[]) AND (user1_uuid = $2 OR user2_uuid = $2)`,
          [missing, me]
        );
        for (const id of missing) conversationPeers.set(id, null);
        for (const r of rows) conversationPeers.set(String(r.id), String(r.peer));
      }
      return conversationPeers;
    }

    // Joins only this user's own conversations whose peer is not blocked either way.
    async function joinAllowedConversations(conversationIds) {
      if (!Array.isArray(conversationIds) || !conversationIds.length) return [];
      const [peers, blocked] = await Promise.all([
        loadConversationPeers(conversationIds),
        getMyBlockedIds(true),
      ]);
      const joined = [];
      for (const cid of conversationIds) {
        const peer = peers.get(String(cid));
        if (!peer || blocked.has(peer)) continue;
        socket.join(`conversation_${cid}`);
        joined.push(cid);
      }
      return joined;
    }

    // Friend status rooms, minus anyone blocked either way (no subscription if unverifiable).
    async function joinFriendStatusRooms(friendIds) {
      const blocked = await getMyBlockedIds(true).catch(() => null);
      if (!blocked) return;
      for (const fid of friendIds) {
        if (!blocked.has(String(fid))) socket.join(`status-watchers:${fid}`);
      }
    }

    // Explicit logout event: force this user offline immediately and disconnect
    // all their other open sockets (multi-tab logout).
    socket.on('user_logout', async () => {
      const userId = socket.data?.userId;
      if (!userId) return;
      // Remove from stranger/earner matchmaking pools
      redisClient.del(`user_status:${userId}:status`).catch(() => {});
      await presence.forceOffline(redisClient, userId).catch(() => {});
      redisClient.sRem('strangers:available', String(userId)).catch(() => {});
      redisClient.del(`stranger:session:${userId}`).catch(() => {});
      redisClient.del(`matchmaking:earner:active:${userId}`).catch(() => {});
      // Turn off earner availability in DB so they don't reappear live on next login
      pgPool
        .query(
          'UPDATE users SET audio_available = false, video_available = false, chat_available = false WHERE uuid = $1',
          [userId]
        )
        .catch(() => {});
      // Always emit offline regardless of show_online so watchers transition correctly.
      // Subscribers who respect show_online will ignore it; the alternative (silence) leaves stale state.
      emitStatusChange(userId, 'offline');
      // Disconnect all sockets in the user's room (multi-tab)
      io.in(`user_${userId}`).disconnectSockets(true);
      io.in(`user:${userId}`).disconnectSockets(true);
    });

    socket.on('user_online', async () => {
      const userId = socket.data.userId;
      socket.join(`user_${userId}`);
      socket.join(`user:${userId}`);
      if (throttled('user_online', 5000)) return;
      traceMessage('user_online', { userId, socketId: socket.id, room: `user_${userId}` });
      console.log(`User ${userId} joined their room`);
      socket.userId = userId;
      presence.markAlive(redisClient, userId, socket.id).catch(() => {});
      redisClient.zAdd('presence:last_active', { score: Date.now(), value: String(userId) }).catch(() => {});
      chatRules.cancelWipe(redisClient, userId).catch(() => {});

      // Anyone with Bloop open (any page) is online and listed on Discover,
      // unless they're already inside a stranger chat.
      redisClient
        .get(`stranger:active:${userId}`)
        .then((inSession) => {
          if (inSession) return;
          redisClient.sAdd('strangers:available', String(userId)).catch(() => {});
          redisClient.set(`stranger:session:${userId}`, '1', { EX: 7200 }).catch(() => {});
          redisClient.del('platform:stats').catch(() => {});
        })
        .catch(() => {});

      // MM global queue: register socket in per-focus presence hash
      if (featureFlags.MM_GLOBAL_QUEUE) {
        mmPresence.onSocketConnect(redisClient, userId, socket.id).catch(() => {});
      }

      // Skip the DB round-trip entirely for payers/guests: only earners need matchmaking state
      if (!mm.isEarner(socket.data.user?.gender)) return;
      try {
        const graceKey = `matchmaking:grace:${userId}`;
        const [grace, earnerResult] = await Promise.all([
          redisClient.get(graceKey),
          pgPool.query(
            `SELECT id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                    avg_call_duration_secs, distinct_repeat_payers, repeat_call_count, trial_calls_remaining,
                    audio_available, video_available, chat_available, language_flexible
             FROM users WHERE uuid = $1 AND is_earner = TRUE`,
            [userId]
          ),
        ]);
        const earnerData = earnerResult.rows[0];
        if (!earnerData) return;
        if (!mm.isEarner(earnerData.gender)) return;

        if (featureFlags.MM_GLOBAL_QUEUE) {
          // Global queue reconnect path: check go_live on any surface the earner is enabled for
          const availSurfaces = mm.eligibleSurfaces(earnerData);
          const [dqFor, goLiveChecks] = await Promise.all([
            mmPresence.getDequeuedFor(redisClient, userId),
            Promise.all(
              // Same key form matchmaking:go_live writes ({uuid})
              availSurfaces.map((s) =>
                redisClient.exists(`earner:go_live:${s}:${userId}`).catch(() => 0)
              )
            ),
          ]);
          const goLiveExists = goLiveChecks.some(Boolean);
          if (dqFor && mmPresence.ALLOWLIST.has(dqFor)) {
            if (!goLiveExists) {
              // go_live expired: tell client, don't enqueue
              await mmPresence.setDequeuedFor(redisClient, userId, 'go_live_expired');
              io.to(`user:${userId}`).emit('matchmaking:state', {
                phase: 'idle',
                reason: 'go_live_expired',
              });
            } else {
              // System reconnect re-enqueue
              try {
                const enqueued = await mm.guardedSystemEnqueue(earnerData);
                await emitEarnerQueueState(userId, enqueued);
              } catch (enqErr) {
                console.error('[socket:reconnect:enqueue]', enqErr.message);
                io.to(`user:${userId}`).emit('matchmaking:error', {
                  code: 'RESUME_FAILED',
                  message: 'Could not resume your search please rejoin.',
                });
              }
            }
          } else {
            // Terminal reason or first connect: emit current state
            // Per-earner keys are uuid-keyed (matchmakingService earnerIdOf).
            const missStreakKey = `earner:miss_streak:${userId}`;
            const [missStr, restExists] = await Promise.all([
              redisClient.get(missStreakKey).catch(() => null),
              redisClient.exists(`earner:rest:${userId}`).catch(() => 0),
            ]);
            const missCount = Math.max(0, Number.parseInt(missStr || '0', 10));
            io.to(`user:${userId}`).emit('matchmaking:state', {
              phase: restExists ? 'paused' : 'idle',
              reason: restExists ? 'auto_paused' : dqFor || 'offline',
              missCount,
            });
          }
        } else if (grace) {
          // Legacy path
          await redisClient.del(graceKey);
          await mm.refreshEarnerScore(earnerData);
        } else {
          await mm.onEarnerAvailable(earnerData);
        }
      } catch {
        /* non-fatal */
      }
    });

    (async () => {
      try {
        const userId = socket.data.userId;
        if (!userId) return;
        const user = socket.data.user;
        if (user?.account_type === 'guest' || user?.is_guest) {
          redisClient
            .hSet(
              'presence:guests',
              String(userId),
              JSON.stringify({
                name: user.name,
                age: user.age,
                gender: user.gender,
                country: user.country,
                city: user.city,
                created_at: user.created_at,
              })
            )
            .catch(() => {});
        }

        // Discover rooms: one room until it holds CLUSTER_CAP people. New users join the
        // fullest open room, so rooms stay dense and thinned-out rooms empty naturally.
        const existingCluster = await redisClient.expire(`cluster:assign:${userId}`, CLUSTER_ASSIGN_TTL_S);
        if (!existingCluster) {
          const openIds = await redisClient.sMembers('cluster:open');
          const sizes = await Promise.all(openIds.map((cid) => redisClient.sCard(`cluster:${cid}`)));
          let clusterId = null;
          let bestSize = -1;
          const closed = [];
          openIds.forEach((cid, i) => {
            const size = sizes[i];
            if (size >= CLUSTER_CAP || size === 0) {
              closed.push(cid);
              return;
            }
            if (size > bestSize) {
              bestSize = size;
              clusterId = cid;
            }
          });
          if (closed.length) await redisClient.sRem('cluster:open', closed);
          if (!clusterId) {
            clusterId = String(await redisClient.incr('cluster:seq'));
            await redisClient.sAdd('cluster:open', clusterId);
          }
          const [, , newSize] = await Promise.all([
            redisClient.sAdd(`cluster:${clusterId}`, String(userId)),
            redisClient.setEx(`cluster:assign:${userId}`, CLUSTER_ASSIGN_TTL_S, clusterId),
            redisClient.sCard(`cluster:${clusterId}`),
            redisClient.del(`cluster:cache:${clusterId}`),
          ]);
          if (newSize > CLUSTER_CAP) {
            await redisClient.sRem('cluster:open', clusterId);
          }
        }

        const result = await pgPool.query(
          `SELECT u.show_online,
                  ARRAY_REMOVE(ARRAY_AGG(
                    CASE WHEN fr.sender_uuid = $1 THEN fr.receiver_uuid ELSE fr.sender_uuid END
                  ), NULL) AS friend_ids
           FROM users u
           LEFT JOIN friend_requests fr
             ON (fr.sender_uuid = $1 OR fr.receiver_uuid = $1) AND fr.status = 'accepted'
           WHERE u.uuid = $1
           GROUP BY u.show_online`,
          [userId]
        );
        const row = result.rows[0];
        const showOnline = row?.show_online !== false;
        const friendIds = row?.friend_ids || [];
        await redisClient.set(`user_status:${userId}:show_online`, String(showOnline));
        await joinFriendStatusRooms(friendIds);
        if (showOnline) {
          emitStatusChange(userId, 'online');
        }
      } catch {
        /* non-fatal presence/cluster initialization error */
      }
    })();

    // When a friend request is accepted, both sockets must join each other's
    // status-watcher room so future user_status_change events are received without
    // requiring a full reconnect.
    socket.on('friend:join_status_room', async ({ friendId } = {}) => {
      const userId = socket.data?.userId;
      if (!userId || !UUID_RE.test(String(friendId || ''))) return;
      const fid = String(friendId).toLowerCase();
      if (await isBlockedWith(fid, true)) return;
      const { rows: friendRows } = await pgPool
        .query(
          `SELECT 1 FROM friend_requests
           WHERE status = 'accepted'
             AND ((sender_uuid = $1 AND receiver_uuid = $2) OR (sender_uuid = $2 AND receiver_uuid = $1))
           LIMIT 1`,
          [userId, fid]
        )
        .catch(() => ({ rows: [] }));
      if (!friendRows.length) return;
      socket.join(`status-watchers:${fid}`);
    });

    socket.on('friend:leave_status_room', ({ friendId } = {}) => {
      const userId = socket.data?.userId;
      if (!userId || !UUID_RE.test(String(friendId || ''))) return;
      socket.leave(`status-watchers:${String(friendId).toLowerCase()}`);
    });

    socket.on('join_conversation', async (data = {}) => {
      const { conversationId } = data;
      if (conversationId == null) return;
      try {
        const joined = await joinAllowedConversations([conversationId]);
        if (joined.length) console.log(`Socket ${socket.id} joined conversation ${conversationId}`);
      } catch (err) {
        console.error('[socket:join_conversation]', err.message);
      }
    });

    socket.on('leave_conversation', (data = {}) => {
      const { conversationId } = data;
      if (conversationId == null) return;
      socket.leave(`conversation_${conversationId}`);
      console.log(`Socket ${socket.id} left conversation ${conversationId}`);
    });

    // DM typing/read relays only reach the other participant of the named conversation.
    async function isConversationPeer(conversationId, otherId) {
      if (conversationId == null || !otherId) return false;
      const peers = await loadConversationPeers([conversationId]).catch(() => null);
      return !!peers && peers.get(String(conversationId)) === String(otherId);
    }

    socket.on('typing_start', async (data = {}) => {
      const { conversationId, receiverId, userName } = data;
      if (!receiverId || throttled('typing_start', 1000)) return;
      if (!(await isConversationPeer(conversationId, receiverId)) || (await isBlockedWith(receiverId))) return;
      io.to(`user_${receiverId}`).emit('user_typing', {
        conversationId,
        userName,
        isTyping: true,
      });
    });

    socket.on('typing_stop', async (data = {}) => {
      const { conversationId, receiverId } = data;
      if (!receiverId || throttled('typing_stop', 500)) return;
      if (!(await isConversationPeer(conversationId, receiverId)) || (await isBlockedWith(receiverId))) return;
      io.to(`user_${receiverId}`).emit('user_typing', {
        conversationId,
        isTyping: false,
      });
    });

    socket.on('message_read', async (data = {}) => {
      const { messageId, senderId, conversationId } = data;
      if (!senderId || throttled('message_read', 250)) return;
      if (!(await isConversationPeer(conversationId, senderId)) || (await isBlockedWith(senderId))) return;
      io.to(`user_${senderId}`).emit('message_read_receipt', {
        messageId,
        conversationId,
        readAt: new Date(),
      });
    });

    socket.on('update_status', async (data) => {
      try {
        const userId = socket.data.userId;
        if (!userId) return;
        await redisClient.set(`user_status:${userId}:status`, data.status, { EX: STATUS_TTL_S });
        console.log(`Status updated for user ${userId} to ${data.status}`);
        emitStatusChange(userId, data.status);
      } catch (err) {
        console.error('[socket:update_status]', err.message, err.stack);
      }
    });

    socket.on('ping', () => {
      socket.emit('pong', { ts: Date.now() });
      const uid = socket.data.userId;
      if (uid) {
        presence.markAlive(redisClient, uid, socket.id).catch(() => {});
        redisClient.zAdd('presence:last_active', { score: Date.now(), value: String(uid) }).catch(() => {});
        // Keep the Discover room assignment alive while connected (same-tick commands
        // are auto-pipelined by node-redis, so this rides the round trip above).
        redisClient.expire(`cluster:assign:${uid}`, CLUSTER_ASSIGN_TTL_S).catch(() => {});
      }
    });

    let lastEngineAlive = 0;
    // Background tabs throttle the client's 'ping' timer to ~1/min, which let presence go
    // stale (>60s) and earners flicker "Offline". Engine.io's transport heartbeat (server
    // pings every pingInterval, client auto-pongs) is not throttled the same way, so refresh
    // presence from it too at most once per 15s per socket.
    socket.conn.on('packet', (packet) => {
      const uid = socket.data.userId;
      const now = Date.now();
      if (packet.type !== 'pong') return;
      if (!uid || now - lastEngineAlive < 15000) return;
      lastEngineAlive = now;
      presence.markAlive(redisClient, uid, socket.id).catch(() => {});
      redisClient.zAdd('presence:last_active', { score: now, value: String(uid) }).catch(() => {});
    });

    socket.on('rejoin_rooms', async (data) => {
      const { userId, conversationIds = [] } = data || {};
      traceMessage('rejoin_rooms', {
        userId,
        socketId: socket.id,
        conversationIds,
      });
      const authUserId = socket.data.userId;
      if (authUserId && !throttled('rejoin_rooms', 5000)) {
        socket.join(`user_${authUserId}`);
        socket.join(`user:${authUserId}`);
        socket.userId = authUserId;
        presence.markAlive(redisClient, authUserId, socket.id).catch(() => {});
        redisClient
          .zAdd('presence:last_active', { score: Date.now(), value: String(authUserId) })
          .catch(() => {});

        redisClient
          .get(`matchmaking:grace:${authUserId}`)
          .then(async (grace) => {
            if (!grace) return;
            await redisClient.del(`matchmaking:grace:${authUserId}`);
            const r = await pgPool.query(
              `SELECT id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                      avg_call_duration_secs, distinct_repeat_payers, repeat_call_count, trial_calls_remaining,
                      audio_available, video_available, chat_available, language_flexible
               FROM users WHERE uuid = $1`,
              [authUserId]
            );
            const ed = r.rows[0];
            if (ed && mm.isEarner(ed.gender)) await mm.refreshEarnerScore(ed);
          })
          .catch(() => {});

        // If user was in a call and reconnected within the 35 s grace window,
        // emit call:reconnect so the frontend can restore the call state.
        redisClient
          .get(`call:reconnect:${authUserId}`)
          .then(async (reconnectRaw) => {
            if (!reconnectRaw) return;
            await redisClient.del(`call:reconnect:${authUserId}`);
            // Set a done-sentinel so the peer_gone timer knows this user reconnected.
           // redisClient.set(`call:reconnect:done:${authUserId}`, '1', { EX: 40 }).catch(() => {});
            try {
              const reconnectData = JSON.parse(reconnectRaw);
              socket.emit('call:reconnect', reconnectData);
            } catch {
              /* malformed ignore */
            }
          })
          .catch(() => {});

        redisClient
          .get(`matchmaking:payer:queue:${authUserId}`)
          .then(async (queueRaw) => {
            if (!queueRaw) return;
            let qs;
            try {
              qs = JSON.parse(queueRaw);
            } catch {
              return;
            }
            const remainingMs = qs.deadline - Date.now();
            if (remainingMs <= 0) {
              await redisClient.del(`matchmaking:payer:queue:${authUserId}`);
              mm.decrementBucketDepth(qs.surface, qs.language || qs.lang).catch(() => {});
              return;
            }
            socket.data.moodTag = qs.mood || null;
            socket.data.purposeTag = qs.purpose || 'open';
            socket.data.matchSurface = qs.surface;
            socket.data.prefLanguage = qs.prefLang || null;
            socket.data.prefCity = qs.prefCity || null;
            socket.data.prefLocalities = Array.isArray(qs.prefLocalities) ? qs.prefLocalities : [];
            socket.data._moodLoaded = true;
            // Keep the rate this search was quoted (naughty mode is reloaded by startPayerQueue)
            if (qs.coinsPerMin) {
              socket.data.rateLock = {
                surface: qs.surface,
                demandBand: qs.demandBand || 'standard',
                coinsPerMin: qs.coinsPerMin,
                priceMultiplier: qs.priceMultiplier || 1,
              };
            }
            socket.emit('matchmaking:restored', {
              language: qs.language || qs.lang,
              remainingSeconds: Math.floor(remainingMs / 1000),
            });
            socket.data.depthCounted = true;
            socket.data.depthBucket = {
              surface: qs.surface,
              language:
                qs.language ||
                qs.lang ||
                mm.normalizeLanguage(socket.data.user?.language || 'english'),
            };
            await mm.startPayerQueue(socket, qs.surface, qs.crossLanguage, qs.deadline);
          })
          .catch(() => {});

        redisClient
          .get(`matchmaking:earner:ringing:${authUserId}`)
          .then(async (ringRaw) => {
            if (!ringRaw) return;
            let rs;
            try {
              rs = JSON.parse(ringRaw);
            } catch {
              return;
            }
            const winner = await redisClient
              .get(`matchmaking:call:${rs.callId}:winner`)
              .catch(() => null);
            if (winner && winner !== String(authUserId)) {
              await redisClient.del(`matchmaking:earner:ringing:${authUserId}`).catch(() => {});
              socket.emit('call:cancel', { callId: rs.callId, reason: 'call_taken' });
              const ed = socket.data.user;
              if (ed && mm.isEarner(ed.gender)) mm.onEarnerAvailable(ed).catch(() => {});
              return;
            }
            const callMetaRaw = await redisClient
              .get(`matchmaking:call:${rs.callId}`)
              .catch(() => null);
            if (!callMetaRaw) {
              await redisClient.del(`matchmaking:earner:ringing:${authUserId}`).catch(() => {});
              const ed = socket.data.user;
              if (ed && mm.isEarner(ed.gender)) mm.onEarnerAvailable(ed).catch(() => {});
              return;
            }
            let meta;
            try {
              meta = JSON.parse(callMetaRaw);
            } catch {
              return;
            }
            // Same window the server accepts in (late accepts are refused after RING_TTL_MS)
            const ringRemainingMs = Math.max(0, rs.ringStarted + mm.RING_TTL_MS - Date.now());
            if (!ringRemainingMs || (await isBlockedWith(meta.payerUserId, true))) return;
            // Enough for CallContext to rebuild the incoming-call screen
            const {
              rows: [payer] = [],
            } = await pgPool
              .query('SELECT name, profile_picture FROM users WHERE uuid = $1', [meta.payerUserId])
              .catch(() => ({ rows: [] }));
            socket.emit('matchmaking:earner:ring_restored', {
              callId: rs.callId,
              surface: meta.surface,
              ringRemainingMs,
              callerId: String(meta.payerUserId),
              callerName: payer?.name || 'Someone',
              callerPicture: payer?.profile_picture || null,
              ringGroup: meta.ringGroup || false,
            });
          })
          .catch(() => {});

        try {
          const result = await pgPool.query(
            `SELECT u.show_online,
                    ARRAY_REMOVE(ARRAY_AGG(
                      CASE WHEN fr.sender_uuid = $1 THEN fr.receiver_uuid ELSE fr.sender_uuid END
                    ), NULL) AS friend_ids
             FROM users u
             LEFT JOIN friend_requests fr
               ON (fr.sender_uuid = $1 OR fr.receiver_uuid = $1) AND fr.status = 'accepted'
             WHERE u.uuid = $1
             GROUP BY u.show_online`,
            [authUserId]
          );
          const row = result.rows[0];
          const showOnline = row?.show_online !== false;
          const friendIds = row?.friend_ids || [];
          await redisClient.set(`user_status:${authUserId}:show_online`, String(showOnline));
          await joinFriendStatusRooms(friendIds);
          if (showOnline) {
            emitStatusChange(authUserId, 'online');
          }
        } catch {
          /* non-fatal status/friend sync error */
        }
      }

      const joinedConversationIds = await joinAllowedConversations(conversationIds).catch((err) => {
        console.error('[socket:rejoin_rooms] conversations', err.message);
        return [];
      });
      socket.emit('rooms_rejoined', { userId, conversationIds: joinedConversationIds });
    });

    // Earner-Payer Matchmaking
    socket.on('matchmaking:join', async (payload = {}) => {
      const { surface, crossLanguage } = payload;
      const user = socket.data.user;
      const userId = socket.data.userId;
      if (!userId) return;

      if (!['audio', 'video', 'chat'].includes(surface)) {
        return socket.emit('matchmaking:error', {
          code: 'INVALID_SURFACE',
          message: 'Pick audio, video, or chat.',
        });
      }

      if (mm.isEarner(user?.gender)) {
        return socket.emit('matchmaking:error', {
          code: 'EARNER_CANNOT_QUEUE',
          message: 'Toggle availability to receive calls.',
        });
      }

      // Owner decision 1: only male payers search; the pool holds only female earners.
      if (!mm.isPayer(user?.gender)) {
        return socket.emit('matchmaking:error', {
          code: 'CALL_NOT_ALLOWED',
          message: 'Calls are between payers and earners only.',
        });
      }

      // A match is completing (consent hold included): never start a second search on top of it.
      if (socket.data.pendingAck) {
        return socket.emit('matchmaking:error', {
          code: 'ALREADY_QUEUED',
          message: "You're already searching please wait.",
        });
      }

      if (await overRateLimit('matchmaking:join', 10)) {
        return socket.emit('matchmaking:error', {
          code: 'RATE_LIMITED',
          message: 'Too many requests please wait a moment.',
        });
      }

      if (!(await featureSwitches.isEnabled('calls'))) {
        return socket.emit('matchmaking:error', {
          code: 'FEATURE_DISABLED',
          message: 'Calls are temporarily unavailable. Please try again later.',
        });
      }

      // Atomic claim so a fast double-tap can't pass the queue check twice (and double-count bucket depth).
      const joinLockKey = `matchmaking:payer:joining:${userId}`;
      if (!(await mm.claimPayerJoin(userId))) {
        return socket.emit('matchmaking:error', {
          code: 'ALREADY_QUEUED',
          message: "You're already searching please wait.",
        });
      }
      const releaseJoinLock = () => redisClient.del(joinLockKey).catch(() => {});

      const existingQueue = await redisClient.get(`matchmaking:payer:queue:${userId}`).catch(() => null);
      if (existingQueue) {
        releaseJoinLock();
        return socket.emit('matchmaking:error', {
          code: 'ALREADY_QUEUED',
          message: "You're already searching please wait.",
        });
      }

      const activeCallId = await redisClient.get(`call:user:${userId}:active`).catch(() => null);
      if (activeCallId) {
        const { rowCount: inCall } = await pgPool
          .query(
            "SELECT 1 FROM call_sessions WHERE id = $1 AND status = 'active' AND (caller_uuid = $2 OR receiver_uuid = $2)",
            [activeCallId, userId]
          )
          .catch(() => ({ rowCount: 0 }));
        if (inCall) {
          releaseJoinLock();
          return socket.emit('matchmaking:error', {
            code: 'ALREADY_IN_CALL',
            message: "You're already on a call.",
          });
        }
      }

      mm.applyPayerPrefs(socket, mm.parsePayerPrefs(payload));

      // Owner decision 2: promo spendable coins must fund at least one minute at the standard rate
      // (the queue re-checks at the locked rate, and the hold re-checks atomically).
      try {
        const { rows } = await pgPool.query(
          `SELECT coin_balance - coin_hold AS spendable, promotional_coin_balance AS promo,
                  EXISTS (SELECT 1 FROM user_coin_debt d WHERE d.user_uuid = users.uuid AND d.state = 'open') AS has_debt
           FROM users WHERE uuid = $1`,
          [userId]
        );
        if (rows[0]?.has_debt) {
          releaseJoinLock();
          return socket.emit('matchmaking:error', {
            code: 'COIN_DEBT',
            message: 'A refunded purchase left coins unpaid. Buy coins to settle it and keep calling.',
          });
        }
        const rate = payerRate(surface, null);
        const check = minimumBalanceCheck({
          rate,
          spendableRegular: Number(rows[0]?.spendable) || 0,
          promoBalance: Number(rows[0]?.promo) || 0,
        });
        if (!check.ok) {
          releaseJoinLock();
          const balance = (Number(rows[0]?.spendable) || 0) + (Number(rows[0]?.promo) || 0);
          return socket.emit('matchmaking:error', {
            code: 'INSUFFICIENT_COINS',
            message: `You need at least ${check.requiredCoins} coins to connect.`,
            required: check.requiredCoins,
            balance,
          });
        }
      } catch (err) {
        // Fail closed: no balance check, no search (the hold would refuse it anyway).
        console.error('[matchmaking:join] balance check failed:', err.message);
        releaseJoinLock();
        return socket.emit('matchmaking:error', {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Could not start the search please try again.',
        });
      }

      const effectiveLang =
        socket.data.prefLanguage && socket.data.prefLanguage !== 'any'
          ? mm.normalizeLanguage(socket.data.prefLanguage)
          : mm.normalizeLanguage(user?.language || 'english');
      const accepted = await mm.incrementBucketDepth(surface, effectiveLang).catch(() => true);
      if (!accepted) {
        releaseJoinLock();
        return socket.emit('matchmaking:error', {
          code: 'QUEUE_FULL',
          message: 'Things are busy right now try again in a moment.',
        });
      }
      socket.data.depthCounted = true;
      socket.data.depthBucket = { surface, language: effectiveLang };
      try {
        await mm.startPayerQueue(socket, surface, !!crossLanguage);
      } catch (err) {
        console.error('[matchmaking:join]', err.message);
        mm.stopPayerQueue(userId);
        mm.uncountPayerDepth(socket, surface, effectiveLang);
        mm.clearPayerQueueState(userId).catch(() => {});
        mm.cleanupPayerSession(socket);
        socket.emit('matchmaking:error', {
          code: 'JOIN_FAILED',
          message: 'Could not start the search please try again.',
        });
      } finally {
        releaseJoinLock();
      }
    });

    // Payer edited filters from the search status bar while a search is running
    socket.on('matchmaking:update_prefs', async (payload = {}) => {
      const userId = socket.data.userId;
      if (!userId || mm.isEarner(socket.data.user?.gender)) return;
      try {
        const rlKey = `rl:matchmaking:update_prefs:${userId}`;
        const [, count] = await redisClient
          .multi()
          .set(rlKey, '0', { NX: true, EX: 60 })
          .incr(rlKey)
          .exec();
        if (count > 30) {
          return socket.emit('matchmaking:prefs_updated', { status: 'rate_limited' });
        }
      } catch {
        /* Redis unavailable allow through */
      }
      try {
        const result = await mm.updatePayerPrefs(socket, payload);
        socket.emit('matchmaking:prefs_updated', result);
      } catch (err) {
        console.error('[matchmaking:update_prefs]', err.message);
        socket.emit('matchmaking:prefs_updated', { status: 'error' });
      }
    });

    // Sender checks live in matchmakingService.resolveConsent: the safe ack is accepted only
    // from that call's payer, the naughty ack only from that call's winning earner.
    socket.on('matchmaking:safe_mode_ack', async ({ callId, accepted } = {}) => {
      if (!isCallIdLike(callId)) return;
      await mm
        .handleSafeModeAck(callId, !!accepted, socket)
        .catch((err) => console.error('[matchmaking:safe_mode_ack]', err.message));
    });

    socket.on('matchmaking:naughty_ack', async ({ callId, accepted } = {}) => {
      if (!isCallIdLike(callId)) return;
      await mm
        .handleNaughtyAck(callId, !!accepted, socket)
        .catch((err) => console.error('[matchmaking:naughty_ack]', err.message));
    });

    socket.on('matchmaking:leave', async () => {
      const userId = socket.data.userId;
      const surface = socket.data.matchSurface;
      const lang =
        socket.data.matchLanguage || mm.normalizeLanguage(socket.data.user?.language || 'english');
      if (!userId) return;
      // Cancelling during a consent hold (possibly from another tab: the Redis pointer) aborts
      // the match: the winner's wait ends and she returns to the pool. Ringing earners are
      // released by cleanupPayerSession below.
      const pendingId =
        socket.data.pendingAck?.callId ||
        (await redisClient.get(`matchmaking:pending_ack:${userId}`).catch(() => null));
      if (pendingId) await mm.leavePendingMatch(pendingId, userId).catch(() => {});
      mm.stopPayerQueue(userId);
      mm.cleanupPayerSession(socket);
      mm.clearPayerQueueState(userId).catch(() => {});
      if (surface) mm.uncountPayerDepth(socket, surface, lang);
      socket.emit('matchmaking:cancelled', {});
    });

    socket.on('matchmaking:notify_me', async () => {
      const userId = socket.data.userId;
      const surface = socket.data.matchSurface;
      if (!userId || !surface) return;
      const lang = socket.data.crossLanguage
        ? 'any'
        : mm.normalizeLanguage(socket.data.matchLanguage || socket.data.user?.language || 'english');
      mm.stopPayerQueue(userId);
      mm.cleanupPayerSession(socket);
      mm.clearPayerQueueState(userId).catch(() => {});
      mm.uncountPayerDepth(socket, surface, socket.data.matchLanguage || lang);
      await redisClient
        .set(`matchmaking:notify:${userId}:${surface}:${lang}`, socket.id, { EX: 3600 })
        .catch(() => {});
      socket.emit('matchmaking:cancelled', { notify: true });
    });

    // Global Queue earner-initiated events

    // Earner goes online (joins global queue from anywhere)
    socket.on('matchmaking:earner_join', async () => {
      if (!featureFlags.MM_GLOBAL_QUEUE) return;
      const userId = socket.data.userId;
      if (!userId || !mm.isEarner(socket.data.user?.gender)) return;
      try {
        const earnerResult = await pgPool.query(
          `SELECT id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                  avg_call_duration_secs, distinct_repeat_payers, repeat_call_count, trial_calls_remaining,
                  audio_available, video_available, chat_available, language_flexible
           FROM users WHERE uuid = $1`,
          [userId]
        );
        const earnerData = earnerResult.rows[0];
        if (!earnerData) return;
        await mm.earnerInitiatedEnqueue(earnerData);
        socket.emit('matchmaking:state', { phase: 'searching', missCount: 0 });
      } catch (err) {
        console.error('[matchmaking:earner_join]', err.message);
      }
    });

    // Earner goes offline (taps pause/offline)
    socket.on('matchmaking:earner_leave', async () => {
      if (!featureFlags.MM_GLOBAL_QUEUE) return;
      const userId = socket.data.userId;
      if (!userId || !mm.isEarner(socket.data.user?.gender)) return;
      try {
        const earnerResult = await pgPool.query(
          `SELECT id, uuid, gender, language, audio_available, video_available, chat_available, language_flexible
           FROM users WHERE uuid = $1`,
          [userId]
        );
        const earnerData = earnerResult.rows[0];
        if (!earnerData) return;
        // Remove from all queue surfaces
        const surfaces = mm.eligibleSurfaces(earnerData);
        const lang = mm.normalizeLanguage(earnerData.language);
        // Queue members are written by matchmakingService as users.id (integer); remove
        // both id forms so this works before and after that service moves to uuid.
        const memberIds = [String(earnerData.id), String(userId)];
        await Promise.all(
          surfaces.flatMap((surface) => [
            redisClient.zRem(`matchmaking:${surface}:${lang}`, memberIds).catch(() => {}),
            earnerData.language_flexible
              ? redisClient
                  .zRem(
                    `matchmaking:flexible:${surface}`,
                    memberIds.map((id) => `${id}:${lang}`)
                  )
                  .catch(() => {})
              : null,
          ])
        );
        await mmPresence.setDequeuedFor(redisClient, userId, 'self');
        mmPresence.logDequeue(userId, 'self', 'earner_leave');
        socket.emit('matchmaking:state', { phase: 'idle', reason: 'self' });
      } catch (err) {
        console.error('[matchmaking:earner_leave]', err.message);
      }
    });

    // Earner resumes from auto-pause
    socket.on('matchmaking:resume', async () => {
      if (!featureFlags.MM_GLOBAL_QUEUE) return;
      const userId = socket.data.userId;
      if (!userId || !mm.isEarner(socket.data.user?.gender)) return;
      try {
        const earnerResult = await pgPool.query(
          `SELECT id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                  avg_call_duration_secs, distinct_repeat_payers, repeat_call_count, trial_calls_remaining,
                  audio_available, video_available, chat_available, language_flexible
           FROM users WHERE uuid = $1`,
          [userId]
        );
        const earnerData = earnerResult.rows[0];
        if (!earnerData) return;
        await mm.earnerInitiatedEnqueue(earnerData);
        socket.emit('matchmaking:state', { phase: 'searching', missCount: 0 });
      } catch (err) {
        console.error('[matchmaking:resume]', err.message);
        socket.emit('matchmaking:error', {
          code: 'RESUME_FAILED',
          message: 'Could not resume your search please rejoin.',
        });
      }
    });

    // Presence focus update from client (standby/browsing/background)
    socket.on('presence:focus', async ({ focus } = {}) => {
      if (!featureFlags.MM_GLOBAL_QUEUE) return;
      const userId = socket.data.userId;
      if (!userId || !['standby', 'browsing', 'background'].includes(focus)) return;
      try {
        const transition = await mmPresence.onFocusChange(redisClient, userId, socket.id, focus);
        // If earner left background try to re-enqueue (system path)
        if (transition === 'left_background' && mm.isEarner(socket.data.user?.gender)) {
          const dqFor = await mmPresence.getDequeuedFor(redisClient, userId);
          if (!dqFor || mmPresence.ALLOWLIST.has(dqFor)) {
            const earnerResult = await pgPool.query(
              `SELECT id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                      avg_call_duration_secs, distinct_repeat_payers, repeat_call_count, trial_calls_remaining,
                      audio_available, video_available, chat_available, language_flexible
               FROM users WHERE uuid = $1`,
              [userId]
            );
            const earnerData = earnerResult.rows[0];
            if (earnerData) {
              // Report the real outcome: the guarded re-queue can refuse (rest, call, ...)
              const enqueued = await mm.guardedSystemEnqueue(earnerData);
              await emitEarnerQueueState(userId, enqueued);
            }
          }
        }
      } catch (err) {
        console.error('[presence:focus]', err.message);
      }
    });

    // Go-Live Signal
    socket.on('matchmaking:go_live', async ({ surfaces: requestedSurfaces } = {}) => {
      const userId = socket.data.userId;
      if (!userId || !mm.isEarner(socket.data.user?.gender)) return;
      const validSurfaces = ['audio', 'video', 'chat'];
      const surfaces = Array.isArray(requestedSurfaces)
        ? requestedSurfaces.filter((s) => validSurfaces.includes(s))
        : validSurfaces;
      await Promise.all(
        surfaces.map(async (surface) => {
          await redisClient
            .set(`earner:go_live:${surface}:${userId}`, '1', { EX: mm.GO_LIVE_EXPIRY_SECS })
            .catch(() => {});
          await mm.refreshEarnerGoLiveScore(userId, surface).catch(() => {});
        })
      );
      socket.emit('matchmaking:go_live_ack', {
        surfaces,
        expiresInSeconds: mm.GO_LIVE_EXPIRY_SECS,
      });

      // Notify payers who asked to be alerted when a host comes online.
      // Only fire when no other host is in the earner queues for these surfaces.
      (async () => {
        try {
          // Cheapest exit first: nobody is waiting for an alert.
          // Waitlist is a ZSET scored by sign-up time; members older than 12 h are dropped.
          const waitCutoff = Date.now() - 12 * 60 * 60 * 1000;
          const [, waiting] = await redisClient
            .multi()
            .zRemRangeByScore('host:notify:waitlist', '-inf', waitCutoff)
            .zCard('host:notify:waitlist')
            .exec()
            .catch(() => [0, 0]);
          if (!waiting) return;

          // Queue members may be users.id or uuid: exclude both forms of this host.
          const [{ rows: [self] = [] }, keyLists] = await Promise.all([
            pgPool.query('SELECT id FROM users WHERE uuid = $1', [userId]).catch(() => ({ rows: [] })),
            Promise.all(surfaces.map((s) => mm.getEarnerQueueKeys(s))),
          ]);
          const selfIds = new Set([String(userId), self ? String(self.id) : null]);
          // At most 2 members per key: enough to see one that isn't this host.
          const heads = await Promise.all(
            [...new Set(keyLists.flat())].map((k) => redisClient.zRange(k, 0, 1).catch(() => []))
          );
          if (heads.flat().some((id) => !selfIds.has(String(id)))) return; // hosts were already online

          // Read + clear atomically so parallel go_live events don't double-fire
          const [waitlist] = await redisClient
            .multi()
            .zRangeByScore('host:notify:waitlist', waitCutoff, '+inf')
            .del('host:notify:waitlist')
            .exec()
            .catch(() => [[]]);
          if (!waitlist || !waitlist.length) return;

          const earnerName = socket.data.user?.name || 'A host';
          for (const payerUuid of waitlist) {
            pushService
              .sendPush(
                payerUuid,
                'host_online_alert',
                'Companions are online on Bloop',
                `${earnerName} and others just came online — connect now!`,
                { screen: 'call' },
                { actorId: userId, redis: redisClient }
              )
              .catch(() => {});
          }
        } catch {
          /* non-fatal */
        }
      })();
    });

    socket.on('matchmaking:end_go_live', async () => {
      const userId = socket.data.userId;
      if (!userId) return;
      const validSurfaces = ['audio', 'video', 'chat'];
      await Promise.all(
        validSurfaces.map(async (surface) => {
          await redisClient.del(`earner:go_live:${surface}:${userId}`).catch(() => {});
          await mm.refreshEarnerGoLiveScore(userId, surface).catch(() => {});
        })
      );
      socket.emit('matchmaking:go_live_ended', {});
    });

    // WebRTC Call Signaling

    socket.on('user:register', () => {
      const userId = socket.data.userId;
      socket.join(`user:${userId}`);
    });

    socket.on('call:initiate', async ({ callId, receiverId, isAnonymous } = {}) => {
      const callerId = socket.data.userId;
      const caller = socket.data.user;
      if (!callerId || !isCallIdLike(callId) || !UUID_RE.test(String(receiverId || ''))) return;
      if (await overRateLimit('call:initiate', 20)) {
        return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      }
      if (!(await featureSwitches.isEnabled('calls'))) {
        return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      }
      // Only a fresh ringing call this user created (POST /calls/create) may ring the receiver;
      // its call_type/mode are authoritative, not the client's.
      const {
        rows: [row] = [],
      } = await pgPool
        .query(
          `SELECT call_type, mode FROM call_sessions
           WHERE id = $1 AND caller_uuid = $2 AND receiver_uuid = $3 AND status = 'ringing'
             AND created_at > NOW() - INTERVAL '2 minutes'`,
          [callId, callerId, String(receiverId)]
        )
        .catch(() => ({ rows: [] }));
      if (!row) return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      const callType = row.call_type;

      // Blocked either way: look exactly like an unavailable user (never ring).
      if (await isBlockedWith(receiverId, true)) {
        return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      }

      // Offline receiver: fail now instead of ringing into the void for 60s.
      if (!(await presence.isOnline(redisClient, receiverId))) {
        return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      }

      // Receiver already on a live call, or both sides dialled each other at once (glare: the
      // lower call id keeps ringing, the other is rejected, so exactly one call survives).
      const { rows: clash } = await pgPool
        .query(
          `SELECT id, status, caller_uuid FROM call_sessions
           WHERE id <> $1
             AND ((status = 'active' AND created_at > NOW() - INTERVAL '35 minutes'
                   AND (caller_uuid = $2 OR receiver_uuid = $2))
               OR (status = 'ringing' AND created_at > NOW() - INTERVAL '90 seconds'
                   AND caller_uuid = $2 AND receiver_uuid = $3))`,
          [callId, String(receiverId), callerId]
        )
        .catch(() => ({ rows: [] }));

      const hasActiveClash = clash.some((c) => c.status === 'active');
      if (hasActiveClash) {
        // Cross-check Redis: if the receiver has no live call:user:{uid}:active key,
        // the DB row is a stale orphan — don't block the new call.
        let receiverReallyBusy = true;
        try {
          const rxActive = await redisClient.get(`call:user:${String(receiverId)}:active`);
          receiverReallyBusy = !!rxActive;
        } catch {
          /* Redis down stay conservative */
        }
        if (receiverReallyBusy) return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      }
      if (clash.some((c) => c.status === 'ringing' && String(c.id) < String(callId))) {
        return socket.emit('call:rejected', { callId, reason: 'unavailable' });
      }

      try {
        const cacheKey = `user_caps:${receiverId}`;
        let caps;
        const cached = await redisClient.get(cacheKey);
        if (cached) {
          caps = JSON.parse(cached);
        } else {
          const r = await pgPool.query(
            'SELECT audio_calls_enabled, video_calls_enabled, chat_available FROM users WHERE uuid = $1',
            [receiverId]
          );
          caps = r.rows[0] || {};
          redisClient.setEx(cacheKey, 300, JSON.stringify(caps)).catch(() => {});
        }
        if (callType === 'video' && caps.video_calls_enabled === false) {
          return socket.emit('call:rejected', { callId, reason: 'unavailable' });
        }
        if (callType === 'chat' && caps.chat_available === false) {
          return socket.emit('call:rejected', { callId, reason: 'unavailable' });
        }
        if (callType === 'audio' && caps.audio_calls_enabled === false) {
          return socket.emit('call:rejected', { callId, reason: 'unavailable' });
        }
      } catch {
        /* non-fatal capability lookup error */
      }

      io.to(`user:${receiverId}`).emit('call:initiate', {
        callId,
        callerId,
        receiverId,
        callType,
        mode: row.mode || 'normal',
        isAnonymous: isAnonymous || false,
        callerName: isAnonymous ? 'Anonymous' : caller?.name || 'Someone',
        callerPicture: isAnonymous ? null : caller?.profile_picture || null,
      });
    });

    socket.on('call:accept', async ({ callId } = {}) => {
      const me = socket.data.userId;
      if (!me || !isCallIdLike(callId)) return;
      let meta;
      try {
        const metaStr = await redisClient.get(`matchmaking:call:${callId}`);
        if (metaStr) meta = JSON.parse(metaStr);
      } catch {
        meta = null; /* falls through to the call row check below */
      }

      // Matchmaking ring: only a rung earner; the payer is signalled by matchmaking:matched
      if (meta) {
        const validIds = (meta.earnerIds || [meta.earnerId]).map(String);
        if (!validIds.includes(String(me))) {
          console.warn(`[call:accept] ownership mismatch callId=${callId} userId=${me}`);
          return;
        }
        // Blocked either way: treat the accept as a decline (the payer just keeps searching).
        if (await isBlockedWith(meta.payerUserId, true)) {
          await mm.onEarnerReject(callId, me).catch(() => {});
          socket.emit('call:end', { callId, reason: 'unavailable' });
          return;
        }
        const result = await mm.onEarnerAccept(callId, me, socket.id).catch((err) => {
          console.error('[call:accept] matchmaking accept failed:', err.message);
          return { won: false };
        });
        // Same earner accepted in another tab and won there: stand this tab down without
        // ending (or billing) the call.
        if (result?.duplicate) socket.emit('call:end', { callId, reason: 'answered_elsewhere' });
        return;
      }

      // Direct call: only its receiver, only while it is still ringing
      const {
        rows: [row] = [],
      } = await pgPool
        .query(
          "SELECT caller_uuid, mode FROM call_sessions WHERE id = $1 AND receiver_uuid = $2 AND status = 'ringing'",
          [callId, me]
        )
        .catch(() => ({ rows: [] }));
      if (!row || row.mode === 'matchmaking') {
        // Unknown, stale (caller hung up) or an expired matchmaking ring: end this side's "Connecting...".
        socket.emit('call:end', { callId, reason: 'unavailable' });
        return;
      }
      const callerId = String(row.caller_uuid);
      // Blocked either way: treat the accept as a decline so the caller just sees "unavailable".
      if (await isBlockedWith(callerId, true)) {
        io.to(`user:${callerId}`).emit('call:rejected', { callId, reason: 'unavailable' });
        socket.emit('call:end', { callId, reason: 'unavailable' });
        return;
      }
      // Record participants so signaling relay can verify ownership
      await redisClient
        .setEx(`call:participants:${callId}`, 3600, JSON.stringify([callerId, String(me)]))
        .catch(() => {});
      io.to(`user:${callerId}`).emit('call:accept', { callId });
    });

    socket.on('call:reject', async ({ callId } = {}) => {
      const me = socket.data.userId;
      if (!me || !isCallIdLike(callId)) return;
      const metaStr = await redisClient.get(`matchmaking:call:${callId}`).catch(() => null);
      if (metaStr) {
        // Matchmaking: only a rung earner; the payer is never told about a single decline.
        let meta;
        try {
          meta = JSON.parse(metaStr);
        } catch {
          return;
        }
        if (!(meta.earnerIds || [meta.earnerId]).map(String).includes(String(me))) return;
        await mm.onEarnerReject(callId, me).catch(() => {});
        return;
      }
      // Direct call: only its receiver, only while it is still ringing.
      const {
        rows: [row] = [],
      } = await pgPool
        .query(
          "SELECT caller_uuid FROM call_sessions WHERE id = $1 AND receiver_uuid = $2 AND status = 'ringing'",
          [callId, me]
        )
        .catch(() => ({ rows: [] }));
      if (!row || (await isBlockedWith(row.caller_uuid))) return;
      io.to(`user:${row.caller_uuid}`).emit('call:rejected', { callId, reason: 'declined' });
    });

    socket.on('call:missed', async ({ callId, receiverId } = {}) => {
      const callerId = socket.data.userId;
      const caller = socket.data.user;
      if (!callerId || !isCallIdLike(callId) || !UUID_RE.test(String(receiverId || ''))) return;
      if (await overRateLimit('call:missed', 10)) return;
      if (await isBlockedWith(receiverId, true)) return;
      const callerName = caller?.name || 'Someone';
      try {
        // A recent call this user placed to receiverId that never connected — one notice per call.
        const { rowCount } = await pgPool.query(
          `SELECT 1 FROM call_sessions
           WHERE id = $1 AND caller_uuid = $2 AND receiver_uuid = $3
             AND started_at IS NULL AND created_at > NOW() - INTERVAL '10 minutes'`,
          [callId, callerId, String(receiverId)]
        );
        if (!rowCount) return;
        const first = await redisClient
          .set(`call:missed_sent:${callId}`, '1', { NX: true, EX: 3600 })
          .catch(() => null);
        if (first !== 'OK') return;
        // Insert + read back in one statement (same row shape as GET /notifications).
        const notifResult = await pgPool.query(
          `WITH n AS (
             INSERT INTO notifications (user_uuid, type, from_user_uuid, message, created_at)
             VALUES ($1, 'missed_call', $2, $3, NOW())
             RETURNING id, type, from_user_uuid, message, is_read, created_at
           )
           SELECT n.id, n.type, n.from_user_uuid, COALESCE(n.message, '') AS text,
                  n.is_read, n.created_at,
                  u.name AS from_user_name, u.profile_picture AS from_user_picture
           FROM n
           LEFT JOIN users u ON u.uuid = n.from_user_uuid`,
          [receiverId, callerId, `You missed a call from ${callerName}`]
        );
        if (notifResult.rows[0]) {
          io.to(`user:${receiverId}`).emit('notification:new', notifResult.rows[0]);
        }
        pushService
          .sendPush(
            receiverId,
            'missed_call',
            'Missed call',
            `You missed a call from ${callerName}`,
            { screen: 'notifications' },
            { actorId: callerId, redis: redisClient }
          )
          .catch(() => {});
      } catch (err) {
        console.error('[call:missed]', err.message);
      }
    });

    // The other participant of callId for this socket's user, or null if the user is not in it.
    // Every relay sends to this peer, never to a client-supplied peerId. A matchmaking call has
    // no receiver (and no participants key) until the match completes, so nobody can signal
    // during a consent hold. Confirmed peers are cached per socket (participants never change
    // for a callId, and this runs on every ICE batch). Fails closed.
    const callPeers = new Map(); // callId -> peer uuid
    async function getCallPeer(callId) {
      if (!isCallIdLike(callId) || !socket.data.userId) return null;
      if (callPeers.has(callId)) return callPeers.get(callId);
      const me = String(socket.data.userId);
      let pair = null;
      const raw = await redisClient.get(`call:participants:${callId}`).catch(() => null);
      if (raw) {
        try {
          pair = JSON.parse(raw).map(String);
        } catch {
          return null;
        }
      } else {
        // Key absent: Redis down or call > 1h. Fall back to the call row.
        try {
          const {
            rows: [row] = [],
          } = await pgPool.query(
            'SELECT caller_uuid, receiver_uuid FROM call_sessions WHERE id = $1 AND (caller_uuid = $2 OR receiver_uuid = $2)',
            [callId, me]
          );
          if (row?.receiver_uuid) pair = [String(row.caller_uuid), String(row.receiver_uuid)];
        } catch {
          return null;
        }
      }
      if (!pair || !pair.includes(me)) return null;
      const peer = pair.find((id) => id !== me) || null;
      if (peer) callPeers.set(callId, peer);
      return peer;
    }

    socket.on('call:offer', async ({ callId, sdp } = {}) => {
      const peer = await getCallPeer(callId);
      if (!peer || (await isBlockedWith(peer))) return;
      io.to(`user:${peer}`).emit('call:offer', { callId, sdp, from: socket.data.userId });
    });

    socket.on('call:answer', async ({ callId, sdp, isIceRestart } = {}) => {
      const peer = await getCallPeer(callId);
      if (!peer || (await isBlockedWith(peer))) return;
      io.to(`user:${peer}`).emit('call:answer', {
        callId,
        sdp,
        isIceRestart: !!isIceRestart,
        from: socket.data.userId,
      });
      if (!isIceRestart) {
        startCallBilling(callId).catch((err) => console.error('[call:answer] billing start:', err.message));
      }
    });

    socket.on('call:ice', async ({ callId, candidate } = {}) => {
      const peer = await getCallPeer(callId);
      if (!peer || (await isBlockedWith(peer))) return;
      io.to(`user:${peer}`).emit('call:ice', { callId, candidate, from: socket.data.userId });
    });

    socket.on('call:ice_batch', async ({ callId, candidates } = {}) => {
      if (!Array.isArray(candidates)) return;
      const peer = await getCallPeer(callId);
      if (!peer || (await isBlockedWith(peer))) return;
      io.to(`user:${peer}`).emit('call:ice_batch', { callId, candidates, from: socket.data.userId });
    });

    socket.on('call:quality', ({ callId, packetLoss, rtt, jitter, candidateType, noAudio } = {}) => {
      if (!isCallIdLike(callId) || !socket.data.userId) return;
      // Latest sample per participant, kept 7 days in Redis — no DB write in the hot path.
      const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
      const key = `call:quality:${callId}`;
      const path = ['relay', 'srflx', 'prflx', 'host'].includes(candidateType) ? candidateType : null;
      redisClient
        .hSet(
          key,
          String(socket.data.userId),
          JSON.stringify({
            loss: num(packetLoss),
            rtt: num(rtt),
            jitter: num(jitter),
            path,
            noAudio: noAudio === true,
            at: Date.now(),
          })
        )
        .then(() => redisClient.expire(key, 7 * 86400))
        .catch(() => {});
      // Daily relay-vs-direct tally: shows how much traffic depends on TURN.
      if (path) {
        const day = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
        redisClient
          .hIncrBy(`call:path_stats:${day}`, path, 1)
          .then(() => redisClient.expire(`call:path_stats:${day}`, 30 * 86400))
          .catch(() => {});
      }
    });

    // Why a call died on the client (ICE failure, timeouts): aggregated per day by reason.
    socket.on('call:connection_failed', ({ callId, state } = {}) => {
      if (!isCallIdLike(callId) || !socket.data.userId) return;
      const reason = ['failed', 'ice_timeout', 'data_channel_timeout'].includes(state) ? state : 'other';
      const day = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
      redisClient
        .hIncrBy(`call:failure_stats:${day}`, reason, 1)
        .then(() => redisClient.expire(`call:failure_stats:${day}`, 30 * 86400))
        .catch(() => {});
    });

    socket.on('call:ice_restart_offer', async ({ callId, sdp } = {}) => {
      const peer = await getCallPeer(callId);
      if (!peer || (await isBlockedWith(peer))) return;
      io.to(`user:${peer}`).emit('call:ice_restart_offer', { callId, sdp, from: socket.data.userId });
    });

// The user chose to stay in the call after a drop (or the client resumed after a network blip):
// suppress peer_gone, end the billing pause and push the paid end time back by the gap.
socket.on('call:rejoin', async ({ callId } = {}) => {
  const me = socket.data.userId;
  if (!me || !isCallIdLike(callId)) return;
  const peer = await getCallPeer(callId);
  if (!peer) return;
  const {
    rows: [live] = [],
  } = await pgPool
    .query("SELECT 1 FROM call_sessions WHERE id = $1 AND status = 'active'", [callId])
    .catch(() => ({ rows: [] }));
  if (!live) {
    socket.emit('call:end', { callId, reason: 'ended' });
    return;
  }
  await redisClient.set(`call:reconnect:done:${me}`, '1', { EX: 40 }).catch(() => {});
  const gap = await callPause.resume(callId).catch(() => 0);
  if (!gap) return;
  const {
    rows: [b] = [],
  } = await pgPool
    .query(
      `UPDATE call_sessions SET billing_ended_at = billing_ended_at + make_interval(secs => $2)
       WHERE id = $1 AND status = 'active' AND billing_ended_at IS NOT NULL
       RETURNING billing_ended_at, caller_uuid, receiver_uuid`,
      [callId, gap]
    )
    .catch(() => ({ rows: [] }));
  if (!b) return;
  const endsAt = new Date(b.billing_ended_at).getTime();
  await redisClient.zAdd('call:billing_watchlist', { score: endsAt, value: callId }).catch(() => {});
  registerBillingTimer(callId, endsAt - Date.now());
  const payload = { callId, endsAt, exhaustAt: endsAt - 30_000 };
  io.to(`user:${b.caller_uuid}`).emit('call:billing_info', payload);
  io.to(`user:${b.receiver_uuid}`).emit('call:billing_info', payload);
});

// Audio -> video upgrade. The payer asks, the earner accepts; from acceptance the call bills at the
// video rate (seconds before the switch keep the audio rate, see switchSplit).
async function loadUpgradeState(callId) {
  const {
    rows: [s] = [],
  } = await pgPool.query(
    `SELECT cs.id, cs.status, cs.call_type, cs.mode, cs.caller_uuid, cs.receiver_uuid, cs.started_at,
            cs.locked_rate_coins, cs.video_switch_secs,
            EXTRACT(EPOCH FROM (NOW() - cs.started_at))::int AS elapsed_secs,
            e.video_available, e.safe_mode,
            p.coin_balance, COALESCE(p.promotional_coin_balance, 0) AS promotional_coin_balance
     FROM call_sessions cs
     JOIN users e ON e.uuid = cs.receiver_uuid
     JOIN users p ON p.uuid = cs.caller_uuid
     WHERE cs.id = $1`,
    [callId]
  );
  if (!s) return { error: 'not_found' };
  if (s.status !== 'active' || !s.started_at) return { error: 'not_active' };
  if (s.call_type !== 'audio' || s.video_switch_secs != null) return { error: 'not_audio' };
  if (s.mode === 'earner_free' || s.mode === 'timepass') return { error: 'free_call' };
  if (!s.video_available) return { error: 'earner_video_off' };
  if (s.safe_mode) return { error: 'safe_mode' };
  const audioRate = payerRate('audio', s.locked_rate_coins);
  const videoRate = payerRate('video', null);
  const billable = Math.max(0, Number(s.elapsed_secs) - (await callPause.pausedSecs(callId)));
  const funded = fundedSecondsFor({
    rate: videoRate,
    regularBalance: Number(s.coin_balance),
    promoBalance: Number(s.promotional_coin_balance),
  });
  const left = Math.min(
    funded - Math.ceil((billable * audioRate) / videoRate),
    CALL_BILLING.CALL_MAX_SECS - billable
  );
  if (left < 60) return { error: 'low_balance', videoRate };
  return { s, audioRate, videoRate, billable, left };
}

const VIDEO_DENY_TEXT = {
  not_audio: 'This call is already on video.',
  free_call: 'Video isn\'t available on free calls.',
  earner_video_off: 'They have video calls turned off.',
  safe_mode: 'They aren\'t taking video calls right now.',
  low_balance: 'You need at least 1 minute of video balance to switch.',
};

socket.on('call:video_request', async ({ callId } = {}) => {
  const me = socket.data.userId;
  if (!me || !isCallIdLike(callId)) return;
  try {
    const st = await loadUpgradeState(callId);
    if (st.s && String(st.s.caller_uuid) !== String(me)) return;
    if (st.error) {
      if (st.error === 'not_found' || st.error === 'not_active') return;
      socket.emit('call:video_denied', { callId, reason: st.error, message: VIDEO_DENY_TEXT[st.error] });
      return;
    }
    if (await isBlockedWith(st.s.receiver_uuid)) return;
    const fresh = await redisClient.set(`call:video_req:${callId}`, '1', { NX: true, EX: 30 });
    if (!fresh) return;
    io.to(`user:${st.s.receiver_uuid}`).emit('call:video_request', {
      callId,
      rateCoinsPerMin: st.videoRate,
      expiresInMs: 30_000,
    });
    socket.emit('call:video_pending', { callId, expiresInMs: 30_000 });
  } catch (err) {
    console.error('[call:video_request]', err.message);
  }
});

socket.on('call:video_respond', async ({ callId, accept } = {}) => {
  const me = socket.data.userId;
  if (!me || !isCallIdLike(callId)) return;
  try {
    const st = await loadUpgradeState(callId);
    const s = st.s;
    if (s && String(s.receiver_uuid) !== String(me)) return;
    if ((await redisClient.del(`call:video_req:${callId}`)) !== 1) return; // expired or answered
    const payer = s?.caller_uuid
      || (await pgPool.query('SELECT caller_uuid FROM call_sessions WHERE id = $1', [callId])).rows[0]?.caller_uuid;
    if (!accept) {
      if (payer) io.to(`user:${payer}`).emit('call:video_declined', { callId });
      return;
    }
    if (st.error) {
      const msg = { callId, reason: st.error, message: VIDEO_DENY_TEXT[st.error] };
      if (payer) io.to(`user:${payer}`).emit('call:video_denied', msg);
      socket.emit('call:video_denied', msg);
      return;
    }
    const { rowCount } = await pgPool.query(
      `UPDATE call_sessions
       SET call_type = 'video', video_switch_secs = $2, switch_audio_rate_coins = $3,
           locked_rate_coins = $4, billing_ended_at = $5
       WHERE id = $1 AND status = 'active' AND call_type = 'audio'`,
      [callId, st.billable, st.audioRate, st.videoRate, new Date(Date.now() + st.left * 1000)]
    );
    if (!rowCount) return;
    const endsAt = Date.now() + st.left * 1000;
    await redisClient.zAdd('call:billing_watchlist', { score: endsAt, value: callId }).catch(() => {});
    registerBillingTimer(callId, endsAt - Date.now());
    const payload = {
      callId,
      rateCoinsPerMin: st.videoRate,
      endsAt,
      exhaustAt: endsAt - 30_000,
      affordableMinutes: Math.floor(st.left / 60),
    };
    for (const uid of [s.caller_uuid, s.receiver_uuid]) {
      io.to(`user:${uid}`).emit('call:video_upgraded', payload);
      io.to(`user:${uid}`).emit('call:billing_info', payload);
    }
  } catch (err) {
    console.error('[call:video_respond]', err.message);
  }
});

    socket.on('call:reconnect_ready', async ({ callId, rebuilt } = {}) => {
      const peer = await getCallPeer(callId);
      if (!peer || (await isBlockedWith(peer))) return;
      io.to(`user:${peer}`).emit('call:reconnect_ready', {
        callId,
        from: socket.data.userId,
        rebuilt: !!rebuilt,
      });
    });

    // In-call photo unlock (D35)
    // Per photo, in-call only, earner approves each request. ₹10/photo: payer pays
    // 30 coins, earner is credited 21 coins' worth (₹7), platform keeps the remaining ₹3.
    // Nothing is persisted as "unlocked" server-side — the payer's client only holds the
    // revealed URL for the life of this call, so it locks again as soon as the call ends.
    const PHOTO_UNLOCK_PAYER_COST_COINS = 30;
    const PHOTO_UNLOCK_EARNER_COINS = 21;
    const PHOTO_UNLOCK_EARNER_PAISE = Math.round((PHOTO_UNLOCK_EARNER_COINS * 100) / 3); // 3 coins = ₹1 (D1)

    socket.on('photo:unlock_request', async ({ callId, photoId } = {}) => {
      const me = socket.data.userId;
      const pid = Number(photoId);
      if (!me || !isCallIdLike(callId) || !Number.isInteger(pid)) return;
      const peer = await getCallPeer(callId);
      if (!peer) return;
      try {
        const {
          rows: [row] = [],
        } = await pgPool.query(
          "SELECT caller_uuid, receiver_uuid FROM call_sessions WHERE id = $1 AND status = 'active'",
          [callId]
        );
        // Only the payer (caller) may request; the photo must belong to the earner (receiver) peer.
        if (!row || String(row.caller_uuid) !== String(me) || String(row.receiver_uuid) !== String(peer)) {
          return;
        }
        const { rows: photoRows } = await pgPool.query(
          'SELECT id FROM user_photos WHERE id = $1 AND user_uuid = $2 AND is_private = TRUE',
          [pid, peer]
        );
        if (!photoRows.length) return;
        io.to(`user:${peer}`).emit('photo:unlock_prompt', {
          callId,
          photoId: pid,
          payerName: socket.data.user?.name || 'They',
        });
      } catch (err) {
        console.error('[photo:unlock_request]', err.message);
      }
    });

    socket.on('photo:unlock_respond', async ({ callId, photoId, approved } = {}) => {
      const me = socket.data.userId; // earner
      const pid = Number(photoId);
      if (!me || !isCallIdLike(callId) || !Number.isInteger(pid)) return;
      const peer = await getCallPeer(callId); // payer
      if (!peer) return;
      try {
        const {
          rows: [row] = [],
        } = await pgPool.query(
          "SELECT caller_uuid, receiver_uuid FROM call_sessions WHERE id = $1 AND status = 'active'",
          [callId]
        );
        if (!row || String(row.receiver_uuid) !== String(me) || String(row.caller_uuid) !== String(peer)) {
          return;
        }
        if (!approved) {
          io.to(`user:${peer}`).emit('photo:unlock_declined', { callId, photoId: pid });
          return;
        }
        // One charge per call+photo: a second approval (double-click, replayed event) is ignored.
        const unlockKey = `photo:unlock:${callId}:${pid}`;
        const claimed = await redisClient.set(unlockKey, '1', { NX: true, EX: 7200 }).catch(() => 'OK');
        if (!claimed) return;
        let charged = false;
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          const photoRow = await client.query(
            'SELECT id, photo_url, cloudinary_id FROM user_photos WHERE id = $1 AND user_uuid = $2 AND is_private = TRUE FOR UPDATE',
            [pid, me]
          );
          if (!photoRow.rows.length) {
            await client.query('ROLLBACK');
            return;
          }
          // Coins held for the live call are not spendable (coin_holds ledger owns coin_hold).
          const payerRow = await client.query(
            'SELECT coin_balance - coin_hold AS spendable FROM users WHERE uuid = $1 FOR UPDATE',
            [peer]
          );
          if (
            !payerRow.rows.length ||
            (Number(payerRow.rows[0].spendable) || 0) < PHOTO_UNLOCK_PAYER_COST_COINS
          ) {
            await client.query('ROLLBACK');
            io.to(`user:${peer}`).emit('photo:unlock_failed', {
              callId,
              photoId: pid,
              reason: 'insufficient_coins',
            });
            return;
          }
          const payerResult = await client.query(
            `UPDATE users
             SET coin_balance = coin_balance - $1
             WHERE uuid = $2 AND coin_balance - coin_hold >= $1
             RETURNING coin_balance`,
            [PHOTO_UNLOCK_PAYER_COST_COINS, peer]
          );
          if (payerResult.rowCount !== 1) throw new Error('payer balance changed under lock');
          await client.query(
            'INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id) VALUES ($1, $2, $3, $4, $5)',
            [
              peer,
              -PHOTO_UNLOCK_PAYER_COST_COINS,
              `photo_unlock_call:${me}`,
              payerResult.rows[0].coin_balance,
              callId,
            ]
          );
          const earnerResult = await client.query(
            `UPDATE users
             SET earner_wallet_paise = COALESCE(earner_wallet_paise, 0) + $1
             WHERE uuid = $2
             RETURNING earner_wallet_paise`,
            [PHOTO_UNLOCK_EARNER_PAISE, me]
          );
          await client.query(
            'INSERT INTO earner_wallet_ledger (user_uuid, change, reason, balance_after) VALUES ($1, $2, $3, $4)',
            [
              me,
              PHOTO_UNLOCK_EARNER_PAISE,
              `photo_unlock_call:${peer}`,
              earnerResult.rows[0].earner_wallet_paise,
            ]
          );
          await client.query('COMMIT');
          charged = true;
          io.to(`user:${peer}`).emit('photo:unlock_granted', {
            callId,
            photoId: pid,
            signedUrl: photoStorage.viewUrl(photoRow.rows[0].cloudinary_id, photoRow.rows[0].photo_url),
          });
          io.to(`user:${peer}`).emit('wallet:balance_updated', {
            new_balance_coins: payerResult.rows[0].coin_balance,
          });
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          console.error('[photo:unlock_respond]', err.message);
          io.to(`user:${peer}`).emit('photo:unlock_failed', {
            callId,
            photoId: pid,
            reason: 'error',
          });
        } finally {
          if (!charged) redisClient.del(unlockKey).catch(() => {});
          client.release();
        }
      } catch (err) {
        console.error('[photo:unlock_respond]', err.message);
      }
    });

    socket.on('call:end', async ({ callId } = {}) => {
      const me = socket.data.userId;
      if (!me || !isCallIdLike(callId)) return;
      // Hanging up on "Connecting..." during a consent hold: the winner leaving is a decline (the
      // payer keeps searching), the payer leaving cancels the match. No call to relay yet.
      if (await mm.leavePendingMatch(callId, me).catch(() => false)) return;
      const peer = await getCallPeer(callId);
      if (!peer) return;
      await redisClient.set(`call:hungup:${callId}`, '1', { EX: 7200 }).catch(() => {});
      await pgPool
        .query(
          `UPDATE call_sessions
           SET billing_end_at = LEAST(COALESCE(billing_end_at, NOW()), NOW())
           WHERE id = $1 AND status = 'active' AND started_at IS NOT NULL
             AND (billing_end_at IS NOT NULL OR earner_tier_at_start IS NOT NULL)`,
          [callId]
        )
        .catch((err) => console.error('[call:end] cap billing_end_at:', err.message));
      io.to(`user:${peer}`).emit('call:end', { callId, reason: 'hangup' });
      // Cancel pending peer_gone timers — call ended cleanly, no phantom teardown.
      clearPeerGoneTimers(callId).catch(() => {});
      redisClient.del(`call_game:session:${callId}`).catch(() => {});
      redisClient.del(`call:participants:${callId}`).catch(() => {});
      redisClient.zRem('call:billing_watchlist', callId).catch(() => {});
      clearBillingTimer(callId);
      // Clear the active-call marker for both participants so the online-cap sweeper
      // doesn't treat them as still in a call for up to 2 hours after hangup.
      clearActiveCallMarkers(callId, me, peer);
      try {
        const metaStr = await redisClient.get(`matchmaking:call:${callId}`);
        if (metaStr) {
          // The call's earner is its receiver: the actual winner, not earnerIds[0].
          const { payerUserId } = JSON.parse(metaStr);
          const earnerId = String(payerUserId) === String(me) ? peer : String(me);
          await mm.releaseEarner(earnerId, callId);
          const earnerData = await mm.loadEarnerData(earnerId);
          if (earnerData) {
            if (featureFlags.MM_GLOBAL_QUEUE) {
              // in_call is on the allowlist (not guard set) so guardedSystemEnqueue proceeds
              await mm.guardedSystemEnqueue(earnerData).catch(() => {});
            } else {
              await mm.onEarnerAvailable(earnerData).catch(() => {});
            }
          }
        }
      } catch {
        /* non-fatal */
      }
    });

    socket.on('call:face_status', async ({ callId, visible } = {}) => {
      const peer = await getCallPeer(callId);
      if (peer && !(await isBlockedWith(peer))) {
        io.to(`user:${peer}`).emit('call:face_status', { callId, visible: !!visible });
      }
    });

    socket.on('call:mute_toggle', async ({ callId, muted } = {}) => {
      const peer = await getCallPeer(callId);
      if (peer && !(await isBlockedWith(peer))) {
        io.to(`user:${peer}`).emit('call:peer_muted', { callId, muted: !!muted });
      }
    });

    // In-Call Mini-Games
    socket.on('call_game:invite', async ({ callId, gameType, peerId } = {}) => {
      if (!peerId || (await isBlockedWith(peerId, true))) return;
      // Verify caller is an actual participant of this call (prevents peerId spoofing).
      const actualPeer = await getCallPeer(callId);
      if (!actualPeer || actualPeer !== String(peerId)) return;
      const payload = JSON.stringify({ hostId: socket.data.userId, gameType, phase: 'invited' });
      const created = await redisClient.set(`call_game:session:${callId}`, payload, {
        NX: true,
        EX: 300,
      });
      if (!created) {
        const existing = await redisClient.get(`call_game:session:${callId}`);
        if (existing) {
          const session = JSON.parse(existing);
          if (session.hostId !== socket.data.userId) {
            socket.emit('call_game:invite', {
              callId,
              gameType: session.gameType,
              fromId: session.hostId,
            });
          }
        }
        return;
      }
      io.to(`user:${actualPeer}`).emit('call_game:invite', {
        callId,
        gameType,
        fromId: socket.data.userId,
      });
    });

    socket.on('call_game:accept', async ({ callId, peerId } = {}) => {
      if (!peerId || (await isBlockedWith(peerId))) return;
      const actualPeer = await getCallPeer(callId);
      if (!actualPeer || actualPeer !== String(peerId)) return;
      const existing = await redisClient.get(`call_game:session:${callId}`);
      if (!existing) {
        socket.emit('call_game:cancelled', { callId });
        return;
      }
      const session = JSON.parse(existing);
      await redisClient.setEx(
        `call_game:session:${callId}`,
        300,
        JSON.stringify({ ...session, phase: 'active' })
      );
      io.to(`user:${actualPeer}`).emit('call_game:started', { callId, gameType: session.gameType });
      io.to(`user:${socket.data.userId}`).emit('call_game:started', {
        callId,
        gameType: session.gameType,
      });
    });

    socket.on('call_game:decline', async ({ callId, peerId } = {}) => {
      await redisClient.del(`call_game:session:${callId}`).catch(() => {});
      const actualPeer = await getCallPeer(callId);
      if (!actualPeer) return;
      if (await isBlockedWith(peerId)) return;
      io.to(`user:${actualPeer}`).emit('call_game:decline', { callId });
    });

    socket.on('call_game:action', async ({ callId, payload, peerId } = {}) => {
      const actualPeer = await getCallPeer(callId);
      if (!actualPeer || actualPeer !== String(peerId)) return;
      if (await isBlockedWith(peerId)) return;
      io.to(`user:${actualPeer}`).emit('call_game:action', { callId, payload });
    });

    socket.on('call_game:end', async ({ callId, peerId } = {}) => {
      await redisClient.del(`call_game:session:${callId}`).catch(() => {});
      const actualPeer = await getCallPeer(callId);
      if (!actualPeer) return;
      if (await isBlockedWith(peerId)) return;
      io.to(`user:${actualPeer}`).emit('call_game:end', { callId });
    });

    socket.on('set_online_visibility', async ({ show_online } = {}) => {
      try {
        const userId = socket.data.userId;
        if (!userId) return;
        const visible = show_online === true || show_online === 'true';
        const [, isOnline] = await Promise.all([
          redisClient.set(`user_status:${userId}:show_online`, String(visible)),
          visible ? presence.isOnline(redisClient, userId) : false,
        ]);
        if (visible) {
          if (isOnline) {
            emitStatusChange(userId, 'online');
          }
        } else {
          emitStatusChange(userId, 'offline');
        }
      } catch (err) {
        console.error('[socket:set_online_visibility]', err.message, err.stack);
      }
    });

    // Stranger discovery: page presence
    socket.on('stranger:join', async () => {
      const uid = socket.data.userId;
      if (!uid) return;
      const inSession = await redisClient.get(`stranger:active:${uid}`).catch(() => null);
      if (inSession) {
        socket.emit('stranger:status', { available: false, reason: 'in_chat' });
        return;
      }
      // Presence is managed by socket lifecycle (disconnect removes from pool).
      // The 24h TTL here is only a safety net for ungraceful server restarts —
      // normal cleanup happens in the disconnect handler within seconds.
      await Promise.all([
        redisClient.sAdd('strangers:available', String(uid)),
        redisClient.set(`stranger:session:${uid}`, '1', { EX: 86400 }),
      ]).catch(() => {});
      redisClient.del('platform:stats').catch(() => {});
      socket.emit('stranger:status', { available: true });
    });

    socket.on('stranger:leave', async () => {
      const uid = socket.data.userId;
      if (!uid) return;
      // Leaving the Discover page ends any open stranger chat, but the user stays
      // listed: anyone with Bloop open on any page counts as online.
      await endStrangerSession(uid);
      await redisClient.sAdd('strangers:available', String(uid)).catch(() => {});
      redisClient.del('platform:stats').catch(() => {});
      socket.emit('stranger:status', { available: true });
    });

    // Explicit "pause" from Discover: hide this user until they resume (stranger:join) or reconnect.
    socket.on('stranger:pause', async () => {
      const uid = socket.data.userId;
      if (!uid) return;
      await endStrangerSession(uid);
      await redisClient.sRem('strangers:available', String(uid)).catch(() => {});
      redisClient.del('platform:stats').catch(() => {});
      socket.emit('stranger:status', { available: false });
    });

    // stranger:heartbeat is kept for backwards compatibility but does no TTL refresh —
    // presence lifetime is now managed purely by socket lifecycle (disconnect cleans up).
    // It only re-inserts into the pool if a race condition somehow dropped the user.
    socket.on('stranger:heartbeat', async () => {
      const uid = socket.data.userId;
      if (!uid) return;
      const [onPage, inSession] = await redisClient
        .mGet([`stranger:session:${uid}`, `stranger:active:${uid}`])
        .catch(() => [null, null]);
      if (!onPage) return;
      if (!inSession) {
        await redisClient.sAdd('strangers:available', String(uid)).catch(() => {});
      }
    });

    // Stranger chat: request / accept / decline
    socket.on('stranger:chat_request', async ({ targetId } = {}) => {
      const fromId = socket.data.userId;
      if (!fromId || !targetId || String(fromId) === String(targetId)) return;
      const [fromAvail, targetAvail, blocked] = await Promise.all([
        redisClient.sIsMember('strangers:available', String(fromId)),
        redisClient.sIsMember('strangers:available', String(targetId)),
        isBlockedWith(targetId, true),
      ]).catch(() => [false, false, true]);
      if (!fromAvail) {
        socket.emit('stranger:request_failed', { reason: 'you_unavailable' });
        return;
      }
      if (!targetAvail || blocked) {
        socket.emit('stranger:request_failed', { reason: 'target_unavailable' });
        return;
      }
      // Away: she has been ignoring free requests; only VIP messages reach her until she replies.
      if (await chatRules.isAway(redisClient, targetId)) {
        socket.emit('stranger:request_failed', { reason: 'away' });
        return;
      }
      await redisClient.set(`stranger:req:${fromId}:${targetId}`, '1', { EX: 180 }).catch(() => {});

      let fromName = 'Someone';
      let targetGender = null;
      try {
        const r = await pgPool.query('SELECT uuid, name, gender FROM users WHERE uuid = ANY($1)', [
          [String(fromId), String(targetId)],
        ]);
        for (const row of r.rows) {
          if (String(row.uuid) === String(fromId)) fromName = row.name || 'Someone';
          if (String(row.uuid) === String(targetId)) targetGender = row.gender;
        }
      } catch {
        /* non-fatal */
      }

      if (chatRules.isFemale(targetGender)) {
        chatRules.markAwaitingReply(redisClient, targetId, `req:${fromId}`).catch(() => {});
      }
      io.to(`user:${targetId}`).emit('stranger:chat_request', {
        fromId: String(fromId),
        fromName,
      });
      socket.emit('stranger:request_sent', { targetId: String(targetId) });
    });

    socket.on('stranger:chat_accept', async ({ fromId } = {}) => {
      const accepterId = socket.data.userId;
      if (!accepterId || !fromId) return;
      const reqKey = `stranger:req:${fromId}:${accepterId}`;
      chatRules.markReplied(redisClient, accepterId, `req:${fromId}`).catch(() => {});
      const pending = await redisClient.get(reqKey).catch(() => null);
      if (!pending) {
        socket.emit('stranger:request_failed', { reason: 'request_expired' });
        return;
      }
      const [fromAvail, accepterAvail, blocked] = await Promise.all([
        redisClient.sIsMember('strangers:available', String(fromId)),
        redisClient.sIsMember('strangers:available', String(accepterId)),
        isBlockedWith(fromId, true),
      ]).catch(() => [false, false, true]);
      if (!fromAvail || !accepterAvail || blocked) {
        await redisClient.del(reqKey).catch(() => {});
        socket.emit('stranger:request_failed', { reason: 'user_unavailable' });
        return;
      }
      const sessionId = `ss_${fromId}_${accepterId}_${Date.now()}`;
      const now = Date.now();
      await Promise.all([
        redisClient.sRem('strangers:available', String(fromId)),
        redisClient.sRem('strangers:available', String(accepterId)),
        redisClient.set(
          `stranger:chat:${sessionId}`,
          JSON.stringify({ user1: String(fromId), user2: String(accepterId), startedAt: now }),
          { EX: 7200 }
        ),
        redisClient.set(`stranger:active:${fromId}`, sessionId, { EX: 7200 }),
        redisClient.set(`stranger:active:${accepterId}`, sessionId, { EX: 7200 }),
        redisClient.del(reqKey),
      ]).catch(() => {});

      let fromName = 'Stranger';
      let accepterName = 'Stranger';
      try {
        const r = await pgPool.query('SELECT uuid, name FROM users WHERE uuid = ANY($1)', [
          [String(fromId), String(accepterId)],
        ]);
        for (const row of r.rows) {
          if (String(row.uuid) === String(fromId)) fromName = row.name;
          if (String(row.uuid) === String(accepterId)) accepterName = row.name;
        }
      } catch {
        /* non-fatal */
      }

      io.to(`user:${fromId}`).emit('stranger:chat_started', {
        sessionId,
        startedAt: now,
        partnerName: accepterName,
        partnerId: String(accepterId),
      });
      io.to(`user:${accepterId}`).emit('stranger:chat_started', {
        sessionId,
        startedAt: now,
        partnerName: fromName,
        partnerId: String(fromId),
      });
      redisClient.del('platform:stats').catch(() => {});
    });

    socket.on('stranger:chat_decline', async ({ fromId } = {}) => {
      const declinerId = socket.data.userId;
      if (!declinerId || !fromId) return;
      // A decline is still a response — it doesn't count as ignoring.
      chatRules.markReplied(redisClient, declinerId, `req:${fromId}`).catch(() => {});
      await redisClient.del(`stranger:req:${fromId}:${declinerId}`).catch(() => {});
      if (await isBlockedWith(fromId)) return;
      io.to(`user:${fromId}`).emit('stranger:chat_declined', { by: String(declinerId) });
    });

    // Stranger ephemeral messaging
    socket.on('stranger:message', async ({ sessionId, text } = {}) => {
      const uid = socket.data.userId;
      if (!uid || !sessionId || !text?.trim()) return;
      if (!/^[a-zA-Z0-9_:-]{1,120}$/.test(sessionId)) return;
      const [mySession, metaStr] = await Promise.all([
        redisClient.get(`stranger:active:${uid}`).catch(() => null),
        redisClient.get(`stranger:chat:${sessionId}`).catch(() => null),
      ]);
      if (mySession !== sessionId) return;
      if (!metaStr) return;
      let meta;
      try {
        meta = JSON.parse(metaStr);
      } catch {
        return;
      }
      const partnerId = meta.user1 === String(uid) ? meta.user2 : meta.user1;
      // Blocked mid-chat: end it as if the partner simply left.
      if (await isBlockedWith(partnerId, true)) {
        await endStrangerSession(uid);
        return;
      }
      const msg = {
        id: `${uid}_${Date.now()}`,
        fromId: String(uid),
        text: text.trim().slice(0, 1000),
        ts: Date.now(),
      };
      const msgsKey = `stranger:msgs:${sessionId}`;
      await Promise.all([
        redisClient.rPush(msgsKey, JSON.stringify(msg)).catch(() => {}),
        redisClient.lTrim(msgsKey, -200, -1).catch(() => {}),
        redisClient.expire(msgsKey, 7200).catch(() => {}),
      ]);
      io.to(`user:${partnerId}`).emit('stranger:receive_message', { sessionId, msg });
      socket.emit('stranger:message_sent', { sessionId, msg });
    });

    socket.on('stranger:typing', async ({ sessionId, isTyping } = {}) => {
      const uid = socket.data.userId;
      if (!uid || !sessionId) return;
      const [mySession, metaStr] = await Promise.all([
        redisClient.get(`stranger:active:${uid}`).catch(() => null),
        redisClient.get(`stranger:chat:${sessionId}`).catch(() => null),
      ]);
      if (mySession !== sessionId) return;
      if (!metaStr) return;
      try {
        const meta = JSON.parse(metaStr);
        const partnerId = meta.user1 === String(uid) ? meta.user2 : meta.user1;
        if (await isBlockedWith(partnerId)) return;
        io.to(`user:${partnerId}`).emit('stranger:partner_typing', { isTyping });
      } catch {
        /* non-fatal */
      }
    });

    socket.on('stranger:end_chat', async () => {
      const uid = socket.data.userId;
      if (!uid) return;
      await endStrangerSession(uid);
      const onPage = await redisClient.get(`stranger:session:${uid}`).catch(() => null);
      if (onPage) {
        await redisClient.sAdd('strangers:available', String(uid)).catch(() => {});
        socket.emit('stranger:status', { available: true });
      }
    });

    // Disconnect
    socket.on('disconnect', async (reason) => {
      console.log(`User disconnected: ${socket.id} (${reason})`);
      sockMetrics.disconnects++;
      disconnectsThisMinute++;
      sockMetrics.disconnectReasons[reason] = (sockMetrics.disconnectReasons[reason] || 0) + 1;
      const disconnectedUserId = socket.data?.userId;
      let isNowOffline = false;

      if (disconnectedUserId) {
        const nowMs = Date.now();
        isNowOffline = await presence
          .markSocketGone(redisClient, disconnectedUserId, socket.id)
          .catch(() => true);
        redisClient
          .zAdd('presence:last_active', { score: nowMs, value: String(disconnectedUserId) })
          .catch(() => {});
        // Per-user cleanup only when the last socket (tab/device) is gone.
        redisClient
          .set(`user_status:${disconnectedUserId}:last_active`, nowMs.toString(), {
            EX: LAST_ACTIVE_TTL_S,
          })
          .catch(() => {});
        chatRules.scheduleWipe(redisClient, disconnectedUserId).catch(() => {});

        // The rest waits OFFLINE_DEBOUNCE_MS and is skipped if the user reconnected meanwhile,
        // so a mobile blip doesn't flip an earner offline in the DB and for every watcher.
        const finalizeOffline = async () => {
          if (await presence.isOnline(redisClient, disconnectedUserId)) return;
          redisClient.del(`user_status:${disconnectedUserId}:status`).catch(() => {});
          // Chats are ephemeral: stranger chat ends; inbox history goes after the wipe grace.
          endStrangerSession(disconnectedUserId).catch(() => {});
          if (isNowOffline) {
            redisClient.hDel('presence:guests', String(disconnectedUserId)).catch(() => {});
            redisClient.sRem('strangers:available', String(disconnectedUserId)).catch(() => {});
            redisClient.del(`stranger:session:${disconnectedUserId}`).catch(() => {});
            redisClient.del(`matchmaking:earner:active:${disconnectedUserId}`).catch(() => {});
            redisClient.del('platform:stats').catch(() => {});
            // Turn off earner availability in DB so they don't auto-appear live on next login
            pgPool
              .query(
                'UPDATE users SET audio_available = false, video_available = false, chat_available = false WHERE uuid = $1',
                [disconnectedUserId]
              )
              .catch(() => {});
            // Availability is off, so stop the online-hours clock: the NX add on her next
            // go-online would otherwise keep this session's start time.
            redisClient.zRem('earner:online_since', String(disconnectedUserId)).catch(() => {});
            try {
              const clusterId = await redisClient.get(`cluster:assign:${disconnectedUserId}`);
              if (clusterId) {
                await Promise.all([
                  redisClient.sRem(`cluster:${clusterId}`, String(disconnectedUserId)),
                  redisClient.del([
                    `cluster:assign:${disconnectedUserId}`,
                    `cluster:cache:${clusterId}`,
                  ]),
                  redisClient.sAdd('cluster:open', clusterId),
                ]);
              }
            } catch {
              /* non-fatal */
            }
            try {
              const showOnlineRaw = await redisClient.get(
                `user_status:${disconnectedUserId}:show_online`
              );
              if (showOnlineRaw !== 'false') {
                emitStatusChange(disconnectedUserId, 'offline');
              }
            } catch {
              /* non-fatal */
            }
          }
        };

        // Cancel any in-flight offline timer for this user (rapid disconnect churn
        // could start two timers; only the last one should emit status offline).
        if (offlineTimers.has(disconnectedUserId)) {
          clearTimeout(offlineTimers.get(disconnectedUserId));
        }
        const offlineTimer = setTimeout(() => {
          offlineTimers.delete(disconnectedUserId);
          finalizeOffline().catch((err) => console.error('[socket:offline]', err.message));
        }, OFFLINE_DEBOUNCE_MS);
        offlineTimer.unref?.();
        offlineTimers.set(disconnectedUserId, offlineTimer);

        const user = socket.data.user;
        if (isNowOffline && user && mm.isEarner(user.gender)) {
          // Remove from sorted sets immediately so the earner isn't matched during the grace window.
          mm.dequeueEarner(user, ['audio', 'video', 'chat']).catch(() => {});
          if (!featureFlags.MM_GLOBAL_QUEUE) {
            redisClient
              .set(`matchmaking:grace:${disconnectedUserId}`, '1', { EX: 30 })
              .catch(() => {});
          }
        }

        // MM global queue: update per-socket presence focus
        if (featureFlags.MM_GLOBAL_QUEUE) {
          mmPresence.onSocketDisconnect(redisClient, disconnectedUserId, socket.id).catch(() => {});
        }

        // If user was in an active call, set a 30 s reconnect grace key so they
        // can rejoin the call if they return within the window (e.g. page refresh).
        // Only when this socket carried the call (or the user is fully gone) closing an
        // unrelated tab must not put the peer into "Reconnecting...".
        redisClient
          .get(`call:user:${disconnectedUserId}:active`)
          .then(async (callId) => {
            if (!callId) return;
            if (!isNowOffline && !callPeers.has(callId)) return;
            const {
              rows: [sess] = [],
            } = await pgPool.query(
              `SELECT cs.call_type, cs.mode,
                      CASE WHEN cs.caller_uuid = $2 THEN cs.receiver_uuid ELSE cs.caller_uuid END AS peer_id,
                      u.name AS peer_name, u.profile_picture AS peer_picture
               FROM call_sessions cs
               JOIN users u ON u.uuid = (CASE WHEN cs.caller_uuid = $2 THEN cs.receiver_uuid ELSE cs.caller_uuid END)
               WHERE cs.id = $1 AND cs.status = 'active'`,
              [callId, disconnectedUserId]
            );
            if (!sess) return;

            // Atomically delete the done-sentinel (suppress peer_gone on reconnect) and
            // any stale reconnect key — prevents two concurrent disconnect handlers both
            // reading and processing the same keys (Fix 4: call:reconnect race).
            await redisClient
              .eval(GET_DEL_TWO_LUA, {
                keys: [
                  `call:reconnect:done:${disconnectedUserId}`,
                  `call:reconnect:${disconnectedUserId}`,
                ],
                arguments: [],
              })
              .catch(() => {});

            await redisClient.set(
              `call:reconnect:${disconnectedUserId}`,
              JSON.stringify({
                callId,
                peerId: sess.peer_id,
                peerName: sess.peer_name,
                peerPicture: sess.peer_picture,
                callType: sess.call_type,
                mode: sess.mode,
              }),
              { EX: 30 }
            );
            await callPause.markPaused(callId).catch(() => {});

            // Notify peer their partner dropped — they show "Reconnecting..." for 30s.
            io.to(`user:${sess.peer_id}`).emit('call:peer_reconnecting', {
              callId,
              timeoutMs: 30000,
            });

            // After 31s the sweeper (resolvePeerGone) checks the done-sentinel: if present the user
            // reconnected -> peer_gone suppressed. Also suppressed once the call is no longer active
            // (ended via REST, force-end or the sweeper — none of which pass through call:end).
            await redisClient.zAdd(PEER_GONE_KEY, {
              score: Date.now() + PEER_GONE_DELAY_MS,
              value: `${callId}|${disconnectedUserId}|${sess.peer_id}`,
            });

            // Fast reconnect: rejoin_rooms may have run before the key above existed, so it
            // never sent call:reconnect. Deliver it now (del claims it against the rejoin path).
            if (
              isNowOffline &&
              (await presence.isOnline(redisClient, disconnectedUserId).catch(() => false)) &&
              (await redisClient.del(`call:reconnect:${disconnectedUserId}`)) === 1
            ) {
              redisClient
                .set(`call:reconnect:done:${disconnectedUserId}`, '1', { EX: 40 })
                .catch(() => {});
              io.to(`user:${disconnectedUserId}`).emit('call:reconnect', {
                callId,
                peerId: sess.peer_id,
                peerName: sess.peer_name,
                peerPicture: sess.peer_picture,
                callType: sess.call_type,
                mode: sess.mode,
              });
            }
          })
          .catch(() => {});

        // Winner of a pending match left (accepting tab closed, or fully offline): a decline.
        const userForMm = socket.data.user;
        if (userForMm && mm.isEarner(userForMm.gender)) {
          mm.onEarnerSocketGone(disconnectedUserId, socket.id, isNowOffline);
        }
        // The payer search loop is per user; stop it only if this socket ran it.
        // cleanupPayerSession also releases ringing earners and aborts a pending match.
        if (isNowOffline || socket.data.matchSurface) mm.stopPayerQueue(disconnectedUserId);
        mm.cleanupPayerSession(socket);
      }

      premiumThreadPartners.clear();
      conversationPeers.clear();
    });

    // Premium Chat real-time events
    const premiumThreadPartners = new Map(); // threadId -> { partnerId, isPayer }
    async function getPremiumThread(threadId, userId) {
      if (premiumThreadPartners.has(threadId)) return premiumThreadPartners.get(threadId);
      const {
        rows: [thread] = [],
      } = await pgPool.query(
        'SELECT payer_uuid, earner_uuid FROM premium_chat_threads WHERE id = $1 AND (payer_uuid = $2 OR earner_uuid = $2)',
        [threadId, userId]
      );
      if (!thread) return null;
      const isPayer = String(thread.payer_uuid) === String(userId);
      const info = {
        partnerId: isPayer ? thread.earner_uuid : thread.payer_uuid,
        isPayer,
      };
      premiumThreadPartners.set(threadId, info);
      return info;
    }

    socket.on('premium_chat:typing', async ({ threadId, isTyping } = {}) => {
      const userId = socket.data.userId;
      if (!userId || !threadId) return;
      try {
        const thread = await getPremiumThread(threadId, userId);
        if (!thread || (await isBlockedWith(thread.partnerId))) return;
        io.to(`user:${thread.partnerId}`).emit('premium_chat:partner_typing', {
          threadId,
          isTyping: !!isTyping,
        });
      } catch {
        /* non-fatal */
      }
    });

    // Recipient acks receipt of a message relay so the sender sees the double tick.
    socket.on('premium_chat:delivered', async ({ threadId, messageId } = {}) => {
      const userId = socket.data.userId;
      if (!userId || !threadId || !messageId) return;
      try {
        const thread = await getPremiumThread(threadId, userId);
        if (!thread) return;
        io.to(`user:${thread.partnerId}`).emit('premium_chat:delivered', {
          threadId,
          messageId,
        });
      } catch {
        /* non-fatal */
      }
    });

    socket.on('premium_chat:read', async ({ threadId, lastMessageId } = {}) => {
      const userId = socket.data.userId;
      if (!userId || !threadId) return;
      try {
        const thread = await getPremiumThread(threadId, userId);
        if (!thread) return;
        const col = thread.isPayer ? 'payer_last_read_at' : 'earner_last_read_at';
        const readAt = new Date().toISOString();
        await pgPool.query(`UPDATE premium_chat_threads SET ${col} = NOW() WHERE id = $1`, [threadId]);
        if (await isBlockedWith(thread.partnerId)) return;
        io.to(`user:${thread.partnerId}`).emit('premium_chat:read_receipt', {
          threadId,
          lastMessageId,
          readAt,
        });
      } catch {
        /* non-fatal */
      }
    });
  });

  return {
    socketHealthTick,
    chatRulesTick,
    earnerOnlineCapTick,
    peerGoneTick,
    deadParticipantTick,
  };
}

module.exports = { setupSockets };
