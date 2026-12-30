const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { getTier, EARNER_TIERS, PAYER_BASE_PAY, EQUAL_BASE_PAY } = require('../config/earnerTiers');
const featureFlags = require('../config/featureFlags');
const matchStats = require('../services/matchStats');
const payerPricing = require('../services/payerPricing');
const tierService = require('../services/tierService');
const mm = require('../services/matchmakingService');
const presence = require('../services/presence');
const { registerBillingTimer, clearBillingTimer, clearActiveCallMarkers } = require('../services/cleanupService');
const { CALL_BILLING } = require('../services/runtimeConfig');
const pushService = require('../services/pushService');
const blockService = require('../services/blockService');
const { recomputeVerificationAsync, EARNER_MIN_CALL_SECONDS } = require('../services/verificationService');
const {
  payerRate, settlePaidCall, settleFreeCall, afterPaidSettle, afterFreeSettle,
  minimumBalanceCheck, fundedSecondsFor, startFundingCheck, closeUnfundedCall, EARNER_FREE_MAX_SECS,
} = require('../services/callBillingService');
const coinHolds = require('../services/coinHoldService');

let pgPool, redisClient, io;

function updateLastActive(userId) {
  if (!pgPool || !userId) return;
  pgPool.query(`UPDATE users SET last_active_at = NOW() WHERE uuid = $1`, [userId]).catch(() => {});
}

router.setDependencies = (pool, redis, socketIo) => {
  pgPool = pool; redisClient = redis; io = socketIo;
  pushService.setDependencies(pool, redis);
};

const { authenticate } = require('../middleware/authMiddleware');

