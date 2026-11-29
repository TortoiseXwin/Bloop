'use strict';

const crypto = require('crypto');

/**
 * Pre-check helper. Returns { found: true, row } if the key already exists
 * in `table`, or { found: false } if not.
 *
 * Call OUTSIDE a transaction (before BEGIN) to short-circuit retries cheaply.
 * The subsequent INSERT or business logic should still be protected by a DB-
 * level UNIQUE constraint so concurrent callers that both pass this check are
 * still serialized correctly by the constraint.
 *
 * @param {import('pg').Pool} pgPool
 * @param {string} table     unquoted table name
 * @param {string} keyColumn column holding the idempotency key
 * @param {*}      keyValue  value to look up
 */
async function checkIdempotency(pgPool, table, keyColumn, keyValue) {
  const { rows } = await pgPool.query(
    `SELECT * FROM "${table}" WHERE "${keyColumn}" = $1 LIMIT 1`,
    [keyValue]
  );
  return rows.length ? { found: true, row: rows[0] } : { found: false };
}

/**
 * Transactional webhook guard.
 *
 * Opens a DB transaction, inserts a row into webhook_events, and runs the
 * caller-supplied handler inside the SAME transaction:
 *   - Duplicate delivery (rowCount === 0, ON CONFLICT DO NOTHING) ->
 *     ROLLBACK immediately and return { duplicate: true }.
 *   - First delivery, handler succeeds -> COMMIT; webhook row and business-
 *     logic changes land atomically -> return { duplicate: false, result }.
 *   - First delivery, handler throws -> ROLLBACK removes the webhook_events
 *     row; gateway retry is NOT treated as a duplicate -> error propagates
 *     to caller so the route handler can return HTTP 500, which tells the
 *     gateway to retry.
 *
 * The handler receives the active transaction client and MUST use
 * client.query() (not pgPool.query()) for all DB work inside it.
 *
 * @param {import('pg').Pool} pgPool
 * @param {{ gateway: string, eventId: string, eventType: string, payload?: object }} opts
 * @param {(client: import('pg').PoolClient) => Promise<any>} handler
 * @returns {Promise<{ duplicate: true } | { duplicate: false, result: any }>}
 */
async function withWebhookGuard(pgPool, { gateway, eventId, eventType, payload }, handler) {
  const client = await pgPool.connect();
  let destroy;
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `INSERT INTO webhook_events (gateway, event_id, event_type, payload)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (gateway, event_id) DO NOTHING`,
      [gateway, eventId, eventType, payload != null ? JSON.stringify(payload) : null]
    );

    if (rowCount === 0) {
      await client.query('ROLLBACK');
      return { duplicate: true };
    }

    const result = await handler(client);
    assertCommitted(await client.query('COMMIT'));
    return { duplicate: false, result };
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => { destroy = rbErr; });
    throw err;
  } finally {
    client.release(destroy);
  }
}

// A COMMIT on an aborted transaction (a statement failed and its error was swallowed) does not
// throw: Postgres silently turns it into a ROLLBACK. Treat that as a failure so callers never
// report success for work that was not persisted.
function assertCommitted(commitResult) {
  if (commitResult && commitResult.command === 'ROLLBACK') {
    throw new Error('Transaction was silently rolled back: an earlier statement failed');
  }
}

/**
 * Derive a stable event ID from the raw request body when the gateway does
 * not supply one in a header. Returns the first 64 hex chars of SHA-256.
 *
 * @param {Buffer|string} rawBody
 * @returns {string}
 */
function eventIdFromBody(rawBody) {
  return crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 64);
}

async function withTransaction(pgPool, handler) {
  const client = await pgPool.connect();
  let destroy;
  try {
    await client.query('BEGIN');
    const result = await handler(client);
    assertCommitted(await client.query('COMMIT'));
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(rbErr => { destroy = rbErr; });
    throw err;
  } finally {
    client.release(destroy);
  }
}

module.exports = { checkIdempotency, withWebhookGuard, eventIdFromBody, withTransaction };
