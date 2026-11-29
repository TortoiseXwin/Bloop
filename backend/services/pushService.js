'use strict';

// pushService.js - FCM (Android / React Native) + Web Push (PWA) delivery.
//
// Requires env vars:
// GOOGLE_APPLICATION_CREDENTIALS - path to Firebase service-account JSON, OR
// FCM_SERVICE_ACCOUNT_JSON - the JSON content as a string (for container envs)
// VAPID_PUBLIC_KEY - VAPID public key for web-push
// VAPID_PRIVATE_KEY - VAPID private key for web-push
// VAPID_SUBJECT - mailto: or https: identity for VAPID

const blockService = require('./blockService');

let admin, webpush;
let pgPool;
let redisDefault = null;
let fcmInitialised = false;
let webpushInitialised = false;

// Lazy-init Firebase Admin (only if credentials are present)
function initFCM() {
  if (fcmInitialised) return;
  try {
    admin = require('firebase-admin');
    if (admin.apps.length === 0) {
      let credential;
      if (process.env.FCM_SERVICE_ACCOUNT_JSON) {
        const sa = JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON);
        credential = admin.credential.cert(sa);
      } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        credential = admin.credential.applicationDefault();
      } else {
        console.warn('[push] FCM credentials not configured - FCM push disabled');
        return;
      }
      admin.initializeApp({ credential });
    }
    fcmInitialised = true;
    console.log('[push] Firebase Admin initialised');
  } catch (err) {
    console.warn('[push] firebase-admin not installed or init failed:', err.message);
  }
}

// Lazy-init web-push (only if VAPID keys are present)
function initWebPush() {
  if (webpushInitialised) return;
  try {
    webpush = require('web-push');
    if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
      console.warn('[push] VAPID keys not configured - web-push disabled');
      return;
    }
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:admin@bloop.app',
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY
    );
    webpushInitialised = true;
    console.log('[push] web-push initialised');
  } catch (err) {
    console.warn('[push] web-push not installed or init failed:', err.message);
  }
}

function setDependencies(pool, redis) {
  pgPool = pool;
  if (redis) redisDefault = redis;
  initFCM();
  initWebPush();
}

// — Suppression helpers

// Daily hard cap: max 3 pushes per user per calendar day (UTC).
async function isOverDailyCap(userId) {
  if (!pgPool) return false;
  try {
    const { rows } = await pgPool.query(
      'SELECT COUNT(*) AS cnt FROM push_delivery_log WHERE user_uuid = $1 AND sent_at >= CURRENT_DATE AND NOT failed',
      [userId]
    );
    return Number.parseInt(rows[0]?.cnt || 0, 10) >= 3;
  } catch {
    return false;
  }
}

// Per-type suppression: if user ignored the last 3 notifications of this type,
// suppress it for 7 days.
async function isSuppressedByIgnore(userId, type) {
  if (!pgPool) return false;
  try {
    const { rows } = await pgPool.query(
      'SELECT opened_at FROM push_delivery_log WHERE user_uuid = $1 AND type = $2 AND NOT failed ORDER BY sent_at DESC LIMIT 3',
      [userId, type]
    );
    if (rows.length < 3) return false;
    // All 3 most recent notifications of this type were ignored (opened_at IS NULL)
    return rows.every((r) => !r.opened_at);
  } catch {
    return false;
  }
}

// Pushes "about" another user (actorId) are dropped when the pair is blocked either way.
// Uses the cached block set when a Redis client is available, else a direct pg lookup.
async function isActorBlocked(userId, actorId, redis) {
  if (!actorId || !userId || String(actorId) === String(userId)) return false;
  const r = redis || redisDefault;
  try {
    if (r) return await blockService.isBlockedEitherWay(pgPool, r, userId, actorId);
    if (!pgPool) return false;
    const { rows } = await pgPool.query(
      'SELECT 1 FROM blocked_users WHERE (blocker_uuid = $1 AND blocked_uuid = $2) OR (blocker_uuid = $2 AND blocked_uuid = $1) LIMIT 1',
      [String(userId), String(actorId)]
    );
    return rows.length > 0;
  } catch (err) {
    // Fail closed: if the block lookup breaks, drop this push rather than reveal a blocked user's activity.
    console.error('[push] block check failed, suppressing push:', err.message);
    return true;
  }
}