// POST /api/calls/end - called when a call ends; handles billing
router.post('/end', authenticate, async (req, res) => {
  const { callId, durationSeconds } = req.body;
  if (!callId) return res.status(400).json({ error: 'callId required' });

  try {
    // Load call session - narrow columns only; full row is re-fetched under FOR UPDATE below
    const sessionResult = await pgPool.query(
      `SELECT status, receiver_uuid, caller_uuid, coins_charged, earning_paise_awarded, base_earning_paise
       FROM call_sessions WHERE id = $1`,
      [callId]
    );
    const session = sessionResult.rows[0];
    if (!session) return res.status(404).json({ error: 'Call session not found' });

    // Never connected (ring missed/declined, or a matchmaking match that didn't go ahead): nothing to bill.
    if (session.status === 'missed' || session.status === 'declined') {
      if (session.caller_uuid !== req.user.id && session.receiver_uuid !== req.user.id) {
        return res.status(403).json({ error: 'Not part of this call' });
      }
      return res.json({ success: true, coins_charged: 0, earning_paise_awarded: 0, base_earning_paise: 0, not_connected: true });
    }

    // Ring-group guard: receiver_uuid is NULL when no earner won the simultaneous ring.
    // The call never connected, so there is nothing to bill.
    if (!session.receiver_uuid) {
      if (session.caller_uuid !== req.user.id) return res.status(403).json({ error: 'Not part of this call' });
      return res.status(409).json({ error: 'Call did not connect - no receiver assigned', code: 'RECEIVER_NOT_SET' });
    }

    // Verify caller
    if (session.caller_uuid !== req.user.id && session.receiver_uuid !== req.user.id) {
      return res.status(403).json({ error: 'Not part of this call' });
    }

    // Idempotency guard: fast-path exit before opening a transaction
    if (session.status === 'ended') {
      return res.json({
        success: true,
        coins_charged: session.coins_charged,
        earning_paise_awarded: session.earning_paise_awarded,
        base_earning_paise: session.base_earning_paise || 0,
        already_ended: true,
      });
    }

    // Only used for chat rows (never billed); clamp so a huge client value cannot overflow INTEGER and block settlement.
    const clientDuration = Math.min(86400, Math.max(0, parseInt(durationSeconds) || 0));

    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');

      // Re-acquire with row lock - caller and receiver may call /calls/end simultaneously,
      // and the sweeper may also race here (it uses SKIP LOCKED; we use plain FOR UPDATE).
      // Duration is computed INSIDE this lock so billing is fully atomic:
      //   check status = 'active' + compute duration + deduct coins + credit earner
      // Double-billing proof:
      //   * If sweeper wins lock first: status -> 'ended'; REST /end sees 'ended', returns early.
      //   * If REST /end wins lock first: sweeper uses SKIP LOCKED, finds no matching row (status
      //     already 'active' is gone after commit), returns null - no billing.
      const lockResult = await client.query(
        `SELECT status, started_at, billing_ended_at, call_type, caller_uuid, receiver_uuid,
                mode,
                earner_tier_at_start,
                earner_audio_rate_paise_per_min,
                earner_video_rate_paise_per_min,
                locked_rate_coins,
                coins_charged, earning_paise_awarded, base_earning_paise,
                FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)))::int AS server_elapsed_secs
           FROM call_sessions WHERE id = $1 FOR UPDATE`,
        [callId]
      );
      const locked = lockResult.rows[0];
      if (!locked) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Call session not found' });
      }
      if (locked.status === 'missed' || locked.status === 'declined') {
        await client.query('ROLLBACK');
        return res.json({ success: true, coins_charged: 0, earning_paise_awarded: 0, base_earning_paise: 0, not_connected: true });
      }
      if (locked.status === 'ended') {
        await client.query('ROLLBACK');
        return res.json({
          success: true,
          coins_charged: locked.coins_charged,
          earning_paise_awarded: locked.earning_paise_awarded || 0,
          base_earning_paise: locked.base_earning_paise || 0,
          already_ended: true,
        });
      }

      const sess = { ...locked, id: callId };

      // Chat sessions and calls whose media never started: close with no charge, free the match hold.
      if (locked.call_type === 'chat' || locked.status !== 'active') {
        await coinHolds.settle(client, callId, 'released');
        await client.query(
          `UPDATE call_sessions SET status='ended',
             duration_seconds=$1, coins_charged=0, earning_paise_awarded=0, base_earning_paise=0, settled_at=NOW(),
             ended_at=NOW()
           WHERE id=$2`,
          [locked.call_type === 'chat' ? clientDuration : 0, callId]
        );
        await client.query('COMMIT');
        clearActiveCallMarkers(callId, locked.caller_uuid, locked.receiver_uuid);
        redisClient.zRem('call:billing_watchlist', callId).catch(() => {});
        clearBillingTimer(callId);
        if (locked.receiver_uuid && io) io.to(`status-watchers:${locked.receiver_uuid}`).emit('user_status_change', { userId: locked.receiver_uuid, status: 'online' });
        res.json({ success: true, coins_charged: 0, earning_paise_awarded: 0, base_earning_paise: 0, ...(locked.status !== 'active' ? { not_connected: true } : {}) });
        if (locked.call_type !== 'chat') {
          postCallMatchmakingCleanup(sess, 0, callId, req.user.id).catch(err => console.error('[calls/end] matchmaking cleanup:', err.message));
        }
        return;
      }

      // Free calls: earner-free (earner calls a payer - promo minutes only) and timepass.
      // DB clock (not the app server's) and the server max length bound the duration.
      const sessionMode = locked.mode;
      const elapsed = locked.started_at
        ? Math.min(CALL_BILLING.CALL_MAX_SECS, Math.max(0, Number(locked.server_elapsed_secs) || 0))
        : 0;
      if (sessionMode === 'earner_free' || sessionMode === 'timepass') {
        const { duration: dur } = await settleFreeCall(client, sess, elapsed);
        await client.query('COMMIT');
        afterFreeSettle(pgPool, sess, dur, 'calls/end');
        if (dur > EARNER_MIN_CALL_SECONDS) recomputeVerificationAsync(pgPool, locked.caller_uuid, locked.receiver_uuid);
        redisClient.zRem('call:billing_watchlist', callId).catch(() => {});
        clearBillingTimer(callId);
        clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
        redisClient.del([`call:reconnect:${session.caller_uuid}`, `call:reconnect:${session.receiver_uuid}`]).catch(() => {});
        updateLastActive(session.caller_uuid);
        updateLastActive(session.receiver_uuid);
        if (session.receiver_uuid && io) io.to(`status-watchers:${session.receiver_uuid}`).emit('user_status_change', { userId: session.receiver_uuid, status: 'online' });
        return res.json({ success: true, coins_charged: 0, earning_paise_awarded: 0, base_earning_paise: 0 });
      }

      // Paid call. No started_at = media never began: nothing is billable, whatever the client reports.
      const maxSeconds = locked.started_at && locked.billing_ended_at
        ? Math.max(0, (new Date(locked.billing_ended_at) - new Date(locked.started_at)) / 1000)
        : Infinity;
      const settled = await settlePaidCall(client, sess, { duration: elapsed, maxSeconds });
      const { coins, promoSecsUsed, promoMinsUsed, promoCoinsUsed, baseEarningPaise } = settled;
      const duration = settled.duration;

      // Promote locked values to session-scoped vars so post-commit code below can read them
      session.caller_uuid = locked.caller_uuid;
      session.receiver_uuid = locked.receiver_uuid;
      session.call_type = locked.call_type;
      session.earner_tier_at_start = sess.earner_tier_at_start;

      await client.query('COMMIT');

      updateLastActive(session.caller_uuid);
      updateLastActive(session.receiver_uuid);

      // Tell payer if earner is under gender investigation - frontend shows vote prompt.
      // earner_id is the earner's uuid (passed back as earnerUserId to /api/safety).
      let earnerUnderInvestigation = false;
      let investigatedEarnerId;
      if (req.user.id === session.caller_uuid) {
        try {
          const invCheck = await pgPool.query(
            `SELECT uuid FROM users WHERE uuid = $1 AND gender_investigation_active = TRUE LIMIT 1`,
            [session.receiver_uuid]
          );
          earnerUnderInvestigation = invCheck.rowCount > 0;
          investigatedEarnerId = invCheck.rows[0]?.uuid;
        } catch (err) {
          console.error('[calls/end] investigation check:', err.message);
        }
      }

      res.json({ success: true, coins_charged: coins, earning_paise_awarded: baseEarningPaise, base_earning_paise: baseEarningPaise, promo_coins_used: promoCoinsUsed, promo_secs_used: promoSecsUsed, promo_mins_used: promoMinsUsed, gender_investigation_active: earnerUnderInvestigation, earner_id: investigatedEarnerId });

      if (session.receiver_uuid && io) io.to(`status-watchers:${session.receiver_uuid}`).emit('user_status_change', { userId: session.receiver_uuid, status: 'online' });

      // Notify both parties if promotional coins were consumed
      if (promoSecsUsed > 0 && io) {
        const promoPayload = { callId, promo_secs_used: promoSecsUsed, promo_mins_used: promoMinsUsed, promo_coins_used: promoCoinsUsed };
        io.to(`user:${session.caller_uuid}`).emit('call:promo_coins_used', promoPayload);
        io.to(`user:${session.receiver_uuid}`).emit('call:promo_coins_used', promoPayload);
      }

      // Disarm both the sorted-set entry and the per-call settle timeout
      redisClient.zRem('call:billing_watchlist', callId).catch(() => {});
      clearBillingTimer(callId);
      // Clear reconnect grace keys so disconnected users don't get stale reconnect events
      clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
      redisClient.del([`call:reconnect:${session.caller_uuid}`, `call:reconnect:${session.receiver_uuid}`]).catch(() => {});
      if (duration > EARNER_MIN_CALL_SECONDS) recomputeVerificationAsync(pgPool, session.caller_uuid, session.receiver_uuid);

      // Post-commit: tier metrics, promotion check, referrer commission (fire-and-forget).
      afterPaidSettle(pgPool, sess, settled, 'calls/end');
      postCallMatchmakingCleanup(session, duration, callId, req.user.id).catch(err =>
        console.error('[calls/end] matchmaking cleanup:', err.message)
      );
    } catch (err) {
      // After COMMIT this ROLLBACK is a harmless no-op; before it, it undoes the whole settlement.
      await client.query('ROLLBACK').catch(rbErr => console.error('[calls/end] rollback failed:', rbErr.message));
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error(`[calls/end] [reqId:${req.requestId}]`, err.message);
    // Settlement may already be committed and the response sent (error in post-commit work).
    if (res.headersSent) return;
    res.status(500).json({ error: 'Failed to process call billing' });
  }
});

