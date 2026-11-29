'use strict';

const { COIN_EXPIRY } = require('./runtimeConfig');

function invalidPayment(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

// Complexity is 23.2 You must be kidding
async function creditCoinPurchase(client, payment, { userId, packId, source = '' } = {}) {
  if (!payment || payment.status !== 'captured' || !payment.id || !payment.order_id) {
    throw invalidPayment('Payment has not been captured');
  }
  const { rows } = await client.query(
    `SELECT orders.user_uuid, orders.pack_id, orders.amount_inr, orders.coins_credited
     FROM razorpay_transactions orders
     WHERE orders.razorpay_order_id = $1 FOR UPDATE OF orders`,
    [payment.order_id]
  );
  const order = rows[0];
  if (!order || (userId && order.user_uuid !== userId) || (packId && order.pack_id !== packId)) {
    throw invalidPayment('Payment order does not match this purchase');
  }
  const amountPaise = Math.round(Number(order.amount_inr) * 100);
  const coins = Number(order.coins_credited);
  if (payment.currency !== 'INR' || payment.amount !== amountPaise ||
      !Number.isSafeInteger(coins) || coins <= 0) {
    throw invalidPayment('Payment amount or currency does not match the order');
  }
  const purchase = await client.query(
    `INSERT INTO coin_purchases(razorpay_payment_id, user_uuid, pack_id, coins_added)
     VALUES($1,$2,$3,$4) ON CONFLICT (razorpay_payment_id) DO NOTHING
     RETURNING razorpay_payment_id`,
    [payment.id, order.user_uuid, order.pack_id, coins]
  );
  if (!purchase.rowCount) {
    const existing = await client.query(
      `SELECT purchases.user_uuid, purchases.pack_id FROM coin_purchases purchases
       WHERE purchases.razorpay_payment_id = $1`, [payment.id]
    );
    if (existing.rows[0].user_uuid !== order.user_uuid || existing.rows[0].pack_id !== order.pack_id) {
      throw invalidPayment('Payment was processed for a different purchase');
    }
    const balance = await client.query('SELECT coin_balance FROM users WHERE uuid = $1', [order.user_uuid]);
    return { duplicate: true, userId: order.user_uuid, newBalance: balance.rows[0]?.coin_balance };
  }
  const balance = await client.query(
    `UPDATE users SET coin_balance = COALESCE(coin_balance, 0) + $1,
     coins_expire_at = NOW() + INTERVAL '${COIN_EXPIRY.DAYS} days' WHERE uuid = $2 RETURNING coin_balance`,
    [coins, order.user_uuid]
  );
  if (!balance.rows.length) throw invalidPayment('Purchase account not found');
  const newBalance = balance.rows[0].coin_balance;
  const reason = `purchase:${order.pack_id}${source}`;
  // reference_id = payment id links the ledger row to its coin_purchases / razorpay_transactions
  // record (commissionService pays referral commission on the amount actually paid).
  const ledger = await client.query(
    `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
     VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [order.user_uuid, coins, reason, newBalance, payment.id]
  );
  await client.query(
    `INSERT INTO coin_lots(user_uuid, original_coins, remaining_coins, purchased_at, expires_at, source_reference)
     VALUES($1,$2,$2,NOW(),NOW() + INTERVAL '${COIN_EXPIRY.DAYS} days',$3)`,
    [order.user_uuid, coins, payment.id]
  );
  await client.query(
    `UPDATE razorpay_transactions SET status = 'captured', razorpay_payment_id = $1,
     completed_at = NOW() WHERE razorpay_order_id = $2`, [payment.id, payment.order_id]
  );
  // An earlier refund left coins owed: this purchase pays that debt down first.
  const recovered = await settleCoinDebt(client, order.user_uuid, payment.id);
  return { duplicate: false, coins, newBalance: recovered.balance ?? newBalance, userId: order.user_uuid,
           debtRecovered: recovered.coins,
           commission: { txnId: ledger.rows[0].id, userId: order.user_uuid, reason } };
}

// Pays open coin debt (oldest first) out of the user's spendable balance, inside the caller's
// transaction. Each recovery is a coin_ledger row; a debt reaching 0 is marked settled.
// lotRef: the purchase whose lot the recovered coins come out of (keeps coin_lots in step).
// Complexity is 14.2 You must be kidding
async function settleCoinDebt(client, userId, lotRef = null) {
  const { rows: debts } = await client.query(
    `SELECT id, remaining_coins FROM user_coin_debt
     WHERE user_uuid = $1 AND state = 'open' ORDER BY created_at, id FOR UPDATE`,
    [userId]
  );
  if (!debts.length) return { coins: 0, balance: null };
  const { rows: [u] } = await client.query(
    `SELECT coin_balance, coin_hold FROM users WHERE uuid = $1 FOR UPDATE`, [userId]
  );
  let spendable = Math.max(0, Number(u?.coin_balance || 0) - Number(u?.coin_hold || 0));
  let total = 0;
  let balance = Number(u?.coin_balance || 0);
  for (const d of debts) {
    if (spendable <= 0) break;
    const take = Math.min(spendable, Number(d.remaining_coins));
    if (!(take > 0)) continue;
    const upd = await client.query(
      `UPDATE users SET coin_balance = coin_balance - $1
       WHERE uuid = $2 AND coin_balance - coin_hold >= $1 RETURNING coin_balance`,
      [take, userId]
    );
    if (upd.rowCount !== 1) throw new Error(`settleCoinDebt: balance changed under lock for ${userId}`);
    balance = upd.rows[0].coin_balance;
    await client.query(
      `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
       VALUES($1, $2, 'debt_recovery', $3, $4)`,
      [userId, -take, balance, `debt:${d.id}`]
    );
    await client.query(
      `UPDATE user_coin_debt
       SET remaining_coins = remaining_coins - $2,
           state = CASE WHEN remaining_coins - $2 = 0 THEN 'settled' ELSE state END,
           settled_at = CASE WHEN remaining_coins - $2 = 0 THEN NOW() ELSE settled_at END
       WHERE id = $1`,
      [d.id, take]
    );
    if (lotRef) {
      await client.query(
        `UPDATE coin_lots SET remaining_coins = GREATEST(0, remaining_coins - $1) WHERE source_reference = $2`,
        [take, lotRef]
      );
    }
    spendable -= take;
    total += take;
  }
  return { coins: total, balance: total > 0 ? balance : null };
}

// Claws back coins for a refunded / lost-dispute purchase. Idempotent on refId via
// idx_coin_ledger_reversal_once. Claws back at most the current balance (never negative);
// any shortfall (coins already spent) is returned so the caller can flag the account.
// Complexity is 11.4 You must be kidding
async function reverseCoinPurchase(client, { paymentId, refId, tag, amountPaise = null }) {
  const purchase = await client.query(
    `SELECT p.user_uuid, p.coins_added, t.amount_inr
     FROM coin_purchases p
     LEFT JOIN razorpay_transactions t ON t.razorpay_payment_id = p.razorpay_payment_id
     WHERE p.razorpay_payment_id = $1`, [paymentId]
  );
  const row = purchase.rows[0];
  if (!row) return { skipped: 'unknown_payment' };
  const userId = row.user_uuid;
  const paidPaise = Math.round(Number(row.amount_inr || 0) * 100);
  const fraction = amountPaise && paidPaise > 0 ? Math.min(1, amountPaise / paidPaise) : 1;
  const owed = Math.floor(Number(row.coins_added) * fraction);

  const user = await client.query('SELECT coin_balance FROM users WHERE uuid = $1 FOR UPDATE', [userId]);
  if (!user.rows[0]) return { skipped: 'no_user' };
  const done = await client.query(
    `SELECT 1 FROM coin_ledger WHERE reference_id = $1 AND reason LIKE 'reversal:%' LIMIT 1`, [refId]
  );
  if (done.rowCount) return { duplicate: true };

  const clawback = Math.max(0, Math.min(owed, Number(user.rows[0].coin_balance) || 0));
  const updated = await client.query(
    `UPDATE users SET coin_balance = coin_balance - $1,
     coin_hold = GREATEST(0, LEAST(COALESCE(coin_hold, 0), coin_balance - $1))
     WHERE uuid = $2 RETURNING coin_balance`, [clawback, userId]
  );
  await client.query(
    `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
     VALUES($1,$2,$3,$4,$5)`,
    [userId, -clawback, `reversal:${tag}`, updated.rows[0].coin_balance, refId]
  );
  await client.query(
    `UPDATE coin_lots SET remaining_coins = GREATEST(0, remaining_coins - $1) WHERE source_reference = $2`,
    [clawback, paymentId]
  );
  if (fraction >= 1) {
    await client.query(`UPDATE razorpay_transactions SET status = 'refunded' WHERE razorpay_payment_id = $1`, [paymentId]);
  }

  // Coins already spent become a durable debt (paid down by the next purchase; calls blocked meanwhile).
  const shortfall = owed - clawback;
  if (shortfall > 0) {
    await client.query(
      `INSERT INTO user_coin_debt (user_uuid, source_ref, payment_id, amount_coins, remaining_coins)
       VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (source_ref) DO NOTHING`,
      [userId, String(refId), paymentId, shortfall]
    );
  }

  // The referral commission paid on this purchase is reversed in the same transaction.
  let commission = null;
  const { rows: [purchaseLedger] } = await client.query(
    `SELECT id FROM coin_ledger WHERE reference_id = $1 AND reason LIKE 'purchase:%' AND change > 0 ORDER BY id LIMIT 1`,
    [paymentId]
  );
  if (purchaseLedger) {
    commission = await require('./commissionService').reverseCoinPurchaseCommission(client, {
      purchaseLedgerId: purchaseLedger.id, fraction,
    });
  }
  return { duplicate: false, userId, clawback, shortfall, commission };
}

module.exports = { creditCoinPurchase, reverseCoinPurchase, settleCoinDebt };