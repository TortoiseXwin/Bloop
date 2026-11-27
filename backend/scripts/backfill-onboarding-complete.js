'use strict';
/**
 * Idempotent backfill: mark users as onboarding_complete = true when they
 * already have all required wizard fields filled in.
 *
 * Required fields here must match ONBOARDING_REQUIRED in profileRoutes.js.
 *
 * Deploy order:
 *   1. Deploy backend (additive - old frontend keeps working)
 *   2. Run this script
 *   3. Deploy frontend
 *   4. Run this script again to catch anyone who slipped through the gap
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  const { rowCount } = await pool.query(`
    UPDATE users
       SET onboarding_complete = true
     WHERE onboarding_complete IS NOT TRUE
       AND gender   IS NOT NULL AND gender   <> ''
       AND age      IS NOT NULL AND age      > 0
       AND country  IS NOT NULL AND country  <> ''
       AND city     IS NOT NULL AND city     <> ''
       AND language IS NOT NULL AND language <> ''
  `);
  console.log(`Updated ${rowCount} users to onboarding_complete = true`);
  await pool.end();
}

run().catch(err => { console.error(err); process.exit(1); });