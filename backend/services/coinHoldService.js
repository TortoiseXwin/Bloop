'use strict';
/*
 * Coin-hold ledger — the ONLY writer of users.coin_hold.
 *
 * Table: coin_holds (call_id PK, user_uuid, amount > 0, state held|released|converted, created_at, resolved_at)
 * Invariant: users.coin_hold == SUM(amount) of the user's 'held' rows (reconcile() reports drift).
 *
 * Transitions (each idempotent):
 *   acquire: (none) -> held      one row per call_id; users.coin_hold + amount, guarded by spendable balance
 *   settle:  held -> released    call never connected / search abandoned
 *            held -> converted   call settled (the charge itself is made by callBillingService)
 *   Only the transition that flips the row (WHERE state='held', rowCount 1) touches users.coin_hold,
 *   so any number of releases for the same call (socket cleanup, ring sweeper, /calls/end, orphan sweep)
 *   decrement the column exactly once.
 *
 * Lock order on every path: call_sessions -> coin_holds -> users. Never lock a coin_holds row after
 * a users row in the same transaction.
 *
 * Failure modes:
 *   - Crash between the ledger flip and the column decrement: impossible, both run in one transaction.
 *   - Process dies with a hold open (socket state lost, ring never closed): janitor() releases holds whose
 *     call row is terminal, missing, or stuck ringing, and repairs a stuck column for users with no live call.
 *   - Postgres unavailable: acquire fails closed (no hold -> no call); releaseQuietly logs and the janitor retries.
 */

const STALE_NO_ROW_MINS = 5;   // hold placed but its call row was never inserted
const STALE_RINGING_MINS = 10; // matched/ringing row whose media never started
const JANITOR_BATCH = 200;

const isClient = db => typeof db.release === 'function';

// Runs fn inside the caller's transaction (checked-out client) or a fresh one (pool).
async function inTx(db, fn) {
  if (isClient(db)) return fn(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => console.error('[coinHold] rollback failed:', rbErr.message));
    throw err;
  } finally {
    client.release();
  }
}

function validAmount(amount) {
  const amt = Number(amount);
  if (!Number.isSafeInteger(amt) || amt < 0) throw new Error(`coinHold: invalid amount ${amount}`);
  return amt;
}

class InsufficientBalance extends Error {}

// Places a hold of amount coins for callId. Returns true when the hold exists (newly placed, or
// already held by the same user for this call), false when the spendable balance is short.
// amount === 0 is a no-op success (e.g. promo coins cover the minimum). Requires a pool: it owns its transaction.
async function acquire(pool, { callId, userId, amount }) {
  if (!callId || !userId) throw new Error('coinHold.acquire: callId and userId required');
  if (isClient(pool)) throw new Error('coinHold.acquire needs a pool (it runs its own transaction)');
  const amt = validAmount(amount);
  if (amt === 0) return true;
  try {
    return await inTx(pool, async (client) => {
      const ins = await client.query(
        `INSERT INTO coin_holds (call_id, user_uuid, amount) VALUES ($1, $2, $3)
         ON CONFLICT (call_id) DO NOTHING RETURNING call_id`,
        [callId, userId, amt]
      );
      if (!ins.rowCount) {
        const { rows } = await client.query('SELECT user_uuid, state FROM coin_holds WHERE call_id = $1', [callId]);
        return rows[0]?.state === 'held' && String(rows[0].user_uuid) === String(userId);
      }
      const upd = await client.query(
        `UPDATE users SET coin_hold = coin_hold + $2
         WHERE uuid = $1 AND coin_balance - coin_hold >= $2
         RETURNING uuid`,
        [userId, amt]
      );
      if (!upd.rowCount) throw new InsufficientBalance();
      return true;
    });
  } catch (err) {
    if (err instanceof InsufficientBalance) return false;
    throw err;
  }
}

// Flips the call's open hold to finalState and returns the coins it freed (0 when there was no open
// hold, already settled, or never placed). Runs in the caller's transaction when given a client.
async function settle(db, callId, finalState = 'released') {
  if (!callId) return 0;
  if (finalState !== 'released' && finalState !== 'converted') {
    throw new Error(`coinHold.settle: bad state ${finalState}`);
  }
  return inTx(db, async (client) => {
    const { rows } = await client.query(
      `UPDATE coin_holds SET state = $2, resolved_at = NOW()
       WHERE call_id = $1 AND state = 'held'
       RETURNING user_uuid, amount`,
      [callId, finalState]
    );
    if (!rows.length) return 0;
    const { user_uuid: userId, amount } = rows[0];
    const upd = await client.query(
      'UPDATE users SET coin_hold = GREATEST(0, coin_hold - $2) WHERE uuid = $1',
      [userId, amount]
    );
    if (upd.rowCount !== 1) throw new Error(`coinHold.settle: user ${userId} not found for hold ${callId}`);
    return Number(amount);
  });
}

