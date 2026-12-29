/**
 * Payment Routes — Dual gateway:
 *   - Razorpay  → Indian users (INR, UPI, cards, net banking)
 *   - Paddle    → International users (USD, handles VAT/tax as Merchant of Record)
 *
 * Required env vars:
 *   RAZORPAY_KEY_ID        from razorpay.com dashboard → Settings → API Keys
 *   RAZORPAY_KEY_SECRET    same
 *   RAZORPAY_PLAN_MONTHLY  plan_xxxx  (create once in Razorpay dashboard)
 *   RAZORPAY_PLAN_QUARTERLY plan_xxxx
 *   RAZORPAY_PLAN_ANNUAL   plan_xxxx
 *   RAZORPAY_WEBHOOK_SECRET (set in Razorpay dashboard → Webhooks)
 *
 *   PADDLE_VENDOR_ID       from paddle.com dashboard → Developer Tools → Authentication
 *   PADDLE_VENDOR_AUTH_CODE same
 *   PADDLE_PRICE_MONTHLY   pri_xxxx  (create in Paddle dashboard → Catalog → Prices)
 *   PADDLE_PRICE_QUARTERLY pri_xxxx
 *   PADDLE_PRICE_ANNUAL    pri_xxxx
 *   PADDLE_WEBHOOK_SECRET  from Paddle dashboard → Notifications → Webhooks
 */

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { withWebhookGuard, eventIdFromBody, withTransaction } = require('../services/idempotencyService');
const { creditCoinPurchase, reverseCoinPurchase } = require('../services/coinPurchaseService');
const { rescoreCallBillingTimer } = require('../services/cleanupService');
const { COIN_PACKS, shopCatalogue } = require('../config/coinPacks');
const { creditCoinPurchaseNow } = require('../services/commissionService');

let pgPool, redisClient;

// Constant-time comparison of two signature strings (avoids timing side-channels on HMAC checks).
function sigEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Paddle Billing transaction must be in USD and paid at least the server-side pack price (minor units).
// Fail closed: a missing/non-finite total or a non-USD currency is never accepted.
function paddleAmountOk(txn, pack) {
  const total = Number(txn?.details?.totals?.total ?? txn?.details?.totals?.grand_total);
  return txn?.currency_code === 'USD' && Number.isFinite(total) && total >= pack.usd;
}

// Unsigned Razorpay webhooks are accepted only with an explicit local-dev opt-in, never in production.
function allowUnsignedWebhooks() {
  return process.env.ALLOW_UNSIGNED_WEBHOOKS === 'true' && process.env.NODE_ENV !== 'production';
}

router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

// Owner decision 4: Paddle is off for launch. New checkouts and client-side verifies are refused so a
// buyer can never be charged on a path with no credit contract. Paddle webhooks stay live so a
// transaction already in flight still credits (they only credit rows created by a past checkout).
const featureFlags = require('../config/featureFlags');
function paddleGate(req, res, next) {
  if (!featureFlags.PADDLE_ENABLED) {
    return res.status(503).json({ error: 'International checkout is not available yet. Please use Razorpay.', code: 'PADDLE_DISABLED' });
  }
  next();
}

const { authenticate } = require('../middleware/authMiddleware');
const { guestGuard }   = require('../middleware/guestGuard');

// Per-user cap on coin order creation/verification (create-order is otherwise spammable; each call hits Razorpay).
const coinPayBuckets = new Map();
function coinPayLimiter(req, res, next) {
  const key = String(req.user?.id || req.ip);
  const now = Date.now();
  const hits = (coinPayBuckets.get(key) || []).filter(t => now - t < 60_000);
  if (hits.length >= 10) return res.status(429).json({ error: 'Too many payment attempts. Please wait a minute.' });
  hits.push(now);
  coinPayBuckets.set(key, hits);
  if (coinPayBuckets.size > 5000) { for (const [k, v] of coinPayBuckets) if (!v.some(t => now - t < 60_000)) coinPayBuckets.delete(k); }
  next();
}

// ── Plan definitions ─────────────────────────────────────────────────────────
const PLANS = {
  monthly:   { label: 'Monthly',  inr: 349,  usd: 9.99,  razorpayEnv: 'RAZORPAY_PLAN_MONTHLY',   paddleEnv: 'PADDLE_PRICE_MONTHLY' },
  quarterly: { label: '3 Months', inr: 799,  usd: 24.99, razorpayEnv: 'RAZORPAY_PLAN_QUARTERLY', paddleEnv: 'PADDLE_PRICE_QUARTERLY' },
  annual:    { label: 'Annual',   inr: 1499, usd: 59.99, razorpayEnv: 'RAZORPAY_PLAN_ANNUAL',    paddleEnv: 'PADDLE_PRICE_ANNUAL' },
};

// ── GET /api/payments/plans ──────────────────────────────────────────────────
router.get('/plans', (req, res) => {
  const plans = Object.entries(PLANS).map(([key, p]) => ({
    key,
    label: p.label,
    inr: p.inr,
    usd: p.usd,
    razorpayPlanId: process.env[p.razorpayEnv] || null,
    paddlePriceId:  featureFlags.PADDLE_ENABLED ? (process.env[p.paddleEnv] || null) : null,
  }));
  res.json({ plans });
});

