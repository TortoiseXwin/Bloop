'use strict';

const { withTransaction } = require('../services/idempotencyService');

const FREE_LEGACY = `
  (message_type IS DISTINCT FROM 'system' AND message_type IS DISTINCT FROM 'deleted'
   AND (is_encrypted IS DISTINCT FROM true OR NULLIF(ciphertext, '') IS NULL OR NULLIF(nonce, '') IS NULL
     OR message_text NOT IN ('[E2EE]', '[E2EE message]')))
  OR (message_type = 'deleted'
   AND (message_text IS DISTINCT FROM 'Message deleted' OR ciphertext IS NOT NULL OR nonce IS NOT NULL OR is_encrypted = true))`;

const PREMIUM_LEGACY = `
  (deleted_at IS NULL AND (is_encrypted IS DISTINCT FROM true OR NULLIF(ciphertext, '') IS NULL OR NULLIF(nonce, '') IS NULL
    OR body NOT IN ('[E2EE]', '[E2EE message]')))
  OR (deleted_at IS NOT NULL
   AND (body IS DISTINCT FROM '[deleted]' OR ciphertext IS NOT NULL OR nonce IS NOT NULL OR is_encrypted = true))`;

async function scrubLegacyChat(pool, { apply = false } = {}) {
  return withTransaction(pool, async client => {
    if (!apply) {
      const { rows: [free] } = await client.query(`SELECT COUNT(*)::int AS count FROM messages WHERE ${FREE_LEGACY}`);
      const { rows: [premium] } = await client.query(`SELECT COUNT(*)::int AS count FROM premium_chat_messages WHERE ${PREMIUM_LEGACY}`);
      return { applied: false, free_messages: free.count, premium_messages: premium.count };
    }
    const free = await client.query(
      `UPDATE messages SET message_text = 'Message deleted', message_type = 'deleted',
         ciphertext = NULL, nonce = NULL, is_encrypted = false WHERE ${FREE_LEGACY}`
    );
    const premium = await client.query(
      `UPDATE premium_chat_messages SET body = '[deleted]', deleted_at = COALESCE(deleted_at, NOW()),
         ciphertext = NULL, nonce = NULL, is_encrypted = false WHERE ${PREMIUM_LEGACY}`
    );
    return { applied: true, free_messages: free.rowCount, premium_messages: premium.rowCount };
  });
}

async function main() {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  if (process.argv.slice(2).some(arg => arg !== '--apply')) throw new Error('Usage: node scripts\\scrubLegacyChat.js [--apply]');
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    console.log(JSON.stringify(await scrubLegacyChat(pool, { apply: process.argv.includes('--apply') })));
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('[chat-legacy-scrub]', error.code || '', error.message);
    process.exitCode = 1;
  });
}

module.exports = { scrubLegacyChat };