// Post-call matchmaking cleanup - runs after billing tx commits.
// Updates earner load counters, releases the active-call guard, and re-queues the earner.
async function postCallMatchmakingCleanup(session, duration, callId, endedById = null) {
  const earnerId = session.receiver_uuid;
  const QUALIFIED_SECS = 45; // calls shorter than this don't count toward daily load

  // Release earner from the matchmaking active-call guard (idempotent)
  await mm.releaseEarner(String(earnerId)).catch(err => console.error('[calls/end] releaseEarner failed:', err.message));

  if (duration >= QUALIFIED_SECS) {
    // Increment Redis daily call + minutes counters (used for weighted scoring)
    await mm.incrementCallCounters(String(earnerId), duration).catch(() => {});
    // Increment lifetime total_calls in DB (used for bootstrap detection)
    await pgPool.query(
      'UPDATE users SET total_calls = total_calls + 1 WHERE uuid = $1',
      [earnerId]
    ).catch(() => {});
  }

  // Load fresh earner data (availability flags may have changed during the call)
  const earnerData = await mm.loadEarnerData(earnerId).catch(() => null);
  if (earnerData) {
    // Refresh score in sorted sets (load changed) then re-enqueue if still available
    await mm.refreshEarnerScore(earnerData).catch(() => {});
    // Brief breather before returning earner to pool - prevents instant re-pair.
    await new Promise(r => setTimeout(r, 4000));
    await mm.onEarnerAvailable(earnerData).catch(() => {});
  }

  // Log match outcome to DB if this was a matchmaking-initiated call
  const metaStr = await redisClient.get(`matchmaking:call:${callId}`).catch(() => null);
  if (metaStr) {
    const meta = JSON.parse(metaStr);
    await mm.logMatchEvent({
      payerId: meta.payerUserId,
      earnerId,
      callId,
      surface: meta.surface,
      language: meta.lang,
      outcome: duration >= QUALIFIED_SECS ? 'connected' : 'connected_short',
      waitSeconds: Math.floor(meta.reservedAt ? (Date.now() - meta.reservedAt) / 1000 : 0),
      durationSeconds: duration,
      endedBy: endedById == null ? null
        : String(endedById) === String(session.caller_uuid) ? 'payer'
        : String(endedById) === String(earnerId) ? 'earner' : 'system',
    }).catch(() => {});
    matchStats.recordCallDuration(String(earnerId), meta.surface, duration, duration >= QUALIFIED_SECS).catch(() => {});
    // Clean up the call metadata key (no longer needed)
    await redisClient.del(`matchmaking:call:${callId}`).catch(() => {});
  }
}

// Modes a client may create. Matchmaking rows are created only by the server's ring group
// (they carry the locked rate). Must stay within the call_sessions.mode CHECK in init.sql.
// TODO (SonarQube): CLIENT_CALL_MODES should be a `Set`, and use `CLIENT_CALL_MODES.has()` to check existence or non-existence.
const CLIENT_CALL_MODES = ['normal', 'spark', 'random', 'earner_free', 'timepass'];