// ── GET /api/payments/status ─────────────────────────────────────────────────
router.get('/status', authenticate, async (req, res) => {
  try {
    const result = await pgPool.query(
      `SELECT premium_tier, premium_expires_at, premium_started_at FROM users WHERE uuid = $1`,
      [req.user.id]
    );
    const user = result.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    const tier = user.premium_tier || 'free';
    const isActive = tier !== 'free' && user.premium_expires_at && new Date(user.premium_expires_at) > new Date();
    res.json({ tier: isActive ? tier : 'free', expiresAt: user.premium_expires_at, isActive });
  } catch (err) {
    console.error('Payment status error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  RAZORPAY — Indian users
// ═══════════════════════════════════════════════════════════════════════════

// POST /api/payments/razorpay/create-subscription
// Creates a Razorpay subscription and returns subscription_id + key_id to frontend
router.post('/razorpay/create-subscription', authenticate, async (req, res) => {
  if (!process.env.RAZORPAY_KEY_ID) {
    return res.status(503).json({ error: 'Razorpay not configured' });
  }

  const { planKey } = req.body;
  if (!planKey || !PLANS[planKey]) {
    return res.status(400).json({ error: 'Invalid plan. Choose: monthly, quarterly, or annual' });
  }

  const planId = process.env[PLANS[planKey].razorpayEnv];
  if (!planId) return res.status(503).json({ error: 'Plan not configured in Razorpay' });
  if (!process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ error: 'Razorpay not configured' });

  try {
    // A new subscription overwrites users.razorpay_subscription_id, which is the only link the webhook
    // and /cancel have to the live subscription. Never orphan an active, already-paid one.
    const { rows: [current] } = await pgPool.query(
      `SELECT premium_tier, premium_expires_at, razorpay_subscription_id FROM users WHERE uuid = $1`,
      [req.user.id]
    );
    if (!current) return res.status(404).json({ error: 'User not found' });
    if (current.razorpay_subscription_id && current.premium_tier && current.premium_tier !== 'free' &&
        current.premium_expires_at && new Date(current.premium_expires_at) > new Date()) {
      return res.status(409).json({ error: 'You already have an active subscription. Cancel it before subscribing again.' });
    }

    const Razorpay = require('razorpay');
    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

    const subscription = await razorpay.subscriptions.create({
      plan_id: planId,
      customer_notify: 1,
      total_count: 12, // max billing cycles (monthly = 12 months, etc.)
      notes: { bloopUserId: String(req.user.id) },
    });

    // Store pending subscription ID so webhook can map it to the user
    await pgPool.query(
      `UPDATE users SET razorpay_subscription_id = $1 WHERE uuid = $2`,
      [subscription.id, req.user.id]
    );

    res.json({
      subscriptionId: subscription.id,
      keyId: process.env.RAZORPAY_KEY_ID,
      planLabel: PLANS[planKey].label,
      amount: PLANS[planKey].inr,
    });
  } catch (err) {
    console.error('Razorpay create subscription error:', err);
    res.status(500).json({ error: 'Failed to create subscription' });
  }
});

// POST /api/payments/razorpay/verify
// Called by frontend after Razorpay checkout completes — verifies signature
router.post('/razorpay/verify', authenticate, async (req, res) => {
  const { razorpay_payment_id, razorpay_subscription_id, razorpay_signature } = req.body;

  if (!razorpay_payment_id || !razorpay_subscription_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing payment verification fields' });
  }
  if (!process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ error: 'Razorpay not configured' });

  // Verify HMAC signature
  const expectedSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_payment_id}|${razorpay_subscription_id}`)
    .digest('hex');

  if (!sigEqual(expectedSig, razorpay_signature)) {
    return res.status(400).json({ error: 'Invalid payment signature' });
  }

  try {
    const account = await pgPool.query('SELECT razorpay_subscription_id FROM users WHERE uuid = $1', [req.user.id]);
    if (account.rows[0]?.razorpay_subscription_id !== razorpay_subscription_id) {
      return res.status(400).json({ error: 'Subscription does not belong to this account' });
    }
    const Razorpay = require('razorpay');
    const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    const subscription = await razorpay.subscriptions.fetch(razorpay_subscription_id);
    const expiresAt = new Date(Number(subscription.current_end) * 1000);
    if (subscription.status !== 'active' || !Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) {
      return res.status(400).json({ error: 'Subscription is not active' });
    }

    await pgPool.query(
      `UPDATE users SET premium_tier = 'premium', premium_expires_at = $1, premium_started_at = NOW()
       WHERE uuid = $2 AND razorpay_subscription_id = $3`,
      [expiresAt, req.user.id, razorpay_subscription_id]
    );

    res.json({ success: true, message: 'Premium activated!' });
  } catch (err) {
    console.error('Razorpay verify error:', err);
    res.status(500).json({ error: 'Failed to activate premium' });
  }
});

// POST /api/payments/razorpay/webhook
// Receives Razorpay subscription lifecycle events and coin-pack payment.captured.
// All business logic runs inside withWebhookGuard(), which wraps the webhook_events
// INSERT and the handler in a single DB transaction. This means:
//   - Duplicate deliveries of the same event are silently skipped (rowCount = 0).
//   - If the handler throws, the transaction rolls back and Razorpay will retry
//     correctly (the webhook_events row is NOT committed on failure).
router.post('/razorpay/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['x-razorpay-signature'];
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (secret) {
    const expected = crypto.createHmac('sha256', secret).update(req.body).digest('hex');
    if (!sigEqual(expected, sig)) return res.status(400).send('Invalid signature');
  } else if (!allowUnsignedWebhooks()) {
    console.error('[rzp webhook] RAZORPAY_WEBHOOK_SECRET not set — rejecting unsigned webhook');
    return res.status(503).send('Webhook secret not configured');
  }

  let event;
  try { event = JSON.parse(req.body); } catch { return res.status(400).send('Bad JSON'); }

  // Use Razorpay's own event ID header when available; fall back to a SHA-256
  // of the raw body (which differs per delivery since timestamps vary).
  const eventId = req.headers['x-razorpay-event-id'] || eventIdFromBody(req.body);

  try {
    let creditedPurchase = null;
    const { duplicate } = await withWebhookGuard(
      pgPool,
      { gateway: 'razorpay', eventId, eventType: event.event, payload: event },
      async (client) => {
        const payload = event.payload?.subscription?.entity || event.payload?.payment?.entity;

        if (event.event === 'subscription.activated' || event.event === 'subscription.charged') {
          const subId = payload?.id;
          if (subId) {
            let expiresAt = payload.current_end ? new Date(Number(payload.current_end) * 1000) : null;
            if (!expiresAt || !Number.isFinite(expiresAt.getTime())) expiresAt = new Date(Date.now() + 32 * 24 * 60 * 60 * 1000);

            await client.query(
              `UPDATE users SET premium_tier = 'premium', premium_expires_at = $1
               WHERE razorpay_subscription_id = $2`,
              [expiresAt, subId]
            );
          }
        }

        if (event.event === 'subscription.cancelled' || event.event === 'subscription.completed') {
          const subId = payload?.id;
          if (subId) {
            await client.query(
              `UPDATE users SET premium_tier = 'free', premium_expires_at = NULL
               WHERE razorpay_subscription_id = $1`,
              [subId]
            );
          }
        }

        // Safety net for coin pack orders: fires when the order is captured.
        // Frontend /verify is the primary path; this handles the case where the
        // frontend call never reached the server (tab close, crash, network drop).
        // coin_purchases PK provides a second guard inside this same transaction.
        if (event.event === 'payment.captured') {
          const payment = event.payload?.payment?.entity;
          const tracked = payment?.order_id ? await client.query(
            'SELECT razorpay_order_id FROM razorpay_transactions WHERE razorpay_order_id = $1', [payment.order_id]
          ) : { rows: [] };
          if (tracked.rows.length) {
            creditedPurchase = await creditCoinPurchase(client, payment, { source: 'webhook' });
          }
        }

        // Refund / lost dispute: claw coins back (needs refund.processed + payment.dispute.lost enabled in the Razorpay webhook).
        if (event.event === 'refund.processed' || event.event === 'payment.dispute.lost') {
          const refund = event.payload?.refund?.entity;
          const dispute = event.payload?.dispute?.entity;
          const paymentId = refund?.payment_id || dispute?.payment_id;
          const refId = refund?.id || dispute?.id;
          if (paymentId && refId) {
            const out = await reverseCoinPurchase(client, {
              paymentId, refId, tag: refund ? 'refund' : 'dispute', amountPaise: Number(refund?.amount ?? dispute?.amount) || null,
            });
            if (out.shortfall > 0) console.warn(`[rzp webhook] ${event.event} payment=${paymentId} user=${out.userId} coins already spent: shortfall=${out.shortfall} recorded as coin debt`);
            if (out.commission?.shortfall > 0) console.error(`[rzp webhook] ${event.event} payment=${paymentId}: referral commission ₹${out.commission.shortfall} already withdrawn by the referrer — review`);
            // Unpaid payouts of earners this payer funded go to admin review before any money leaves.
            if (out.userId) await require('../services/withdrawalService').holdPayoutsForReversedPayer(out.userId, client);
          }
        }
      }
    );

    if (duplicate) {
      console.log(`[rzp webhook] duplicate delivery skipped: ${eventId} (${event.event})`);
    }
    if (creditedPurchase && !creditedPurchase.duplicate) {
      creditCoinPurchaseNow(creditedPurchase.commission).catch(err => console.error('[purchase commission]', err.message));
      rescoreCallBillingTimer(creditedPurchase.userId, creditedPurchase.newBalance).catch(err => console.error('[purchase timer]', err.message));
    }
    res.json({ received: true });
  } catch (err) {
    if (err.status === 400) {
      // Permanent (payment/order mismatch, uncaptured, unknown account): a retry can never succeed and
      // endless non-2xx replies get the whole webhook endpoint disabled. Ack, and leave a loud trail for review.
      console.error(`[rzp webhook] PERMANENT failure, not retrying — manual review needed: event=${event.event} id=${eventId} payment=${event.payload?.payment?.entity?.id || ''}: ${err.message}`);
      return res.json({ received: true, ignored: true });
    }
    console.error('Razorpay webhook error:', err);
    // 500 tells Razorpay to retry — safe because the transaction rolled back,
    // so the webhook_events row is gone and the retry is not treated as a duplicate.
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  PADDLE — International users
// ═══════════════════════════════════════════════════════════════════════════

// POST /api/payments/paddle/create-checkout
// Returns a Paddle checkout URL — frontend redirects to it
router.post('/paddle/create-checkout', authenticate, paddleGate, async (req, res) => {
  if (!process.env.PADDLE_VENDOR_ID) {
    return res.status(503).json({ error: 'Paddle not configured' });
  }

  const { planKey } = req.body;
  if (!planKey || !PLANS[planKey]) {
    return res.status(400).json({ error: 'Invalid plan' });
  }

  const priceId = process.env[PLANS[planKey].paddleEnv];
  if (!priceId) return res.status(503).json({ error: 'Paddle plan not configured' });

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';

  // Return the price ID and user email — frontend opens Paddle.js overlay
  res.json({
    priceId,
    email: req.user.email,
    successUrl: `${frontendUrl}/premium?success=true`,
    cancelUrl: `${frontendUrl}/premium?canceled=true`,
    passthrough: JSON.stringify({ bloopUserId: req.user.id }),
  });
});

// POST /api/payments/paddle/webhook
// Receives Paddle subscription events. Deduplication via withWebhookGuard():
// uses Paddle's alert_id as the event ID (unique per delivery).
router.post('/paddle/webhook', express.urlencoded({ extended: true }), async (req, res) => {
  // Verify Paddle Classic RSA-SHA1 signature — mandatory, not conditional on env flags.
  // Requires PADDLE_PUBLIC_KEY (PEM) env var from Paddle dashboard → Developer Tools.
  // Rollback: set PADDLE_SIG_ENFORCEMENT=log-only to log failures without rejecting (emergency only).
  {
    const { p_signature, ...fields } = req.body;
    if (!p_signature) return res.status(400).send('Missing Paddle signature');

    const publicKey = process.env.PADDLE_PUBLIC_KEY;
    if (!publicKey) return res.status(503).send('PADDLE_PUBLIC_KEY not configured');

    // Paddle Classic signs a PHP-serialized associative array of all fields sorted alphabetically.
    // Each entry: s:<key_byte_len>:"<key>";s:<val_byte_len>:"<val>";  wrapped in a:<count>:{...}
    const sorted = Object.keys(fields).sort().reduce((acc, key) => {
      acc[key] = fields[key];
      return acc;
    }, {});

    const phpSerialized = (() => {
      const entries = Object.entries(sorted);
      const parts = entries.map(([k, v]) => {
        const kStr = String(k);
        const vStr = Array.isArray(v) ? v.join(',') : String(v);
        return `s:${Buffer.byteLength(kStr, 'utf8')}:"${kStr}";s:${Buffer.byteLength(vStr, 'utf8')}:"${vStr}";`;
      });
      return `a:${entries.length}:{${parts.join('')}}`;
    })();

    try {
      const verify = crypto.createVerify('SHA1');
      verify.update(phpSerialized);
      const valid = verify.verify(publicKey, Buffer.from(p_signature, 'base64'));
      if (!valid) {
        if (process.env.PADDLE_SIG_ENFORCEMENT === 'log-only' && process.env.NODE_ENV !== 'production') {
          console.error('[paddle webhook] SIGNATURE INVALID (log-only mode — not rejecting)', { ip: req.ip });
        } else {
          return res.status(400).send('Invalid Paddle signature');
        }
      }
    } catch (sigErr) {
      console.error('[paddle webhook] signature verification error:', sigErr.message);
      return res.status(400).send('Signature verification failed');
    }
  }

  // alert_id is Paddle's unique per-delivery identifier.
  const eventId = String(req.body.alert_id || '').trim();
  if (!eventId) {
    console.warn('[paddle webhook] missing alert_id — ignoring malformed delivery');
    return res.json({ received: true });
  }

  const { alert_name } = req.body;

  try {
    const { duplicate } = await withWebhookGuard(
      pgPool,
      { gateway: 'paddle', eventId, eventType: alert_name, payload: req.body },
      async (client) => {
        let bloopUserId = null;
        try {
          const parsed = JSON.parse(req.body.passthrough || '{}');
          bloopUserId = parsed.bloopUserId;
        } catch { /* ignore parse errors */ }

        if (!bloopUserId || !UUID_RE.test(String(bloopUserId))) return; // no (valid) user to update

        if (alert_name === 'subscription_created' || alert_name === 'subscription_payment_succeeded') {
          let nextBillDate = req.body.next_bill_date ? new Date(req.body.next_bill_date) : null;
          if (!nextBillDate || !Number.isFinite(nextBillDate.getTime())) nextBillDate = new Date(Date.now() + 32 * 24 * 60 * 60 * 1000);

          await client.query(
            `UPDATE users SET premium_tier = 'premium', premium_expires_at = $1, premium_started_at = NOW(),
             paddle_subscription_id = $2
             WHERE uuid = $3`,
            [nextBillDate, req.body.subscription_id || null, bloopUserId]
          );
        }

        if (alert_name === 'subscription_cancelled' || alert_name === 'subscription_payment_failed') {
          await client.query(
            `UPDATE users SET premium_tier = 'free', premium_expires_at = NULL WHERE uuid = $1`,
            [bloopUserId]
          );
        }
      }
    );

    if (duplicate) {
      console.log(`[paddle webhook] duplicate delivery skipped: ${eventId} (${alert_name})`);
    }
    res.json({ received: true });
  } catch (err) {
    console.error('Paddle webhook error:', err);
    // 500 triggers Paddle retry — safe because the transaction rolled back.
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  SHARED — Cancel (works for both gateways)
// ═══════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════
//  COIN PACK PURCHASES (one-time orders, not subscriptions)
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/payments/coins/packs — the shop, generated from the live packs (managed in the admin
// panel) so the prices customers see are always the prices that get charged. Public, no auth.
router.get('/coins/packs', (req, res) => {
  res.json({ packs: shopCatalogue() });
});

// POST /api/payments/coins/razorpay/create-order
router.post('/coins/razorpay/create-order', authenticate, guestGuard, coinPayLimiter, async (req, res) => {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return res.status(503).json({ error: 'Razorpay not configured' });

  const { packId } = req.body;
  const pack = Object.hasOwn(COIN_PACKS, packId) ? COIN_PACKS[packId] : null;
  if (!pack || pack.active === false) return res.status(400).json({ error: 'This coin pack is not available. Please refresh and try again.' });

  try {
    const Razorpay = require('razorpay');
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const { nanoid } = require('nanoid');

    const order = await razorpay.orders.create({
      amount: pack.inr,   // already in paise
      currency: 'INR',
      receipt: `coin_${nanoid(10)}`,
      notes: { bloopUserId: String(req.user.id), packId },
    });

    // Log pending transaction for receipt tracking
    await pgPool.query(
      `INSERT INTO razorpay_transactions (user_uuid, razorpay_order_id, pack_id, pack_label, amount_inr, coins_credited, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'created')
       ON CONFLICT (razorpay_order_id) DO NOTHING`,
      [req.user.id, order.id, packId, pack.label, (pack.inr / 100).toFixed(2), pack.coins + (pack.bonus || 0)]
    );

    res.json({ orderId: order.id, keyId, amount: pack.inr, currency: 'INR', packId, label: pack.label });
  } catch (err) {
    if (Number(err?.statusCode) === 401) {
      console.error('Coin order create error: Razorpay rejected the configured credentials (HTTP 401).');
      return res.status(503).json({ error: 'Payment gateway credentials are invalid or mismatched. Please contact support.' });
    }
    console.error('Coin order create error:', err);
    res.status(500).json({ error: 'Failed to create order' });
  }
});

// POST /api/payments/coins/razorpay/verify
router.post('/coins/razorpay/verify', authenticate, guestGuard, coinPayLimiter, async (req, res) => {
  const { razorpay_payment_id, razorpay_order_id, razorpay_signature, packId } = req.body;

  if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature || !packId) {
    return res.status(400).json({ error: 'Missing verification fields' });
  }
  if (!process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ error: 'Razorpay not configured' });

  // The order was priced and stored at create-order time, so a pack hidden or deleted since then
  // must not strand a payment that already went through. creditCoinPurchase checks the order itself.
  if (typeof packId !== 'string' || !packId) return res.status(400).json({ error: 'Invalid pack' });

  const expectedSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (!sigEqual(expectedSig, razorpay_signature)) {
    return res.status(400).json({ error: 'Invalid payment signature' });
  }

  try {
    const Razorpay = require('razorpay');
    const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    if (payment.id !== razorpay_payment_id || payment.order_id !== razorpay_order_id) {
      return res.status(400).json({ error: 'Payment does not match the order' });
    }
    const result = await withTransaction(pgPool, client => creditCoinPurchase(client, payment, { userId: req.user.id, packId }));
    if (result.duplicate) return res.json({ success: true, already_processed: true, new_balance: result.newBalance });
    creditCoinPurchaseNow(result.commission).catch(err => console.error('[purchase commission]', err.message));
    rescoreCallBillingTimer(result.userId, result.newBalance).catch(err => console.error('[purchase timer]', err.message));
    res.json({ success: true, coins_added: result.coins, new_balance: result.newBalance });
  } catch (err) {
    console.error('Coin verify error:', err);
    res.status(err.status || 500).json({ error: err.status === 400 ? err.message : 'Failed to credit coins' });
  }
});

// GET /api/payments/razorpay/history — paginated Razorpay coin purchase receipts
router.get('/razorpay/history', authenticate, async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const { rows } = await pgPool.query(
      `SELECT id, razorpay_order_id, razorpay_payment_id, pack_id, pack_label,
              amount_inr, coins_credited, status, created_at, completed_at
       FROM razorpay_transactions
       WHERE user_uuid = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [req.user.id, limit, offset]
    );

    const { rows: countRows } = await pgPool.query(
      'SELECT COUNT(*)::int AS total FROM razorpay_transactions WHERE user_uuid = $1',
      [req.user.id]
    );

    res.json({
      transactions: rows.map(r => ({
        id:           r.id,
        orderId:      r.razorpay_order_id,
        paymentId:    r.razorpay_payment_id,
        packId:       r.pack_id,
        packLabel:    r.pack_label,
        amountINR:    parseFloat(r.amount_inr),
        coinsCredited: r.coins_credited,
        status:       r.status,
        createdAt:    r.created_at,
        completedAt:  r.completed_at,
      })),
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[payments/razorpay/history]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/payments/coins/paddle/create-checkout
// Creates a server-side pending order before the checkout opens.
// The internalId is passed through Paddle's custom_data so the webhook and /verify
// can both validate that the transaction really belongs to this user+pack.
router.post('/coins/paddle/create-checkout', authenticate, guestGuard, paddleGate, coinPayLimiter, async (req, res) => {
  if (!process.env.PADDLE_VENDOR_ID) return res.status(503).json({ error: 'Paddle not configured' });

  const { packId } = req.body;
  const pack = Object.hasOwn(COIN_PACKS, packId) ? COIN_PACKS[packId] : null;
  if (!pack || pack.active === false || !pack.usd) return res.status(400).json({ error: 'This coin pack is not available.' });

  const { nanoid } = require('nanoid');
  const internalId = `pdl_${nanoid(20)}`;
  try {
    await pgPool.query(
      `INSERT INTO paddle_transactions (internal_id, pack_id, pack_label, amount_usd, coins_credited, status, user_uuid)
       VALUES ($1, $2, $3, $4, $5, 'created', $6)`,
      [internalId, packId, pack.label, (pack.usd / 100).toFixed(2), pack.coins + (pack.bonus || 0), req.user.id]
    );
  } catch (err) {
    console.error('[paddle create-checkout]', err.message);
    return res.status(500).json({ error: 'Failed to create checkout' });
  }

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  res.json({
    email: req.user.email,
    successUrl: `${frontendUrl}/coins?purchased=${packId}`,
    cancelUrl: `${frontendUrl}/coins`,
    passthrough: JSON.stringify({ bloopUserId: req.user.id, packId, internalId }),
    amount: (pack.usd / 100).toFixed(2),
    internalId,
  });
});

// POST /api/payments/coins/paddle/verify
// Called by frontend after Paddle Billing checkout completes — verifies the transaction
// server-side and credits coins. Idempotent: a second call for the same transactionId
// returns success without double-crediting (guarded by coin_ledger reference_id).
router.post('/coins/paddle/verify', authenticate, guestGuard, paddleGate, coinPayLimiter, async (req, res) => {
  if (!process.env.PADDLE_API_KEY) return res.status(503).json({ error: 'Paddle not configured' });

  const { transactionId, packId, internalId } = req.body;
  if (!transactionId || !packId) return res.status(400).json({ error: 'Missing transactionId or packId' });

  const pack = Object.hasOwn(COIN_PACKS, packId) ? COIN_PACKS[packId] : null;
  if (!pack) return res.status(400).json({ error: 'Invalid pack' });

  try {
    // If the client supplied an internalId, verify it against the server-created order.
    // Orders created before this feature shipped won't have an internalId — those fall
    // through to the custom_data check below (backward-compatible).
    if (internalId) {
      const { rows: orderRows } = await pgPool.query(
        `SELECT user_uuid, pack_id, status FROM paddle_transactions WHERE internal_id = $1 LIMIT 1`,
        [internalId]
      );
      if (!orderRows.length) {
        return res.status(400).json({ error: 'Order not found' });
      }
      const order = orderRows[0];
      if (String(order.user_uuid) !== String(req.user.id)) {
        return res.status(400).json({ error: 'Order does not belong to this account' });
      }
      if (order.pack_id !== packId) {
        return res.status(400).json({ error: 'Pack mismatch for this order' });
      }
      if (order.status === 'completed') {
        // Already credited via webhook — return idempotent success
        const { rows: bal } = await pgPool.query('SELECT coin_balance FROM users WHERE uuid = $1', [req.user.id]);
        return res.json({ success: true, already_processed: true, new_balance: bal[0]?.coin_balance ?? 0 });
      }
    }

    // Verify the transaction with Paddle API (Paddle Billing v2)
    const paddleBase = process.env.NODE_ENV === 'production'
      ? 'https://api.paddle.com'
      : 'https://sandbox-api.paddle.com';
    const txnRes = await fetch(`${paddleBase}/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${process.env.PADDLE_API_KEY}` },
    });
    if (!txnRes.ok) return res.status(400).json({ error: 'Could not verify Paddle transaction' });
    const txnData = await txnRes.json();
    const txn = txnData.data;
    if (!txn || txn.status !== 'completed') {
      return res.status(400).json({ error: 'Transaction is not completed' });
    }

    // Verify amount/currency against the server-side pack price (Paddle totals are minor units, e.g. cents).
    if (!paddleAmountOk(txn, pack)) {
      return res.status(400).json({ error: 'Transaction amount does not match pack price' });
    }

    // The transaction must positively belong to this user (custom_data is read back from the Paddle API,
    // not from the client). A transaction with no owner is never claimable by whoever presents its id.
    const customData = txn.custom_data || {};
    if (!customData.bloopUserId || String(customData.bloopUserId) !== String(req.user.id)) {
      return res.status(400).json({ error: 'Transaction does not belong to this account' });
    }
    if ((customData.packId && customData.packId !== packId) || (internalId && customData.internalId !== internalId)) {
      return res.status(400).json({ error: 'Transaction does not match this order' });
    }

    const refId = `paddle_${transactionId}`;
    const coins = pack.coins + (pack.bonus || 0);

    const result = await withTransaction(pgPool, async (client) => {
      // Lock the user row BEFORE the idempotency check so the webhook and /verify for the same
      // transaction serialize: the loser sees the winner's committed ledger row and skips.
      const locked = await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [req.user.id]);
      if (!locked.rows.length) throw Object.assign(new Error('User not found'), { status: 400 });
      const { rows: existing } = await client.query(
        `SELECT balance_after FROM coin_ledger WHERE reference_id = $1 AND reason LIKE 'purchase:%' LIMIT 1`, [refId]
      );
      if (existing.length) {
        return { duplicate: true, newBalance: existing[0].balance_after };
      }
      const bal = await client.query(
        `UPDATE users SET coin_balance = COALESCE(coin_balance, 0) + $1,
           coins_expire_at = NOW() + INTERVAL '90 days'
         WHERE uuid = $2 RETURNING coin_balance`,
        [coins, req.user.id]
      );
      if (!bal.rows.length) throw Object.assign(new Error('User not found'), { status: 400 });
      const newBalance = bal.rows[0].coin_balance;
      const ledger = await client.query(
        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
         VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [req.user.id, coins, `purchase:${packId}:paddle`, newBalance, refId]
      );
      await client.query(
        `INSERT INTO coin_lots(user_uuid, original_coins, remaining_coins, purchased_at, expires_at, source_reference)
         VALUES($1,$2,$2,NOW(),NOW() + INTERVAL '90 days',$3)`,
        [req.user.id, coins, refId]
      );
      // Mark the server-created order as completed. No swallowed error here: a failed statement
      // aborts the transaction, and the credit above must not report success without being committed.
      if (internalId) {
        await client.query(
          `UPDATE paddle_transactions SET status = 'completed', paddle_txn_id = $1, completed_at = NOW()
           WHERE internal_id = $2 AND user_uuid = $3`,
          [transactionId, internalId, req.user.id]
        );
      }
      return { duplicate: false, coins, newBalance, userId: req.user.id,
        commission: { txnId: ledger.rows[0].id, userId: req.user.id, reason: `purchase:${packId}:paddle` } };
    });

    if (!result.duplicate) {
      creditCoinPurchaseNow(result.commission).catch(err => console.error('[paddle verify commission]', err.message));
      rescoreCallBillingTimer(result.userId, result.newBalance).catch(err => console.error('[paddle verify timer]', err.message));
    }
    res.json({ success: true, coins_added: result.coins, new_balance: result.newBalance, already_processed: result.duplicate });
  } catch (err) {
    console.error('[coins/paddle/verify]', err.message);
    res.status(err.status || 500).json({ error: err.status === 400 ? err.message : 'Failed to credit coins' });
  }
});

// POST /api/payments/paddle/coin-webhook
// Receives Paddle Billing transaction.completed events for coin pack purchases.
// Safety net for cases where the frontend /verify call never reached the server.
// Uses withWebhookGuard for idempotent processing identical to the Razorpay webhook path.
router.post('/paddle/coin-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig    = req.headers['paddle-signature'];
  const secret = process.env.PADDLE_WEBHOOK_SECRET;

  if (secret) {
    // Paddle Billing signature format: "ts=<unix>;h1=<hmac-sha256>"
    const parts = Object.fromEntries((sig || '').split(';').map(p => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
    const { ts, h1 } = parts;
    if (!ts || !h1) return res.status(400).send('Invalid Paddle-Signature header');
    const expected = crypto.createHmac('sha256', secret).update(`${ts}:${req.body}`).digest('hex');
    if (!sigEqual(expected, h1)) return res.status(400).send('Invalid Paddle signature');
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.status(400).send('Webhook timestamp too old');
  } else if (!allowUnsignedWebhooks()) {
    console.error('[paddle coin-webhook] PADDLE_WEBHOOK_SECRET not set — rejecting unsigned webhook');
    return res.status(503).send('Webhook secret not configured');
  }

  let event;
  try { event = JSON.parse(req.body); } catch { return res.status(400).send('Bad JSON'); }

  // Only handle coin purchase completions; silently ack everything else
  if (event.event_type !== 'transaction.completed') return res.json({ received: true });

  const txn = event.data;
  const eventId = event.notification_id || eventIdFromBody(req.body);
  const customData = txn?.custom_data || {};
  const bloopUserId = customData.bloopUserId;
  const packId = customData.packId;
  const internalId = customData.internalId || null;

  if (!bloopUserId || !packId || !UUID_RE.test(String(bloopUserId)) || !txn?.id) {
    console.warn('[paddle coin-webhook] missing/invalid bloopUserId, packId or txn id in custom_data', { eventId });
    return res.json({ received: true });
  }

  const pack = Object.hasOwn(COIN_PACKS, packId) ? COIN_PACKS[packId] : null;
  if (!pack) {
    console.error('[paddle coin-webhook] unknown packId:', packId, { eventId });
    return res.json({ received: true }); // 200 to stop retries for permanently bad data
  }

  // custom_data is set client-side at checkout, so the amount actually paid must cover the server-side price.
  if (!paddleAmountOk(txn, pack)) {
    console.error('[paddle coin-webhook] PERMANENT: amount/currency does not cover pack price — manual review needed', { eventId, txnId: txn.id, packId, currency: txn.currency_code });
    return res.json({ received: true });
  }

  const refId = `paddle_${txn.id}`;
  const coins = pack.coins + (pack.bonus || 0);

  try {
    // Validate the server-created order when internalId is present (all new checkouts send it).
    // Orders created before this feature shipped won't have internalId — allow those through.
    // A DB error here must surface as a 500 so Paddle retries; it is not "unknown order".
    if (internalId) {
      const { rows: orderRows } = await pgPool.query(
        `SELECT user_uuid, pack_id FROM paddle_transactions WHERE internal_id = $1 LIMIT 1`,
        [internalId]
      );
      if (!orderRows.length) {
        console.error('[paddle coin-webhook] unknown internalId:', internalId, { eventId });
        return res.json({ received: true });
      }
      if (String(orderRows[0].user_uuid) !== String(bloopUserId) || orderRows[0].pack_id !== packId) {
        console.error('[paddle coin-webhook] order mismatch for internalId:', internalId, { eventId });
        return res.json({ received: true });
      }
    }

    let creditedResult = null;
    const { duplicate } = await withWebhookGuard(
      pgPool,
      { gateway: 'paddle_coin', eventId, eventType: event.event_type, payload: event },
      async (client) => {
        // Idempotency: skip if /verify already credited this transaction (same refId in coin_ledger).
        // Lock the user row first so a concurrent /verify for the same transaction serialises with us.
        await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [bloopUserId]);
        const { rows: existing } = await client.query(
          `SELECT 1 FROM coin_ledger WHERE reference_id = $1 AND reason LIKE 'purchase:%' LIMIT 1`, [refId]
        );
        if (existing.length) return;

        const bal = await client.query(
          `UPDATE users SET coin_balance = COALESCE(coin_balance, 0) + $1,
             coins_expire_at = NOW() + INTERVAL '90 days'
           WHERE uuid = $2
             AND COALESCE(account_status, 'active') NOT IN ('deleted', 'banned')
           RETURNING coin_balance`,
          [coins, bloopUserId]
        );
        if (!bal.rows.length) { console.error('[paddle coin-webhook] user not found or banned:', bloopUserId); return; }
        const newBalance = bal.rows[0].coin_balance;
        const ledger = await client.query(
          `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
           VALUES($1,$2,$3,$4,$5) RETURNING id`,
          [bloopUserId, coins, `purchase:${packId}:paddle:webhook`, newBalance, refId]
        );
        await client.query(
          `INSERT INTO coin_lots(user_uuid, original_coins, remaining_coins, purchased_at, expires_at, source_reference)
           VALUES($1,$2,$2,NOW(),NOW() + INTERVAL '90 days',$3)`,
          [bloopUserId, coins, refId]
        );
        // Mark the server-created order complete. No swallowed error: a failed statement aborts the
        // transaction and the credit above must not be reported as done without being committed.
        if (internalId) {
          await client.query(
            `UPDATE paddle_transactions SET status = 'completed', paddle_txn_id = $1, completed_at = NOW()
             WHERE internal_id = $2 AND user_uuid = $3`,
            [txn.id, internalId, bloopUserId]
          );
        }
        creditedResult = { userId: bloopUserId, newBalance,
          commission: { txnId: ledger.rows[0].id, userId: bloopUserId, reason: `purchase:${packId}:paddle:webhook` } };
      }
    );

    if (duplicate) {
      console.log(`[paddle coin-webhook] duplicate delivery skipped: ${eventId}`);
    }
    if (!duplicate && creditedResult) {
      creditCoinPurchaseNow(creditedResult.commission).catch(err => console.error('[paddle webhook commission]', err.message));
      rescoreCallBillingTimer(creditedResult.userId, creditedResult.newBalance).catch(err => console.error('[paddle webhook timer]', err.message));
    }
    res.json({ received: true });
  } catch (err) {
    console.error('[paddle/coin-webhook]', err.message);
    // 500 tells Paddle to retry — safe because withWebhookGuard rolled back the transaction
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// POST /api/payments/cancel
// Cancels the subscription at the gateway before downgrading the DB record.
router.post('/cancel', authenticate, async (req, res) => {
  try {
    const { rows } = await pgPool.query(
      `SELECT razorpay_subscription_id, paddle_subscription_id FROM users WHERE uuid = $1`,
      [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    const { razorpay_subscription_id, paddle_subscription_id } = rows[0];
    if ((razorpay_subscription_id && !process.env.RAZORPAY_KEY_ID) ||
        (paddle_subscription_id && !process.env.PADDLE_VENDOR_ID)) {
      return res.status(503).json({ error: 'Subscription gateway not configured' });
    }

    // Cancel at Razorpay if the user subscribed via Razorpay
    if (razorpay_subscription_id && process.env.RAZORPAY_KEY_ID) {
      try {
        const Razorpay = require('razorpay');
        const rzp = new Razorpay({
          key_id: process.env.RAZORPAY_KEY_ID,
          key_secret: process.env.RAZORPAY_KEY_SECRET,
        });
        await rzp.subscriptions.cancel(razorpay_subscription_id, false);
      } catch (rzpErr) {
        console.warn('[cancel] Razorpay cancel error:', rzpErr.message);
        return res.status(502).json({ error: 'Cancellation was not confirmed. Please retry.' });
      }
    }

    // Cancel at Paddle if the user subscribed via Paddle
    if (paddle_subscription_id && process.env.PADDLE_VENDOR_ID) {
      try {
        const params = new URLSearchParams({
          vendor_id: process.env.PADDLE_VENDOR_ID,
          vendor_auth_code: process.env.PADDLE_VENDOR_AUTH_CODE,
          subscription_id: paddle_subscription_id,
        });
        const paddleRes = await fetch('https://vendors.paddle.com/api/2.0/subscription/users_cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params.toString(),
        });
        const paddleBody = await paddleRes.json().catch(() => ({}));
        if (!paddleBody.success) {
          return res.status(502).json({ error: 'Cancellation was not confirmed. Please retry.' });
        }
      } catch (paddleErr) {
        console.warn('[cancel] Paddle cancel error:', paddleErr.message);
        return res.status(502).json({ error: 'Cancellation was not confirmed. Please retry.' });
      }
    }

    await pgPool.query(
      `UPDATE users SET premium_tier = 'free', premium_expires_at = NULL WHERE uuid = $1`,
      [req.user.id]
    );
    res.json({ success: true, message: 'Subscription cancelled.' });
  } catch (err) {
    console.error('Cancel error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/payments/razorpay/payout-webhook ───────────────────────────────
// Receives Razorpay X payout lifecycle events (payout.processed, payout.failed, payout.rejected,
// payout.reversed). Guarded by withWebhookGuard for idempotent processing.
router.post('/razorpay/payout-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig    = req.headers['x-razorpay-signature'];
  const secret = process.env.RAZORPAY_PAYOUT_WEBHOOK_SECRET;

  if (secret) {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(req.body)
      .digest('hex');
    if (!sigEqual(sig, expected)) {
      return res.status(400).json({ error: 'Invalid signature' });
    }
  } else if (!allowUnsignedWebhooks()) {
    console.error('[payout-webhook] RAZORPAY_PAYOUT_WEBHOOK_SECRET not set — rejecting unsigned webhook');
    return res.status(503).json({ error: 'Webhook secret not configured' });
  }

  let payload;
  try {
    payload = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const eventType   = payload.event;
  const payoutEntity = payload.payload?.payout?.entity;

  const HANDLED = ['payout.processed', 'payout.failed', 'payout.rejected', 'payout.reversed'];
  if (!payoutEntity || !HANDLED.includes(eventType)) {
    return res.status(200).json({ received: true });
  }

  const eventId = eventIdFromBody(req.body);
  const withdrawalService = require('../services/withdrawalService');

  try {
    const guard = await withWebhookGuard(
      pgPool,
      { gateway: 'razorpay_payout', eventId, eventType, payload },
      async (client) => withdrawalService.handlePayoutWebhook(eventType, payoutEntity, client)
    );

    if (!guard.duplicate && guard.result) {
      setImmediate(() => Promise.resolve().then(guard.result).catch(err => console.error('[payout notification]', err.message)));
    }

    res.status(200).json({ received: true, duplicate: guard.duplicate });
  } catch (err) {
    console.error('[razorpay/payout-webhook]', err.message);
    res.status(500).json({ error: 'Webhook processing error' });
  }
});

module.exports = router;
