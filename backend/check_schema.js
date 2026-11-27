require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const r1 = await pool.query(
    "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'users' AND column_name = ANY(ARRAY['id','uuid']) ORDER BY column_name"
  );
  console.log('users cols:', JSON.stringify(r1.rows));

  const r2 = await pool.query(
    "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'referral_codes' ORDER BY column_name"
  );
  console.log('referral_codes cols:', JSON.stringify(r2.rows));
  await pool.end();
}

main().catch(e => { console.error(e.message); process.exit(1); });