// Fire-and-forget release for socket/timer paths. Never rejects; one retry, then the janitor owns it.
async function releaseQuietly(pool, callId, tag = 'release') {
  if (!callId) return true;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await settle(pool, callId, 'released');
      return true;
    } catch (err) {
      console.error(`[coinHold:${tag}] attempt ${attempt} failed call=${callId}:`, err.message);
      if (attempt < 2) await new Promise(r => setTimeout(r, 250));
    }
  }
  console.error(`[coinHold:${tag}] giving up on call=${callId}; janitor will release it`);
  return false;
}

// Releases stranded holds and repairs stuck columns. Safe to run on every instance (row-level guards),
// but cleanupService runs it under a Redis lock to avoid duplicate work.
async function janitor(pool) {
  const { rows: stranded } = await pool.query(
    `SELECT h.call_id
     FROM coin_holds h
     LEFT JOIN call_sessions cs ON cs.id = h.call_id
     WHERE h.state = 'held'
       AND (
         (cs.id IS NULL AND h.created_at < NOW() - make_interval(mins => $1))
         OR cs.status IN ('ended', 'missed', 'declined')
         OR (cs.status = 'ringing' AND cs.created_at < NOW() - make_interval(mins => $2))
       )
     ORDER BY h.created_at
     LIMIT $3`,
    [STALE_NO_ROW_MINS, STALE_RINGING_MINS, JANITOR_BATCH]
  );
  let released = 0;
  for (const { call_id: callId } of stranded) {
    try {
      if (await settle(pool, callId, 'released') > 0) released++;
    } catch (err) {
      console.error(`[coinHold:janitor] release failed call=${callId}:`, err.message);
    }
  }

  // Column above its ledger with no live call as payer: a hold the ledger never knew about (placed
  // before this ledger existed) or a lost decrement. Lowering it only restores spendable coins.
  const { rows: stuck } = await pool.query(
    `SELECT u.uuid
     FROM users u
     WHERE u.coin_hold > 0
       AND u.coin_hold > (SELECT COALESCE(SUM(h.amount), 0) FROM coin_holds h WHERE h.user_uuid = u.uuid AND h.state = 'held')
       AND NOT EXISTS (SELECT 1 FROM call_sessions cs WHERE cs.caller_uuid = u.uuid AND cs.status IN ('ringing', 'active'))
     LIMIT $1`,
    [JANITOR_BATCH]
  );
  let repaired = 0;
  for (const { uuid } of stuck) {
    try {
      await inTx(pool, async (client) => {
        const live = await client.query(
          `SELECT 1 FROM call_sessions WHERE caller_uuid = $1 AND status IN ('ringing', 'active') LIMIT 1`,
          [uuid]
        );
        if (live.rowCount) return;
        const { rows: [u] } = await client.query('SELECT coin_hold FROM users WHERE uuid = $1 FOR UPDATE', [uuid]);
        if (!u) return;
        const { rows: [s] } = await client.query(
          `SELECT COALESCE(SUM(amount), 0)::int AS held FROM coin_holds WHERE user_uuid = $1 AND state = 'held'`,
          [uuid]
        );
        if (Number(u.coin_hold) <= Number(s.held)) return;
        // Relative to the locked value: an acquire committing after this sees the corrected base.
        await client.query('UPDATE users SET coin_hold = $2 WHERE uuid = $1', [uuid, Number(s.held)]);
        console.warn(`[coinHold:janitor] repaired coin_hold for ${uuid}: ${u.coin_hold} -> ${s.held}`);
        repaired++;
      });
    } catch (err) {
      console.error(`[coinHold:janitor] repair failed user=${uuid}:`, err.message);
    }
  }

  if (released || repaired) {
    console.log(`[coinHold:janitor] released ${released} stranded hold(s), repaired ${repaired} column(s)`);
  }
  return { released, repaired };
}

// Read-only drift report: users whose coin_hold differs from their open ledger rows.
async function reconcile(pool, limit = 50) {
  const { rows } = await pool.query(
    `SELECT u.uuid, u.coin_hold, COALESCE(h.held, 0) AS ledger_held
     FROM users u
     LEFT JOIN (SELECT user_uuid, SUM(amount)::int AS held FROM coin_holds WHERE state = 'held' GROUP BY user_uuid) h
       ON h.user_uuid = u.uuid
     WHERE u.coin_hold <> COALESCE(h.held, 0)
     LIMIT $1`,
    [limit]
  );
  return rows;
}

module.exports = { acquire, settle, releaseQuietly, janitor, reconcile, STALE_RINGING_MINS };