// POST /api/calls/create - create a call session record
router.post('/create', authenticate, async (req, res) => {
  const { callId, receiverId, callType, mode } = req.body;
  if (!callId || !receiverId || !callType) return res.status(400).json({ error: 'Missing fields' });
  if (!['audio', 'video', 'chat'].includes(callType)) return res.status(400).json({ error: 'Invalid callType' });
  // A self-call would let one account pay coins and accrue withdrawable earner minutes to itself.
  if (String(receiverId).toLowerCase() === String(req.user.id).toLowerCase()) return res.status(400).json({ error: 'Cannot call yourself' });
  // Matchmaking rows are created only by the server's ring group (they carry the locked rate).
  if (mode !== undefined && !CLIENT_CALL_MODES.includes(mode)) return res.status(400).json({ error: 'Invalid mode' });

  // caller_uuid/receiver_uuid are users.uuid. Reject non-uuid targets (e.g. demo/placeholder
  // ids like 'dhu-1') with a clean 400 instead of a Postgres cast error surfacing as a 500.
  const rid = String(receiverId);
  if (!blockService.isValidUserId(rid)) return res.status(400).json({ error: 'Receiver is not a real user' });

  // Blocked either way: indistinguishable from a missing user
  // Fails closed: if the block check errors, refuse the call rather than risk connecting a blocked pair
  if (await blockService.isBlockedEitherWay(pgPool, redisClient, req.user.id, rid).catch(() => true)) {
    return res.status(400).json({ error: 'User not found' });
  }

  // Owner decision 1: calls go from a male payer to a female earner only. The one exception is
  // earner_free, where an earner calls a male payer (free for him, promotional minutes for her).
  let parties;
  try {
    ({ rows: parties } = await pgPool.query(
      `SELECT uuid::text AS uuid, LOWER(COALESCE(gender, '')) AS gender, is_earner,
              coin_balance, coin_hold, promotional_coin_balance,
              (SELECT COALESCE(SUM(d.remaining_coins), 0)::int FROM user_coin_debt d
                WHERE d.user_uuid = users.uuid AND d.state = 'open') AS coin_debt
         FROM users WHERE uuid IN ($1::uuid, $2::uuid)`,
      [req.user.id, rid]
    ));
  } catch (err) {
    console.error(`[calls/create] [reqId:${req.requestId}] party lookup:`, err.message);
    return res.status(503).json({ error: 'Could not start the call - try again', code: 'CALL_CHECK_UNAVAILABLE' });
  }

  const caller = parties.find(p => p.uuid.toLowerCase() === String(req.user.id).toLowerCase());
  const receiver = parties.find(p => p.uuid.toLowerCase() === rid.toLowerCase());
  if (!caller || !receiver) return res.status(400).json({ error: 'User not found' });

  const isMale   = g => g === 'male'   || g === 'man';
  const isFemale = g => g === 'female' || g === 'woman';
  if (mode === 'earner_free') {
    if (!caller.is_earner || !isFemale(caller.gender)) {
      return res.status(403).json({ error: 'earner_free mode is only available to earners', code: 'CALL_NOT_ALLOWED' });
    }
    if (receiver.is_earner || !isMale(receiver.gender)) {
      return res.status(403).json({ error: 'Earner-initiated calls can only target payers', code: 'CALL_NOT_ALLOWED' });
    }
  } else {
    if (caller.is_earner || !isMale(caller.gender)) {
      return res.status(403).json({ error: 'Only payers can start this call', code: 'CALL_NOT_ALLOWED' });
    }
    if (!receiver.is_earner || !isFemale(receiver.gender)) {
      return res.status(403).json({ error: 'Calls can only be made to earners', code: 'RECEIVER_NOT_EARNER' });
    }
  }

  // A refunded purchase whose coins were already spent: no calls until the debt is paid down.
  const callMode = mode || 'normal';
  if (callMode !== 'earner_free' && Number(caller.coin_debt) > 0) {
    return res.status(402).json({
      error: `A refunded purchase left ${caller.coin_debt} coins unpaid. Buy coins to settle it and keep calling.`,
      code: 'COIN_DEBT', debtCoins: Number(caller.coin_debt),
    });
  }

  // Owner decision 2: a paid call needs promo + spendable coins covering at least one minute.
  // The rate is locked now (price boost windows included) and used for this check and for billing.
  let lockedRateCoins = null;
  if (callType !== 'chat' && callMode !== 'earner_free' && callMode !== 'timepass') {
    const rate = lockedRateCoins = (await payerPricing.lockedRate(pgPool, callType, 'standard')).coinsPerMin;
    const check = minimumBalanceCheck({
      rate,
      spendableRegular: Number(caller.coin_balance) - Number(caller.coin_hold),
      promoBalance: Number(caller.promotional_coin_balance),
    });
    if (!check.ok) {
      return res.status(402).json({
        error: 'You need coins for at least 1 minute to start this call',
        code: 'INSUFFICIENT_COINS', requiredCoins: check.requiredCoins, rateCoinsPerMin: rate,
      });
    }
  }

  if (mode === 'timepass') {
    // Payer connecting to earner for free - earner must have timepass enabled with daily budget remaining.
    const timepassCheck = await pgPool.query(
      `SELECT s.daily_limit_mins,
              COALESCE(u.minutes_used, 0) AS minutes_used
         FROM earner_free_connect_settings s
         LEFT JOIN free_connect_usage u
           ON u.earner_uuid = s.earner_uuid AND u.usage_date = CURRENT_DATE
        WHERE s.earner_uuid = $1 AND s.enabled = TRUE`,
      [rid]
    );
    if (timepassCheck.rowCount === 0) {
      return res.status(403).json({ error: 'This earner has not enabled timepass connects' });
    }
    const { daily_limit_mins, minutes_used } = timepassCheck.rows[0];
    const remainingMins = daily_limit_mins - minutes_used;
    if (remainingMins <= 0) {
      return res.status(429).json({ error: 'Earner has used their daily free-connect allowance', code: 'TIMEPASS_EXHAUSTED' });
    }
  }

  // Busy / glare guard: the callee (or caller) already in a live call, or the callee is already ringing
  // the caller back, would otherwise ring a second session in parallel.
  try {
    const busy = await pgPool.query(
      `SELECT
         EXISTS (SELECT 1 FROM call_sessions
                  WHERE id <> $1 AND call_type <> 'chat' AND status = 'active'
                    AND started_at > NOW() - INTERVAL '35 minutes'
                    AND (caller_uuid IN ($2::uuid, $3::uuid) OR receiver_uuid IN ($2::uuid, $3::uuid))) AS busy,
         EXISTS (SELECT 1 FROM call_sessions
                  WHERE id <> $1 AND status = 'ringing'
                    AND caller_uuid = $3::uuid AND receiver_uuid = $2::uuid
                    AND created_at > NOW() - INTERVAL '60 seconds') AS glare`,
      [callId, req.user.id, rid]
    );
    if (busy.rows[0]?.busy) {
      // Cross-check with Redis: if neither party has a live call:user:{uid}:active key,
      // the DB row is a stale orphan (crash/missed call:end) - don't block the new call.
      let reallyBusy = true;
      try {
        const [callerActive, receiverActive] = await Promise.all([
          redisClient.get(`call:user:${req.user.id}:active`),
          redisClient.get(`call:user:${rid}:active`),
        ]);
        reallyBusy = !!(callerActive || receiverActive);
      } catch {
        // Redis unavailable - fall back to DB result (safe, may false-positive rarely)
      }
      if (reallyBusy) return res.status(409).json({ error: 'User is on another call', code: 'BUSY' });
    }
    if (busy.rows[0]?.glare) return res.status(409).json({ error: 'They are already calling you', code: 'GLARE' });
  } catch (err) {
    console.error('[calls/create] busy check failed (continuing):', err.message);
  }

  try {
    await pgPool.query(
      `INSERT INTO call_sessions(id, caller_uuid, receiver_uuid, call_type, mode, locked_rate_coins)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(id) DO NOTHING`,
      [callId, req.user.id, receiverId, callType, mode || 'normal', lockedRateCoins]
    );
    res.json({ success: true });
  } catch (err) {
    // 23503 = FK violation (caller/receiver not in users), 22P02 = invalid integer text.
    // These are bad-request conditions, not server faults - don't 500 on them.
    if (err.code === '23503' || err.code === '22P02') {
      return res.status(400).json({ error: 'User not found' });
    }
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A call is already being set up', code: 'DUPLICATE_SESSION' });
    }
    console.error(`[calls/create] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to create call session' });
  }
});

// PUT /api/calls/:callId/start - mark call as active and lock earner tier + rates.
// Participants only, and only ringing -> active: an ended or active call is never (re)started and
// an existing started_at is never overwritten. The conditional UPDATE is also the once-only guard
// against the socket billing start (startCallBilling) - whichever flips the row registers billing.
router.put('/:callId/start', authenticate, async (req, res) => {
  const callId = String(req.params.callId || '');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(callId)) return res.status(400).json({ error: 'Invalid callId' });
  try {
    // Owner decision 2: a ringing paid call only goes live if the payer can still fund a minute.
    const { rows: [pre] } = await pgPool.query(
      `SELECT status, caller_uuid, receiver_uuid FROM call_sessions WHERE id = $1`, [callId]
    );
    if (pre && pre.status === 'ringing' && pre.receiver_uuid &&
        (String(pre.caller_uuid) === req.user.id || String(pre.receiver_uuid) === req.user.id)) {
      const funding = await startFundingCheck(pgPool, callId);
      if (!funding.ok) {
        const closed = await closeUnfundedCall(pgPool, callId);
        if (closed && io) {
          const payload = { callId, reason: 'insufficient_coins' };
          io.to(`user:${closed.caller_uuid}`).emit('call:end', payload);
          io.to(`user:${closed.receiver_uuid}`).emit('call:end', payload);
        }
        return res.status(402).json(funding.debt
          ? { error: 'A refunded purchase left coins unpaid. Buy coins to settle it and keep calling.', code: 'COIN_DEBT' }
          : { error: 'Not enough coins for a 1-minute call', code: 'INSUFFICIENT_COINS',
              requiredCoins: funding.requiredCoins, rateCoinsPerMin: funding.rate });
      }
    }
    const { rows } = await pgPool.query(
      `UPDATE call_sessions SET status='active', started_at=COALESCE(started_at, NOW())
       WHERE id=$1 AND status='ringing' AND receiver_uuid IS NOT NULL
         AND (caller_uuid=$2 OR receiver_uuid=$2)
       RETURNING caller_uuid, receiver_uuid, call_type, locked_rate_coins`,
      [callId, req.user.id]
    );
    if (rows[0]?.receiver_uuid && rows[0].call_type !== 'chat') {
      await Promise.all([
        redisClient.set(`call:user:${rows[0].caller_uuid}:active`, callId, { EX: 7200 }),
        redisClient.set(`call:user:${rows[0].receiver_uuid}:active`, callId, { EX: 7200 }),
      ]).catch(err => console.error('[calls/start] active-call markers not set (Redis):', err.message));
    }
    if (!rows[0]) {
      const { rows: [s] } = await pgPool.query(
        `SELECT status, caller_uuid, receiver_uuid FROM call_sessions WHERE id = $1`, [callId]
      );
      if (!s || (s.caller_uuid !== req.user.id && s.receiver_uuid !== req.user.id)) {
        return res.status(403).json({ error: 'Not part of this call' });
      }
      if (s.status === 'active') return res.json({ success: true, already_started: true });
      return res.status(409).json({ error: 'Call is not ringing', code: 'NOT_RINGING' });
    }
    res.json({ success: true });
    if (rows[0]?.receiver_uuid && io) {
      const eid = rows[0].receiver_uuid;
      io.to(`status-watchers:${eid}`).emit('user_status_change', { userId: eid, status: 'busy' });
    }
    // Chat-surface sessions are billed per-message via premiumChatRoutes - never time-billed.
    if (rows[0]?.call_type === 'chat') return;
    // Capture tier after responding - non-blocking; settlement has a fallback if this fails
    if (rows[0]?.receiver_uuid) {
      tierService.captureCallTier(req.params.callId, rows[0].receiver_uuid, pgPool)
        .catch(err => console.error('[calls/start] captureCallTier:', err.message));
    }
    // Register call in server-side billing watchlist. The cleanupService sweeper
    // (every 10 s) force-ends and bills any call whose call budget has run out.
    // Only the request that flipped ringing -> active above gets here, so this runs once per call.
    pgPool.query(
      `SELECT cs.caller_uuid, cs.call_type, cs.mode, u.coin_balance,
              COALESCE(u.promotional_coin_balance, 0) AS promotional_coin_balance
         FROM call_sessions cs
         JOIN users u ON u.uuid = cs.caller_uuid
        WHERE cs.id = $1`,
      [req.params.callId]
    ).then(async ({ rows: br }) => {
      if (!br[0]) return;
      const { caller_uuid: caller_uuid, call_type, mode, coin_balance } = br[0];
      const promoCoins = Math.max(0, Number(br[0].promotional_coin_balance) || 0);
      const receiverId = rows[0]?.receiver_uuid;
      let endAt;
      let rateCoinsPerMin = 0;
      let affordableMinutes = 0;
      if (mode === 'timepass') {
        // Payer connects for free; cap is earner's remaining daily budget.
        const tpRow = await pgPool.query(
          `SELECT s.daily_limit_mins, COALESCE(u.minutes_used, 0) AS minutes_used
             FROM earner_free_connect_settings s
             LEFT JOIN free_connect_usage u ON u.earner_uuid = s.earner_uuid AND u.usage_date = CURRENT_DATE
            WHERE s.earner_uuid = $1 AND s.enabled = TRUE`,
          [rows[0].receiver_uuid]
        );
        const remainingMins = tpRow.rowCount
          ? Math.max(0, tpRow.rows[0].daily_limit_mins - tpRow.rows[0].minutes_used)
          : 0;
        endAt = Date.now() + Math.max(remainingMins, 1) * 60_000;
        affordableMinutes = remainingMins;
      } else if (mode === 'earner_free') {
        // Earner-initiated calls: free for the payer, same cap as the socket start path and settlement.
        endAt = Date.now() + EARNER_FREE_MAX_SECS * 1000;
        affordableMinutes = EARNER_FREE_MAX_SECS / 60;
      } else {
        // Same rate and the same per-second funding settlement uses (promo uncapped).
        rateCoinsPerMin = payerRate(call_type, rows[0].locked_rate_coins);
        const fundedSecs = fundedSecondsFor({ rate: rateCoinsPerMin, regularBalance: coin_balance, promoBalance: promoCoins });
        affordableMinutes = Math.min(40, Math.floor(fundedSecs / 60));
        endAt = Date.now() + Math.max(fundedSecs, 30) * 1000 + 30_000;
      }
      // Server-enforced max call length: cap the exhaustion time so forceEndCallWithBilling closes it (no re-arm past the cap).
      endAt = Math.min(endAt, Date.now() + CALL_BILLING.CALL_MAX_SECS * 1000 + 30_000);
      // Redis down: still arm the in-process timer below so the call is capped on this instance.
      try {
        await redisClient.zAdd('call:billing_watchlist', { score: endAt, value: req.params.callId });
      } catch (err) {
        console.error(`[calls/start] billing watchlist zAdd failed callId=${req.params.callId} (in-process timer only):`, err.message);
      }
      registerBillingTimer(req.params.callId, endAt - Date.now());
      console.log(`[calls/start] billing watchlist callId=${req.params.callId} callerId=${caller_uuid} mode=${mode} endAt=${new Date(endAt).toISOString()}`);
      if (io && receiverId) {
        // Promo seconds = how many seconds the promo balance covers (no 60s cap - matches fundedBilling).
        const promoSecsThisCall = (promoCoins > 0 && rateCoinsPerMin > 0)
          ? Math.floor((promoCoins / rateCoinsPerMin) * 60)
          : 0;
        const billingPayload = { callId: req.params.callId, affordableMinutes, rateCoinsPerMin, endsAt: endAt, promoCoins, promoSecs: promoSecsThisCall };
        io.to(`user:${caller_uuid}`).emit('call:billing_info', billingPayload);
        io.to(`user:${receiverId}`).emit('call:billing_info', billingPayload);
      }
    }).catch(err => console.error('[calls/start] billing watchlist:', err.message));
  } catch (err) {
    console.error(`[calls/start] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/calls/history - recent calls for the current user, with offset pagination.
// Supports ?limit=N&offset=N. Returns { calls, total } so clients can paginate.
// The `endedAtDate` field (UTC date string YYYY-MM-DD) is provided alongside endedAt
// so clients can bucket calls by day without timezone-offset errors.
router.get('/history', authenticate, async (req, res) => {
  const limit  = Math.min(parseInt(req.query.limit)  || 50, 500);
  const offset = Math.max( parseInt(req.query.offset) || 0,  0  );
  try {
    const blocked = [...await blockService.getBlockedIds(pgPool, redisClient, req.user.id)];
    const [result, countResult] = await Promise.all([
      pgPool.query(
        `SELECT
            cs.id                AS "callId",
            cs.caller_uuid       AS "callerId",
            cs.receiver_uuid     AS "receiverId",
            cs.call_type         AS "callType",
            cs.duration_seconds  AS "durationSeconds",
            cs.started_at        AS "startedAt",
            cs.ended_at          AS "endedAt",
            TO_CHAR(cs.ended_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "endedAtDate",
            cs.coins_charged AS "coinsCharged",
            CASE WHEN cs.receiver_uuid = $1 THEN COALESCE(cs.base_earning_paise, 0)::int ELSE 0 END AS "earningPaise",
            CASE WHEN cs.caller_uuid = $1 THEN cs.receiver_uuid ELSE cs.caller_uuid END AS "expertId",
            u.name          AS "expertName",
            u.profile_picture AS "expertAvatar",
            u.gender        AS "expertGender",
            u.show_online   AS "expertShowOnline",
            u.audio_available AS "expertAudioAvailable",
            u.video_available AS "expertVideoAvailable",
            u.voice_intro_url AS "expertVoiceIntroUrl",
            u.voice_intro_duration_sec AS "expertVoiceIntroDurationSec",
            COALESCE(
              (SELECT fr.status FROM friend_requests fr
                WHERE (fr.sender_uuid = $1 AND fr.receiver_uuid = u.uuid)
                   OR (fr.sender_uuid = u.uuid AND fr.receiver_uuid = $1)
                ORDER BY fr.created_at DESC LIMIT 1),
              'none'
            ) AS "friendStatus"
          FROM call_sessions cs
          JOIN users u ON u.uuid = CASE WHEN cs.caller_uuid = $1 THEN cs.receiver_uuid ELSE cs.caller_uuid END
          WHERE (cs.caller_uuid = $1 OR cs.receiver_uuid = $1)
            AND cs.status = 'ended'
            AND NOT (u.uuid::text = ANY($4::text[]))
          ORDER BY cs.ended_at DESC NULLS LAST
          LIMIT $2 OFFSET $3`,
        [req.user.id, limit, offset, blocked]
      ),
      pgPool.query(
        `SELECT COUNT(*)::int AS total
           FROM call_sessions
          WHERE (caller_uuid = $1 OR receiver_uuid = $1)
            AND status = 'ended'
            AND NOT ((CASE WHEN caller_uuid = $1 THEN receiver_uuid ELSE caller_uuid END)::text = ANY($2::text[]))`,
        [req.user.id, blocked]
      ),
    ]);

    // Enrich each row with live presence so Recents can show the correct Call/Invite button
    const expertIds = result.rows.map(r => r.expertId).filter(Boolean);
    const onlineMap = expertIds.length
      ? await presence.batchIsOnline(redisClient, expertIds).catch(() => new Map())
      : new Map();
    const onlineExpertIds = expertIds.filter(id => onlineMap.get(String(id)));
    let statusMap = new Map();
    if (onlineExpertIds.length > 0) {
      try {
        const inCall = await redisClient.mGet(onlineExpertIds.map(id => `call:user:${id}:active`));
        onlineExpertIds.forEach((id, i) => { if (inCall[i]) statusMap.set(String(id), 'busy'); });
      } catch {}
    }
    const EARNER_GENDERS = new Set(['female', 'woman']);
    const calls = result.rows.map(r => {
      const otherIsEarner = EARNER_GENDERS.has((r.expertGender || '').toLowerCase());
      const expertIsOnline = !!(
        (!otherIsEarner || r.expertShowOnline) &&
        onlineMap.get(String(r.expertId))
      );
      return {
        ...r,
        // Voice intro: logged-in (non-guest) viewers only
        expertVoiceIntroUrl:         req.isGuest ? null : (r.expertVoiceIntroUrl ?? null),
        expertVoiceIntroDurationSec: req.isGuest ? null : (r.expertVoiceIntroDurationSec ?? null),
        // For earners: respect their show_online privacy preference.
        // For payers: they don't set show_online, so use presence directly.
        expertIsOnline,
        expertStatus: expertIsOnline ? (statusMap.get(String(r.expertId)) === 'busy' ? 'busy' : 'online') : 'offline',
      };
    });

    res.json({ calls, total: countResult.rows[0].total });
  } catch (err) {
    console.error(`[calls/history] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch call history' });
  }
});

// GET /api/calls/missed-count - count of unanswered incoming calls since a given timestamp.
// ?since=<unix_ms> - only calls ended after this timestamp are counted.
router.get('/missed-count', authenticate, async (req, res) => {
  const since = parseInt(req.query.since) || 0;
  try {
    const result = await pgPool.query(
      `SELECT COUNT(*)::int AS count
         FROM call_sessions
        WHERE receiver_uuid = $1
          AND status = 'ended'
          AND (duration_seconds IS NULL OR duration_seconds = 0)
          AND COALESCE(ended_at, started_at) > to_timestamp($2::double precision / 1000.0)`,
      [req.user.id, since]
    );
    res.json({ count: result.rows[0].count });
  } catch (err) {
    console.error(`[calls/missed-count] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch missed call count' });
  }
});

// POST /api/calls/invite - earner sends a call invite notification to an offline payer
router.post('/invite', authenticate, async (req, res) => {
  const { receiverId } = req.body;
  if (!receiverId) return res.status(400).json({ error: 'receiverId required' });
  if (!blockService.isValidUserId(String(receiverId))) return res.status(404).json({ error: 'User not found' });
  try {
    const earner = req.user;
    const [receiverResult, blocked] = await Promise.all([
      pgPool.query(`SELECT name FROM users WHERE uuid = $1`, [receiverId]),
      blockService.isBlockedEitherWay(pgPool, redisClient, earner.id, receiverId),
    ]);
    // Missing user and blocked pair look identical - no notification, no push
    if (!receiverResult.rowCount || blocked) return res.status(404).json({ error: 'User not found' });
    await pgPool.query(
      `INSERT INTO notifications (user_uuid, type, from_user_uuid, message, created_at)
       VALUES ($1, 'call_invite', $2, $3, NOW())`,
      [receiverId, earner.id, `${earner.name} wants to connect - tap to call them back`]
    );
    const receiverName = receiverResult.rows[0]?.name || '';
    pushService.sendPush(
      receiverId,
      'call_invite',
      `${earner.name} wants to connect`,
      `${receiverName ? `Hey ${receiverName}, ` : ''}tap to call them back.`,
      { screen: 'call' },
      { actorId: earner.id, redis: redisClient }
    ).catch(() => {});
    res.json({ success: true });
  } catch (err) {
    console.error(`[calls/invite] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to send invite' });
  }
});

// GET /api/calls/turn-credentials - returns time-limited ICE server config.
// Priority: 1) self-hosted Coturn (TURN_URL + TURN_SECRET)   <- primary
//           2) Metered.ca managed TURN  (METERED_API_KEY)    <- first fallback
//           3) Twilio NTS (TWILIO_ACCOUNT_SID/AUTH_TOKEN)    <- second fallback
//           4) STUN only  - calls fail for ~15% on symmetric NAT/CGNAT
router.get('/turn-credentials', authenticate, async (req, res) => {
  const stun = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const TURN_TTL_SECS   = Number(process.env.TURN_CRED_TTL_SECS) > 0 ? Number(process.env.TURN_CRED_TTL_SECS) : 6 * 3600;
  const TURN_CACHE_SECS = 1800;

  try {
    const rlKey = `ratelimit:turn:${req.user.id}:${Math.floor(Date.now() / 60000)}`;
    const n = await redisClient.incr(rlKey);
    if (n === 1) redisClient.expire(rlKey, 70).catch(() => {});
    if (n > 10) return res.status(429).json({ error: 'Too many requests' });
  } catch { /* Redis unavailable - skip the limiter */ }

  const cacheKey = `turn:creds:${req.user.id}`;
  try {
    const cached = await redisClient.get(cacheKey);
    if (cached) return res.json(JSON.parse(cached));
  } catch { /* Redis unavailable - fall through */ }

  // -- 1) Self-hosted Coturn (primary - RFC 5766 HMAC time-limited credential) --
  const turnUrl    = process.env.TURN_URL;   // e.g. turn:YOUR_VPS_IP:3478
  const turnsUrl   = process.env.TURNS_URL;  // e.g. turns:YOUR_VPS_IP:5349  (TLS)
  const turnSecret = process.env.TURN_SECRET; // matches coturn static-auth-secret

  if (turnUrl && turnSecret) {
    const expiresAt  = Math.floor(Date.now() / 1000) + TURN_TTL_SECS;
    const username   = `${expiresAt}:${req.user.id}`;
    const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
    const splitUrls  = (v) => (v || '').split(',').map(u => u.trim()).filter(Boolean);
    const urls       = [...splitUrls(turnUrl), ...splitUrls(turnsUrl)];
    const payload    = { iceServers: [...stun, { urls, username, credential }] };
    redisClient.setEx(cacheKey, TURN_CACHE_SECS, JSON.stringify(payload)).catch(() => {});
    return res.json(payload);
  }

  // -- 2) Metered.ca managed TURN (first fallback) --
  const meteredApiKey = process.env.METERED_API_KEY;
  const meteredDomain = process.env.METERED_DOMAIN || 'bloop.metered.live';
  if (meteredApiKey) {
    try {
      const meteredUrl = `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${meteredApiKey}`;
      const resp = await fetch(meteredUrl, { signal: AbortSignal.timeout(4000) });
      if (resp.ok) {
        const servers = await resp.json();
        if (Array.isArray(servers) && servers.length) {
          const payload = { iceServers: servers };
          redisClient.setEx(cacheKey, TURN_CACHE_SECS, JSON.stringify(payload)).catch(() => {});
          return res.json(payload);
        }
      }
    } catch (err) {
      console.error('[turn-credentials] Metered fallback failed:', err.message);
    }
  }

  // -- 3) Twilio Network Traversal Service (second fallback) --
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN } = process.env;
  if (TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN) {
    try {
      const twilio = require('twilio');
      const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
      const token  = await client.tokens.create({ ttl: TURN_TTL_SECS });
      if (token && Array.isArray(token.iceServers) && token.iceServers.length) {
        const iceServers = token.iceServers.map((s) => ({
          urls:       s.urls || s.url,
          username:   s.username,
          credential: s.credential,
        }));
        const payload = { iceServers };
        redisClient.setEx(cacheKey, TURN_CACHE_SECS, JSON.stringify(payload)).catch(() => {});
        return res.json(payload);
      }
    } catch (err) {
      console.error('[turn-credentials] Twilio NTS fallback failed:', err.message);
    }
  }

  // -- 4) STUN only --
  redisClient.incr('metrics:turn:stun_only_served').catch(() => {});
  redisClient.set('alert:turn:stun_only', '1', { NX: true, EX: 300 }).then(first => {
    if (first) console.error('[turn-credentials] ALERT: no TURN server configured - serving STUN only. Calls will fail across symmetric NATs/CGNAT.');
  }).catch(() => {});
  return res.json({ iceServers: stun });
});

// GET /api/calls/pricing - what a new audio/video call costs right now (coins/min), including any
// admin-scheduled price boost, plus when the boost ends or the next one starts (IST "HH:MM").
// Uses the standard demand band; a search's surge band, if any, is applied when its rate is locked.
router.get('/pricing', authenticate, async (req, res) => {
  try {
    res.json(await payerPricing.currentPricing(pgPool));
  } catch (err) {
    console.error(`[calls/pricing] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to load pricing' });
  }
});

// POST /api/calls/rate - payer submits a call quality rating (1-5 stars)
router.post('/rate', authenticate, async (req, res) => {
  const { callId, rating, feedback } = req.body;
  const callerId = req.user.id;

  if (!callId) return res.status(400).json({ error: 'callId required' });
  if (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 5) {
    return res.status(400).json({ error: 'rating must be an integer between 1 and 5' });
  }

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const { rows: callRows } = await client.query(
      `SELECT caller_uuid, receiver_uuid, status FROM call_sessions WHERE id = $1 FOR UPDATE`,
      [callId]
    );
    if (!callRows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Call not found' });
    }
    const call = callRows[0];
    const isCaller   = String(call.caller_uuid) === String(callerId);
    const isReceiver = String(call.receiver_uuid) === String(callerId);
    if (!isCaller && !isReceiver) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only rate your own calls' });
    }
    if (call.status !== 'ended') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Call has not ended yet' });
    }

    const rateeId = isCaller ? call.receiver_uuid : call.caller_uuid;
    const feedbackText = Array.isArray(feedback)
      ? feedback.filter(f => typeof f === 'string').slice(0, 10).join(',')
      : (typeof feedback === 'string' ? feedback.slice(0, 500) : null);
    const { rowCount: inserted } = await client.query(
      `INSERT INTO call_ratings(call_id, rater_uuid, ratee_uuid, rating, feedback)
       SELECT $1, rater.uuid, ratee.uuid, $4, $5
       FROM users rater, users ratee
       WHERE rater.uuid = $2 AND ratee.uuid = $3
       ON CONFLICT(call_id, rater_uuid) DO UPDATE SET rating = EXCLUDED.rating, feedback = EXCLUDED.feedback`,
      [callId, callerId, rateeId, Number(rating), feedbackText || null]
    );
    if (!inserted) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }

    if (!isCaller) {
      await client.query('COMMIT');
      return res.json({ success: true });
    }

    // Recompute avg from source of truth to avoid rolling-average drift
    const { rows: avgRows } = await client.query(
      `SELECT AVG(rating)::NUMERIC(4,2) AS avg_rating FROM call_ratings
       WHERE ratee_uuid = $1`,
      [rateeId]
    );
    const newAvg = parseFloat(avgRows[0].avg_rating);

    const { rows: earnerRows } = await client.query(
      `UPDATE users SET avg_call_rating = $1 WHERE uuid = $2
       RETURNING id, uuid, gender, language, premium_tier, total_calls, avg_call_rating,
                 audio_available, video_available, chat_available, language_flexible`,
      [newAvg, rateeId]
    );

    await client.query('COMMIT');

    if (earnerRows[0] && mm.isEarner(earnerRows[0].gender)) {
      mm.refreshEarnerScore(earnerRows[0]).catch(() => {});
      // Hot streak / cooling based on this explicit rating
      if (Number(rating) >= 4.5) {
        mm.setEarnerHotStreak(String(rateeId)).catch(() => {});
      } else if (Number(rating) <= 2.0) {
        mm.setEarnerCooling(String(rateeId)).catch(() => {});
      }
    }

    res.json({ success: true, newAvgRating: newAvg });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`[calls/rate] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to submit rating' });
  } finally {
    client.release();
  }
});

// POST /api/calls/block - either call participant blocks the other (during or after a call).
// Body: { callId, blockedUserId, reason?, description? }
// Blocking goes through blockService (mutual invisibility). A safety report is filed ONLY when
// the request explicitly includes a report reason - blocking alone never adds a strike.
// The actual call teardown still happens via the normal /calls/end path.
router.post('/block', authenticate, async (req, res) => {
  const { callId, blockedUserId, reason, description } = req.body;
  const blockerId = req.user.id;

  if (!callId || !blockedUserId) {
    return res.status(400).json({ error: 'callId and blockedUserId required' });
  }
  const blockedId = String(blockedUserId); // users.uuid
  if (!blockService.isValidUserId(blockedId)) {
    return res.status(400).json({ error: 'Invalid blockedUserId' });
  }

  try {
    const { rows } = await pgPool.query(
      `SELECT caller_uuid, receiver_uuid FROM call_sessions WHERE id = $1`,
      [callId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Call not found' });
    const parties = [String(rows[0].caller_uuid), String(rows[0].receiver_uuid)];
    if (!parties.includes(String(blockerId))) {
      return res.status(403).json({ error: 'Not a participant in this call' });
    }
    if (!parties.includes(blockedId) || blockedId === String(blockerId)) {
      return res.status(400).json({ error: 'blockedUserId does not match this call' });
    }

    const reportReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 255) : null; // safety_reports.reason VARCHAR(255)
    await blockService.blockUser(pgPool, redisClient, blockerId, blockedId, { reason: reportReason, io });

    // One open report per reporter -> target: skip the insert while a non-dismissed one exists.
    let reported = false;
    if (reportReason) {
      const { rowCount } = await pgPool.query(
        `INSERT INTO safety_reports(reporter_uuid, reported_user_uuid, reason, description, category, incident_date, status, created_at)
         SELECT $1, $2, $3, $4, 'block_from_call', NOW(), 'pending', NOW()
          WHERE NOT EXISTS (
            SELECT 1 FROM safety_reports
             WHERE reporter_uuid = $1 AND reported_user_uuid = $2 AND status <> 'dismissed'
          )
         ON CONFLICT (reporter_uuid, reported_user_uuid) WHERE status <> 'dismissed' DO NOTHING`,
        [blockerId, blockedId, reportReason, typeof description === 'string' ? description.slice(0, 2000) : null]
      );
      reported = rowCount > 0;
      if (reported) mm.invalidateEarnerEligibility(blockedId);
    }

    res.json({ success: true, blocked: true, reported, ...(reportReason && !reported ? { already_reported: true } : {}) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[calls/block]', err.message);
    res.status(500).json({ error: 'Failed to process block' });
  }
});

// GET /api/calls/top-earners - online-first earner list ranked by rating/tier score.
// Optional ?section=audio|video|chat|all (default all).
router.get('/top-earners', authenticate, async (req, res) => {
  const section = (req.query.section || 'all').toLowerCase();
  const EARNER_GENDERS = ['female', 'woman'];

  let availabilityClause = '';
  if (section === 'audio') availabilityClause = 'AND u.audio_available = true';
  else if (section === 'video') availabilityClause = 'AND u.video_available = true';
  else if (section === 'chat')  availabilityClause = 'AND u.chat_available  = true';
  // 'all' section: only surface earners who have at least one surface enabled.
  // Without this, an earner who has toggled every mode off still appears in "All".
  else availabilityClause = 'AND (u.audio_available = true OR u.video_available = true OR u.chat_available = true)';

  try {
    const { rows } = await pgPool.query(
      `SELECT
          u.uuid AS id,
          u.name,
          u.profile_picture AS avatar,
          u.age,
          u.location,
          u.city,
          u.locality,
          u.country,
          u.language,
          u.avg_call_rating AS rating,
          u.premium_tier AS tier,
          u.audio_available,
          u.video_available,
          u.chat_available,
          u.show_online,
          u.voice_intro_url,
          u.voice_intro_duration_sec
        FROM users u
        WHERE u.gender = ANY($1::text[])
          ${availabilityClause}
          AND NOT (u.uuid::text = ANY($2::text[]))
        ORDER BY
          CASE u.premium_tier WHEN 'premium' THEN 3 WHEN 'plus' THEN 2 ELSE 1 END DESC,
          COALESCE(u.avg_call_rating, 3.5) DESC
        LIMIT 100`,
      [EARNER_GENDERS, [...await blockService.getBlockedIds(pgPool, redisClient, req.user.id)]]
    );

    // Attach live online/busy status from Redis - single batch round-trip
    const onlineMap = await presence.batchIsOnline(redisClient, rows.map(r => r.id)).catch(() => new Map());
    const onlineIds = rows.filter(r => (onlineMap.get(String(r.id)) ?? false) && r.show_online).map(r => r.id);
    let statusMap = new Map();
    if (onlineIds.length > 0) {
      try {
        const vals = await redisClient.mGet(onlineIds.map(id => `user_status:${id}:status`));
        onlineIds.forEach((id, i) => statusMap.set(String(id), vals[i]));
        const inCall = await redisClient.mGet(onlineIds.map(id => `call:user:${id}:active`));
        onlineIds.forEach((id, i) => { if (inCall[i]) statusMap.set(String(id), 'busy'); });
      } catch {}
    }
    const withStatus = rows.map(earner => {
      const isOnline = (onlineMap.get(String(earner.id)) ?? false) && !!earner.show_online;
      const rawStatus = isOnline ? statusMap.get(String(earner.id)) : null;
      return {
        ...earner,
        // Voice intro: logged-in (non-guest) viewers only
        voice_intro_url:          req.isGuest ? null : (earner.voice_intro_url ?? null),
        voice_intro_duration_sec: req.isGuest ? null : (earner.voice_intro_duration_sec ?? null),
        isOnline,
        status: isOnline ? (rawStatus === 'busy' ? 'busy' : 'online') : 'offline',
      };
    });

    // Online-first, then keep DB rating/tier order
    withStatus.sort((a, b) => {
      if (a.isOnline && !b.isOnline) return -1;
      if (!a.isOnline && b.isOnline) return  1;
      return 0;
    });

    let lastEarnerActiveAt = null;
    if (rows.length === 0) {
      const { rows: [last] } = await pgPool.query(
        `SELECT MAX(last_active_at) AS last_active_at
           FROM users
          WHERE gender = ANY($1::text[]) AND show_online = true`,
        [EARNER_GENDERS]
      );
      lastEarnerActiveAt = last?.last_active_at ?? null;
    }

    res.json({ earners: withStatus, lastEarnerActiveAt });
  } catch (err) {
    console.error(`[calls/top-earners] [reqId:${req.requestId}]`, err.message);
    res.status(500).json({ error: 'Failed to fetch top earners' });
  }
});

// Favorites were merged into follows - see /api/follow (user_follows).

module.exports = router;