// web-push POSTs to whatever `endpoint` a subscription carries, and subscriptions are client-supplied.
// Only the browser vendors' push services are accepted so a stored subscription can't aim the server at an
// internal host (SSRF).
const PUSH_HOST_SUFFIXES = ['.googleapis.com', '.mozilla.com', '.mozaws.net', '.windows.com', '.apple.com'];

function isAllowedPushSubscription(sub) {
  try {
    if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 2048) return false;
    const u = new URL(sub.endpoint);
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (!PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s))) return false;
    return !!(sub.keys && typeof sub.keys.p256dh === 'string' && typeof sub.keys.auth === 'string');
  } catch {
    return false;
  }
}

// — Core send functions

// Send a push to a single FCM token.
// Returns 'ok' | 'stale' (token invalid) | 'error'.
async function sendFCM(token, title, body, data = {}) {
  if (!fcmInitialised || !admin) return 'error';
  try {
    await admin.messaging().send({
      token,
      notification: { title, body },
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
      android: {
        priority: 'high',
        notification: { sound: 'default', channelId: 'bloop_default' },
      },
    });
    return 'ok';
  } catch (err) {
    const code = err.errorInfo?.code || '';
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      return 'stale';
    }
    console.error('[push:fcm] send error:', err.message);
    return 'error';
  }
}

// Send a push to a web-push subscription object (stored as JSON string in token column).
// Returns 'ok' | 'stale' | 'error'.
async function sendWebPush(subscriptionJson, title, body, data = {}) {
  if (!webpushInitialised || !webpush) return 'error';
  try {
    const subscription = JSON.parse(subscriptionJson);
    if (!isAllowedPushSubscription(subscription)) {
      console.warn('[push:web] subscription endpoint not allowed - treating token as stale');
      return 'stale';
    }
    const payload = JSON.stringify({ title, body, data });
    await webpush.sendNotification(subscription, payload, { TTL: 86400, timeout: 10000 });
    return 'ok';
  } catch (err) {
    if (err.statusCode === 410 || err.statusCode === 404) return 'stale';
    console.error('[push:web] send error:', err.message);
    return 'error';
  }
}

// — High-level delivery function

// Send a push notification to a user (all their registered tokens).
// Applies daily cap, per-type suppression, and stale-token cleanup automatically.
//
// opts.actorId: the user this push is about (sender/caller/earner) - skipped if blocked either way.
// Returns { sent: number, suppressed: boolean }
async function sendPush(userId, type, title, body, data = {}, { actorId = null, redis = null } = {}) {
  if (!pgPool) return { sent: 0, suppressed: false };
  if (await isActorBlocked(userId, actorId, redis)) return { sent: 0, suppressed: true };

  // Suppression checks
  const [overCap, ignored] = await Promise.all([isOverDailyCap(userId), isSuppressedByIgnore(userId, type)]);
  if (overCap || ignored) return { sent: 0, suppressed: true };

  // Fetch all tokens for this user
  let tokens = [];
  try {
    const { rows } = await pgPool.query('SELECT token, platform FROM device_tokens WHERE user_uuid = $1', [userId]);
    tokens = rows;
  } catch {
    return { sent: 0, suppressed: false };
  }

  if (!tokens.length) return { sent: 0, suppressed: false };

  let sent = 0;
  for (const { token, platform } of tokens) {
    let result;
    if (platform === 'fcm') {
      result = await sendFCM(token, title, body, data);
    } else if (platform === 'web') {
      result = await sendWebPush(token, title, body, data);
    } else {
      continue;
    }

    if (result === 'stale') {
      // Remove invalid token
      await pgPool
        .query('DELETE FROM device_tokens WHERE user_uuid = $1 AND token = $2', [userId, token])
        .catch(() => {});
      continue;
    }

    // Log delivery
    const failed = result !== 'ok';
    await pgPool
      .query(
        'INSERT INTO push_delivery_log(user_uuid, type, token, sent_at, failed) VALUES($1,$2,$3,NOW(),$4)',
        [userId, type, token, failed]
      )
      .catch(() => {});

    if (!failed) sent++;
  }

  return { sent, suppressed: false };
}

