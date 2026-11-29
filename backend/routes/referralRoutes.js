'use strict';

const express       = require('express');
const router        = express.Router();
const crypto        = require('crypto');
const runtimeConfig = require('../services/runtimeConfig');
const {
  COMMISSION_TIERS,
  getCurrentTier,
} = require('../services/commissionService');

let pgPool, redisClient;
router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

// 6-digit code from a CSPRNG (Math.random codes are predictable/enumerable).
const randomReferralCode = () => String(crypto.randomInt(100000, 1000000));

const { authenticate } = require('../middleware/authMiddleware');

const MIN_PAYOUT_INR = 100;

const UPI_RE  = /^[\w.\-]{3,256}@[a-zA-Z]{3,64}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const BANK_RE = /^\d{9,18}$/;

// Validates the referral-withdrawal body. Returns { amountINR, upi, bank, ifsc } or { error }.
function parseReferralWithdrawal(body, minINR) {
  const { amount, upi_id, bank_account, ifsc_code } = body || {};
  const amountINR = Math.round(parseFloat(amount) * 100) / 100;
  if (!Number.isFinite(amountINR) || amountINR < minINR) return { error: `Minimum withdrawal is ₹${minINR}` };
  if (upi_id) {
    const upi = String(upi_id).trim();
    if (!UPI_RE.test(upi)) return { error: 'Invalid UPI ID format' };
    return { amountINR, upi, bank: null, ifsc: null };
  }
  if (bank_account && ifsc_code) {
    const bank = String(bank_account).trim();
    const ifsc = String(ifsc_code).trim().toUpperCase();
    if (!BANK_RE.test(bank)) return { error: 'Invalid bank account number (9–18 digits)' };
    if (!IFSC_RE.test(ifsc)) return { error: 'Invalid IFSC code' };
    return { amountINR, upi: null, bank, ifsc };
  }
  return { error: 'Provide either upi_id or bank_account + ifsc_code' };
}

// req.user.id is always the user's UUID (set by authMiddleware from session).
// referral_codes.owner_uuid is a UUID FK → users.uuid.


