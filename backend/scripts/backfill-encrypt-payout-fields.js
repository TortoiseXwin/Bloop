'use strict';

// One-off: encrypts existing plaintext PAN / bank account / UPI values and fills their blind-index hashes.
// Prerequisites: db:apply has added the *_hash columns and widened the columns to TEXT (PAYOUT_FIELD_KEY_v1),
// PAYOUT_FIELD_KEY_CURRENT and PAYOUT_FIELD_HASH_KEY are set. Dry run by default; pass --apply to write.
// Idempotent: values already starting with "enc:" are skipped. Turn PAYOUT_FIELD_ENCRYPTION=on only after this runs.

require('dotenv').config();
const { Pool } = require('pg');
const f = require('../utils/fieldCrypto');

const APPLY = process.argv.includes('--apply');
const BATCH = 500;

async function run(pool, { table, idCol, fields }) {
  let lastId = 0, seen = 0, changed = 0;
  for (;;) {
    const { rows } = await pool.query(
      `SELECT ${idCol} AS id, ${fields.map(x => x.col).join(', ')} FROM ${table} WHERE ${idCol} > $1 ORDER BY ${idCol} LIMIT ${BATCH}`,
      [lastId]
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      lastId = row.id;
      seen++;
      const sets = [], vals = [];
      for (const fld of fields) {
        const v = row[fld.col];
        if (!v) continue;
        const plain = f.decryptField(v);
        if (!f.isEncrypted(v)) { vals.push(f.encryptField(plain)); sets.push(`${fld.col} = $${vals.length}`); }
        vals.push(f.blindIndex(fld.norm(plain))); sets.push(`${fld.hash} = $${vals.length}`);
      }
      if (sets.length === 0) continue;
      changed++;
      if (APPLY) {
        vals.push(row.id);
        await pool.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${idCol} = $${vals.length}`, vals);
      }
    }
  }
  console.log(`${table}: scanned ${seen}, ${APPLY ? 'updated' : 'would update'} ${changed}`);
}

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await run(pool, { table: 'users', idCol: 'id', fields: [
      { col: 'saved_upi_id',       hash: 'upi_hash',  norm: f.normUpi },
      { col: 'saved_bank_account', hash: 'bank_hash', norm: f.normAcct },
      { col: 'pan_number',         hash: 'pan_hash',  norm: f.normPan },
    ]});
    await run(pool, { table: 'withdrawal_requests', idCol: 'id', fields: [
      { col: 'upi_id',       hash: 'upi_hash',  norm: f.normUpi },
      { col: 'bank_account', hash: 'bank_hash', norm: f.normAcct },
    ]});
    if (!APPLY) console.log('Dry run only. Re-run with --apply to write.');
  } finally {
    await pool.end();
  }
})().catch(err => { console.error(err.message); process.exit(1); });