// Mark a push as opened (called from the open-tracking endpoint or deep-link handler).
async function markPushOpened(userId, type) {
  if (!pgPool) return;
  try {
    await pgPool.query(
      'UPDATE push_delivery_log SET opened_at = NOW() WHERE id = ( SELECT id FROM push_delivery_log WHERE user_uuid = $1 AND type = $2 AND opened_at IS NULL ORDER BY sent_at DESC LIMIT 1 )',
      [userId, type]
    );
  } catch {
    /* non-fatal */
  }
}

// — Redis-based web-push for incoming calls (bypasses daily cap) —
// Subscriptions are stored as JSON strings at push:web:{userId} (TTL 30 days).

async function saveWebPushSub(userId, subscription, redis) {
  try {
    await redis.set(`push:web:${userId}`, JSON.stringify(subscription), { EX: 2592000 });
  } catch (err) {
    console.warn('[push:web] saveWebPushSub error:', err.message);
  }
}

async function removeWebPushSub(userId, redis) {
  try {
    await redis.del(`push:web:${userId}`);
  } catch {
    /* non-fatal */
  }
}

// Send an urgent "incoming call" push to an earner via their Redis-stored subscription.
// Skips daily caps - call notifications are always delivered if subscribed.
async function sendCallPush(earnerId, { callerName, callType, callId, callerId = null }, redis) {
  if (!webpushInitialised || !webpush) return;
  if (await isActorBlocked(earnerId, callerId, redis)) return;
  const subJson = await redis.get(`push:web:${earnerId}`).catch(() => null);
  if (!subJson) return;
  try {
    const label = callType === 'video' ? 'video' : callType === 'chat' ? 'chat' : 'audio';
    const payload = JSON.stringify({
      title: 'Incoming call on Bloop',
      body: `${callerName || 'Someone'} wants a ${label} call - tap to answer`,
      data: { screen: 'standby', callId, type: 'incoming_call' },
    });
    const sub = JSON.parse(subJson);
    if (!isAllowedPushSubscription(sub)) {
      console.warn('[push:web] stored call-push subscription not allowed - removing');
      await redis.del(`push:web:${earnerId}`).catch(() => {});
      return;
    }
    // An incoming-call push is worthless after a minute: short TTL, high urgency.
    await webpush.sendNotification(sub, payload, { TTL: 60, urgency: 'high', timeout: 10000 });
  } catch (err) {
    if (err.statusCode === 410 || err.statusCode === 404) {
      // Subscription expired - clean it up
      await redis.del(`push:web:${earnerId}`).catch(() => {});
    } else {
      console.warn('[push:web] sendCallPush error:', err.message);
    }
  }
}

// — Pre-built notification helpers

async function notifyFavoriteOnline(userId, name, earnerName, earnerId = null, redis = null) {
  const title = `${earnerName} is online`;
  const body = `${name}, someone you loved talking to is available right now.`;
  return sendPush(userId, 'favorite_online', title, body, { screen: 'call' }, { actorId: earnerId, redis });
}

async function notifyCoinsExpiringSoon(userId, name, daysLeft) {
  const title = 'Your coins expire soon';
  const body = `${name}, your coin balance expires in ${daysLeft} day${daysLeft != 1 ? 's' : ''}. Use them before they're gone.`;
  return sendPush(userId, 'coins_expiry', title, body, { screen: 'coins' });
}

async function notifyAppUpdate(userId, name, messageOverride) {
  const title = 'Bloop just got better ✨';
  const body = messageOverride || `Hey ${name}, unified Calls and Premium Chat are live - come check it out!`;
  return sendPush(userId, 'app_update', title, body, { screen: 'home' });
}

async function notifyPremiumChatMessage(userId, senderName, senderId = null, redis = null) {
  const title = 'New Bloop Chat message';
  const body = `${senderName || 'Someone'} just said hi - tap to reply.`;
  return sendPush(userId, 'premium_chat_message', title, body, { screen: 'premium-chat' }, { actorId: senderId, redis });
}

module.exports = {
  setDependencies,
  sendPush,
  markPushOpened,
  saveWebPushSub,
  removeWebPushSub,
  isAllowedPushSubscription,
  sendCallPush,
  notifyFavoriteOnline,
  notifyCoinsExpiringSoon,
  notifyAppUpdate,
  notifyPremiumChatMessage,
};