// ── GET /api/referral/my-code ──────────────────────────────
// Returns (or creates) this user's referral code.
// The frontend should expose this as a shareable link: app.com/join?ref=<code>
router.get('/my-code', authenticate, async (req, res) => {
  const fetchExisting = () => pgPool.query(
    `SELECT code, uses, commission_balance_inr, is_active
       FROM referral_codes WHERE owner_uuid = $1`,
    [req.user.id]
  );
  const toBody = (r) => ({
    code:                r.code,
    uses:                r.uses,
    commissionBalanceINR: parseFloat(r.commission_balance_inr),
    isActive:            r.is_active,
  });
  try {
    const existing = await fetchExisting();
    if (existing.rows.length > 0) return res.json(toBody(existing.rows[0]));

    // Lazy-create. owner_uuid is unique, so a concurrent request (or a code collision on the
    // PK) makes the INSERT a no-op; re-read and return whichever row won.
    for (let attempt = 0; attempt < 10; attempt++) {
      const ins = await pgPool.query(
        `INSERT INTO referral_codes (code, owner_uuid) VALUES ($1, $2)
         ON CONFLICT DO NOTHING
         RETURNING code, uses, commission_balance_inr, is_active`,
        [randomReferralCode(), req.user.id]
      );
      if (ins.rows.length > 0) return res.json(toBody(ins.rows[0]));
      const again = await fetchExisting();
      if (again.rows.length > 0) return res.json(toBody(again.rows[0]));
    }
    throw new Error('Could not generate unique referral code after 10 attempts');
  } catch (err) {
    console.error(`[referral/my-code]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});


// ── GET /api/referral/network/detail ───────────────────────
// Per-referred-user breakdown: coins purchased, wallet earnings, commission I earned from them.
// Names are anonymised to "User #<id>" to protect privacy.
router.get('/network/detail', authenticate, async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page) || 1);
    const limit  = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const { rows } = await pgPool.query(`
      SELECT
        u.id,
        u.created_at                                                    AS joined_at,
        u.is_earner,
        COALESCE(SUM(cl.gross_inr)      FILTER (WHERE cl.source_type = 'coin_purchase'), 0) AS coins_purchased_inr,
        COALESCE(SUM(cl.gross_inr)      FILTER (WHERE cl.source_type IN ('wallet_earned', 'call_earning')), 0) AS wallet_earned_inr,
        COALESCE(SUM(cl.commission_inr),                                0) AS my_commission_inr
      FROM users u
      JOIN referral_codes rc ON u.referred_by_code = rc.code AND rc.owner_uuid = $1
      LEFT JOIN commission_ledger cl ON cl.referred_user_uuid = u.uuid AND cl.referrer_uuid = $2
      GROUP BY u.id, u.uuid, u.created_at, u.is_earner
      ORDER BY my_commission_inr DESC, u.created_at DESC
      LIMIT $3 OFFSET $4
    `, [req.user.id, req.user.id, limit, offset]);

    const { rows: countRows } = await pgPool.query(`
      SELECT COUNT(*)::int AS total
        FROM users u
        JOIN referral_codes rc ON u.referred_by_code = rc.code AND rc.owner_uuid = $1
    `, [req.user.id]);

    const { rows: totals } = await pgPool.query(`
      SELECT
        COALESCE(SUM(commission_inr), 0) AS total_commission_inr,
        COUNT(DISTINCT referred_user_uuid) AS total_users
      FROM commission_ledger
      WHERE referrer_uuid = $1
    `, [req.user.id]);

    res.json({
      members: rows.map(r => ({
        label:             `User #${r.id}`,
        joinedAt:          r.joined_at,
        role:              r.is_earner ? 'earner' : 'payer',
        coinsPurchasedINR: parseFloat(r.coins_purchased_inr),
        earningsINR:       parseFloat(r.wallet_earned_inr),
        myCommissionINR:   parseFloat(r.my_commission_inr),
      })),
      summary: {
        totalCommissionINR: parseFloat(totals[0]?.total_commission_inr || 0),
        totalUsers:         parseInt(totals[0]?.total_users || 0),
      },
      pagination: {
        page, limit,
        total:      countRows[0].total,
        totalPages: Math.ceil(countRows[0].total / limit),
      },
    });
  } catch (err) {
    console.error('[referral/network/detail]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/referral/network-earnings ─────────────────────
// Aggregate earnings overview + current tier + progress to next tier.
router.get('/network-earnings', authenticate, async (req, res) => {
  try {
    // Referral code basics (include referrer role + payer wallet for correct balance)
    const codeRow = await pgPool.query(
      `SELECT rc.code, rc.uses, rc.commission_balance_inr, rc.is_active,
              u.is_earner, u.payer_referral_inr_balance
         FROM referral_codes rc
         JOIN users u ON u.uuid = rc.owner_uuid
        WHERE rc.owner_uuid = $1`,
      [req.user.id]
    );

    if (codeRow.rows.length === 0) {
      // User hasn't generated a code yet – return empty state
      const starter = COMMISSION_TIERS[0];
      return res.json({
        tiers:                COMMISSION_TIERS.map(t => ({ ...t, rate: Math.round(t.rate * 100) })),
        currentTier:          { ...starter, rate: Math.round(starter.rate * 100) },
        nextTier:             { ...COMMISSION_TIERS[1], rate: Math.round(COMMISSION_TIERS[1].rate * 100) },
        progress:             { referrals: { current: 0, needed: 3, pct: 0 }, money: { current: 0, needed: 1000, pct: 0 } },
        totalReferredCount:   0,
        totalGrossINR:        0,
        commissionBalanceINR: 0,
        totalCommissionEarnedINR: 0,
        bonusCommissionINR:   runtimeConfig.BONUS_COMMISSION.inr,
        earners:              { count: 0, grossINR: 0, commissionINR: 0 },
        payers:               { count: 0, grossINR: 0, commissionINR: 0 },
        breakdown:            { coinPurchases: { grossINR: 0, commissionINR: 0 }, walletEarnings: { grossINR: 0, commissionINR: 0 } },
      });
    }

    const rc = codeRow.rows[0];
    const referralCount = rc.uses;

    // Commission ledger totals + earner/payer split – single query
    const [ledgerRes, splitRes] = await Promise.all([
      pgPool.query(`
        SELECT
          source_type,
          COALESCE(SUM(gross_inr), 0)      AS gross_inr,
          COALESCE(SUM(commission_inr), 0) AS commission_inr
        FROM commission_ledger
        WHERE referrer_uuid = $1
        GROUP BY source_type
      `, [req.user.id]),

      // Split referred users into earners (is_earner) and payers (everyone else)
      // and aggregate their contribution from commission_ledger
      pgPool.query(`
        SELECT
          CASE WHEN u.is_earner THEN 'earner' ELSE 'payer' END AS role,
          COUNT(DISTINCT u.id)::int                                       AS user_count,
          COALESCE(SUM(cl.gross_inr), 0)      AS gross_inr,
          COALESCE(SUM(cl.commission_inr), 0) AS commission_inr
        FROM users u
        JOIN referral_codes rc ON u.referred_by_code = rc.code AND rc.owner_uuid = $1
        LEFT JOIN commission_ledger cl ON cl.referred_user_uuid = u.uuid AND cl.referrer_uuid = $2
        GROUP BY role
      `, [req.user.id, req.user.id]),
    ]);

    const coinRow  = ledgerRes.rows.find(r => r.source_type === 'coin_purchase')  || { gross_inr: 0, commission_inr: 0 };
    // Earner-side activity: legacy wallet_earned rows + per-call call_earning rows.
    const bfRow    = ledgerRes.rows
      .filter(r => r.source_type === 'wallet_earned' || r.source_type === 'call_earning')
      .reduce((acc, r) => ({
        gross_inr:      acc.gross_inr + parseFloat(r.gross_inr),
        commission_inr: acc.commission_inr + parseFloat(r.commission_inr),
      }), { gross_inr: 0, commission_inr: 0 });
    const totalGrossINR           = parseFloat(coinRow.gross_inr) + parseFloat(bfRow.gross_inr);
    const totalCommissionEarnedINR = parseFloat(coinRow.commission_inr) + parseFloat(bfRow.commission_inr);

    const earnerRow = splitRes.rows.find(r => r.role === 'earner') || { user_count: 0, gross_inr: 0, commission_inr: 0 };
    const payerRow  = splitRes.rows.find(r => r.role === 'payer')  || { user_count: 0, gross_inr: 0, commission_inr: 0 };

    const currentTier = getCurrentTier(referralCount, totalGrossINR);
    const nextTier    = COMMISSION_TIERS[currentTier.tier + 1] || null;

    const progress = nextTier ? {
      referrals: {
        current: referralCount,
        needed:  nextTier.minReferrals,
        pct:     Math.min(100, nextTier.minReferrals > 0
          ? Math.round((referralCount / nextTier.minReferrals) * 100) : 100),
      },
      money: {
        current: totalGrossINR,
        needed:  nextTier.minINR,
        pct:     Math.min(100, nextTier.minINR > 0
          ? Math.round((totalGrossINR / nextTier.minINR) * 100) : 100),
      },
    } : null;

    res.json({
      tiers:              COMMISSION_TIERS.map(t => ({ ...t, rate: Math.round(t.rate * 100) })),
      currentTier:        { ...currentTier, rate: Math.round(currentTier.rate * 100) },
      nextTier:           nextTier ? { ...nextTier, rate: Math.round(nextTier.rate * 100) } : null,
      progress,
      totalReferredCount: referralCount,
      totalGrossINR,
      bonusCommissionINR: runtimeConfig.BONUS_COMMISSION.inr,
      role:               rc.is_earner ? 'earner' : 'payer',
      commissionBalanceINR: rc.is_earner
        ? parseFloat(rc.commission_balance_inr)
        : parseFloat(rc.payer_referral_inr_balance),
      totalCommissionEarnedINR,
      earners: {
        count:         earnerRow.user_count,
        grossINR:      parseFloat(earnerRow.gross_inr),
        commissionINR: parseFloat(earnerRow.commission_inr),
      },
      payers: {
        count:         payerRow.user_count,
        grossINR:      parseFloat(payerRow.gross_inr),
        commissionINR: parseFloat(payerRow.commission_inr),
      },
      breakdown: {
        coinPurchases:  { grossINR: parseFloat(coinRow.gross_inr), commissionINR: parseFloat(coinRow.commission_inr) },
        walletEarnings: { grossINR: parseFloat(bfRow.gross_inr),   commissionINR: parseFloat(bfRow.commission_inr) },
      },
    });
  } catch (err) {
    console.error(`[referral/network-earnings]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});


// ── GET /api/referral/commission/history ───────────────────
// Paginated commission ledger for this referrer.
// Deleted accounts show as "Anonymous user" via the LEFT JOIN.
router.get('/commission/history', authenticate, async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page) || 1);
    const limit  = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const { rows } = await pgPool.query(`
      SELECT
        cl.id,
        cl.source_type,
        cl.gross_inr,
        cl.rate,
        cl.commission_inr,
        cl.tier_name,
        cl.credited_at,
        COALESCE(u.name, 'Anonymous user') AS referred_user_name
      FROM commission_ledger cl
      LEFT JOIN users u ON u.uuid = cl.referred_user_uuid
      WHERE cl.referrer_uuid = $1
      ORDER BY cl.credited_at DESC
      LIMIT $2 OFFSET $3
    `, [req.user.id, limit, offset]);

    const { rows: countRows } = await pgPool.query(
      'SELECT COUNT(*)::int AS total FROM commission_ledger WHERE referrer_uuid = $1',
      [req.user.id]
    );

    res.json({
      events: rows.map(r => ({
        id:            r.id,
        sourceType:    r.source_type,
        grossINR:      parseFloat(r.gross_inr),
        rate:          Math.round(parseFloat(r.rate) * 100),
        commissionINR: parseFloat(r.commission_inr),
        tierName:      r.tier_name,
        creditedAt:    r.credited_at,
        fromUser:      r.referred_user_name,
      })),
      pagination: {
        page,
        limit,
        total:      countRows[0].total,
        totalPages: Math.ceil(countRows[0].total / limit),
      },
    });
  } catch (err) {
    console.error(`[referral/commission/history]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/referral/commission/withdraw ─────────────────
// Request a commission payout.
// Balance is deducted atomically on request to prevent double-spending.
// Auto-approved if amount < AUTO_APPROVE_THRESHOLD; otherwise goes to pending.
router.post('/commission/withdraw', authenticate, async (req, res) => {
  const parsed = parseReferralWithdrawal(req.body, MIN_PAYOUT_INR);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { amountINR } = parsed;

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    // Atomically deduct from balance; fails if insufficient funds
    const { rows } = await client.query(`
      UPDATE referral_codes
         SET commission_balance_inr = commission_balance_inr - $1
       WHERE owner_uuid = $2
         AND commission_balance_inr >= $1
      RETURNING commission_balance_inr
    `, [amountINR, req.user.id]);

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Insufficient commission balance' });
    }

    const autoApproved = amountINR < runtimeConfig.COMMISSION_POLICY.AUTO_APPROVE_INR;

    const { rows: wdRows } = await client.query(`
      INSERT INTO commission_withdrawals
        (referrer_uuid, amount_inr, status, auto_approved, upi_id, bank_account, ifsc_code, source)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'earner')
      RETURNING id, status, requested_at
    `, [
      req.user.id,
      amountINR,
      autoApproved ? 'approved' : 'pending',
      autoApproved,
      parsed.upi,
      parsed.bank,
      parsed.ifsc,
    ]);

    await client.query('COMMIT');

    res.json({
      success:             true,
      withdrawal:          wdRows[0],
      remainingBalanceINR: parseFloat(rows[0].commission_balance_inr),
      message:             autoApproved
        ? 'Withdrawal approved – will be processed shortly.'
        : 'Withdrawal submitted for admin review.',
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      return res.status(409).json({ error: 'You already have a withdrawal awaiting review.' });
    }
    console.error(`[referral/commission/withdraw]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});


// NOTE: POST /api/referral/claim has been removed.
// Referral codes are now applied only at registration via POST /api/auth/register
// (field: referralCode). The ?ref= URL param on the signup page pre-fills this field.

// ── Payer referral wallet ──────────────────────────────────
// Payers who refer users earn INR commission into a separate wallet.
// They can withdraw it as cash or convert it to coins to spend on calls.

const { COIN_PACKS, activePacks } = require('../config/coinPacks');
const MIN_PAYER_PAYOUT_INR  = 100;  // minimum payer withdrawal

// GET /api/referral/payer/balance – payer's current referral INR wallet
router.get('/payer/balance', authenticate, async (req, res) => {
  try {
    const { rows } = await pgPool.query(
      `SELECT payer_referral_inr_balance FROM users WHERE uuid = $1`,
      [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    res.json({ balanceINR: parseFloat(rows[0].payer_referral_inr_balance) });
  } catch (err) {
    console.error('[referral/payer/balance]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/referral/payer/withdraw – cash out payer referral wallet
router.post('/payer/withdraw', authenticate, async (req, res) => {
  const parsed = parseReferralWithdrawal(req.body, MIN_PAYER_PAYOUT_INR);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { amountINR } = parsed;

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(`
      UPDATE users
         SET payer_referral_inr_balance = payer_referral_inr_balance - $1
       WHERE uuid = $2
         AND payer_referral_inr_balance >= $1
      RETURNING payer_referral_inr_balance
    `, [amountINR, req.user.id]);

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Insufficient referral balance' });
    }

    const autoApproved = amountINR < runtimeConfig.COMMISSION_POLICY.AUTO_APPROVE_INR;

    // source = 'payer' so an admin reject refunds payer_referral_inr_balance, not the code wallet.
    const { rows: wdRows } = await client.query(`
      INSERT INTO commission_withdrawals
        (referrer_uuid, amount_inr, status, auto_approved, upi_id, bank_account, ifsc_code, source)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'payer')
      RETURNING id, status, requested_at
    `, [
      req.user.id,
      amountINR,
      autoApproved ? 'approved' : 'pending',
      autoApproved,
      parsed.upi,
      parsed.bank,
      parsed.ifsc,
    ]);

    await client.query('COMMIT');

    res.json({
      success:             true,
      withdrawal:          wdRows[0],
      remainingBalanceINR: parseFloat(rows[0].payer_referral_inr_balance),
      message:             autoApproved
        ? 'Withdrawal approved – will be processed shortly.'
        : 'Withdrawal submitted for admin review.',
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      return res.status(409).json({ error: 'You already have a withdrawal awaiting review.' });
    }
    console.error('[referral/payer/withdraw]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/referral/payer/convert-to-coins
// Payer selects a coin pack; their referral INR balance pays the pack's full price.
// They receive the same coins + bonus as buying that pack normally.
router.post('/payer/convert-to-coins', authenticate, async (req, res) => {
  const { packId } = req.body || {};
  const pack = typeof packId === 'string' && Object.prototype.hasOwnProperty.call(COIN_PACKS, packId)
    ? COIN_PACKS[packId] : null;
  if (!pack || pack.active === false) {
    return res.status(400).json({
      error: 'Invalid pack. Provide a valid packId.',
      validPacks: activePacks().map(([id, p]) => ({
        id, label: p.label, priceINR: p.inr / 100, coins: p.coins + (p.bonus || 0),
      })),
    });
  }

  const amountINR    = pack.inr / 100;                    // pack price in rupees
  const coinsToCredit = pack.coins + (pack.bonus || 0);   // same coins as buying normally

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const { rows: deductRows } = await client.query(`
      UPDATE users
         SET payer_referral_inr_balance = payer_referral_inr_balance - $1
       WHERE uuid = $2
         AND payer_referral_inr_balance >= $1
      RETURNING payer_referral_inr_balance
    `, [amountINR, req.user.id]);

    if (deductRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Insufficient referral balance. This pack requires ₹${amountINR}.`,
      });
    }

    const { rows: coinRows } = await client.query(`
      UPDATE users
         SET coin_balance    = coin_balance + $1,
             coins_expire_at = NOW() + INTERVAL '90 days'
       WHERE uuid = $2
      RETURNING coin_balance
    `, [coinsToCredit, req.user.id]);
    if (!coinRows.length) throw new Error('User not found while crediting referral coins');

    const { rows: ledgerRows } = await client.query(`
      INSERT INTO coin_ledger (user_uuid, change, reason, balance_after, created_at)
      VALUES ($1, $2, $3, $4, NOW())
      RETURNING id
    `, [req.user.id, coinsToCredit, `referral_to_coins:${packId}`, coinRows[0].coin_balance]);
    // A coin lot gives these coins the same 90-day expiry/FIFO bookkeeping as purchased coins
    // (premium chat and VIP spend allocate from coin_lots).
    await client.query(
      `INSERT INTO coin_lots(user_uuid, original_coins, remaining_coins, purchased_at, expires_at, source_reference)
       VALUES($1,$2,$2,NOW(),NOW() + INTERVAL '90 days',$3)`,
      [req.user.id, coinsToCredit, `referral_to_coins:${ledgerRows[0].id}`]
    );

    await client.query('COMMIT');

    res.json({
      success:             true,
      packLabel:           pack.label,
      coinsAdded:          coinsToCredit,
      paidINR:             amountINR,
      newCoinBalance:      coinRows[0].coin_balance,
      remainingBalanceINR: parseFloat(deductRows[0].payer_referral_inr_balance),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[referral/payer/convert-to-coins]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

module.exports = router;
