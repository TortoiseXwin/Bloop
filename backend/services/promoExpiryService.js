'use strict';

// Promo-coin expiry runs hourly. It zeros out promotional_coin_balance for users whose
// promo_expires_at has passed and writes a ledger entry for transaction history.

async function expirePromoCoins(pgPool) {
  if (!pgPool) return;
  try {
    const { rows } = await pgPool.query(`
      SELECT uuid
      FROM users
      WHERE promotional_coin_balance > 0
        AND promo_expires_at IS NOT NULL
        AND promo_expires_at <= NOW()
    `);
    if (!rows.length) return;

    let expired = 0;
    for (const { uuid } of rows) {
      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        // Re-read under the row lock; a concurrent spend/claim or another instance's run
        // must not leave the ledger with a stale amount. SKIP LOCKED lets one instance win.
        const locked = await client.query(
          `SELECT promotional_coin_balance FROM users
           WHERE uuid = $1 AND promotional_coin_balance > 0
             AND promo_expires_at IS NOT NULL AND promo_expires_at <= NOW()
           FOR UPDATE SKIP LOCKED`,
          [uuid]
        );
        if (!locked.rows[0]) { await client.query('ROLLBACK'); continue; }
        const amount = Number(locked.rows[0].promotional_coin_balance);
        await client.query(
          `UPDATE users SET promotional_coin_balance = 0, promo_expires_at = NULL WHERE uuid = $1`,
          [uuid]
        );
        await client.query(
          `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after)
           VALUES ($1, $2, 'promo_expired', 0)`,
          [uuid, -amount]
        );
        await client.query('COMMIT');
        expired++;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error(`[promoExpiry] failed for ${uuid}:`, err.message);
      } finally {
        client.release();
      }
    }

    console.log(`[promoExpiry] expired promo coins for ${expired} user(s)`);
  } catch (err) {
    console.error('[promoExpiry] expirePromoCoins error:', err.message);
  }
}

module.exports = { expirePromoCoins };