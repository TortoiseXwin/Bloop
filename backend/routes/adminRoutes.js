'use strict';

// Admin Routes — referral & commission management, earner tier assignment.
// Protected by named admin accounts with roles + TOTP (ADMIN_ACCOUNTS) or the shared env login; see middleware/adminAuth.js.
// Mount at /api/admin in server.js.

const express = require('express');
const router  = express.Router();
const { runDailyCommission } = require('../services/commissionService');
const withdrawalService = require('../services/withdrawalService');
const { restoreWithdrawal } = require('../services/earnerMinutesService');
const emailService      = require('../services/emailService');
const pushService       = require('../services/pushService');
const fieldCrypto       = require('../utils/fieldCrypto');
const mm                = require('../services/matchmakingService');

const crypto = require('crypto');

// Constant-time compare so the key can't be recovered byte-by-byte from response timing.
const isSuperAdmin = (req) => {
  const key = process.env.SUPER_ADMIN_KEY;
  const sent = req.headers['x-super-admin-key'];
  if (!key || typeof sent !== 'string') return false;
  const a = crypto.createHash('sha256').update(sent).digest();
  const b = crypto.createHash('sha256').update(key).digest();
  return crypto.timingSafeEqual(a, b);
};

// CSV cell: quote, escape quotes, and neutralise leading = + - @ so user-supplied text
// (names, flag reasons) can't run as a spreadsheet formula when the export is opened.
const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

// Basic-auth username of the caller (requireAdmin has already verified the credentials).
const adminActor = (req) => {
  if (req.admin?.user) return String(req.admin.user).slice(0, 100);
  const decoded = Buffer.from(String(req.headers.authorization || '').slice(6), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  return (colon > 0 ? decoded.slice(0, colon) : decoded).slice(0, 100) || 'admin';
};

// Audit row for every money / KYC / compliance action: who, as super-admin or not, and why.
async function recordAdminAction(db, req, { action, targetType, targetId, reason = null, details = null }) {
  await db.query(
    `INSERT INTO admin_actions (admin_user, super_admin, action, target_type, target_id, reason, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [adminActor(req), !!isSuperAdmin(req), action, targetType, String(targetId), reason,
     details ? JSON.stringify(details) : null]
  );
}

// For actions that already took effect (or cannot be rolled back with the audit row): a failed audit write is
// logged loudly instead of turning a successful action into an error response.
async function recordAdminActionLogged(req, entry) {
  try {
    await recordAdminAction(pgPool, req, entry);
  } catch (err) {
    console.error('[audit] admin action NOT recorded:', entry.action, entry.targetId, err.message);
  }
}

// Required free-text justification. Sends the 400 itself and returns null when missing.
function requireReason(req, res, field = 'reason') {
  const value = typeof req.body?.[field] === 'string' ? req.body[field].trim() : '';
  if (value.length < 3 || value.length > 500) {
    res.status(400).json({ error: `${field} is required (3–500 characters)` });
    return null;
  }
  return value;
}

const optionalNote = (req) => (typeof req.body?.note === 'string' && req.body.note.trim()
  ? req.body.note.trim().slice(0, 500) : null);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PAN / bank / UPI may be stored encrypted (fieldCrypto); every read here goes through dec() first.
const dec = (v) => {
  try { return fieldCrypto.decryptField(v); } catch { return null; }
};

// List views and exports never carry full payout destinations or PAN.
const maskUpi = (upi) => {
  upi = dec(upi);
  if (!upi) return null;
  const [handle, domain] = String(upi).split('@');
  return domain ? `${handle.slice(0, 2)}****@${domain}` : `${handle.slice(0, 2)}****`;
};
const maskAcct = (acct) => { acct = dec(acct); return acct ? `****${String(acct).slice(-4)}` : null; };
const maskPan  = (pan)  => { pan = dec(pan);   return pan ? `******${String(pan).slice(-4)}`  : null; };

const WITHDRAWAL_STATUSES = ['pending', 'processing', 'paid', 'failed', 'rejected', 'cancelled'];
const COMMISSION_WD_STATUSES = ['pending', 'approved', 'paid', 'rejected'];
const { VALID_TIERS, EARNER_TIERS, PAYER_RATES, DEFAULT_TIER } = require('../config/earnerTiers');
const { COIN_PACKS, PACK_TAGS } = require('../config/coinPacks');
const runtimeConfig = require('../services/runtimeConfig');
const presence = require('../services/presence');
const pcs = require('../services/premiumChatService');
const { requireAdmin } = require('../middleware/adminAuth');
const { revokeAllSessions } = require('../services/sessionStore');

let pgPool, redisClient, queryLog, io = null;
router.setDependencies = (pool, redis, log, socketIo) => { pgPool = pool; redisClient = redis; queryLog = log; io = socketIo || null; };

router.use(requireAdmin);

// Role gate (named accounts, ADMIN_ACCOUNTS): super = everything; viewer = read-only; finance = money/KYC; support = users/safety.
// The shared env login is always 'super'. PAN reveals need super or finance.
const FINANCE_PATH = /^\/(withdrawals|commission-withdrawals|commission\/reports|users\/[^/]+\/kyc)(\/|$)/;
// GETs that return full payout destinations or PAN without a ?reveal flag: finance (and super) only.
const SENSITIVE_GET_PATH = /^\/(commission-withdrawals\/[^/]+\/payout-details|reports\/tds-quarterly)\/?$/;
const SUPPORT_PATH = /^\/(users\/[^/]+\/(ban|voice-intro)|reports\/\d+|gender-investigations|gender-appeals|voice-intros|referral-codes|earners\/[^/]+\/(tier|premium-messages))/;
router.use((req, res, next) => {
  const role = req.admin?.role || 'super';
  if (role === 'super') return next();
  if (req.query.reveal === 'true' && role !== 'finance') return res.status(403).json({ error: 'Your admin role cannot reveal sensitive fields' });
  if (req.method === 'GET' && SENSITIVE_GET_PATH.test(req.path) && role !== 'finance') {
    return res.status(403).json({ error: 'Your admin role cannot view sensitive payout or tax data' });
  }
  if (req.method === 'GET') return next();
  if (role === 'finance' && FINANCE_PATH.test(req.path)) return next();
  if (role === 'support' && SUPPORT_PATH.test(req.path)) return next();
  return res.status(403).json({ error: `The '${role}' admin role cannot do this` });
});

// ── GET /api/admin/whoami ──────────────────────────────────────────────
// Lets the admin UI show who is signed in and whether super-admin actions are available.
router.get('/whoami', (req, res) => {
  res.json({
    admin:                 adminActor(req),
    role:                  req.admin?.role || 'super',
    super_admin:           !!isSuperAdmin(req),
    super_admin_configured: !!process.env.SUPER_ADMIN_KEY,
  });
});

// ── GET /api/admin/referrals ───────────────────────────────────────────
// All referrers with their network size, total gross INR, and commission balance.
// Supports ?page, ?limit, ?search (name/email)
router.get('/referrals', async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const search = req.query.search ? `%${req.query.search}%` : null;

    const { rows } = await pgPool.query(`
      SELECT
        u.id,
        u.name,
        u.email,
        u.created_at,
        rc.code,
        rc.uses                                   AS referral_count,
        rc.commission_balance_inr,
        rc.is_active,
        -- Separate subqueries: joining both tables in one GROUP BY multiplied the ledger sums
        -- by the number of withdrawal rows.
        COALESCE(cl.total_gross_inr, 0)           AS total_gross_inr,
        COALESCE(cl.total_commission_inr, 0)      AS total_commission_earned_inr,
        COALESCE(cw.pending_withdrawals, 0)       AS pending_withdrawals
      FROM referral_codes rc
      JOIN users u ON u.uuid = rc.owner_uuid
      LEFT JOIN (
        SELECT referrer_uuid, SUM(gross_inr) AS total_gross_inr, SUM(commission_inr) AS total_commission_inr
          FROM commission_ledger GROUP BY referrer_uuid
      ) cl ON cl.referrer_uuid = rc.owner_uuid
      LEFT JOIN (
        SELECT referrer_uuid, COUNT(*)::int AS pending_withdrawals
          FROM commission_withdrawals WHERE status IN ('pending', 'approved') GROUP BY referrer_uuid
      ) cw ON cw.referrer_uuid = rc.owner_uuid
      WHERE ($1::text IS NULL OR u.name ILIKE $1 OR u.email ILIKE $1)
      ORDER BY rc.uses DESC, total_gross_inr DESC
      LIMIT $2 OFFSET $3
    `, [search, limit, offset]);

    const { rows: countRows } = await pgPool.query(`
      SELECT COUNT(*)::int AS total FROM referral_codes rc
      JOIN users u ON u.uuid = rc.owner_uuid
      WHERE ($1::text IS NULL OR u.name ILIKE $1 OR u.email ILIKE $1)
    `, [search]);

    res.json({
      referrers: rows.map(r => ({
        ...r,
        commissionBalanceINR:     parseFloat(r.commission_balance_inr),
        totalGrossINR:            parseFloat(r.total_gross_inr),
        totalCommissionEarnedINR: parseFloat(r.total_commission_earned_inr),
      })),
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[admin/referrals]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/admin/referrals/:code ─────────────────────────────────────
// Full network for a specific referral code (the members list + commission events).
router.get('/referrals/:code', async (req, res) => {
  try {
    const code = req.params.code.toUpperCase();

    const { rows: codeRows } = await pgPool.query(`
      SELECT rc.code, rc.uses, rc.commission_balance_inr, rc.is_active,
             u.uuid AS owner_uuid, u.name AS owner_name, u.email AS owner_email
        FROM referral_codes rc
        JOIN users u ON u.uuid = rc.owner_uuid
       WHERE rc.code = $1
    `, [code]);

    if (codeRows.length === 0) return res.status(404).json({ error: 'Code not found' });
    const rc = codeRows[0];

    // Members
    const { rows: members } = await pgPool.query(`
      SELECT u.id, u.name, u.email, u.created_at AS joined_at, u.account_status,
             COALESCE((SELECT SUM(cl.change) FROM coin_ledger cl
                        WHERE cl.user_uuid = u.uuid AND cl.reason LIKE 'purchase:%'), 0)                    AS coins_purchased,
             COALESCE((SELECT SUM(bl.change) FROM wallet_ledger bl
                        WHERE bl.user_uuid = u.uuid AND bl.change > 0 AND bl.reason <> 'withdrawal'), 0)  AS earnings_total,
             COALESCE((SELECT SUM(cm.commission_inr) FROM commission_ledger cm
                        WHERE cm.referred_user_uuid = u.uuid AND cm.referrer_uuid = $2), 0)               AS commission_generated_inr
        FROM users u
       WHERE u.referred_by_code = $1
       ORDER BY u.created_at DESC
    `, [code, rc.owner_uuid]);

    res.json({
      referrer: {
        id:                   rc.owner_uuid,
        name:                 rc.owner_name,
        email:                rc.owner_email,
        code:                 rc.code,
        uses:                 rc.uses,
        commissionBalanceINR: parseFloat(rc.commission_balance_inr),
        isActive:             rc.is_active,
      },
      members: members.map(m => ({
        ...m,
        coinsPurchased:         Number(m.coins_purchased),
        earningsTotal:          Number(m.earnings_total),
        commissionGeneratedINR: parseFloat(m.commission_generated_inr),
      })),
    });
  } catch (err) {
    console.error('[admin/referrals/:code]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/admin/referral-codes/:code/toggle ───────────────────────
// Activate or deactivate a referral code.
// Deactivated codes: existing members keep their commission; no new referrals accepted.
router.patch('/referral-codes/:code/toggle', async (req, res) => {
  const client = await pgPool.connect();
  try {
    const code = req.params.code.toUpperCase();
    await client.query('BEGIN');
    const { rows } = await client.query(`
      UPDATE referral_codes
         SET is_active = NOT is_active
       WHERE code = $1
      RETURNING code, is_active, owner_uuid
    `, [code]);

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Code not found' });
    }
    await recordAdminAction(client, req, {
      action: 'referral_code_toggle', targetType: 'referral_code', targetId: rows[0].code,
      details: { is_active: rows[0].is_active, owner: rows[0].owner_uuid },
    });
    await client.query('COMMIT');
    res.json({ code: rows[0].code, isActive: rows[0].is_active, ownerId: rows[0].owner_uuid });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/referral-codes/:code/toggle]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── GET /api/admin/commission-withdrawals ──────────────────────────────
// All withdrawal requests. Filter by ?status=pending|approved|rejected|paid
router.get('/commission-withdrawals', async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const status = req.query.status || null;
    if (status && !COMMISSION_WD_STATUSES.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${COMMISSION_WD_STATUSES.join(', ')}` });
    }

    const { rows } = await pgPool.query(`
      SELECT
        cw.id, cw.amount_inr, cw.status, cw.auto_approved, cw.source,
        cw.upi_id, cw.bank_account, cw.ifsc_code,
        cw.admin_note, cw.requested_at, cw.processed_at,
        u.uuid AS referrer_uuid, u.name AS referrer_name, u.email AS referrer_email
      FROM commission_withdrawals cw
      JOIN users u ON u.uuid = cw.referrer_uuid
      WHERE ($1::text IS NULL OR cw.status = $1)
      ORDER BY cw.requested_at DESC
      LIMIT $2 OFFSET $3
    `, [status, limit, offset]);

    const { rows: countRows } = await pgPool.query(
      'SELECT COUNT(*)::int AS total FROM commission_withdrawals WHERE ($1::text IS NULL OR status = $1)',
      [status]
    );

    res.json({
      withdrawals: rows.map(r => ({
        ...r,
        upi_id:       maskUpi(r.upi_id),
        bank_account: maskAcct(r.bank_account),
        amountINR:    parseFloat(r.amount_inr),
      })),
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[admin/commission-withdrawals]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/admin/commission-withdrawals/:id/payout-details ───────────
// Full UPI / bank details for one row — needed to pay it manually. Every read is audited.
router.get('/commission-withdrawals/:id/payout-details', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  try {
    const { rows } = await pgPool.query(
      `SELECT id, amount_inr, status, source, upi_id, bank_account, ifsc_code
         FROM commission_withdrawals WHERE id = $1`,
      [id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Withdrawal not found' });
    await recordAdminAction(pgPool, req, {
      action: 'commission_withdrawal_view_details', targetType: 'commission_withdrawal', targetId: id,
    });
    res.json({ ...rows[0], upi_id: dec(rows[0].upi_id), bank_account: dec(rows[0].bank_account), amountINR: parseFloat(rows[0].amount_inr) });
  } catch (err) {
    console.error('[admin/commission-withdrawals/:id/payout-details]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/admin/commission-withdrawals/:id/approve ────────────────
// Mark a withdrawal as paid (admin paid it out manually). Balance was already deducted at
// request time. Works for 'pending' rows and for small rows auto-set to 'approved'.
router.patch('/commission-withdrawals/:id/approve', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  const note = optionalNote(req);

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`
      UPDATE commission_withdrawals
         SET status = 'paid', processed_at = NOW(), admin_note = $2
       WHERE id = $1 AND status IN ('pending', 'approved')
      RETURNING id, status, amount_inr, referrer_uuid, source
    `, [id, note]);

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found or not awaiting payout' });
    }
    await recordAdminAction(client, req, {
      action: 'commission_withdrawal_mark_paid', targetType: 'commission_withdrawal', targetId: id,
      reason: note, details: { amount_inr: rows[0].amount_inr, source: rows[0].source },
    });
    await client.query('COMMIT');
    res.json({ success: true, withdrawal: { ...rows[0], amountINR: parseFloat(rows[0].amount_inr) } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/commission-withdrawals/:id/approve]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── PATCH /api/admin/commission-withdrawals/:id/reject ─────────────────
// Reject a pending/approved withdrawal and refund the wallet it was drawn from:
// source 'payer' → users.payer_referral_inr_balance, otherwise referral_codes.commission_balance_inr.
router.patch('/commission-withdrawals/:id/reject', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  const note = optionalNote(req);

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const { rows: locked } = await client.query(
      `SELECT id, amount_inr, referrer_uuid, source, status
         FROM commission_withdrawals WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (locked.length === 0 || !['pending', 'approved'].includes(locked[0].status)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found or not awaiting payout' });
    }
    const cw = locked[0];

    await client.query(
      `UPDATE commission_withdrawals SET status = 'rejected', processed_at = NOW(), admin_note = $2 WHERE id = $1`,
      [id, note]
    );

    // Refund the balance it was deducted from
    const refund = cw.source === 'payer'
      ? await client.query(
          `UPDATE users SET payer_referral_inr_balance = payer_referral_inr_balance + $1 WHERE uuid = $2`,
          [cw.amount_inr, cw.referrer_uuid])
      : await client.query(
          `UPDATE referral_codes SET commission_balance_inr = commission_balance_inr + $1 WHERE owner_uuid = $2`,
          [cw.amount_inr, cw.referrer_uuid]);
    if (refund.rowCount === 0) throw new Error(`Refund target missing for commission withdrawal ${id}`);

    await recordAdminAction(client, req, {
      action: 'commission_withdrawal_reject', targetType: 'commission_withdrawal', targetId: id,
      reason: note, details: { amount_inr: cw.amount_inr, source: cw.source, previous_status: cw.status },
    });

    await client.query('COMMIT');
    res.json({ success: true, refundedINR: parseFloat(cw.amount_inr), refundedTo: cw.source === 'payer' ? 'payer_wallet' : 'commission_wallet' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/commission-withdrawals/:id/reject]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── POST /api/admin/commission/settle ──────────────────────────────────
// Manually trigger the commission batch (instead of waiting for the nightly run).
router.post('/commission/settle', async (req, res) => {
  try {
    await recordAdminAction(pgPool, req, { action: 'commission_settle', targetType: 'job', targetId: 'commission' });
    await runDailyCommission();
    res.json({ success: true, message: 'Commission settlement run completed.' });
  } catch (err) {
    console.error('[admin/commission/settle]', err.message);
    res.status(500).json({ error: 'Settlement failed', detail: err.message });
  }
});

// ── GET /api/admin/earner-tiers ────────────────────────────────────────
// List all defined earner tiers and their rates (for admin UI reference).
router.get('/earner-tiers', (req, res) => {
  const tiers = VALID_TIERS.map(name => ({
    name,
    ...EARNER_TIERS[name],
    payerAudioCoinsPerMin: PAYER_RATES.audio,
    payerVideoCoinsPerMin: PAYER_RATES.video,
    earnerRateINR:  (EARNER_TIERS[name].earnerPaisePerMin / 100).toFixed(2),
  }));
  res.json({ tiers });
});

// ── PATCH /api/admin/earners/:userId/tier ──────────────────────────────
// Assign an earner tier to a user. Only Bloop admins can do this.
router.patch('/earners/:userId/tier', async (req, res) => {
  const userId = req.params.userId;
  const { tier } = req.body;

  if (!VALID_TIERS.includes(tier)) {
    return res.status(400).json({ error: `Invalid tier. Valid values: ${VALID_TIERS.join(', ')}` });
  }
  if (!UUID_RE.test(userId)) return res.status(400).json({ error: 'userId must be a user uuid' });
  const tierReason = requireReason(req, res);
  if (!tierReason) return;

  try {
    // One transaction: the tier change, its history row and the audit entry succeed or fail together.
    // Setting tier_effective_at and writing earner_tier_history (change_type 'admin_override') keeps the
    // earner's tier page and history consistent with automatic promotions and demotions.
    let rows;
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const { rows: current } = await client.query('SELECT earner_tier FROM users WHERE uuid = $1 FOR UPDATE', [userId]);
      if (current.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'User not found' });
      }
      const previousTier = current[0].earner_tier || DEFAULT_TIER;
      if (previousTier === tier) {
        await client.query('ROLLBACK');
        return res.json({ success: true, unchanged: true, tierConfig: EARNER_TIERS[tier] });
      }
      ({ rows } = await client.query(
        `UPDATE users SET earner_tier = $1, tier_effective_at = NOW() WHERE uuid = $2
         RETURNING id, name, email, earner_tier, premium_messages, premium_messages_forced_off,
                   premium_messages_forced_off_until, account_status`,
        [tier, userId]
      ));
      await client.query(
        `INSERT INTO earner_tier_history (earner_uuid, previous_tier, new_tier, change_type, reason, source)
         VALUES ($1, $2, $3, 'admin_override', $4, 'admin')`,
        [userId, previousTier, tier, tierReason]
      );
      await recordAdminAction(client, req, {
        action: 'earner_tier_change', targetType: 'user', targetId: userId, reason: tierReason, details: { tier, previousTier },
      });
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
    // Invalidate Redis premium state cache — tier change may affect eligibility.
    await pcs.invalidateEarnerPremiumCache(redisClient, userId).catch(() => {});

    // Emit real-time status update if the tier change affects premium eligibility.
    try {
      const { rows: ioModule } = await pgPool.query(
        `SELECT DISTINCT payer_uuid FROM premium_chat_threads WHERE earner_uuid = $1`,
        [userId]
      );
      const payerIds = ioModule.map(r => r.payer_uuid);
      const { effectiveEnabled, reasonCode } = pcs.resolveEarnerEffectiveState(rows[0]);
      const statusPayload = {
        earner_uuid:       userId,
        effective_enabled: effectiveEnabled,
        stored_toggle_enabled: rows[0].premium_messages,
        forced_off:        rows[0].premium_messages_forced_off,
        cost_coins:        runtimeConfig.PREMIUM_MSG.COINS_PER_MSG,
        cost_paise:        runtimeConfig.PREMIUM_MSG.COINS_PER_MSG * runtimeConfig.COIN_VALUE.PAISE_PER_COIN,
        effective_at:      new Date().toISOString(),
        reason_code:       reasonCode,
      };
      require('../emitter').emitPremiumStatusUpdated(userId, payerIds, statusPayload);
    } catch { /* non-fatal */ }

    res.json({
      success: true,
      user: { id: rows[0].id, name: rows[0].name, email: rows[0].email, earner_tier: rows[0].earner_tier },
      tierConfig: EARNER_TIERS[tier],
    });
  } catch (err) {
    console.error('[admin/earners/:userId/tier]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/admin/earners ─────────────────────────────────────────────
// List earners with their tier, balance, 30-day earnings and account status.
// `uuid` is what the tier-change route needs; `earnings_30d_inr` is wallet credits (calls, chat, conversions)
// from the last 30 days, excluding refunds of cancelled withdrawals.
router.get('/earners', async (req, res) => {
  const page   = Math.max(1, parseInt(req.query.page)  || 1);
  const limit  = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
  const offset = (page - 1) * limit;
  const tier   = VALID_TIERS.includes(req.query.tier) ? req.query.tier : null;
  // Escape LIKE wildcards so searching "50%" or "a_b" matches literally.
  const search = req.query.search ? `%${String(req.query.search).replace(/[\\%_]/g, '\\$&')}%` : null;

  try {
    const { rows } = await pgPool.query(`
      SELECT
        u.id, u.uuid, u.name, u.email,
        u.earner_tier AS tier,
        ROUND(u.earner_wallet_paise::NUMERIC / 100, 2) AS balance_inr,
        ROUND(COALESCE((
          SELECT SUM(l.change) FROM earner_wallet_ledger l
           WHERE l.user_uuid = u.uuid AND l.change > 0
             AND l.created_at >= NOW() - INTERVAL '30 days'
             AND l.reason NOT IN ('withdrawal_refund', 'withdrawal_cancelled')
        ), 0)::NUMERIC / 100, 2) AS earnings_30d_inr,
        COALESCE(u.account_status, 'active') AS account_status
      FROM users u
      WHERE u.is_earner
        AND ($1::text IS NULL OR u.earner_tier = $1)
        AND ($2::text IS NULL OR u.name ILIKE $2 OR u.email ILIKE $2)
      ORDER BY u.earner_wallet_paise DESC, u.id
      LIMIT $3 OFFSET $4
    `, [tier, search, limit, offset]);

    const { rows: countRows } = await pgPool.query(`
      SELECT COUNT(*)::int AS total FROM users
       WHERE is_earner
         AND ($1::text IS NULL OR earner_tier = $1)
         AND ($2::text IS NULL OR name ILIKE $2 OR email ILIKE $2)
    `, [tier, search]);

    res.json({
      earners: rows,
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[admin/earners]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/admin/withdrawals ─────────────────────────────────────────
// Filters: ?status ?payout_type ?flagged=true ?str_unfiled=true ?amount_gt
router.get('/withdrawals', async (req, res) => {
  const page       = Math.max(1, parseInt(req.query.page)  || 1);
  const limit      = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
  const offset     = (page - 1) * limit;
  const status     = req.query.status || null;
  const payoutType = ['daily', 'weekly'].includes(req.query.payout_type) ? req.query.payout_type : null;
  const flagged    = req.query.flagged     === 'true';
  const strUnfiled = req.query.str_unfiled === 'true';
  const amountGt   = req.query.amount_gt   ? parseInt(req.query.amount_gt) : null;
  if (status && !WITHDRAWAL_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${WITHDRAWAL_STATUSES.join(', ')}` });
  }
  if (amountGt !== null && !Number.isFinite(amountGt)) {
    return res.status(400).json({ error: 'amount_gt must be an integer (paise)' });
  }

  try {
    const { rows } = await pgPool.query(
      `SELECT
         wr.id, wr.amount_paise, wr.amount_inr, wr.net_amount_inr,
         wr.payout_type, wr.fee_paise, wr.tds_deducted_paise, wr.status,
         wr.upi_id, wr.bank_account, wr.ifsc_code, wr.account_holder_name,
         wr.hold_until, wr.flagged_for_review, wr.flagged_reason,
         wr.flag_reviewed_by, wr.flag_reviewed_at, wr.flag_review_note,
         wr.utr_reference, wr.utr_filed_at,
         wr.razorpay_payout_id,
         wr.admin_note, wr.created_at, wr.paid_at, wr.failed_at,
         u.uuid AS earner_uuid, u.name AS earner_name, u.email AS earner_email,
         u.earner_tier, u.kyc_status, u.account_status
       FROM withdrawal_requests wr
       JOIN users u ON u.uuid = wr.user_uuid
      WHERE ($1::text IS NULL OR wr.status = $1)
        AND ($2::text IS NULL OR wr.payout_type = $2)
        AND ($3::boolean IS FALSE OR wr.flagged_for_review = TRUE)
        AND ($4::boolean IS FALSE OR (wr.flagged_for_review = TRUE AND wr.utr_reference IS NULL))
        AND ($5::int    IS NULL   OR wr.amount_paise > $5)
      ORDER BY wr.created_at DESC
      LIMIT $6 OFFSET $7`,
      [status, payoutType, flagged, strUnfiled, amountGt, limit, offset]
    );

    const { rows: countRows } = await pgPool.query(
      `SELECT COUNT(*)::int AS total FROM withdrawal_requests wr
        WHERE ($1::text IS NULL OR wr.status = $1)
          AND ($2::text IS NULL OR wr.payout_type = $2)
          AND ($3::boolean IS FALSE OR wr.flagged_for_review = TRUE)
          AND ($4::boolean IS FALSE OR (wr.flagged_for_review = TRUE AND wr.utr_reference IS NULL))
          AND ($5::int    IS NULL   OR wr.amount_paise > $5)`,
      [status, payoutType, flagged, strUnfiled, amountGt]
    );

    res.json({
      withdrawals: rows.map(r => ({ ...r, upi_id: maskUpi(r.upi_id), bank_account: maskAcct(r.bank_account) })),
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[admin/withdrawals]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/admin/withdrawals/:id/approve ───────────────────────────
// Initiates a real Razorpay payout. ?force=true (with X-Super-Admin-Key) bypasses
// hold_until and flagged_for_review guards.
router.patch('/withdrawals/:id/approve', async (req, res) => {
  const id    = parseInt(req.params.id);
  const force = req.query.force === 'true';
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT wr.*, u.kyc_status
         FROM withdrawal_requests wr
         JOIN users u ON u.uuid = wr.user_uuid
        WHERE wr.id = $1
        FOR UPDATE`,
      [id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found' });
    }
    const wr = rows[0];

    if (wr.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Cannot approve — status is '${wr.status}'` });
    }
    if (wr.kyc_status !== 'verified') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Earner KYC not verified' });
    }
    if (wr.hold_until && new Date(wr.hold_until) > new Date()) {
      if (!force || !isSuperAdmin(req)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Payout is in cooling period', hold_until: wr.hold_until });
      }
    }
    if (wr.flagged_for_review) {
      if (!force || !isSuperAdmin(req)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Payout is flagged for PMLA review. Resolve flag first.' });
      }
    }

    // Payouts at or above PAYOUT_DUAL_APPROVAL_PAISE need two different admins (0 / unset = off)
    const dualAt = parseInt(process.env.PAYOUT_DUAL_APPROVAL_PAISE || '0', 10);
    if (dualAt > 0 && Number(wr.amount_paise) >= dualAt) {
      const { rows: firsts } = await client.query(
        `SELECT admin_user FROM admin_actions
          WHERE action = 'withdrawal_first_approval' AND target_type = 'withdrawal' AND target_id = $1`,
        [String(id)]
      );
      const me = adminActor(req);
      if (!firsts.some(f => f.admin_user !== me)) {
        if (!firsts.some(f => f.admin_user === me)) {
          await recordAdminAction(client, req, {
            action: 'withdrawal_first_approval', targetType: 'withdrawal', targetId: id, reason: optionalNote(req),
          });
        }
        await client.query('COMMIT');
        return res.status(202).json({
          needs_second_approval: true,
          message: 'First approval recorded. A different admin must approve this payout to release it.',
        });
      }
    }

    // Same atomic eligibility claim the batches use (withdrawalService.claimForPayout): KYC, account
    // status, ban and gender suspension are re-checked in the UPDATE itself. A forced super-admin
    // approval may override only the hold window and the review flag — never eligibility.
    const overrideGuards = force && isSuperAdmin(req);
    const claim = await client.query(
      `UPDATE withdrawal_requests wr SET status = 'processing'
         FROM users u
        WHERE wr.id = $1 AND wr.status = 'pending' AND u.uuid = wr.user_uuid
          AND u.kyc_status = 'verified'
          AND COALESCE(u.account_status, 'active') = 'active'
          AND (u.banned_until IS NULL OR u.banned_until <= NOW())
          AND COALESCE(u.gender_suspended, FALSE) = FALSE
          AND ($2::boolean OR ((wr.hold_until IS NULL OR wr.hold_until <= NOW()) AND wr.flagged_for_review = FALSE))
      RETURNING wr.id`,
      [id, overrideGuards]
    );
    if (claim.rowCount !== 1) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Earner is not eligible for payout right now (KYC, account status, ban or suspension). Review the account, then reject or retry.',
        code: 'PAYOUT_NOT_ELIGIBLE',
      });
    }
    await recordAdminAction(client, req, {
      action: 'withdrawal_approve', targetType: 'withdrawal', targetId: id, reason: optionalNote(req),
      details: { force, flagged: wr.flagged_for_review, held: !!(wr.hold_until && new Date(wr.hold_until) > new Date()) },
    });
    await client.query('COMMIT');

    let payoutSubmitted = false;
    try {
      const { payout_id, fund_account_id } = await withdrawalService.initiatePayout(wr);
      payoutSubmitted = true;
      await pgPool.query(
        `UPDATE withdrawal_requests
            SET razorpay_payout_id = $1, razorpay_fund_account_id = $2,
                admin_note = $3
          WHERE id = $4`,
        [payout_id, fund_account_id, optionalNote(req), id]
      );
      res.json({ success: true, payout_id, fund_account_id });
    } catch (payoutErr) {
      const summary = withdrawalService.rzpErrorSummary(payoutErr);
      console.error('[admin/withdrawals/:id/approve] Razorpay error:', summary);
      const outcome = await withdrawalService.settlePayoutError(id, payoutErr, payoutSubmitted);
      res.status(502).json({
        error: outcome === 'failed'
          ? 'RazorpayX rejected the payout — withdrawal marked failed and refunded to the earner'
          : outcome === 'processing'
            ? 'Payout outcome unknown — left in processing; use "Check status" before resolving'
            : 'Payout gateway error — nothing was submitted; withdrawal returned to pending',
        status: outcome,
        detail: summary,
      });
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/withdrawals/:id/approve]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── PATCH /api/admin/withdrawals/:id/reject ────────────────────────────
// Reject and refund the balance back to the earner.
router.patch('/withdrawals/:id/reject', async (req, res) => {
  if (!Number.isInteger(parseInt(req.params.id))) return res.status(400).json({ error: 'id must be an integer' });
  const note = optionalNote(req);
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT wr.id, wr.amount_paise, wr.user_uuid, wr.minutes_snapshot,
              u.name, u.email, wr.amount_inr
         FROM withdrawal_requests wr
         JOIN users u ON u.uuid = wr.user_uuid
        WHERE wr.id = $1 AND wr.status = 'pending'
        FOR UPDATE OF wr`,
      [parseInt(req.params.id)]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Not found or already processed' });
    }
    const wr = rows[0];

    await client.query(
      `UPDATE withdrawal_requests SET status = 'rejected', rejected_at = NOW(), admin_note = $1 WHERE id = $2`,
      [note, wr.id]
    );

    // Give back the snapshotted minutes + cash portion — not the paise total into the wallet,
    // which would turn tier-valued minutes into fixed cash at the old rate.
    await restoreWithdrawal(client, { withdrawalId: wr.id, earnerId: wr.user_uuid, minutesSnapshot: wr.minutes_snapshot });
    await recordAdminAction(client, req, {
      action: 'withdrawal_reject', targetType: 'withdrawal', targetId: wr.id, reason: note,
      details: { amount_paise: wr.amount_paise },
    });

    await client.query('COMMIT');

    setImmediate(() => {
      pushService.sendPush(
        wr.user_uuid, 'withdrawal_rejected',
        'Payout not approved', 'Your payout request was not approved. Amount returned to wallet.'
      ).catch(() => {});
      emailService.sendWithdrawalRejectedEmail(
        wr.email, wr.name, wr.amount_paise / 100, note
      ).catch(() => {});
    });

    res.json({ success: true, refunded_paise: wr.amount_paise, refunded_inr: (wr.amount_paise / 100).toFixed(2) });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/withdrawals/:id/reject]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── POST /api/admin/withdrawals/:id/sync-status ────────────────────────
// Polls RazorpayX (fetch payout) and applies the result like the webhook would:
// processed → paid, failed/rejected/reversed/cancelled → failed + refund, in-flight → unchanged.
router.post('/withdrawals/:id/sync-status', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  try {
    const result = await withdrawalService.syncPayoutStatus(id);
    if (result.notFound) return res.status(404).json({ error: 'Withdrawal not found' });
    await recordAdminAction(pgPool, req, {
      action: 'withdrawal_sync_status', targetType: 'withdrawal', targetId: id,
      details: { gateway_status: result.gateway_status, status: result.status },
    });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[admin/withdrawals/:id/sync-status]', withdrawalService.rzpErrorSummary(err));
    res.status(502).json({
      error: err.referenceMismatch ? err.message : 'Could not fetch the payout from RazorpayX',
      detail: withdrawalService.rzpErrorSummary(err),
    });
  }
});

// ── PATCH /api/admin/withdrawals/:id/mark-paid ─────────────────────────
// Body: { reason } — resolve a stuck 'processing' row the admin confirmed as paid
// (RazorpayX dashboard / bank statement). Balance was already deducted at request time.
router.patch('/withdrawals/:id/mark-paid', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  const reason = requireReason(req, res);
  if (!reason) return;

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT wr.id, wr.status, wr.user_uuid, wr.amount_paise, wr.fee_paise, wr.tds_deducted_paise,
              wr.razorpay_payout_id, u.name, u.email
         FROM withdrawal_requests wr
         JOIN users u ON u.uuid = wr.user_uuid
        WHERE wr.id = $1
        FOR UPDATE OF wr`,
      [id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found' });
    }
    const wr = rows[0];
    if (wr.status !== 'processing') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Only 'processing' withdrawals can be marked paid (status is '${wr.status}')` });
    }

    await client.query(
      `UPDATE withdrawal_requests SET status = 'paid', paid_at = NOW(), admin_note = $2 WHERE id = $1`,
      [id, `Marked paid by admin: ${reason}`]
    );
    await recordAdminAction(client, req, {
      action: 'withdrawal_mark_paid', targetType: 'withdrawal', targetId: id, reason,
      details: { amount_paise: wr.amount_paise, razorpay_payout_id: wr.razorpay_payout_id },
    });
    await client.query('COMMIT');

    const netINR = (wr.amount_paise - (wr.fee_paise || 0) - (wr.tds_deducted_paise || 0)) / 100;
    setImmediate(() => {
      pushService.sendPush(
        wr.user_uuid, 'withdrawal_paid', 'Payment sent', `₹${netINR.toFixed(2)} has been sent to your account.`
      ).catch(() => {});
      emailService.sendWithdrawalPaidEmail(
        wr.email, wr.name, wr.amount_paise / 100, wr.razorpay_payout_id || `manual-${id}`, (wr.tds_deducted_paise || 0) / 100
      ).catch(() => {});
    });

    res.json({ success: true, status: 'paid' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/withdrawals/:id/mark-paid]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── PATCH /api/admin/withdrawals/:id/mark-failed ───────────────────────
// Body: { reason, skip_gateway_check? } — fail a stuck 'processing' row and refund the earner.
// First asks RazorpayX whether the payout exists: refuses if it is live or processed (a refund
// then would pay the earner twice). If RazorpayX can't be reached, the admin must confirm in the
// RazorpayX dashboard and resend with skip_gateway_check: true.
router.patch('/withdrawals/:id/mark-failed', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  const reason = requireReason(req, res);
  if (!reason) return;
  const skipGatewayCheck = req.body?.skip_gateway_check === true;

  let gatewayStatus = null;
  try {
    const { rows } = await pgPool.query(
      'SELECT id, status, razorpay_payout_id FROM withdrawal_requests WHERE id = $1', [id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Withdrawal not found' });
    if (rows[0].status !== 'processing') {
      return res.status(409).json({ error: `Only 'processing' withdrawals can be marked failed (status is '${rows[0].status}')` });
    }
    // A payout that reached the gateway may still pay out: refunding it unconfirmed risks paying twice.
    // Skipping the gateway check for such a row is a super-admin decision and opens a reconciliation case.
    if (skipGatewayCheck && rows[0].razorpay_payout_id && !isSuperAdmin(req)) {
      return res.status(409).json({
        error: 'This payout was submitted to RazorpayX. Confirm its state with "Check status"; only a super admin can fail it without that check.',
        code: 'GATEWAY_STATE_UNCONFIRMED',
      });
    }

    if (!skipGatewayCheck) {
      let payout;
      try {
        payout = await withdrawalService.fetchGatewayPayout(rows[0]);
      } catch (err) {
        return res.status(502).json({
          error: 'Could not confirm the payout state with RazorpayX. Check the RazorpayX dashboard, then resend with skip_gateway_check: true.',
          detail: withdrawalService.rzpErrorSummary(err),
        });
      }
      gatewayStatus = payout ? payout.status : 'not_found';
      if (payout && !['failed', 'rejected', 'reversed', 'cancelled'].includes(payout.status)) {
        return res.status(409).json({
          error: `RazorpayX shows this payout as '${payout.status}'. Use "Check status" (or mark paid) instead.`,
          gateway_status: payout.status,
        });
      }
    }
  } catch (err) {
    console.error('[admin/withdrawals/:id/mark-failed] pre-check', err.message);
    return res.status(500).json({ error: 'Internal server error' });
  }

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const notify = await withdrawalService.failAndRefund(client, id, {
      reason,
      note: `Marked failed by admin: ${reason}`,
    });
    if (!notify) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Withdrawal is no longer processing' });
    }
    await recordAdminAction(client, req, {
      action: 'withdrawal_mark_failed', targetType: 'withdrawal', targetId: id, reason,
      details: { skip_gateway_check: skipGatewayCheck, gateway_status: gatewayStatus },
    });
    if (skipGatewayCheck) {
      await withdrawalService.queueReconciliation(client, id, 'manual_fail_without_gateway', {
        admin: adminActor(req), reason,
      });
    }
    await client.query('COMMIT');
    setImmediate(notify);
    res.json({ success: true, status: 'failed', refunded: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/withdrawals/:id/mark-failed]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── PATCH /api/admin/withdrawals/:id/release-flag ──────────────────────
// Body: { note } — PMLA review outcome for a flagged pending payout. Clearing the flag is a
// deliberate super-admin control (X-Super-Admin-Key); the reviewer and note are kept on the row.
// flagged_reason is preserved for the audit trail. Once released the row is paid by the normal
// batch / approve path (the first-payout hold still applies).
router.patch('/withdrawals/:id/release-flag', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  if (!isSuperAdmin(req)) {
    return res.status(403).json({ error: 'Only a super-admin can release a flagged payout (X-Super-Admin-Key required).' });
  }
  const note = requireReason(req, res, 'note');
  if (!note) return;

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE withdrawal_requests
          SET flagged_for_review = FALSE, flag_reviewed_by = $2, flag_reviewed_at = NOW(), flag_review_note = $3
        WHERE id = $1 AND flagged_for_review = TRUE AND status = 'pending'
        RETURNING id, flagged_reason, utr_reference`,
      [id, adminActor(req), note]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Withdrawal not found, not flagged, or no longer pending' });
    }
    await recordAdminAction(client, req, {
      action: 'withdrawal_release_flag', targetType: 'withdrawal', targetId: id, reason: note,
      details: { flagged_reason: rows[0].flagged_reason, utr_reference: rows[0].utr_reference },
    });
    await client.query('COMMIT');
    res.json({ success: true, id, flagged_for_review: false, reviewed_by: adminActor(req) });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/withdrawals/:id/release-flag]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── PATCH /api/admin/withdrawals/:id/str-filed ─────────────────────────
// Body: { fiu_reference: 'STR-2026-XXXX' }
router.patch('/withdrawals/:id/str-filed', async (req, res) => {
  const { fiu_reference } = req.body;
  if (!fiu_reference) return res.status(400).json({ error: 'fiu_reference required' });
  if (!Number.isInteger(parseInt(req.params.id))) return res.status(400).json({ error: 'id must be an integer' });

  try {
    const { rows } = await pgPool.query(
      `UPDATE withdrawal_requests
          SET str_reference = $1, str_filed_at = NOW()
        WHERE id = $2 AND utr_reference IS NULL
        RETURNING id`,
      [fiu_reference, parseInt(req.params.id)]
    );
    if (rows.length === 0) {
      return res.status(409).json({ error: 'STR already filed or withdrawal not found' });
    }
    await recordAdminAction(pgPool, req, {
      action: 'withdrawal_str_filed', targetType: 'withdrawal', targetId: rows[0].id, reason: String(fiu_reference).slice(0, 50),
    });
    res.json({ success: true, utr_reference: fiu_reference });
  } catch (err) {
    console.error('[admin/withdrawals/:id/str-filed]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/admin/payout-reconciliation?state=open|resolved ───────────
// Cases where money and DB state may disagree (payout.processed after a refund, amount mismatch,
// manual fail without a gateway check). Read-only; resolving below never moves money.
router.get('/payout-reconciliation', async (req, res) => {
  const state = req.query.state === 'resolved' ? 'resolved' : 'open';
  try {
    const { rows } = await pgPool.query(
      `SELECT pr.id, pr.withdrawal_id, pr.reason, pr.state, pr.details, pr.notes, pr.resolved_by,
              pr.created_at, pr.resolved_at,
              wr.user_uuid, wr.status AS withdrawal_status, wr.amount_paise, wr.razorpay_payout_id
         FROM payout_reconciliation pr
         JOIN withdrawal_requests wr ON wr.id = pr.withdrawal_id
        WHERE pr.state = $1
        ORDER BY pr.created_at DESC
        LIMIT 200`,
      [state]
    );
    res.json({ cases: rows });
  } catch (err) {
    console.error('[admin/payout-reconciliation]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/admin/payout-reconciliation/:id/resolve ─────────────────
// Body: { reason } — records how the case was settled (e.g. recovered from earner, written off).
// Any money correction is a separate, explicit admin action; this only closes the case.
router.patch('/payout-reconciliation/:id/resolve', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  const reason = requireReason(req, res);
  if (!reason) return;
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE payout_reconciliation
          SET state = 'resolved', notes = $2, resolved_by = $3, resolved_at = NOW()
        WHERE id = $1 AND state = 'open'
        RETURNING withdrawal_id, reason`,
      [id, reason, adminActor(req)]
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Case not found or already resolved' });
    }
    await recordAdminAction(client, req, {
      action: 'payout_reconciliation_resolve', targetType: 'withdrawal', targetId: rows[0].withdrawal_id, reason,
      details: { case_id: id, case_reason: rows[0].reason },
    });
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/payout-reconciliation/:id/resolve]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ── POST /api/admin/withdrawals/batch-process-weekly ───────────────────
router.post('/withdrawals/batch-process-weekly', async (req, res) => {
  try {
    await recordAdminAction(pgPool, req, { action: 'withdrawal_batch_weekly', targetType: 'job', targetId: 'weekly' });
    const result = await withdrawalService.processWeeklyBatch();
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[admin/withdrawals/batch-process-weekly]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/admin/withdrawals/batch-process-daily ────────────────────
router.post('/withdrawals/batch-process-daily', async (req, res) => {
  try {
    await recordAdminAction(pgPool, req, { action: 'withdrawal_batch_daily', targetType: 'job', targetId: 'daily' });
    const result = await withdrawalService.processDailyBatch();
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[admin/withdrawals/batch-process-daily]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── (part 1 ends here — continues in part 2) ──

// GET /api/admin/users
// Supports ?page, ?limit, ?q, ?status and ?role for the admin users table.
const ADMIN_USER_COLUMNS = `
  uuid AS id,
  name,
  email,
  phone_number AS phone,
  CASE
    WHEN account_type = 'admin' THEN 'admin'
    WHEN is_earner THEN 'earner'
    ELSE 'user'
  END AS role,
  COALESCE(account_status, 'active') AS status,
  coin_balance,
  total_calls,
  created_at
`;

router.get('/users', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const role = typeof req.query.role === 'string' ? req.query.role : '';

  if (status && !['active', 'suspended', 'banned'].includes(status)) {
    return res.status(400).json({ error: 'status must be active, suspended or banned' });
  }
  if (role && !['user', 'earner', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'role must be user, earner or admin' });
  }

  const filters = [];
  const values = [];
  if (search) {
    values.push(`%${search}%`);
    filters.push(`(name ILIKE $${values.length} OR email ILIKE $${values.length}
      OR phone_number ILIKE $${values.length} OR uuid::text ILIKE $${values.length})`);
  }
  if (status) {
    values.push(status);
    filters.push(`COALESCE(account_status, 'active') = $${values.length}`);
  }
  if (role) {
    values.push(role);
    filters.push(`CASE WHEN account_type = 'admin' THEN 'admin'
      WHEN is_earner THEN 'earner' ELSE 'user' END = $${values.length}`);
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

  try {
    const [usersResult, countResult] = await Promise.all([
      pgPool.query(
        `SELECT ${ADMIN_USER_COLUMNS} FROM users ${where}
         ORDER BY created_at DESC NULLS LAST, id DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, (page - 1) * limit]
      ),
      pgPool.query(`SELECT COUNT(*)::int AS total FROM users ${where}`, values),
    ]);
    res.json({ users: usersResult.rows, total: countResult.rows[0].total, page, limit });
  } catch (err) {
    console.error('[admin/users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/users/:userId
router.get('/users/:userId', async (req, res) => {
  const { userId } = req.params;
  if (!UUID_RE.test(userId)) return res.status(400).json({ error: 'userId must be a user uuid' });
  try {
    const { rows } = await pgPool.query(
      `SELECT ${ADMIN_USER_COLUMNS} FROM users WHERE uuid = $1`,
      [userId]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    res.json({ user: rows[0] });
  } catch (err) {
    console.error('[admin/users/:userId]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/users/:userId/kyc
// Body: { action: 'approve' | 'reject' | 'revoke', note?: string }
// approve/reject act on 'pending'; revoke moves 'verified' -> 'rejected' and requires a note.
// The note is stored in users.kyc_note and shown to the earner in the payout modal.
router.patch('/users/:userId/kyc', async (req, res) => {
  const userId = req.params.userId;
  const { action } = req.body || {};
  if (!['approve', 'reject', 'revoke'].includes(action)) {
    return res.status(400).json({ error: "action must be 'approve', 'reject' or 'revoke'" });
  }
  if (!UUID_RE.test(userId)) return res.status(400).json({ error: 'userId must be a user uuid' });
  let note = optionalNote(req);
  if (action === 'revoke') {
    note = requireReason(req, res, 'note');
    if (!note) return;
  }

  const SQL = {
    approve: `UPDATE users SET kyc_status = 'verified', aadhaar_verified_at = NOW(), kyc_note = NULL
              WHERE uuid = $1 AND kyc_status = 'pending'
              RETURNING name, email`,
    reject: `UPDATE users SET kyc_status = 'rejected', kyc_note = $2
             WHERE uuid = $1 AND kyc_status = 'pending'
             RETURNING name, email`,
    revoke: `UPDATE users SET kyc_status = 'rejected', kyc_note = $2,
               aadhaar_verified_at = NULL
             WHERE uuid = $1 AND kyc_status = 'verified'
             RETURNING name, email`
  };

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(SQL[action], action === 'approve' ? [userId] : [userId, note]);
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: action === 'revoke' ? 'User not found or KYC not verified' : 'User not found or KYC not in pending state',
      });
    }
    const { name, email } = rows[0];
    await recordAdminAction(client, req, { action: `kyc_${action}`, targetType: 'user', targetId: userId, reason: note });

    // Revoked earners' open payouts are skipped by both batches (KYC gate); surface the count
    // so the admin can review them.
    let openWithdrawals = 0;
    if (action === 'revoke') {
      const { rows: open } = await client.query(
        `SELECT COUNT(*)::int AS n FROM withdrawal_requests WHERE user_uuid = $1 AND status IN ('pending', 'processing')`,
        [userId]
      );
      openWithdrawals = open[0].n;
    }
    await client.query('COMMIT');
    setImmediate(() => {
      if (action === 'approve') {
        pushService.sendPush(userId, 'kyc_approved', 'KYC approved!', 'You can now request payouts.').catch(() => {});
        emailService.sendKycApprovedEmail(email, name).catch(() => {});
      } else if (action === 'revoke') {
        pushService.sendPush(userId, 'kyc_rejected', 'KYC verification revoked', 'Please review the note and resubmit your KYC.').catch(() => {});
        emailService.sendKycRejectedEmail(email, name, note).catch(() => {});
      } else {
        pushService.sendPush(userId, 'kyc_rejected', 'KYC not approved', 'Please resubmit your documents.').catch(() => {});
        emailService.sendKycRejectedEmail(email, name, note || null).catch(() => {});
      }
    });
    res.json({
      success: true,
      kyc_status: action === 'approve' ? 'verified' : 'rejected',
      ...(action === 'revoke' ? { open_withdrawals: openWithdrawals } : {}),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/users/:userId/kyc]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// PATCH /api/admin/users/:userId/ban
// Body: { action: 'ban' | 'unban', until?: ISO timestamp (temporary ban; omit = permanent) }
// Ban revokes every session and kicks live sockets; login paths refuse banned accounts.
router.patch('/users/:userId/ban', async (req, res) => {
  const userId = req.params.userId;
  const { action, until } = req.body || {};
  if (!['ban', 'unban'].includes(action)) {
    return res.status(400).json({ error: "action must be 'ban' or 'unban'" });
  }
  const banReason = requireReason(req, res);
  if (!banReason) return;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return res.status(400).json({ error: 'userId must be a user uuid' });
  }
  let bannedUntil = null;
  if (action === 'ban' && until) {
    bannedUntil = new Date(until);
    if (Number.isNaN(bannedUntil.getTime()) || bannedUntil <= new Date()) {
      return res.status(400).json({ error: 'until must be a future ISO timestamp' });
    }
  }

  try {
    // Deleted accounts stay deleted — ban/unban never touches them.
    const { rows } = action === 'ban'
      ? await pgPool.query(
          `UPDATE users SET account_status = 'banned', banned_until = $2
           WHERE uuid = $1 AND COALESCE(account_status, 'active') <> 'deleted'
           RETURNING account_status, banned_until`,
          [userId, bannedUntil]
        )
      : await pgPool.query(
          `UPDATE users SET account_status = 'active', banned_until = NULL
           WHERE uuid = $1 AND account_status = 'banned'
           RETURNING account_status, banned_until`,
          [userId]
        );
    if (rows.length === 0) {
      return res.status(409).json({ error: action === 'ban' ? 'User not found or deleted' : 'User not found or not banned' });
    }

    let revoked = 0;
    let heldWithdrawals = 0;
    if (action === 'ban') {
      mm.invalidateEarnerEligibility(userId);
      revoked = await revokeAllSessions(redisClient, userId, { io });
      await presence.forceOffline(redisClient, userId);
      // Payout batches skip non-active accounts; their open rows stay for admin review
      // (approve or reject+refund) rather than being refunded automatically.
      const { rows: open } = await pgPool.query(
        `SELECT COUNT(*)::int AS n FROM withdrawal_requests WHERE user_uuid = $1 AND status = 'pending'`,
        [userId]
      );
      heldWithdrawals = open[0].n;
    }
    await recordAdminAction(pgPool, req, {
      action: `user_${action}`, targetType: 'user', targetId: userId, reason: banReason,
      details: { banned_until: rows[0].banned_until },
    });
    res.json({
      success: true, account_status: rows[0].account_status, banned_until: rows[0].banned_until,
      sessions_revoked: revoked, withdrawals_held_for_review: heldWithdrawals,
    });
  } catch (err) {
    console.error('[admin/users/:userId/ban]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/users/:userId/kyc
// PAN is masked unless ?reveal=true (needed to verify it); every reveal is audited.
router.get('/users/:userId/kyc', async (req, res) => {
  const userId = req.params.userId;
  const encKey = process.env.AADHAAR_ENCRYPTION_KEY;
  const reveal = req.query.reveal === 'true';

  if (!UUID_RE.test(userId)) return res.status(400).json({ error: 'userId must be a user uuid' });
  try {
    const { rows } = await pgPool.query(
      `SELECT name, email, kyc_status, kyc_submitted_at, aadhaar_verified_at, kyc_note, pan_number,
              ${encKey
                ? `CASE WHEN aadhaar_last4 IS NOT NULL
                        THEN pgp_sym_decrypt(aadhaar_last4, $2)
                        ELSE NULL END`
                : 'NULL'
              } AS aadhaar_last4_decrypted
       FROM users WHERE uuid = $1`,
      encKey ? [userId, encKey] : [userId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    if (reveal) {
      await recordAdminAction(pgPool, req, { action: 'kyc_reveal_pan', targetType: 'user', targetId: userId });
      return res.json({ ...rows[0], pan_number: dec(rows[0].pan_number) });
    }
    res.json({ ...rows[0], pan_number: maskPan(rows[0].pan_number) });
  } catch (err) {
    console.error('[admin/users/:userId/kyc]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/coins/ledger.csv?from=YYYY-MM-DD&to=YYYY-MM-DD
// Coin ledger export for audit / the CA. Dates are IST days; to is inclusive; capped at 200k rows.
router.get('/coins/ledger.csv', async (req, res) => {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const { from, to } = req.query;

  if (!DATE_RE.test(String(from || '')) || !DATE_RE.test(String(to || ''))) {
    return res.status(400).json({ error: 'from and to are required as YYYY-MM-DD' });
  }
  try {
    const { rows } = await pgPool.query(
      `SELECT id, user_uuid, change, reason, balance_after, reference_id, created_at
       FROM coin_ledger
       WHERE created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
         AND created_at < (($2::date + 1))::timestamp AT TIME ZONE 'Asia/Kolkata'
       ORDER BY id
       LIMIT 200000`,
      [from, to]
    );

    await recordAdminAction(pgPool, req, { action: 'coin_ledger_export', targetType: 'report', targetId: `${from}..${to}` });
    const header = 'id,user_uuid,change,reason,balance_after,reference_id,created_at';
    const body = rows.map(r => [r.id, r.user_uuid, r.change, csvCell(r.reason), r.balance_after,
      csvCell(r.reference_id), new Date(r.created_at).toISOString()].join(','));
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="coin-ledger-${from}-${to}.csv"`);
    res.send([header, ...body].join('\n'));
  } catch (err) {
    console.error('[admin/coins/ledger.csv]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/reports/peak-hours?days=14
// Calls and distinct payers per IST hour of day: when to push earners online.
router.get('/reports/peak-hours', async (req, res) => {
  const days = Math.min(90, Math.max(1, Number.parseInt(req.query.days, 10) || 14));
  try {
    const { rows } = await pgPool.query(
      `SELECT EXTRACT(HOUR FROM started_at AT TIME ZONE 'Asia/Kolkata')::int AS hour_ist,
              COUNT(*)::int AS calls,
              COUNT(DISTINCT caller_uuid)::int AS payers,
              COUNT(DISTINCT receiver_uuid)::int AS earners
       FROM call_sessions
       WHERE started_at >= NOW() - make_interval(days => $1) AND call_type <> 'chat'
       GROUP BY 1 ORDER BY 1`,
      [days]
    );
    const byHour = Array.from({ length: 24 }, (_, h) => rows.find(r => r.hour_ist === h) || { hour_ist: h, calls: 0, payers: 0, earners: 0 });
    res.json({ days, hours: byHour });
  } catch (err) {
    console.error('[admin/reports/peak-hours]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/reports/reconcile
// Runs the earner-wallet drift / orphan-payout check now (it also runs nightly at 03:00 IST).
router.get('/reports/reconcile', async (_, res) => {
  try {
    const result = await withdrawalService.reconcileLedgers();
    res.json(result || { skipped: 'another reconciliation is already running' });
  } catch (err) {
    console.error('[admin/reports/reconcile]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Photo report queue
// GET /api/admin/photo-reports?status=open — reports with the reported photo
// POST /api/admin/photo-reports/:id/resolve { decision: 'dismiss' | 'remove', reason }
router.get('/photo-reports', async (req, res) => {
  const status = ['open', 'dismissed', 'removed'].includes(req.query.status) ? req.query.status : 'open';
  try {
    const { rows } = await pgPool.query(
      `SELECT pr.id, pr.photo_id, pr.owner_uuid, pr.reporter_uuid, pr.reason, pr.status, pr.created_at,
              pr.resolved_by, pr.resolved_at, up.photo_url, up.is_private,
              ou.name AS owner_name, rpu.name AS reporter_name
       FROM photo_reports pr
       LEFT JOIN user_photos up ON up.id = pr.photo_id
       LEFT JOIN users ou ON ou.uuid = pr.owner_uuid
       LEFT JOIN users rpu ON rpu.uuid = pr.reporter_uuid
       WHERE pr.status = $1
       ORDER BY pr.created_at DESC
       LIMIT 200`,
      [status]
    );
    res.json({ count: rows.length, reports: rows });
  } catch (err) {
    console.error('[admin/photo-reports]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/photo-reports/:id/resolve', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  const decision = req.body?.decision;
  if (!['dismiss', 'remove'].includes(decision)) return res.status(400).json({ error: "decision must be 'dismiss' or 'remove'" });
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const { rows: [report] = [] } = await pgPool.query(
      `SELECT id, photo_id, owner_uuid, storage_id FROM photo_reports WHERE id = $1 AND status = 'open'`,
      [id]
    );
    if (!report) return res.status(404).json({ error: 'Open report not found' });
    const newStatus = decision === 'remove' ? 'removed' : 'dismissed';
    if (decision === 'remove') {
      await pgPool.query('DELETE FROM user_photos WHERE id = $1', [report.photo_id]);
      require('../utils/photoStorage').destroyPhoto(report.storage_id);
    }
    await pgPool.query(
      `UPDATE photo_reports SET status = $2, resolved_by = $3, resolved_at = NOW(),
         owner_notified_at = CASE WHEN $2 = 'removed' THEN NOW() ELSE owner_notified_at END
       WHERE photo_id = $1 AND status = 'open'`,
      [report.photo_id, newStatus, adminActor(req)]
    );
    await recordAdminAction(pgPool, req, {
      action: `photo_report_${decision}`, targetType: 'photo', targetId: report.photo_id, reason,
    });
    if (decision === 'remove') {
      try {
        require('../emitter').emitToUser(report.owner_uuid, 'notification:new', { type: 'photo_removed' });
      } catch { /* owner offline: they see the photo gone */ }
    }
    res.json({ success: true, status: newStatus });
  } catch (err) {
    console.error('[admin/photo-reports/resolve]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/reports/str-candidates
// ?from=YYYY-MM-DD&to=YYYY-MM-DD&format=csv
// Includes rows whose flag was already released (reviewed), so the review trail stays in the report.
// PAN is masked here — only the TDS export carries the full PAN.
router.get('/reports/str-candidates', async (req, res) => {
  const from = req.query.from || null;
  const to = req.query.to || null;

  try {
    const { rows: raw } = await pgPool.query(
      `SELECT
         wr.id AS withdrawal_id, u.name AS earner_name, u.pan_number,
         wr.amount_paise, (wr.amount_paise / 100.0) AS amount_inr,
         wr.flagged_reason, wr.flagged_for_review,
         wr.flag_reviewed_by, wr.flag_reviewed_at,
         wr.utr_reference, wr.utr_filed_at,
         wr.created_at
       FROM withdrawal_requests wr
       JOIN users u ON u.uuid = wr.user_uuid
       WHERE (wr.flagged_for_review = TRUE OR wr.flag_reviewed_at IS NOT NULL)
         AND ($1::timestamptz IS NULL OR wr.created_at >= $1::timestamptz)
         AND ($2::timestamptz IS NULL OR wr.created_at < $2::timestamptz)
       ORDER BY wr.created_at DESC`,
      [from, to]
    );
    const rows = raw.map(r => ({ ...r, pan_number: maskPan(r.pan_number) }));

    if (req.query.format === 'csv') {
      const header = 'withdrawal_id,earner_name,pan_number,amount_inr,flagged_reason,flag_reviewed_by,flag_reviewed_at,utr_reference,utr_filed_at,created_at';
      const csvRows = rows.map(r =>
        [r.withdrawal_id, csvCell(r.earner_name), csvCell(r.pan_number),
         r.amount_inr, csvCell(r.flagged_reason),
         csvCell(r.flag_reviewed_by), r.flag_reviewed_at ? new Date(r.flag_reviewed_at).toISOString() : '',
         csvCell(r.utr_reference), r.utr_filed_at || '', r.created_at].join(',')
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="str-candidates.csv"');
      return res.send([header, ...csvRows].join('\n'));
    }

    res.json({ count: rows.length, rows });
  } catch (err) {
    console.error('[admin/reports/str-candidates]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/reports/tds-quarterly
// ?fy=2025-26&quarter=Q1|Q2|Q3|Q4&format=csv
router.get('/reports/tds-quarterly', async (req, res) => {
  const fy = req.query.fy || null;
  const quarter = req.query.quarter || null;

  const quarterBounds = {
    Q1: [3, 6],   // Apr-Jun (month 3-5, 0-indexed)
    Q2: [6, 9],   // Jul-Sep
    Q3: [9, 12],  // Oct-Dec
    Q4: [0, 3],   // Jan-Mar (of next calendar year)
  };

  try {
    let fromDate = null, toDate = null;
    if (fy && quarter) {
      const [startYearStr] = fy.split('-');
      const startYear = Number.parseInt(startYearStr, 10);
      const [startMo, endMo] = quarterBounds[quarter] || [];
      if (startMo !== undefined) {
        const calYear = quarter === 'Q4' ? startYear + 1 : startYear;
        fromDate = new Date(Date.UTC(calYear, startMo, 1)).toISOString();
        toDate = new Date(Date.UTC(calYear, endMo, 1)).toISOString();
      }
    }

    const { rows } = await pgPool.query(
      `SELECT
         u.name AS earner_name, u.pan_number,
         COUNT(wr.id)::int AS payout_count,
         SUM(wr.amount_paise)::bigint AS total_amount_paise,
         (SUM(wr.amount_paise) / 100.0) AS total_amount_inr,
         SUM(wr.tds_deducted_paise)::bigint AS total_tds_paise,
         (SUM(wr.tds_deducted_paise) / 100.0) AS total_tds_inr
       FROM withdrawal_requests wr
       JOIN users u ON u.uuid = wr.user_uuid
       WHERE wr.status = 'paid'
         AND wr.tds_deducted_paise > 0
         AND ($1::timestamptz IS NULL OR wr.paid_at >= $1::timestamptz)
         AND ($2::timestamptz IS NULL OR wr.paid_at < $2::timestamptz)
       GROUP BY u.id, u.name, u.pan_number
       ORDER BY total_tds_inr DESC`,
      [fromDate, toDate]
    );

    if (req.query.format === 'csv') {
      // The only export with full PANs: recorded before it is released.
      await recordAdminAction(pgPool, req, {
        action: 'tds_report_export', targetType: 'report', targetId: `${fy || 'all'}:${quarter || 'all'}`, details: { rows: rows.length },
      });
      const header = 'earner_name,pan_number,total_amount_inr,total_tds_inr,payout_count';
      const csvRows = rows.map(r =>
        [csvCell(r.earner_name), csvCell(dec(r.pan_number) || 'N/A'),
         r.total_amount_inr, r.total_tds_inr, r.payout_count].join(',')
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="tds-${fy || 'all'}-${quarter || 'all'}.csv"`);
      return res.send([header, ...csvRows].join('\n'));
    }

    res.json({ count: rows.length, fy, quarter, rows: rows.map(r => ({ ...r, pan_number: maskPan(r.pan_number) })) });
  } catch (err) {
    console.error('[admin/reports/tds-quarterly]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/reports/monthly-compliance
// ?month=YYYY-MM
router.get('/reports/monthly-compliance', async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const from = `${month}-01`;
  const to = new Date(new Date(`${month}-01`).setUTCMonth(new Date(`${month}-01`).getUTCMonth() + 1)).toISOString().slice(0, 10);

  try {
    const { rows } = await pgPool.query(
      `SELECT
         COUNT(*)::int AS total_requests,
         COUNT(*) FILTER (WHERE status = 'paid')::int AS approved,
         COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
         COUNT(*) FILTER (WHERE flagged_for_review = TRUE OR flag_reviewed_at IS NOT NULL)::int AS flagged,
         COUNT(*) FILTER (WHERE utr_reference IS NOT NULL)::int AS str_filed,
         SUM(tds_deducted_paise)::bigint AS total_tds_paise
       FROM withdrawal_requests
       WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz`,
      [from, to]
    );

    const { rows: kycRows } = await pgPool.query(
      `SELECT
         COUNT(*) FILTER (WHERE kyc_status = 'pending')::int AS kyc_pending,
         COUNT(*) FILTER (WHERE kyc_status = 'verified')::int AS kyc_approved,
         COUNT(*) FILTER (WHERE kyc_status = 'rejected')::int AS kyc_rejected
       FROM users WHERE kyc_submitted_at >= $1::timestamptz AND kyc_submitted_at < $2::timestamptz`,
      [from, to]
    );

    res.json({ month, ...rows[0], ...kycRows[0], total_tds_inr: (rows[0].total_tds_paise || 0) / 100 });
  } catch (err) {
    console.error('[admin/reports/monthly-compliance]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/premium-messages/earnings
// Per-earner aggregate premium message earnings with date-range filter.
// Query params: ?earner_uuid&from&to&page&limit
router.get('/premium-messages/earnings', async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const offset = (page - 1) * limit;
  const earnerId = req.query.earner_uuid ? String(req.query.earner_uuid) : null;
  if (earnerId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(earnerId)) {
    return res.status(400).json({ error: 'earner_uuid must be a uuid' });
  }
  const from = req.query.from || null;
  const to = req.query.to || null;

  try {
    const { rows } = await pgPool.query(
      `SELECT
         e.uuid AS earner_uuid,
         e.name AS earner_name,
         e.earner_tier,
         COUNT(pme.id)::int AS total_messages,
         COALESCE(SUM(pme.gross_coin_cost), 0)::int AS total_payer_coins,
         COALESCE(SUM(pme.gross_value_micropaise) / 10, 0)::bigint AS gross_value_paise,
         COALESCE(SUM(pme.earner_credit_micropaise) / 10, 0)::bigint AS earner_credit_paise,
         COALESCE(SUM(pme.platform_commission_micropaise) / 10, 0)::bigint AS platform_commission_paise,
         COALESCE(SUM(pme.platform_gst_micropaise) / 10, 0)::bigint AS platform_gst_paise,
         COALESCE(SUM(pme.earner_credit_micropaise) FILTER (WHERE pme.withdrawal_status = 'available') / 10, 0)::bigint AS available_paise,
         COALESCE(SUM(pme.earner_credit_micropaise) FILTER (WHERE pme.withdrawal_status = 'withdrawn') / 10, 0)::bigint AS withdrawn_paise
       FROM users e
       LEFT JOIN premium_message_earnings pme ON pme.earner_uuid = e.uuid
         AND ($3::timestamptz IS NULL OR pme.created_at >= $3::timestamptz)
         AND ($4::timestamptz IS NULL OR pme.created_at <= $4::timestamptz)
       WHERE e.is_earner
         AND ($1::uuid IS NULL OR e.uuid = $1)
       GROUP BY e.uuid, e.name, e.earner_tier
       ORDER BY total_messages DESC, e.uuid
       LIMIT $5 OFFSET $6`,
      [earnerId, null, from, to, limit, offset]
    );

    const { rows: countRows } = await pgPool.query(
      `SELECT COUNT(DISTINCT e.uuid)::int AS total
       FROM users e
       WHERE e.is_earner
         AND ($1::uuid IS NULL OR e.uuid = $1)`,
      [earnerId]
    );

    res.json({
      earnings: rows,
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[admin/premium-messages/earnings]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/premium-messages/earnings/:earnerId
// Detail view: per-message rows for a single earner.
router.get('/premium-messages/earnings/:earnerId', async (req, res) => {
  const earnerId = req.params.earnerId;
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const offset = (page - 1) * limit;
  const from = req.query.from || null;
  const to = req.query.to || null;

  try {
    const { rows } = await pgPool.query(
      `SELECT
         pme.id, pme.message_id, pme.thread_id,
         p.name AS payer_name, pme.payer_uuid,
         pme.earner_tier_snapshot, pme.gross_coin_cost,
         pme.earner_credit_micropaise,
         (pme.earner_credit_micropaise / 10) AS earner_credit_paise,
         pme.platform_commission_micropaise,
         pme.platform_gst_micropaise,
         pme.withdrawal_status, pme.created_at, pme.withdrawn_at
       FROM premium_message_earnings pme
       JOIN users p ON p.uuid = pme.payer_uuid
       WHERE pme.earner_uuid = $1
         AND ($2::timestamptz IS NULL OR pme.created_at >= $2::timestamptz)
         AND ($3::timestamptz IS NULL OR pme.created_at <= $3::timestamptz)
       ORDER BY pme.created_at DESC
       LIMIT $4 OFFSET $5`,
      [earnerId, from, to, limit, offset]
    );

    const { rows: countRows } = await pgPool.query(
      `SELECT COUNT(*)::int AS total FROM premium_message_earnings
       WHERE earner_uuid = $1
         AND ($2::timestamptz IS NULL OR created_at >= $2::timestamptz)
         AND ($3::timestamptz IS NULL OR created_at <= $3::timestamptz)`,
      [earnerId, from, to]
    );

    res.json({
      rows,
      pagination: { page, limit, total: countRows[0].total, totalPages: Math.ceil(countRows[0].total / limit) },
    });
  } catch (err) {
    console.error('[admin/premium-messages/earnings/:earnerId]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/earners/:earnerId/premium-messages/override
// Force premium messages off for a specific earner (safety override).
// No force-on: admin can only disable, never enable on behalf of an earner.
router.patch('/earners/:earnerId/premium-messages/override', async (req, res) => {
  const earnerId = req.params.earnerId;
  const { forced_off, reason, until } = req.body;

  if (!UUID_RE.test(earnerId)) return res.status(400).json({ error: 'earnerId must be a user uuid' });
  if (typeof forced_off !== 'boolean') {
    return res.status(400).json({ error: 'forced_off must be a boolean' });
  }
  // Prevent force-on via this endpoint.
  // The earner's own toggle controls enabling; admin can only force-off.
  // (Removing a force-off with forced_off = false is allowed.)

  try {
    const { rows } = await pgPool.query(
      `UPDATE users
       SET premium_messages_forced_off = $1,
           premium_messages_forced_off_reason = $2,
           premium_messages_forced_off_until = $3,
           premium_messages_updated_at = NOW()
       WHERE uuid = $4
       RETURNING id, name, earner_tier, account_status,
                 premium_messages, premium_messages_forced_off,
                 premium_messages_forced_off_reason, premium_messages_forced_off_until`,
      [forced_off, reason || null, until || null, earnerId]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Earner not found' });
    const earner = rows[0];
    await recordAdminActionLogged(req, {
      action: 'premium_messages_override', targetType: 'user', targetId: earnerId,
      reason: typeof reason === 'string' ? reason.slice(0, 500) : null, details: { forced_off, until: until || null },
    });

    // Invalidate Redis cache.
    await pcs.invalidateEarnerPremiumCache(redisClient, earnerId).catch(() => {});
    const { effectiveEnabled, reasonCode } = pcs.resolveEarnerEffectiveState(earner);

    // Broadcast real-time status update.
    try {
      const { rows: payerRows } = await pgPool.query(
        'SELECT DISTINCT payer_uuid FROM premium_chat_threads WHERE earner_uuid = $1',
        [earnerId]
      );
      const payerIds = payerRows.map(r => r.payer_uuid);
      const statusPayload = {
        earner_uuid: earnerId,
        effective_enabled: effectiveEnabled,
        stored_toggle_enabled: earner.premium_messages,
        forced_off: earner.premium_messages_forced_off,
        cost_coins: runtimeConfig.PREMIUM_MSG.COINS_PER_MSG,
        cost_paise: runtimeConfig.PREMIUM_MSG.COINS_PER_MSG * runtimeConfig.COIN_VALUE.PAISE_PER_COIN,
        effective_at: new Date().toISOString(),
        reason_code: reasonCode,
      };
      require('../emitter').emitPremiumStatusUpdated(earnerId, payerIds, statusPayload);
    } catch { /* non-fatal */ }

    res.json({
      success: true,
      earner_uuid: earnerId,
      stored_toggle: earner.premium_messages,
      forced_off: earner.premium_messages_forced_off,
      effective_enabled: effectiveEnabled,
      reason: earner.premium_messages_forced_off_reason,
      until: earner.premium_messages_forced_off_until,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[admin/earners/:earnerId/premium-messages/override]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/marketplace-health
// Aggregated marketplace health metrics for the ops dashboard.
// Combines live Redis state with Postgres aggregations into one response.
//
// Query params:
//   ?window=1h|6h|24h|7d     lookback window for funnel/revenue/retention (default: 24h; realtime bucket data is always live)
//   ?surface=audio|video|chat filter all metrics to one surface (default: all)
//   ?language=hindi          filter all metrics to one language (default: all)
//
// Outcome values logged to match_events:
//   ring_initiated   — ring sent to earner(s)
//   earner_declined  — earner tapped reject
//   connected        — call connected AND duration >= 45s (QUALIFIED_SECS)
//   connected_short  — call connected but duration < 45s
//
// Ring acceptance rate = (connected + connected_short) / ring_initiated
// Match failure rate   = 1 - (ring_initiated that led to any connected) / payer sessions
// Call connect rate    = (active + ended call_sessions) / earner accepts (approx)
// Revenue: 1 coin = 50 paise -> coins_charged * 50 = gross paise
router.get('/marketplace-health', async (req, res) => {
  const WINDOWS = { '1h': 1, '6h': 6, '24h': 24, '7d': 168 };
  const windowHours = WINDOWS[req.query.window] || 24;
  const since = new Date(Date.now() - windowHours * 3600 * 1000).toISOString();
  const surfaceFilter = ['audio', 'video', 'chat'].includes(req.query.surface) ? req.query.surface : null;
  const langFilter = req.query.language || null;

  try {
    // 1. Live supply — Redis
    const surfaces = surfaceFilter ? [surfaceFilter] : ['audio', 'video', 'chat'];
    const buckets = {};
    let totalAvailableEarners = 0;
    let totalPayerQueueDepth = 0;

    // Fetch every surface's languages, then every bucket's counts, as two pipelined batches
    // (was one sequential round trip per surface and per language)
    const langSets = await Promise.all(
      surfaces.map(s => redisClient.sMembers(`matchmaking:languages:${s}`).catch(() => []))
    );
    const pairs = surfaces.flatMap((s, i) =>
      langSets[i].filter(lang => !langFilter || lang === langFilter).map(lang => [s, lang])
    );
    const counts = await Promise.all(pairs.map(([s, lang]) => Promise.all([
      redisClient.zCard(`matchmaking:${s}:${lang}`).catch(() => 0),
      redisClient.get(`matchmaking:bucket:depth:${s}:${lang}`)
        .then(v => Number.parseInt(v || '0', 10)).catch(() => 0),
    ])));

    for (const [idx, [s, lang]] of pairs.entries()) {
      const key = `${s}:${lang}`;
      const [earnerCount, depth] = counts[idx];
      const both = Math.max(earnerCount, depth);
      const imbalanceScore = both > 0
        ? Number.parseFloat(((earnerCount - depth) / both).toFixed(3))
        : 0;
      buckets[key] = {
        surface: s,
        language: lang,
        earnerCount,
        payerQueueDepth: depth,
        liquidityScore: Math.min(earnerCount, depth),
        imbalanceScore,
        status: earnerCount === 0 && depth >= 2 ? 'CRITICAL_UNDERSUPPLY'
          : imbalanceScore < -0.5 ? 'UNDERSUPPLY'
          : imbalanceScore > 0.8 ? 'OVERSUPPLY'
          : 'BALANCED',
      };
      totalAvailableEarners += earnerCount;
      totalPayerQueueDepth += depth;
    }

    // SCAN instead of KEYS — KEYS blocks the single-threaded server for a full keyspace walk
    const scanKeys = async (match) => {
      const found = [];
      for await (const k of redisClient.scanIterator({ MATCH: match, COUNT: 500 })) found.push(k);
      return found;
    };
    const [totalOnline, suppressedKeys, pausedKeys] = await Promise.all([
      presence.getOnlineCount(redisClient).catch(() => 0),
      scanKeys('matchmaking:earner:suppressed:*').catch(() => []),
      scanKeys('matchmaking:earner:paused:*').catch(() => []),
    ]);

    // 2. Match funnel — match_events
    const meParams = [since];
    const meClauses = ['created_at >= $1'];
    if (surfaceFilter) { meParams.push(surfaceFilter); meClauses.push(`surface = $${meParams.length}`); }
    if (langFilter) { meParams.push(langFilter); meClauses.push(`language = $${meParams.length}`); }
    const meWhere = meClauses.join(' AND ');

    const { rows: funnelRows } = await pgPool.query(
      `SELECT
         outcome,
         COUNT(*)::int AS cnt,
         PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY wait_seconds NULLS LAST) AS wait_p50,
         PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY wait_seconds NULLS LAST) AS wait_p90
       FROM match_events
       WHERE ${meWhere}
       GROUP BY outcome`,
      meParams
    ).catch(() => ({ rows: [] }));

    const outcomes = {};
    let waitP50 = null, waitP90 = null;
    for (const r of funnelRows) {
      outcomes[r.outcome] = r.cnt;
      // wait_seconds on ring_initiated = time from queue join to earner found (search latency only)
      if (r.outcome === 'ring_initiated') {
        waitP50 = r.wait_p50 != null ? Number.parseFloat(Number.parseFloat(r.wait_p50).toFixed(1)) : null;
        waitP90 = r.wait_p90 != null ? Number.parseFloat(Number.parseFloat(r.wait_p90).toFixed(1)) : null;
      }
    }

    const ringsInitiated = outcomes.ring_initiated || 0;
    const earnerDeclined = outcomes.earner_declined || 0;
    const callsConnected = (outcomes.connected || 0) + (outcomes.connected_short || 0);
    // Acceptance rate: earners who accepted vs total rings sent to earners
    const ringAcceptanceRate = ringsInitiated > 0
      ? Number.parseFloat((callsConnected / ringsInitiated).toFixed(3))
      : null;
    // Payer abandonment: earner explicitly declined or timed out vs total rings
    const totalNonConnect = ringsInitiated - callsConnected;
    const payerAbandonRate = ringsInitiated > 0
      ? Number.parseFloat((totalNonConnect / ringsInitiated).toFixed(3))
      : null;

    // 3. Call performance — call_sessions
    const csParams = [since];
    const csClauses = ['started_at >= $1', "status IN ('active', 'ended')"];
    if (surfaceFilter) { csParams.push(surfaceFilter); csClauses.push(`call_type = $${csParams.length}`); }
    const csWhere = csClauses.join(' AND ');

    const { rows: csRows } = await pgPool.query(
      `SELECT
         COUNT(*)::int AS total_calls,
         COUNT(*) FILTER (WHERE duration_seconds > 45)::int AS billable_calls,
         COUNT(*) FILTER (WHERE duration_seconds <= 45)::int AS short_calls,
         COUNT(DISTINCT caller_uuid)::int AS active_payers,
         COUNT(DISTINCT caller_uuid) FILTER (WHERE duration_seconds > 45)::int AS paying_payers,
         COALESCE(SUM(coins_charged) FILTER (WHERE duration_seconds > 45), 0)::int AS total_coins_charged,
         COALESCE(SUM(earning_paise_awarded), 0)::int AS total_earner_paise,
         COALESCE(AVG(duration_seconds) FILTER (WHERE duration_seconds > 45), 0) AS avg_duration_s,
         COALESCE(SUM(duration_seconds) FILTER (WHERE duration_seconds > 45), 0) AS total_duration_s
       FROM call_sessions
       WHERE ${csWhere}`,
      csParams
    ).catch(() => ({ rows: [{}] }));

    const cs = csRows[0] || {};
    const totalCoins = cs.total_coins_charged || 0;
    const grossPaise = totalCoins * 50; // 1 coin = 50 paise
    const earnerPaise = cs.total_earner_paise || 0;
    const bloopNetPaise = grossPaise - earnerPaise;
    const blendedTake = grossPaise > 0
      ? Number.parseFloat((bloopNetPaise / grossPaise).toFixed(3))
      : null;
    const payingPayers = cs.paying_payers || 0;
    const grossINR = Number.parseFloat((grossPaise / 100).toFixed(2));
    const rpAP = payingPayers > 0
      ? Number.parseFloat((grossINR / payingPayers).toFixed(2))
      : 0;
    // Call connect rate: calls that made it to active/ended vs rings the earner accepted
    // (earner accepted = ring_initiated that eventually produced a call_session row)
    const callConnectRate = callsConnected > 0 && (cs.total_calls || 0) > 0
      ? Number.parseFloat(((cs.total_calls || 0) / callsConnected).toFixed(3))
      : null;

    // 4. Earner breakdown — users table
    const { rows: tierRows } = await pgPool.query(
      `SELECT
         COALESCE(earner_tier, 'starter') AS tier,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE audio_available OR video_available)::int AS marked_available
       FROM users
       WHERE is_earner
       GROUP BY earner_tier
       ORDER BY earner_tier`
    ).catch(() => ({ rows: [] }));

    const earnersByTier = {};
    for (const r of tierRows) {
      earnersByTier[r.tier] = { total: r.total, markedAvailable: r.marked_available };
    }

    // 5. D7 Repeat connection rate — cohort query
    // Cohort: payers whose FIRST billable call was 7–14 days ago.
    // Repeat: those who made another billable call within 7 days of their first.
    let repeatRate7d = null;
    let repeatCohortSize = 0;
    try {
      const { rows: rr } = await pgPool.query(
        `WITH first_calls AS (
           SELECT caller_uuid, MIN(started_at) AS first_call_at
           FROM call_sessions
           WHERE duration_seconds > 45
             AND status = 'ended'
             AND started_at >= NOW() - INTERVAL '14 days'
             AND started_at < NOW() - INTERVAL '7 days'
           GROUP BY caller_uuid
         ),
         repeat_callers AS (
           SELECT DISTINCT fc.caller_uuid
           FROM first_calls fc
           JOIN call_sessions cs
             ON cs.caller_uuid = fc.caller_uuid
             AND cs.duration_seconds > 45
             AND cs.started_at > fc.first_call_at
             AND cs.started_at <= fc.first_call_at + INTERVAL '7 days'
         )
         SELECT
           COUNT(DISTINCT fc.caller_uuid)::int AS cohort_size,
           COUNT(DISTINCT rc.caller_uuid)::int AS repeat_count
         FROM first_calls fc
         LEFT JOIN repeat_callers rc ON rc.caller_uuid = fc.caller_uuid`
      );
      if (rr[0] && rr[0].cohort_size > 0) {
        repeatCohortSize = rr[0].cohort_size;
        repeatRate7d = Number.parseFloat((rr[0].repeat_count / rr[0].cohort_size).toFixed(3));
      }
    } catch { /* non-fatal */ }

    // 6. Post-call gift rate — gift_events (best-effort)
    let postCallGiftRate = null;
    try {
      const { rows: gr } = await pgPool.query(
        `SELECT
           COUNT(DISTINCT ge.id)::int AS gifts,
           COUNT(DISTINCT cs.id)::int AS calls
         FROM call_sessions cs
         LEFT JOIN gift_events ge
           ON ge.sender_uuid = cs.caller_uuid
           AND ge.receiver_uuid = cs.receiver_uuid
           AND ge.created_at BETWEEN cs.ended_at AND cs.ended_at + INTERVAL '1 hour'
         WHERE cs.started_at >= $1
           AND cs.status = 'ended'
           AND cs.duration_seconds > 45`,
        [since]
      );
      if (gr[0] && gr[0].calls > 0) {
        postCallGiftRate = Number.parseFloat((gr[0].gifts / gr[0].calls).toFixed(3));
      }
    } catch { /* gift_events may not exist yet */ }

    // 7. Alerts computed inline
    const alerts = [];
    for (const [bucket, b] of Object.entries(buckets)) {
      if (b.earnerCount === 0 && b.payerQueueDepth >= 2) {
        alerts.push({ severity: 'CRITICAL', metric: 'available_earners', bucket,
          message: `0 earners, ${b.payerQueueDepth} payer(s) queued` });
      } else if (b.earnerCount < 3 && b.payerQueueDepth > 0) {
        alerts.push({ severity: 'WARNING', metric: 'available_earners', bucket,
          message: `Only ${b.earnerCount} earner(s) for ${b.payerQueueDepth} payer(s)` });
      }
      if (b.imbalanceScore < -0.7) {
        alerts.push({ severity: 'CRITICAL', metric: 'imbalance_score', bucket,
          message: `Severe undersupply (score ${b.imbalanceScore})` });
      } else if (b.imbalanceScore < -0.4) {
        alerts.push({ severity: 'WARNING', metric: 'imbalance_score', bucket,
          message: `Undersupply (score ${b.imbalanceScore})` });
      }
    }
    if (ringAcceptanceRate !== null) {
      if (ringAcceptanceRate < 0.35)
        alerts.push({ severity: 'CRITICAL', metric: 'ring_acceptance_rate', value: ringAcceptanceRate,
          message: 'Ring acceptance below 35% — ghost earner sweep needed' });
      else if (ringAcceptanceRate < 0.55)
        alerts.push({ severity: 'WARNING', metric: 'ring_acceptance_rate', value: ringAcceptanceRate,
          message: 'Ring acceptance below 55%' });
    }
    if (waitP90 !== null) {
      if (waitP90 > 55)
        alerts.push({ severity: 'CRITICAL', metric: 'payer_search_latency_p90', value: waitP90,
          message: `P90 time-to-find-earner is ${waitP90}s — supply critical` });
      else if (waitP90 > 30)
        alerts.push({ severity: 'WARNING', metric: 'payer_search_latency_p90', value: waitP90,
          message: `P90 time-to-find-earner is ${waitP90}s` });
    }
    if (callConnectRate !== null && callConnectRate < 0.65)
      alerts.push({ severity: 'CRITICAL', metric: 'call_connect_rate', value: callConnectRate,
        message: 'Call connect rate below 65% — check TURN/WebRTC' });
    else if (callConnectRate !== null && callConnectRate < 0.80)
      alerts.push({ severity: 'WARNING', metric: 'call_connect_rate', value: callConnectRate,
        message: 'Call connect rate below 80%' });
    if (repeatRate7d !== null) {
      if (repeatRate7d < 0.15)
        alerts.push({ severity: 'CRITICAL', metric: 'd7_repeat_rate', value: repeatRate7d,
          message: 'D7 repeat rate below 15%' });
      else if (repeatRate7d < 0.25)
        alerts.push({ severity: 'WARNING', metric: 'd7_repeat_rate', value: repeatRate7d,
          message: 'D7 repeat rate below 25%' });
    }
    if (blendedTake !== null) {
      if (blendedTake < 0.25)
        alerts.push({ severity: 'CRITICAL', metric: 'blended_take_rate', value: blendedTake,
          message: 'Blended take rate below 25% — tier mix drifting' });
      else if (blendedTake < 0.35)
        alerts.push({ severity: 'WARNING', metric: 'blended_take_rate', value: blendedTake,
          message: 'Blended take rate below 35%' });
    }

    // Response
    res.json({
      computed_at: new Date().toISOString(),
      window: req.query.window || '24h',
      window_hours: windowHours,
      filters: { surface: surfaceFilter || 'all', language: langFilter || 'all' },

      realtime: {
        total_online_users: totalOnline,
        total_available_earners: totalAvailableEarners,
        total_payer_queue_depth: totalPayerQueueDepth,
        earners_suppressed: suppressedKeys.length,
        earners_auto_paused: pausedKeys.length,
        buckets,
      },

      funnel: {
        ring_outcomes: outcomes,
        rings_initiated: ringsInitiated,
        calls_connected: callsConnected,
        earner_declines: earnerDeclined,
        ring_acceptance_rate: ringAcceptanceRate,
        payer_abandonment_rate: payerAbandonRate,
        // wait_seconds on ring_initiated = search latency (time to find an earner);
        // does NOT include the 15s ring window that is not yet tracked separately.
        search_latency_seconds: {
          p50: waitP50,
          p90: waitP90,
          note: 'Time from payer queue join to earner found. Add ~15s for ring answer to get total wait.',
        },
      },

      calls: {
        total_calls: cs.total_calls || 0,
        billable_calls: cs.billable_calls || 0,
        short_calls: cs.short_calls || 0,
        active_payers: cs.active_payers || 0,
        paying_payers: payingPayers,
        avg_duration_seconds: cs.avg_duration_s ? Number.parseFloat(Number.parseFloat(cs.avg_duration_s).toFixed(1)) : 0,
        total_paid_minutes: Math.floor((cs.total_duration_s || 0) / 60),
        call_connect_rate: callConnectRate,
      },

      revenue: {
        gross_revenue_inr: grossINR,
        revenue_per_active_payer_inr: rpAP,
        total_coins_charged: totalCoins,
        earner_payout_inr: Number.parseFloat((earnerPaise / 100).toFixed(2)),
        bloop_net_inr: Number.parseFloat((bloopNetPaise / 100).toFixed(2)),
        blended_take_rate: blendedTake,
        post_call_gift_rate: postCallGiftRate,
      },

      retention: {
        d7_repeat_rate: repeatRate7d,
        d7_cohort_size: repeatCohortSize,
        note: repeatRate7d === null ? 'Need payers with first call 7-14 days ago to compute' : undefined,
      },

      earners: {
        total_online: totalOnline,
        by_tier: earnersByTier,
        suppressed: suppressedKeys.length,
        auto_paused: pausedKeys.length,
      },

      alerts: [...alerts].sort((a, b) => (a.severity === 'CRITICAL' ? -1 : 1)),
      alert_count: {
        critical: alerts.filter(a => a.severity === 'CRITICAL').length,
        warning: alerts.filter(a => a.severity === 'WARNING').length,
      },
    });
  } catch (err) {
    console.error('[admin/marketplace-health]', err.message);
    res.status(500).json({ error: 'Failed to compute marketplace health', detail: err.message });
  }
});

// GET /api/admin/voice-intros/reported
// Voice intros with open reports, most-reported first. Only the user's current clip counts
// (reports against a clip they already replaced are ignored). ?limit= (default 50, max 200)
router.get('/voice-intros/reported', async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  try {
    const { rows } = await pgPool.query(
      `SELECT u.uuid AS user_id, u.name, u.gender, u.voice_intro_url, u.voice_intro_duration_sec,
              COUNT(r.id)::int AS report_count,
              ARRAY_AGG(DISTINCT r.reason) AS reasons,
              MAX(r.created_at) AS last_reported_at
       FROM voice_intro_reports r
       JOIN users u ON u.uuid = r.reported_uuid
       WHERE r.status = 'open'
         AND u.voice_intro_url IS NOT NULL
         AND r.clip_key = COALESCE(u.voice_intro_key, u.voice_intro_url)
       GROUP BY u.uuid, u.name, u.gender, u.voice_intro_url, u.voice_intro_duration_sec
       ORDER BY report_count DESC, last_reported_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ clips: rows });
  } catch (err) {
    console.error('[admin/voice-intros/reported]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/users/:userId/voice-intro
// Removes the user's voice intro (columns + stored file) and closes its open reports.
router.delete('/users/:userId/voice-intro', async (req, res) => {
  const userId = req.params.userId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return res.status(400).json({ error: 'userId must be a user uuid' });
  }
  try {
    const { rows } = await pgPool.query(
      `UPDATE users u SET voice_intro_url = NULL, voice_intro_key = NULL, voice_intro_duration_sec = NULL, updated_at = NOW()
       FROM (SELECT voice_intro_key, voice_intro_url FROM users WHERE uuid = $1) old
       WHERE u.uuid = $1
       RETURNING old.voice_intro_key AS old_key, old.voice_intro_url AS old_url`,
      [userId]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    if (!rows[0].old_url) return res.status(409).json({ error: 'User has no voice intro' });

    require('./profileRoutes').removeVoiceIntro(rows[0].old_key);
    const closed = await pgPool.query(
      `UPDATE voice_intro_reports SET status = 'removed', resolved_at = NOW()
       WHERE reported_uuid = $1 AND status = 'open'`,
      [userId]
    );
    redisClient?.del(`user:${userId}:profile`).catch(() => {});
    await recordAdminActionLogged(req, {
      action: 'voice_intro_remove', targetType: 'user', targetId: userId, details: { reports_closed: closed.rowCount },
    });
    res.json({ success: true, reports_closed: closed.rowCount });
  } catch (err) {
    console.error('[admin/users/:userId/voice-intro DELETE]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/calls/:callId
// Dispute lookup: the session, how it was billed (coins, locked rates, free seconds, earner credit) and every
// ledger row it produced. Read-only; payout destinations are not part of it.
router.get('/calls/:callId', async (req, res) => {
  const callId = String(req.params.callId || '');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(callId)) return res.status(400).json({ error: 'Invalid call id' });
  try {
    const { rows: [call] } = await pgPool.query(
      `SELECT cs.*, cu.name AS caller_name, ru.name AS receiver_name
       FROM call_sessions cs
       JOIN users cu ON cu.uuid = cs.caller_uuid
       LEFT JOIN users ru ON ru.uuid = cs.receiver_uuid
       WHERE cs.id = $1`,
      [callId]
    );
    if (!call) return res.status(404).json({ error: 'Call not found' });

    const [coins, minutes, actions] = await Promise.all([
      // user_uuid + created_at range keeps this on idx_coin_ledger_user_uuid instead of scanning the ledger
      pgPool.query(
        `SELECT id, change, reason, balance_after, created_at FROM coin_ledger
         WHERE user_uuid = $1 AND reference_id = $2 AND created_at >= $3::timestamptz - INTERVAL '1 day'
         ORDER BY id`,
        [call.caller_uuid, callId, call.created_at]
      ),
      pgPool.query(
        `SELECT id, user_uuid, call_type, minutes, reason, created_at FROM earner_minutes_ledger
         WHERE call_id = $1 AND reason = 'accrual' ORDER BY id`,
        [callId]
      ),
      pgPool.query(
        `SELECT admin_user, action, reason, details, created_at FROM admin_actions
         WHERE target_type = 'call' AND target_id = $1 ORDER BY created_at`,
        [callId]
      ),
    ]);

    const ledgerNet = coins.rows.reduce((n, r) => n + Number(r.change), 0);
    res.json({
      call,
      billing: {
        coins_charged: Number(call.coins_charged) || 0,
        coin_ledger_net: ledgerNet,
        ledger_matches_charge: ledgerNet === -(Number(call.coins_charged) || 0),
        earning_paise_awarded: Number(call.earning_paise_awarded) || 0,
        settled: !!call.settled_at,
      },
      coin_ledger: coins.rows,
      earner_minutes: minutes.rows,
      admin_actions: actions.rows,
    });
  } catch (err) {
    console.error('[admin/calls/:callId]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/withdrawals/:id/audit
// One withdrawal's full trail: the request (destination masked), its lock-in snapshots, every admin action taken
// on it, and the unpaid-minute movements it caused. Read-only.
router.get('/withdrawals/:id/audit', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'id must be an integer' });
  try {
    const { rows: [wr] } = await pgPool.query(
      `SELECT wr.id, wr.user_uuid, u.name AS earner_name, u.kyc_status, wr.status, wr.payout_type, wr.amount_paise,
              wr.fee_paise, wr.tds_deducted_paise, wr.net_amount_inr, wr.upi_id, wr.bank_account, wr.ifsc_code,
              wr.account_holder_name, wr.razorpay_payout_id, wr.razorpay_fund_account_id, wr.hold_until,
              wr.flagged_for_review, wr.flagged_reason, wr.flag_reviewed_by, wr.flag_reviewed_at, wr.flag_review_note,
              wr.utr_reference, wr.utr_filed_at, wr.rate_snapshot, wr.minutes_snapshot, wr.tier_key_locked,
              wr.admin_note, wr.created_at, wr.processed_at, wr.paid_at, wr.failed_at, wr.rejected_at, wr.cancelled_at
       FROM withdrawal_requests wr
       JOIN users u ON u.uuid = wr.user_uuid
       WHERE wr.id = $1`,
      [id]
    );
    if (!wr) return res.status(404).json({ error: 'Withdrawal not found' });

    const [actions, minutes] = await Promise.all([
      pgPool.query(
        `SELECT admin_user, super_admin, action, reason, details, created_at FROM admin_actions
         WHERE target_type = 'withdrawal' AND target_id = $1 ORDER BY created_at`,
        [String(id)]
      ),
      pgPool.query(
        `SELECT id, call_type, minutes, reason, created_at FROM earner_minutes_ledger
         WHERE withdrawal_id = $1 AND reason IN ('withdrawal', 'restore') ORDER BY id`,
        [id]
      ),
    ]);

    res.json({
      withdrawal: { ...wr, upi_id: maskUpi(wr.upi_id), bank_account: maskAcct(wr.bank_account) },
      admin_actions: actions.rows,
      minutes_movements: minutes.rows,
    });
  } catch (err) {
    console.error('[admin/withdrawals/:id/audit]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/slow-queries
// Returns the last N queries that exceeded the slow threshold or errored.
// Query params: ?min_ms=200 &limit=50 &errors=1
router.get('/slow-queries', (req, res) => {
  const minMs = Math.max(0, Number.parseInt(req.query.min_ms ?? '200', 10));
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit ?? '50', 10)));
  const errOnly = req.query.errors === '1';
  const rows = (queryLog ?? []).filter(r => r.ms > minMs && (!errOnly || r.err)).slice(0, limit);
  res.json({ threshold_ms: minMs, count: rows.length, queries: rows });
});

// Config endpoints

// GET /api/admin/config/tiers — current tier rates + payer rates (read-only; tiers are edited via /tiers)
router.get('/config/tiers', (req, res) => {
  const tiers = VALID_TIERS.map(name => ({ name, ...EARNER_TIERS[name] }));
  const firstTier = EARNER_TIERS[VALID_TIERS[0]];
  res.json({ tiers, payerRates: { ...PAYER_RATES }, earnerChatRatePaise: firstTier?.messagePaisePerMsg ?? 5 });
});

// PATCH /api/admin/config/earner-chat-rate — set a single global premium-message rate on every active tier
router.patch('/config/earner-chat-rate', async (req, res) => {
  const paise = Number(req.body?.ratePaise);
  if (!Number.isInteger(paise) || paise < 0) return res.status(400).json({ error: 'ratePaise must be a non-negative integer' });
  try {
    await pgPool.query('UPDATE earner_tiers SET message_rate_paise = $1, updated_at = NOW() WHERE is_active = true', [paise]);
    await require('../config/earnerTiers').loadTiersFromDb(pgPool).catch(() => {});
    res.json({ earnerChatRatePaise: paise });
  } catch (err) {
    console.error('[admin] earner-chat-rate update failed', err);
    res.status(500).json({ error: 'Failed to update earner chat rate' });
  }
});

// Earner tiers (DB-backed, admin CRUD)
// earner_tiers / tier_rate_versions are the only source of tier names, colors and rates.
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

async function validateTierThresholds(client, { excludeId = null, thresholdMinutes, isActive }) {
  if (!isActive) return null; // inactive tiers don't participate in ordering checks
  const { rows } = await client.query(
    `SELECT id, tier_key, threshold_minutes FROM earner_tiers WHERE is_active = true AND id != COALESCE($1, -1) ORDER BY threshold_minutes ASC`,
    [excludeId]
  );
  if (rows.some(r => Number(r.threshold_minutes) === Number(thresholdMinutes))) {
    return 'threshold_minutes must be unique among active tiers';
  }
  return null;
}

// GET /api/admin/tiers — list all tiers (incl. inactive) with their current effective rate
router.get('/tiers', async (req, res) => {
  try {
    const { rows } = await pgPool.query(
      `SELECT t.*, v.audio_rate_paise AS current_audio_rate_paise, v.video_rate_paise AS current_video_rate_paise,
              v.promo_cap_minutes AS current_promo_cap_minutes, v.promo_cap_pct AS current_promo_cap_pct,
              v.effective_from AS current_effective_from,
              (SELECT COUNT(*)::int FROM users u WHERE u.earner_tier = t.tier_key) AS earner_count
       FROM earner_tiers t
       LEFT JOIN LATERAL (
         SELECT * FROM tier_rate_versions WHERE tier_id = t.id AND effective_from <= NOW()
         ORDER BY effective_from DESC LIMIT 1
       ) v ON true
       ORDER BY t.sort_order ASC`
    );
    res.json({ tiers: rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/admin/tiers/:id/history — rate version history for one tier
router.get('/tiers/:id/history', async (req, res) => {
  try {
    const { rows } = await pgPool.query(
      'SELECT * FROM tier_rate_versions WHERE tier_id = $1 ORDER BY effective_from DESC',
      [req.params.id]
    );
    res.json({ versions: rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Per-tier matchmaking/quality settings shared by create and edit. Null/undefined leave as is (or use the default).
function validateTierExtras({ dailyTargetPaise, qualityPrior }) {
  if (dailyTargetPaise != null && !(Number.isInteger(Number(dailyTargetPaise)) && Number(dailyTargetPaise) >= 0)) {
    return 'dailyTargetPaise must be a whole number of paise, 0 or more';
  }
  if (qualityPrior != null && !(Number(qualityPrior) >= 0 && Number(qualityPrior) <= 1)) {
    return 'qualityPrior must be between 0 and 1';
  }
  return null;
}

// POST /api/admin/tiers — create a new tier + its initial rate version
router.post('/tiers', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;

  const {
    tierKey, displayName, thresholdMinutes, audioRatePaise, videoRatePaise,
    messageRatePaise = null, promoCapMinutes = null, promoCapPct = null,
    sortOrder = 0, color = null, dailyTargetPaise = null, qualityPrior = null
  } = req.body;

  if (!tierKey || !displayName || thresholdMinutes == null || audioRatePaise == null || videoRatePaise == null) {
    return res.status(400).json({ error: 'tierKey, displayName, thresholdMinutes, audioRatePaise, videoRatePaise are required' });
  }
  const tierExtrasErr = validateTierExtras({ dailyTargetPaise, qualityPrior });
  if (tierExtrasErr) return res.status(400).json({ error: tierExtrasErr });
  if (!/^[a-z][a-z0-9_]{1,23}$/.test(tierKey)) {
    return res.status(400).json({ error: 'tierKey must be 2-24 lowercase letters, digits or underscores, starting with a letter' });
  }
  if (color != null && !HEX_COLOR.test(color)) return res.status(400).json({ error: 'color must be a hex value like #f59e0b' });
  if (messageRatePaise != null && Number(messageRatePaise) < 0) {
    return res.status(400).json({ error: 'messageRatePaise must be nonnegative' });
  }
  if (Number(thresholdMinutes) < 0 || Number(audioRatePaise) < 0 || Number(videoRatePaise) < 0) {
    return res.status(400).json({ error: 'thresholdMinutes, audioRatePaise, videoRatePaise must be nonnegative' });
  }
  if (promoCapMinutes != null && promoCapPct != null) {
    return res.status(400).json({ error: 'Set only one of promoCapMinutes or promoCapPct, not both' });
  }

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');

    const thresholdErr = await validateTierThresholds(client, { thresholdMinutes, isActive: true });
    if (thresholdErr) { await client.query('ROLLBACK'); return res.status(400).json({ error: thresholdErr }); }

    const { rows } = await client.query(
      `INSERT INTO earner_tiers (tier_key, display_name, threshold_minutes, audio_rate_paise, video_rate_paise, message_rate_paise, promo_cap_minutes, promo_cap_pct, sort_order, is_active, color, daily_target_paise, quality_prior)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,COALESCE($11, 25000),COALESCE($12, 0.5)) RETURNING *`,
      [tierKey, String(displayName).trim(), thresholdMinutes, audioRatePaise, videoRatePaise, messageRatePaise, promoCapMinutes, promoCapPct, sortOrder, color, dailyTargetPaise, qualityPrior]
    );
    const tier = rows[0];
    await client.query(
      `INSERT INTO tier_rate_versions (tier_id, audio_rate_paise, video_rate_paise, promo_cap_minutes, promo_cap_pct, effective_from, created_by)
       VALUES ($1,$2,$3,$4,$5,NOW(),$6)`,
      [tier.id, audioRatePaise, videoRatePaise, promoCapMinutes, promoCapPct, adminActor(req)]
    );
    const orderErr = await tierOrderingError(client);
    if (orderErr) { await client.query('ROLLBACK'); return res.status(400).json({ error: orderErr }); }
    await recordAdminAction(client, req, { action: 'tier_create', targetType: 'earner_tier', targetId: String(tier.id), reason, details: req.body });
    await client.query('COMMIT');
    reloadTiers();
    res.json({ ok: true, tier });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

// PATCH /api/admin/tiers/:id — edit name, color, threshold, order, rates, active state.
// Rate/cap fields insert a new tier_rate_versions row (optionally future-dated via effectiveFrom).
// isActive:false goes through the same removal guardrails + earner reassignment as /deactivate.
router.patch('/tiers/:id', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;

  const { displayName, thresholdMinutes, sortOrder, isActive, audioRatePaise, videoRatePaise, messageRatePaise, promoCapMinutes, promoCapPct, effectiveFrom, color, dailyTargetPaise, qualityPrior } = req.body;
  if (displayName != null && !String(displayName).trim()) return res.status(400).json({ error: "displayName can't be empty" });
  const tierExtrasErr = validateTierExtras({ dailyTargetPaise, qualityPrior });
  if (tierExtrasErr) return res.status(400).json({ error: tierExtrasErr });
  if (color != null && !HEX_COLOR.test(color)) return res.status(400).json({ error: 'color must be a hex value like #f59e0b' });
  if (messageRatePaise != null && Number(messageRatePaise) < 0) {
    return res.status(400).json({ error: 'messageRatePaise must be nonnegative' });
  }
  if ([audioRatePaise, videoRatePaise, thresholdMinutes].some(v => v != null && Number(v) < 0)) {
    return res.status(400).json({ error: 'Rates and threshold must be nonnegative' });
  }
  if (promoCapMinutes != null && promoCapPct != null) {
    return res.status(400).json({ error: 'Set only one of promoCapMinutes or promoCapPct, not both' });
  }

  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows: existingRows } = await client.query('SELECT * FROM earner_tiers WHERE id = $1 FOR UPDATE', [req.params.id]);
    const existing = existingRows[0];
    if (!existing) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tier not found' }); }

    const deactivating = isActive === false && existing.is_active;
    if (deactivating) {
      const guard = await tierRemovalGuard(client, existing);
      if (guard) { await client.query('ROLLBACK'); return res.status(400).json({ error: guard }); }
      const n = await tierEarnerCount(client, existing.tier_key);
      if (n > 0 && req.body.confirm !== true) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: affectedMessage(n), affectedEarnerCount: n });
      }
    }

    if (thresholdMinutes != null) {
      const thresholdErr = await validateTierThresholds(client, {
        excludeId: existing.id, thresholdMinutes,
        isActive: isActive != null ? isActive : existing.is_active,
      });
      if (thresholdErr) { await client.query('ROLLBACK'); return res.status(400).json({ error: thresholdErr }); }
    }

    const fields = [];
    const values = [];
    let i = 1;
    if (displayName != null)      { fields.push(`display_name = $${++i}`);       values.push(String(displayName).trim()); }
    if (color !== undefined)       { fields.push(`color = $${++i}`);              values.push(color); }
    if (thresholdMinutes != null) { fields.push(`threshold_minutes = $${++i}`);  values.push(thresholdMinutes); }
    if (sortOrder != null)        { fields.push(`sort_order = $${++i}`);         values.push(sortOrder); }
    if (isActive != null)         { fields.push(`is_active = $${++i}`);          values.push(isActive); }
    if (messageRatePaise != null) { fields.push(`message_rate_paise = $${++i}`); values.push(messageRatePaise); }
    if (dailyTargetPaise != null) { fields.push(`daily_target_paise = $${++i}`); values.push(dailyTargetPaise); }
    if (qualityPrior != null)     { fields.push(`quality_prior = $${++i}`);      values.push(qualityPrior); }
    if (fields.length) {
      fields.push('updated_at = now()');
      await client.query(`UPDATE earner_tiers SET ${fields.join(', ')} WHERE id = $1`, [req.params.id, ...values]);
    }

    const finalCapPct = promoCapPct !== undefined ? promoCapPct : existing.promo_cap_pct;
    const finalCapMinutes = promoCapMinutes !== undefined ? promoCapMinutes : existing.promo_cap_minutes;
    if (audioRatePaise != null || videoRatePaise != null || promoCapMinutes !== undefined || promoCapPct !== undefined) {
      if (finalCapMinutes != null && finalCapPct != null) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Only one of promoCapMinutes or promoCapPct can be set — clear the other one explicitly (send it as null)' });
      }
      await client.query(
        `INSERT INTO tier_rate_versions (tier_id, audio_rate_paise, video_rate_paise, promo_cap_minutes, promo_cap_pct, effective_from, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          req.params.id,
          audioRatePaise ?? existing.audio_rate_paise,
          videoRatePaise ?? existing.video_rate_paise,
          finalCapMinutes, finalCapPct,
          effectiveFrom ? new Date(effectiveFrom) : new Date(),
          adminActor(req),
        ]
      );
      // Keep earner_tiers' own rate columns as a convenience mirror of the latest version.
      await client.query(
        `UPDATE earner_tiers SET audio_rate_paise = $2, video_rate_paise = $3, promo_cap_minutes = $4, promo_cap_pct = $5, updated_at = now() WHERE id = $1`,
        [req.params.id, audioRatePaise ?? existing.audio_rate_paise, videoRatePaise ?? existing.video_rate_paise, finalCapMinutes, finalCapPct]
      );
    }

    const orderErr = await tierOrderingError(client);
    if (orderErr) { await client.query('ROLLBACK'); return res.status(400).json({ error: orderErr }); }

    const moved = deactivating ? await reassignTierEarners(client, existing, 'deactivated') : null;
    await recordAdminAction(client, req, { action: 'tier_update', targetType: 'earner_tier', targetId: req.params.id, reason, details: { ...req.body, reassigned: moved || undefined } });
    await client.query('COMMIT');
    reloadTiers();
    const { rows: updated } = await pgPool.query('SELECT * FROM earner_tiers WHERE id = $1', [req.params.id]);
    res.json({ ok: true, tier: updated[0], reassigned: moved });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

// Active tiers must be strictly increasing in both sort order and threshold, and the
// lowest active tier must start at 0 minutes (every earner needs a base tier).
async function tierOrderingError(client) {
  const { rows } = await client.query(
    'SELECT tier_key, threshold_minutes, sort_order FROM earner_tiers WHERE is_active = true ORDER BY sort_order ASC, threshold_minutes ASC'
  );
  if (!rows.length) return 'At least one tier must stay active';
  if (Number(rows[0].threshold_minutes) !== 0) return `The lowest active tier (${rows[0].tier_key}) must have a 0-minute threshold — it's the base tier every earner starts on`;
  for (let i = 1; i < rows.length; i++) {
    if (Number(rows[i].sort_order) === Number(rows[i - 1].sort_order)) {
      return `Sort order must be unique among active tiers (${rows[i - 1].tier_key} and ${rows[i].tier_key} share ${rows[i].sort_order})`;
    }
    if (Number(rows[i].threshold_minutes) <= Number(rows[i - 1].threshold_minutes)) {
      return `A tier with a higher sort order needs a higher threshold (${rows[i].tier_key} vs ${rows[i - 1].tier_key})`;
    }
  }
  return null;
}

// Refuses a deactivate/delete that would leave no active tiers or no 0-minute base tier.
async function tierRemovalGuard(client, tier) {
  if (!tier.is_active) return null;
  const { rows } = await client.query(
    'SELECT threshold_minutes FROM earner_tiers WHERE is_active = true AND id <> $1',
    [tier.id]
  );
  if (!rows.length) return 'This is the only active tier — activate another tier first';
  if (!rows.some(r => Number(r.threshold_minutes) === 0)) {
    return 'No other active tier has a 0-minute threshold — set one up as the base tier before removing this one';
  }
  return null;
}

async function tierEarnerCount(client, tierKey) {
  const { rows: [{ n }] } = await client.query('SELECT COUNT(*)::int AS n FROM users WHERE earner_tier = $1', [tierKey]);
  return n;
}

const affectedMessage = (n) =>
  `${n} earner(s) are on this tier — each will move to the highest remaining tier they qualify for this period. Resend with confirm: true to proceed.`;

function reloadTiers() {
  require('../config/earnerTiers').loadTiersFromDb(pgPool).catch(() => {});
  runtimeConfig.publishReload();
}

// Moves every earner off `tier` (being deactivated or deleted) to the highest remaining
// active tier whose threshold they meet with this period's qualification minutes,
// falling back to the lowest active tier. Runs inside the caller's transaction.
async function reassignTierEarners(client, tier, verb) {
  const { qualificationMinutes } = require('../services/tierService');
  const { rows: remaining } = await client.query(
    `SELECT tier_key, display_name, threshold_minutes, promo_cap_minutes, promo_cap_pct, sort_order
     FROM earner_tiers WHERE is_active = true AND id <> $1 ORDER BY sort_order ASC`,
    [tier.id]
  );
  if (!remaining.length) throw new Error('No active tier left to move earners to');
  const candidates = remaining.map(r => ({
    key: r.tier_key, displayName: r.display_name, thresholdMinutes: Number(r.threshold_minutes),
    promoCapMinutes: r.promo_cap_minutes, promoCapPct: r.promo_cap_pct != null ? Number(r.promo_cap_pct) : null,
  }));

  const { rows: users } = await client.query(
    'SELECT uuid FROM users WHERE earner_tier = $1 FOR UPDATE',
    [tier.tier_key]
  );
  if (!users.length) return { moved: 0, to: {} };
  const ids = users.map(u => u.uuid);
  const { rows: periods } = await client.query(
    `SELECT DISTINCT ON (earner_uuid) * FROM earner_performance_periods
     WHERE earner_uuid = ANY($1::uuid[]) AND review_status = 'active'
     ORDER BY earner_uuid, period_start DESC`,
    [ids]
  );
  const periodBy = new Map(periods.map(p => [p.earner_uuid, p]));

  const to = {};
  for (const uuid of ids) {
    const period = periodBy.get(uuid) || {};
    let target = candidates[0];
    let minutes = 0;
    for (const c of candidates) {
      const q = qualificationMinutes(period, c);
      if (q.total >= c.thresholdMinutes) { target = c; minutes = q.total; }
    }
    to[target.key] = (to[target.key] || 0) + 1;
    await client.query(
      'UPDATE users SET earner_tier = $2, tier_effective_at = NOW(), cooldown_started_at = NULL WHERE uuid = $1',
      [uuid, target.key]
    );
    if (period.id) {
      await client.query('UPDATE earner_performance_periods SET missed_period_count = 0 WHERE id = $1', [period.id]);
    }
    await client.query(
      `INSERT INTO earner_tier_history
         (earner_uuid, previous_tier, new_tier, change_type, chargeable_minutes_at_decision, reason, source)
       VALUES ($1,$2,$3,'admin_override',$4,$5,'admin')`,
      [uuid, tier.tier_key, target.key, Math.floor(minutes), `Tier ${tier.display_name} was ${verb} by an admin`]
    );
    await client.query(
      `INSERT INTO notifications (user_uuid, type, message, created_at) VALUES ($1, 'tier_changed', $2, NOW())`,
      [uuid, `The ${tier.display_name} tier has been retired. You're now on ${target.displayName}.`]
    );
  }
  return { moved: ids.length, to };
}

// POST /api/admin/tiers/:id/activate | /deactivate
router.post('/tiers/:id/:action(activate|deactivate)', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  const isActive = req.params.action === 'activate';
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows: tierRows } = await client.query('SELECT * FROM earner_tiers WHERE id = $1 FOR UPDATE', [req.params.id]);
    const tier = tierRows[0];
    if (!tier) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tier not found' }); }

    if (isActive) {
      const err = await validateTierThresholds(client, { excludeId: tier.id, thresholdMinutes: tier.threshold_minutes, isActive: true });
      if (err) { await client.query('ROLLBACK'); return res.status(400).json({ error: err }); }
    } else if (tier.is_active) {
      const guard = await tierRemovalGuard(client, tier);
      if (guard) { await client.query('ROLLBACK'); return res.status(400).json({ error: guard }); }
      const n = await tierEarnerCount(client, tier.tier_key);
      if (n > 0 && req.body.confirm !== true) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: affectedMessage(n), affectedEarnerCount: n });
      }
    }

    const { rows } = await client.query(
      'UPDATE earner_tiers SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING *',
      [req.params.id, isActive]
    );
    const orderErr = await tierOrderingError(client);
    if (orderErr) { await client.query('ROLLBACK'); return res.status(400).json({ error: orderErr }); }

    const moved = !isActive && tier.is_active ? await reassignTierEarners(client, tier, 'switched off') : null;
    await recordAdminAction(client, req, { action: `tier_${req.params.action}`, targetType: 'earner_tier', targetId: req.params.id, reason, details: moved || undefined });
    await client.query('COMMIT');
    reloadTiers();
    res.json({ ok: true, tier: rows[0], reassigned: moved });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

// DELETE /api/admin/tiers/:id — only for tiers with no rate history and no earner tier history
// (e.g. one created by mistake). Anything with history must be deactivated instead so past
// calls/withdrawals stay auditable. Earners on it are reassigned first.
router.delete('/tiers/:id', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [tier] } = await client.query('SELECT * FROM earner_tiers WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!tier) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tier not found' }); }

    const { rows: [refs] } = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM tier_rate_versions WHERE tier_id = $1) AS versions,
              (SELECT COUNT(*)::int FROM tier_rate_versions WHERE tier_id = $1 AND created_by = 'seed') AS seeded,
              (SELECT COUNT(*)::int FROM earner_tier_history WHERE previous_tier = $2 OR new_tier = $2) AS history,
              (SELECT COUNT(*)::int FROM call_sessions WHERE earner_tier_at_start = $2) AS calls,
              (SELECT COUNT(*)::int FROM withdrawal_requests WHERE tier_key_locked = $2) AS withdrawals`,
      [tier.id, tier.tier_key]
    );
    if (refs.versions > 1 || refs.seeded > 0 || refs.history > 0 || refs.calls > 0 || refs.withdrawals > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This tier has rate or earner history — switch it off instead so past records stay auditable.', mustDeactivate: true });
    }

    const guard = await tierRemovalGuard(client, tier);
    if (guard) { await client.query('ROLLBACK'); return res.status(400).json({ error: guard }); }
    const n = await tierEarnerCount(client, tier.tier_key);
    if (n > 0 && req.body.confirm !== true) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: affectedMessage(n), affectedEarnerCount: n });
    }

    const moved = n > 0 ? await reassignTierEarners(client, tier, 'deleted') : null;
    await client.query('DELETE FROM tier_rate_versions WHERE tier_id = $1', [tier.id]);
    await client.query('DELETE FROM earner_tiers WHERE id = $1', [tier.id]);
    await recordAdminAction(client, req, { action: 'tier_delete', targetType: 'earner_tier', targetId: String(tier.id), reason, details: { tierKey: tier.tier_key, reassigned: moved } });
    await client.query('COMMIT');
    reloadTiers();
    res.json({ ok: true, deleted: tier.tier_key, reassigned: moved });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

// POST /api/admin/tiers/:id/preview — non-persisting impact preview for a proposed
// rate/threshold change: how many earners are on this tier now, and what their current
// unpaid minutes would be worth under the old rate vs. the proposed one.
router.post('/tiers/:id/preview', async (req, res) => {
  try {
    const { rows: [tier] } = await pgPool.query('SELECT * FROM earner_tiers WHERE id = $1', [req.params.id]);
    if (!tier) return res.status(404).json({ error: 'Tier not found' });

    const proposedAudioRatePaise = req.body.audioRatePaise != null ? Number(req.body.audioRatePaise) : Number(tier.audio_rate_paise);
    const proposedVideoRatePaise = req.body.videoRatePaise != null ? Number(req.body.videoRatePaise) : Number(tier.video_rate_paise);
    const { rows: earners } = await pgPool.query(
      'SELECT unpaid_audio_minutes, unpaid_video_minutes FROM users WHERE earner_tier = $1',
      [tier.tier_key]
    );

    let currentTotalEstimatePaise = 0;
    let proposedTotalEstimatePaise = 0;
    for (const e of earners) {
      const audioMin = Number(e.unpaid_audio_minutes) || 0;
      const videoMin = Number(e.unpaid_video_minutes) || 0;
      currentTotalEstimatePaise += audioMin * Number(tier.audio_rate_paise) + videoMin * Number(tier.video_rate_paise);
      proposedTotalEstimatePaise += audioMin * proposedAudioRatePaise + videoMin * proposedVideoRatePaise;
    }

    res.json({
      tierKey: tier.tier_key,
      affectedEarnerCount: earners.length,
      currentTotalEstimatePaise: Math.round(currentTotalEstimatePaise),
      proposedTotalEstimatePaise: Math.round(proposedTotalEstimatePaise),
      deltaPaise: Math.round(proposedTotalEstimatePaise - currentTotalEstimatePaise),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Earner payout visibility

// GET /api/admin/earners/payouts — searchable/filterable list of earners' payout state
router.get('/earners/payouts', async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const offset = (page - 1) * limit;
  const search = (req.query.search || '').trim();
  const tier = (req.query.tier || '').trim() || null;
  const minUnpaidPaise = req.query.minUnpaidPaise != null ? Number(req.query.minUnpaidPaise) : null;

  try {
    // Estimate value in SQL (tier rate * unpaid minutes) so sorting/filtering by it doesn't need a per-row JS loop.
    const { rows } = await pgPool.query(
      `SELECT u.uuid, u.name, u.email, u.earner_tier, u.unpaid_audio_minutes, u.unpaid_video_minutes,
              (u.unpaid_audio_minutes * t.audio_rate_paise + u.unpaid_video_minutes * t.video_rate_paise) AS estimated_value_paise,
              (SELECT status FROM withdrawal_requests wr WHERE wr.user_uuid = u.uuid ORDER BY wr.created_at DESC LIMIT 1) AS last_withdrawal_status,
              (SELECT created_at FROM withdrawal_requests wr WHERE wr.user_uuid = u.uuid ORDER BY wr.created_at DESC LIMIT 1) AS last_withdrawal_at
       FROM users u
       JOIN earner_tiers t ON t.tier_key = u.earner_tier
       WHERE u.is_earner = true
         AND ($1::text IS NULL OR u.name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%' OR u.uuid::text = $1)
         AND ($2::text IS NULL OR u.earner_tier = $2)
         AND ($3::numeric IS NULL OR (u.unpaid_audio_minutes * t.audio_rate_paise + u.unpaid_video_minutes * t.video_rate_paise) >= $3)
       ORDER BY estimated_value_paise DESC
       LIMIT $4 OFFSET $5`,
      [search || null, tier, minUnpaidPaise, limit, offset]
    );
    const { rows: [{ total }] } = await pgPool.query(
      `SELECT COUNT(*)::int AS total
       FROM users u JOIN earner_tiers t ON t.tier_key = u.earner_tier
       WHERE u.is_earner = true
         AND ($1::text IS NULL OR u.name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%' OR u.uuid::text = $1)
         AND ($2::text IS NULL OR u.earner_tier = $2)
         AND ($3::numeric IS NULL OR (u.unpaid_audio_minutes * t.audio_rate_paise + u.unpaid_video_minutes * t.video_rate_paise) >= $3)`,
      [search || null, tier, minUnpaidPaise]
    );
    res.json({ earners: rows, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/admin/earners/payouts/stuck — pending/processing withdrawals older than ?hours (default 48)
router.get('/earners/payouts/stuck', async (req, res) => {
  const hours = Math.max(1, Number.parseInt(req.query.hours, 10) || 48);
  try {
    const { rows } = await pgPool.query(
      `SELECT wr.id, wr.status, wr.amount_paise, wr.created_at, wr.tier_key_locked,
              u.uuid AS earner_uuid, u.name AS earner_name
       FROM withdrawal_requests wr
       JOIN users u ON u.uuid = wr.user_uuid
       WHERE wr.status IN ('pending', 'processing')
         AND wr.created_at < NOW() - ($1 || ' hours')::interval
       ORDER BY wr.created_at ASC`,
      [hours]
    );
    res.json({ stuck: rows, thresholdHours: hours });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/admin/earners/:userId/payout — one earner's full payout picture
router.get('/earners/:userId/payout', async (req, res) => {
  if (!UUID_RE.test(req.params.userId)) return res.status(400).json({ error: 'Invalid user id' });
  try {
    const { rows: [earner] } = await pgPool.query(
      'SELECT uuid, name, email, earner_tier, unpaid_audio_minutes, unpaid_video_minutes, cooldown_started_at FROM users WHERE uuid = $1 AND is_earner = true',
      [req.params.userId]
    );
    if (!earner) return res.status(404).json({ error: 'Earner not found' });

    // Same rates the withdrawal quote uses (honours TIER_PAYOUT_ENABLED).
    const pay = require('../services/tierService').effectivePayRates(earner.earner_tier);
    const estimatedValuePaise =
      Math.round(Number(earner.unpaid_audio_minutes) * pay.audioPaisePerMin) +
      Math.round(Number(earner.unpaid_video_minutes) * pay.videoPaisePerMin);

    const { rows: [period] } = await pgPool.query(
      `SELECT accepted_audio_minutes, accepted_video_minutes, promo_minutes_granted, missed_period_count
       FROM earner_performance_periods WHERE earner_uuid = $1 AND review_status = 'active'
       ORDER BY period_start DESC LIMIT 1`,
      [req.params.userId]
    );
    const { rows: withdrawals } = await pgPool.query(
      `SELECT id, status, amount_paise, amount_inr, tier_key_locked, rate_snapshot, minutes_snapshot, created_at, paid_at, failed_at
       FROM withdrawal_requests WHERE user_uuid = $1 ORDER BY created_at DESC LIMIT 25`,
      [req.params.userId]
    );
    const { rows: [{ lifetime_withdrawn_paise, paid_count }] } = await pgPool.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS lifetime_withdrawn_paise, COUNT(*)::int AS paid_count
       FROM withdrawal_requests WHERE user_uuid = $1 AND status = 'paid'`,
      [req.params.userId]
    );

    res.json({
      earner: { uuid: earner.uuid, name: earner.name, email: earner.email, tier: earner.earner_tier },
      unpaid: {
        audioMinutes: Number(earner.unpaid_audio_minutes),
        videoMinutes: Number(earner.unpaid_video_minutes),
        estimatedValuePaise,
        currentTierKey: earner.earner_tier,
      },
      qualification: period ? {
        acceptedAudioMinutes: Number(period.accepted_audio_minutes),
        acceptedVideoMinutes: Number(period.accepted_video_minutes),
        promoMinutesGranted: Number(period.promo_minutes_granted),
        missedPeriodCount: period.missed_period_count,
        cooldownActive: (period.missed_period_count || 0) > 0,
      } : null,
      cooldownStartedAt: earner.cooldown_started_at,
      withdrawals,
      lifetimeWithdrawn: { totalPaise: Number(lifetime_withdrawn_paise), count: paid_count },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PATCH /api/admin/config/payer-rates — update payer coin rates
router.patch('/config/payer-rates', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const { reason: _r, ...rates } = req.body;
    await runtimeConfig.savePayerRates(rates);
    await recordAdminAction(pgPool, req, { action: 'config_payer_rates', targetType: 'config', targetId: 'payer-rates', reason, details: rates });
    res.json({ ok: true, payerRates: { ...PAYER_RATES } });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Money overview
// A live reconciliation in ₹: money received, what is owed to companions and referrers, what is left, and
// what is yours. Companion earnings are minutes valued at each tier's CURRENT rate (what a withdrawal would
// lock in today). Coins customers have not used yet are treated as not earned: the money is in, but the
// service is still owed.
// yours = received - paid to companions - TDS held - paid to referrers - owed to companions
//       - owed to referrers - unused customer coins - gateway fees
// Withdrawal fees are not deducted because the platform keeps them.
router.get('/finance/overview', async (req, res) => {
  const role = req.admin?.role || 'super';
  if (role !== 'super' && role !== 'finance') {
    return res.status(403).json({ error: 'Only super and finance admins can see the money overview' });
  }
  const feePct = Math.min(20, Math.max(0, Number(req.query.feePct) || 0));
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const q = (sql) => pgPool.query(sql).then(r => r.rows);

  try {
    const tierService = require('../services/tierService');
    const [recv, paid, pending, minutes, wallet, refBal, payerRefBal, commission, coins] = await Promise.all([
      q(`SELECT COALESCE(SUM(amount_inr) FILTER (WHERE status = 'captured'), 0)::float AS received,
                COUNT(*) FILTER (WHERE status = 'captured')::int AS payments,
                COALESCE(SUM(coins_credited) FILTER (WHERE status = 'captured'), 0)::float AS coins,
                COALESCE(SUM(amount_inr) FILTER (WHERE status = 'refunded'), 0)::float AS refunded,
                COALESCE(SUM(amount_inr) FILTER (WHERE status = 'captured' AND completed_at >= NOW() - INTERVAL '1 day'), 0)::float AS last_24h,
                COALESCE(SUM(amount_inr) FILTER (WHERE status = 'captured' AND completed_at >= NOW() - INTERVAL '7 days'), 0)::float AS last_7d,
                COALESCE(SUM(amount_inr) FILTER (WHERE status = 'captured' AND completed_at >= NOW() - INTERVAL '30 days'), 0)::float AS last_30d
         FROM razorpay_transactions`),
      q(`SELECT COALESCE(SUM(amount_paise), 0)::float / 100 AS gross,
                COALESCE(SUM(COALESCE(net_amount_inr, amount_inr - (COALESCE(fee_paise, 0) + tds_deducted_paise) / 100.0)), 0)::float AS net,
                COALESCE(SUM(tds_deducted_paise), 0)::float / 100 AS tds,
                COALESCE(SUM(COALESCE(fee_paise, 0)), 0)::float / 100 AS fees,
                COUNT(*)::int AS n
         FROM withdrawal_requests WHERE status = 'paid'`),
      q(`SELECT COALESCE(SUM(amount_paise), 0)::float / 100 AS inr, COUNT(*)::int AS n
         FROM withdrawal_requests WHERE status IN ('pending', 'processing')`),
      q(`SELECT earner_tier, COUNT(*)::int AS earners,
                COALESCE(SUM(unpaid_audio_minutes), 0)::float AS audio, COALESCE(SUM(unpaid_video_minutes), 0)::float AS video
         FROM users WHERE unpaid_audio_minutes > 0 OR unpaid_video_minutes > 0 GROUP BY earner_tier`),
      q(`SELECT COALESCE(SUM(earner_wallet_paise), 0)::float / 100 AS inr FROM users`),
      q(`SELECT COALESCE(SUM(commission_balance_inr), 0)::float AS inr FROM referral_codes`),
      q(`SELECT COALESCE(SUM(payer_referral_inr_balance), 0)::float AS inr FROM users`),
      q(`SELECT COALESCE(SUM(amount_inr) FILTER (WHERE status = 'paid'), 0)::float AS paid,
                COALESCE(SUM(amount_inr) FILTER (WHERE status IN ('pending', 'approved')), 0)::float AS pending,
                COUNT(*) FILTER (WHERE status IN ('pending', 'approved'))::int AS pending_n
         FROM commission_withdrawals`),
      q(`SELECT COALESCE(SUM(coin_balance), 0)::float AS coins, COUNT(*) FILTER (WHERE coin_balance > 0)::int AS holders FROM users`),
    ]);

    const received = recv[0].received;
    const inrPerCoin = recv[0].coins > 0 ? received / recv[0].coins : 0;

    const byTier = minutes.map(r => {
      const tier = r.earner_tier || DEFAULT_TIER;
      const pay = tierService.effectivePayRates(tier);
      return {
        tier, earners: r.earners, audioMinutes: r2(r.audio), videoMinutes: r2(r.video),
        valueInr: r2((r.audio * pay.audioPaisePerMin + r.video * pay.videoPaisePerMin) / 100),
      };
    });

    const unpaidMinutesInr = byTier.reduce((s, t) => s + t.valueInr, 0);
    const companionsOwed = unpaidMinutesInr + wallet[0].inr + pending[0].inr;
    const referrersOwed = refBal[0].inr + payerRefBal[0].inr + commission[0].pending;
    const unusedCoinsInr = coins[0].coins * inrPerCoin;
    const gatewayFees = received * feePct / 100;

    res.json({
      asof: new Date().toISOString(),
      feePct,
      received: {
        inr: r2(received), payments: recv[0].payments, refundedInr: r2(recv[0].refunded),
        last24hInr: r2(recv[0].last_24h), last7dInr: r2(recv[0].last_7d), last30dInr: r2(recv[0].last_30d),
        paddleUsdNotIncluded: null,
      },
      companions: {
        paidOutNetInr: r2(paid[0].net), paidWithdrawals: paid[0].n, tdsHeldInr: r2(paid[0].tds), feesKeptInr: r2(paid[0].fees),
        unpaidMinutesInr: r2(unpaidMinutesInr), earnersWithMinutes: byTier.reduce((s, t) => s + t.earners, 0),
        unpaidAudioMinutes: r2(byTier.reduce((s, t) => s + t.audioMinutes, 0)),
        unpaidVideoMinutes: r2(byTier.reduce((s, t) => s + t.videoMinutes, 0)),
        byTier,
        walletInr: r2(wallet[0].inr),
        pendingWithdrawalsInr: r2(pending[0].inr), pendingWithdrawals: pending[0].n,
        owedInr: r2(companionsOwed),
      },
      referrers: {
        paidOutInr: r2(commission[0].paid),
        balancesInr: r2(refBal[0].inr + payerRefBal[0].inr),
        pendingWithdrawalsInr: r2(commission[0].pending), pendingWithdrawals: commission[0].pending_n,
        owedInr: r2(referrersOwed),
      },
      customers: { unusedCoins: Math.round(coins[0].coins), holders: coins[0].holders, inrPerCoin: Math.round(inrPerCoin * 10000) / 10000, unusedCoinsInr: r2(unusedCoinsInr) },
      gatewayFeesInr: r2(gatewayFees),
      leftAfterCompanionsInr: r2(received - paid[0].net - companionsOwed),
      yoursInr: r2(received - paid[0].net - paid[0].tds - commission[0].paid - companionsOwed - referrersOwed - unusedCoinsInr - gatewayFees),
    });
  } catch (e) {
    console.error('[admin/finance/overview]', e.message);
    res.status(500).json({ error: 'Could not load the money overview' });
  }
});

// Coin packs

// One row per successful coin purchase on any gateway: who bought, which pack, when, and the ₹ paid.
// Paddle orders carry a dollar amount, so their ₹ is 0 here; they still count as purchases and buyers.
const PACK_BUYS = `
  SELECT cp.user_uuid, cp.pack_id, cp.created_at, COALESCE(rt.amount_inr, 0)::numeric AS inr
  FROM coin_purchases cp
  LEFT JOIN razorpay_transactions rt ON rt.razorpay_payment_id = cp.razorpay_payment_id
  UNION ALL
  SELECT user_uuid, pack_id, COALESCE(completed_at, created_at), 0::numeric
  FROM paddle_transactions WHERE status = 'completed'`;

// ?days=N limits sales to the last N days (0 or missing = all time).
function salesWindow(req) {
  const days = Math.min(3650, Math.max(0, Number.parseInt(req.query.days, 10) || 0));
  return { days, since: days ? new Date(Date.now() - days * 86400000) : null };
}

// GET /api/admin/config/coin-packs — every pack in shop order, with orders (for delete safety) and all-time sales.
router.get('/config/coin-packs', async (req, res) => {
  let orders = new Map();
  let sold = new Map();
  try {
    const [o, s] = await Promise.all([
      pgPool.query(`SELECT pack_id, COUNT(*)::int AS n FROM (
        SELECT pack_id FROM razorpay_transactions UNION ALL SELECT pack_id FROM paddle_transactions) t GROUP BY pack_id`),
      pgPool.query(`SELECT pack_id, COUNT(*)::int AS purchases, COUNT(DISTINCT user_uuid)::int AS buyers
        FROM (${PACK_BUYS}) b GROUP BY pack_id`),
    ]);
    orders = new Map(o.rows.map(r => [r.pack_id, r.n]));
    sold = new Map(s.rows.map(r => [r.pack_id, r]));
  } catch (e) {
    console.error('[admin/coin-packs] usage query failed:', e.message);
  }
  const packs = Object.entries(COIN_PACKS)
    .map(([id, p]) => ({
      id, ...p,
      orders: orders.get(id) || 0,
      purchases: sold.get(id)?.purchases || 0,
      buyers: sold.get(id)?.buyers || 0,
    }))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id.localeCompare(b.id));
  res.json({ packs, tags: PACK_TAGS });
});

// GET /api/admin/config/coin-packs/sales?days=30 — per pack: how many payers bought it and how it performed.
//   buyers      — different payers who bought it
//   purchases   — times it was bought
//   firstTime   — payers whose very first purchase ever was this pack (and that first purchase is in the window)
//   repeatBuyers — payers who bought this same pack more than once in the window
router.get('/config/coin-packs/sales', async (req, res) => {
  const { days, since } = salesWindow(req);
  try {
    const [perPack, totals] = await Promise.all([
      pgPool.query(
        `WITH buys AS (${PACK_BUYS}),
              firsts AS (SELECT DISTINCT ON (user_uuid) user_uuid, pack_id, created_at FROM buys ORDER BY user_uuid, created_at ASC),
              win AS (SELECT * FROM buys WHERE $1::timestamptz IS NULL OR created_at >= $1),
              per AS (SELECT pack_id, COUNT(DISTINCT user_uuid)::int AS buyers, COUNT(*)::int AS purchases,
                             COALESCE(SUM(inr), 0)::float AS revenue_inr, MAX(created_at) AS last_at
                      FROM win GROUP BY pack_id),
              rep AS (SELECT pack_id, COUNT(*)::int AS repeat_buyers FROM (
                        SELECT pack_id, user_uuid FROM win GROUP BY pack_id, user_uuid HAVING COUNT(*) > 1) x GROUP BY pack_id),
              ft AS (SELECT pack_id, COUNT(*)::int AS first_time FROM firsts
                     WHERE $1::timestamptz IS NULL OR created_at >= $1 GROUP BY pack_id)
         SELECT per.*, COALESCE(rep.repeat_buyers, 0) AS repeat_buyers, COALESCE(ft.first_time, 0) AS first_time
         FROM per LEFT JOIN rep USING (pack_id) LEFT JOIN ft USING (pack_id)`,
        [since]
      ),
      pgPool.query(
        `WITH buys AS (${PACK_BUYS}),
              firsts AS (SELECT DISTINCT ON (user_uuid) user_uuid, created_at FROM buys ORDER BY user_uuid, created_at ASC)
         SELECT (SELECT COUNT(DISTINCT user_uuid)::int FROM buys WHERE $1::timestamptz IS NULL OR created_at >= $1) AS payers,
                (SELECT COUNT(*)::int FROM buys WHERE $1::timestamptz IS NULL OR created_at >= $1) AS purchases,
                (SELECT COALESCE(SUM(inr), 0)::float FROM buys WHERE $1::timestamptz IS NULL OR created_at >= $1) AS revenue_inr,
                (SELECT COUNT(*)::int FROM firsts WHERE $1::timestamptz IS NULL OR created_at >= $1) AS first_time_payers`,
        [since]
      ),
    ]);
    const stats = new Map(perPack.rows.map(r => [r.pack_id, r]));
    const row = (id, label, active, priceInr) => {
      const s = stats.get(id);
      return {
        id, label, active, priceInr,
        buyers: s?.buyers || 0, purchases: s?.purchases || 0, revenueInr: s?.revenue_inr || 0,
        firstTime: s?.first_time || 0, repeatBuyers: s?.repeat_buyers || 0, lastAt: s?.last_at || null,
      };
    };
    const packs = Object.entries(COIN_PACKS)
      .sort((a, b) => (a[1].sort ?? 0) - (b[1].sort ?? 0) || a[0].localeCompare(b[0]))
      .map(([id, p]) => row(id, p.label, p.active !== false, p.inr / 100));
    for (const id of stats.keys()) if (!Object.hasOwn(COIN_PACKS, id)) packs.push(row(id, id + ' (removed)', false, null));
    res.json({ days, summary: totals.rows[0], packs });
  } catch (e) {
    console.error('[admin/coin-packs/sales]', e.message);
    res.status(500).json({ error: 'Could not load pack sales' });
  }
});

// GET /api/admin/config/coin-packs/:packId/buyers?days=30 — the payers behind one pack's numbers, newest first.
router.get('/config/coin-packs/:packId/buyers', async (req, res) => {
  const { since } = salesWindow(req);
  try {
    const { rows } = await pgPool.query(
      `WITH buys AS (${PACK_BUYS}),
            firsts AS (SELECT DISTINCT ON (user_uuid) user_uuid, pack_id FROM buys ORDER BY user_uuid, created_at ASC)
       SELECT b.user_uuid, u.name, u.email, COUNT(*)::int AS purchases, COALESCE(SUM(b.inr), 0)::float AS total_inr,
              MAX(b.created_at) AS last_at, (f.pack_id = $1) AS first_pack
       FROM buys b
       JOIN users u ON u.uuid = b.user_uuid
       JOIN firsts f ON f.user_uuid = b.user_uuid
       WHERE b.pack_id = $1 AND ($2::timestamptz IS NULL OR b.created_at >= $2)
       GROUP BY b.user_uuid, u.name, u.email, f.pack_id
       ORDER BY MAX(b.created_at) DESC
       LIMIT 100`,
      [req.params.packId, since]
    );
    res.json({ buyers: rows });
  } catch (e) {
    console.error('[admin/coin-packs/buyers]', e.message);
    res.status(500).json({ error: 'Could not load buyers' });
  }
});

// POST /api/admin/config/coin-packs — add a pack. Prices are in paise / cents; the id is generated.
router.post('/config/coin-packs', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const { reason: _r, ...fields } = req.body;
    const pack = await runtimeConfig.createCoinPack(fields);
    await recordAdminAction(pgPool, req, { action: 'coin_pack_create', targetType: 'config', targetId: pack.id, reason, details: pack });
    res.json({ ok: true, pack });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PUT /api/admin/config/coin-packs-order — { ids: [...] } the new shop order, top to bottom.
router.put('/config/coin-packs-order', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    await runtimeConfig.reorderCoinPacks(req.body?.ids);
    await recordAdminAction(pgPool, req, { action: 'coin_pack_reorder', targetType: 'config', targetId: 'coin-packs', reason, details: { ids: req.body.ids } });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PATCH /api/admin/config/coin-packs/:packId — change any field of one pack
router.patch('/config/coin-packs/:packId', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const { reason: _r, ...fields } = req.body;
    const pack = await runtimeConfig.saveCoinPack(req.params.packId, fields);
    await recordAdminAction(pgPool, req, { action: 'config_coin_pack', targetType: 'config', targetId: req.params.packId, reason, details: fields });
    res.json({ ok: true, pack });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// DELETE /api/admin/config/coin-packs/:packId — only packs nobody has ordered; otherwise hide it instead.
router.delete('/config/coin-packs/:packId', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  const id = req.params.packId;
  if (!Object.hasOwn(COIN_PACKS, id)) return res.status(404).json({ error: 'Pack not found' });
  try {
    const { rows } = await pgPool.query(
      `SELECT (SELECT COUNT(*) FROM razorpay_transactions WHERE pack_id = $1)
            + (SELECT COUNT(*) FROM paddle_transactions WHERE pack_id = $1) AS n`,
      [id]
    );
    if (Number(rows[0].n) > 0) {
      return res.status(409).json({ error: 'This pack has orders, so it cannot be deleted. Hide it instead.' });
    }
    await runtimeConfig.deleteCoinPack(id);
    await recordAdminAction(pgPool, req, { action: 'coin_pack_delete', targetType: 'config', targetId: id, reason });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Bonus commission
// Flat INR bonus credited on every qualifying payer coin-purchase commission event.
// GET /api/admin/config/bonus-commission — current value
router.get('/config/bonus-commission', (req, res) => {
  res.json({ bonusINR: runtimeConfig.BONUS_COMMISSION.inr });
});

// PATCH /api/admin/config/bonus-commission — set new value
router.patch('/config/bonus-commission', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const { bonusINR } = req.body;
    await runtimeConfig.saveBonusCommission(bonusINR);
    await recordAdminAction(pgPool, req, { action: 'config_bonus_commission', targetType: 'config', targetId: 'bonus-commission', reason, details: { bonusINR } });
    res.json({ ok: true, bonusINR: runtimeConfig.BONUS_COMMISSION.inr });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Boost schedule
const MAX_BOOST_MULTIPLIER = 3;

// demand_slots: [{ from: "HH:MM", to: "HH:MM", multiplier }] in IST. Empty = no boost.
function validateDemandSlots(slots) {
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!Array.isArray(slots)) throw new Error('slots must be an array');
  const clean = slots.map((s, i) => {
    if (!hhmm.test(s?.from) || !hhmm.test(s?.to)) throw new Error(`Slot ${i + 1}: from/to must be HH:MM (24h)`);
    if (s.from >= s.to) throw new Error(`Slot ${i + 1}: 'from' must be earlier than 'to' (split overnight windows in two)`);
    const multiplier = Number(s.multiplier);
    if (!Number.isFinite(multiplier) || multiplier <= 1 || multiplier > MAX_BOOST_MULTIPLIER) {
      throw new Error(`Slot ${i + 1}: multiplier must be above 1 and at most ${MAX_BOOST_MULTIPLIER}`);
    }
    return { from: s.from, to: s.to, multiplier };
  }).sort((a, b) => a.from.localeCompare(b.from));
  for (let i = 1; i < clean.length; i++) {
    if (clean[i].from < clean[i - 1].to) throw new Error(`Slots ${i} and ${i + 1} overlap`);
  }
  return clean;
}

// GET /api/admin/config/boost-schedule
router.get('/config/boost-schedule', async (req, res) => {
  const cfg = await require('../config/tierCycleConfig').getConfig(pgPool);
  res.json({ slots: cfg.demandSlots, maxMultiplier: MAX_BOOST_MULTIPLIER });
});

// PUT /api/admin/config/boost-schedule — replace the whole schedule
router.put('/config/boost-schedule', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const slots = validateDemandSlots(req.body.slots);
    await require('../config/tierCycleConfig').saveConfig('demand_slots', slots, pgPool);
    await recordAdminAction(pgPool, req, { action: 'config_boost_schedule', targetType: 'config', targetId: 'boost-schedule', reason, details: { slots } });
    res.json({ ok: true, slots, maxMultiplier: MAX_BOOST_MULTIPLIER });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Payer price boost schedule.
// payer_price_slots uses the same shape and validation as the earner boost schedule. During a window the
// coins/min locked for new audio/video calls is multiplied (see services/payerPricing.js). Empty = off.
// GET /api/admin/config/price-boost-schedule
router.get('/config/price-boost-schedule', async (req, res) => {
  const cfg = await require('../config/tierCycleConfig').getConfig(pgPool);
  res.json({ slots: cfg.payerPriceSlots, maxMultiplier: MAX_BOOST_MULTIPLIER });
});

// PUT /api/admin/config/price-boost-schedule — replace the whole schedule
router.put('/config/price-boost-schedule', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const slots = validateDemandSlots(req.body.slots);
    await require('../config/tierCycleConfig').saveConfig('payer_price_slots', slots, pgPool);
    await recordAdminAction(pgPool, req, { action: 'config_price_boost_schedule', targetType: 'config', targetId: 'price-boost-schedule', reason, details: { slots } });
    res.json({ ok: true, slots, maxMultiplier: MAX_BOOST_MULTIPLIER });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Feature flags
// GET /api/admin/flags — current flag values and their env-based defaults.
router.get('/flags', async (req, res) => {
  const featureFlags = require('../config/featureFlags');
  const stored = await runtimeConfig.getStoredFlags().catch(() => ({}));
  const flags = Object.entries(featureFlags).map(([key, liveValue]) => ({
    key, liveValue, storedValue: stored[key] ?? null,
    isOverridden: key in stored,
  }));
  res.json({ flags });
});

// PATCH /api/admin/flags/:key — update one flag value live (persists to Redis).
router.patch('/flags/:key', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  const { key } = req.params;
  const { value } = req.body;
  if (value === undefined || value === null) return res.status(400).json({ error: 'value is required' });
  try {
    await runtimeConfig.saveFlagOverride(key, value);
    await recordAdminAction(pgPool, req, { action: 'config_flag', targetType: 'config', targetId: key, reason, details: { key, value } });
    const featureFlags = require('../config/featureFlags');
    res.json({ ok: true, key, liveValue: featureFlags[key] });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// DELETE /api/admin/flags/:key — remove override and revert to env default.
router.delete('/flags/:key', async (req, res) => {
  const reason = requireReason(req, res);
  if (!reason) return;
  const { key } = req.params;
  try {
    const removed = await runtimeConfig.resetFlagOverride(key);
    if (!removed) return res.status(404).json({ error: `No override stored for ${key}` });
    await recordAdminAction(pgPool, req, { action: 'config_flag_reset', targetType: 'config', targetId: key, reason });
    const featureFlags = require('../config/featureFlags');
    res.json({ ok: true, key, liveValue: featureFlags[key] });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Safety report queue
// GET /api/admin/reports?status=pending&category=in_call — reports waiting for a human decision.
// counts is the number of reports per category for the same status, so the UI can show filter chips.
router.get('/reports', async (req, res) => {
  const status = ['pending', 'actioned', 'dismissed'].includes(req.query.status) ? req.query.status : 'pending';
  const category = typeof req.query.category === 'string' && req.query.category.trim() ? req.query.category.trim().slice(0, 100) : null;
  try {
    const [{ rows }, { rows: counts }] = await Promise.all([
      pgPool.query(
        `SELECT sr.id, sr.reason, sr.category, sr.description, sr.status, sr.created_at, sr.incident_date,
                sr.reported_user_uuid, ru.name AS reported_name, ru.email AS reported_email, ru.account_status,
                sr.reporter_uuid, rp.name AS reporter_name,
                (SELECT COUNT(DISTINCT x.reporter_uuid)::int FROM safety_reports x
                 WHERE x.reported_user_uuid = sr.reported_user_uuid AND x.status <> 'dismissed') AS open_reporters
         FROM safety_reports sr
         JOIN users ru ON ru.uuid = sr.reported_user_uuid
         JOIN users rp ON rp.uuid = sr.reporter_uuid
         WHERE sr.status = $1 AND ($2::text IS NULL OR sr.category = $2)
         ORDER BY sr.created_at DESC LIMIT 100`,
        [status, category]
      ),
      pgPool.query(
        'SELECT category, COUNT(*)::int AS n FROM safety_reports WHERE status = $1 GROUP BY category ORDER BY n DESC',
        [status]
      ),
    ]);
    res.json({ reports: rows, counts });
  } catch (err) {
    console.error('[admin/reports]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/reports/:id — { action: 'dismiss' | 'actioned', reason }
// dismissing the last reports un-flags the account.
router.patch('/reports/:id', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const action = req.body?.action;
  if (!Number.isInteger(id) || !['dismiss', 'actioned'].includes(action)) {
    return res.status(400).json({ error: "action must be 'dismiss' or 'actioned'" });
  }
  const reason = requireReason(req, res);
  if (!reason) return;
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE safety_reports SET status = $2 WHERE id = $1 AND status = 'pending' RETURNING reported_user_uuid`,
      [id, action === 'dismiss' ? 'dismissed' : 'actioned']
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Report not found or already handled' });
    }
    const target = rows[0].reported_user_uuid;
    if (action === 'dismiss') {
      await client.query(
        `UPDATE users SET account_status = 'active'
         WHERE uuid = $1 AND account_status = 'flagged'
           AND (SELECT COUNT(DISTINCT reporter_uuid) FROM safety_reports
                WHERE reported_user_uuid = $1 AND status <> 'dismissed') < 3`,
        [target]
      );
    }
    await recordAdminAction(client, req, { action: `report_${action}`, targetType: 'report', targetId: id, reason, details: { reported_user: target } });
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/reports/:id]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// Gender verification review
// Payer votes never suspend an earner by themselves: a 3+ "male" verdict waits here for an admin.
router.get('/gender-investigations', async (req, res) => {
  try {
    const { rows } = await pgPool.query(
      `SELECT gi.id, gi.earner_uuid, u.name, u.email, gi.votes_collected, gi.votes_male, gi.review_required, gi.call_id
       FROM gender_investigations gi JOIN users u ON u.uuid = gi.earner_uuid
       WHERE gi.resolved = FALSE
       ORDER BY gi.review_required DESC, gi.id DESC LIMIT 100`
    );
    const appeals = await pgPool.query(
      `SELECT uuid, name, email, gender_appeal_at, gender_appeal_note FROM users
       WHERE gender_suspended = TRUE AND gender_appeal_at IS NOT NULL ORDER BY gender_appeal_at DESC LIMIT 100`
    );
    res.json({ investigations: rows, appeals: appeals.rows });
  } catch (err) {
    console.error('[admin/gender-investigations]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/gender-investigations/:id/resolve — { outcome: 'cleared' | 'suspended', reason }
router.patch('/gender-investigations/:id/resolve', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const outcome = req.body?.outcome;
  if (!Number.isInteger(id) || !['cleared', 'suspended'].includes(outcome)) {
    return res.status(400).json({ error: "outcome must be 'cleared' or 'suspended'" });
  }
  const reason = requireReason(req, res);
  if (!reason) return;
  const suspended = outcome === 'suspended';
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const inv = await client.query(
      'SELECT earner_uuid FROM gender_investigations WHERE id = $1 AND resolved = FALSE FOR UPDATE',
      [id]
    );
    if (!inv.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Investigation not found or already resolved' });
    }
    const earner = inv.rows[0].earner_uuid;
    await client.query(
      'UPDATE gender_investigations SET resolved = TRUE, resolved_at = NOW(), outcome = $1, review_required = FALSE WHERE id = $2',
      [outcome, id]
    );
    // A suspension also clears gender_verified; the earner must re-qualify (or win an appeal) to get it back
    await client.query(
      `UPDATE users SET
         gender_investigation_active = FALSE,
         gender_suspended = $1,
         is_earner = $2,
         gender_verified = CASE WHEN $1 THEN FALSE ELSE gender_verified END,
         audio_available = CASE WHEN $1 THEN FALSE ELSE audio_available END,
         video_available = CASE WHEN $1 THEN FALSE ELSE video_available END,
         chat_available = CASE WHEN $1 THEN FALSE ELSE chat_available END
       WHERE uuid = $3`,
      [suspended, !suspended, earner]
    );
    await client.query(
      `INSERT INTO verification_events (user_uuid, kind, method, result, actor, details)
       VALUES ($1, 'gender', 'admin_review', $2, $3, $4)`,
      [earner, suspended ? 'revoked' : 'cleared', adminActor(req), JSON.stringify({ investigation: id, reason })]
    );
    await recordAdminAction(client, req, { action: `gender_${outcome}`, targetType: 'user', targetId: earner, reason, details: { investigation: id } });
    await client.query('COMMIT');
    mm.invalidateEarnerEligibility(earner);
    res.json({ success: true, outcome });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/gender-investigations/:id/resolve]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// PATCH /api/admin/gender-appeals/:userId/resolve — { outcome: 'reinstate' | 'uphold', reason }
router.patch('/gender-appeals/:userId/resolve', async (req, res) => {
  const userId = req.params.userId;
  const outcome = req.body?.outcome;
  if (!UUID_RE.test(userId) || !['reinstate', 'uphold'].includes(outcome)) {
    return res.status(400).json({ error: "outcome must be 'reinstate' or 'uphold'" });
  }
  const reason = requireReason(req, res);
  if (!reason) return;
  try {
    const reinstate = outcome === 'reinstate';
    const { rowCount } = await pgPool.query(
      `UPDATE users SET gender_suspended = CASE WHEN $2 THEN FALSE ELSE gender_suspended END,
         is_earner = CASE WHEN $2 THEN TRUE ELSE is_earner END,
         gender_appeal_at = NULL
       WHERE uuid = $1 AND gender_suspended = TRUE AND gender_appeal_at IS NOT NULL`,
      [userId, reinstate]
    );
    if (!rowCount) return res.status(404).json({ error: 'No open appeal for this user' });
    await pgPool.query(
      `INSERT INTO verification_events (user_uuid, kind, method, result, actor, details)
       VALUES ($1, 'gender', 'appeal', $2, $3, $4)`,
      [userId, reinstate ? 'reinstated' : 'upheld', adminActor(req), JSON.stringify({ reason })]
    );
    await recordAdminAction(pgPool, req, { action: `gender_appeal_${outcome}`, targetType: 'user', targetId: userId, reason });
    res.json({ success: true, outcome });
  } catch (err) {
    console.error('[admin/gender-appeals/:userId/resolve]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// App Config (all variabilised defaults)
router.get('/app-config', requireAdmin, async (req, res) => {
  try {
    res.json(runtimeConfig.getAllAppConfig());
  } catch (err) {
    console.error('[admin/app-config GET]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.patch('/app-config/:domain', requireAdmin, async (req, res) => {
  const { domain } = req.params;
  try {
    switch (domain) {
      case 'bloop_cut':
        await runtimeConfig.saveBloopCut(req.body?.pct);
        break;
      case 'referee_reward':
        await runtimeConfig.saveRefereeReward(req.body?.promoCoins);
        break;
      case 'commission_tiers':
        await runtimeConfig.saveCommissionTiers(req.body?.tiers);
        break;
      case 'weekly_bonus_milestones':
        await runtimeConfig.saveWeeklyBonusMilestones(req.body?.milestones);
        break;
      case 'coupons_enabled':
        await runtimeConfig.saveCouponsEnabled(req.body?.value);
        break;
      default:
        await runtimeConfig.saveAppConfig(domain, req.body || {});
    }
    await recordAdminActionLogged(req, {
      action: 'app_config_update', targetType: 'config', targetId: domain,
      details: req.body,
    });
    res.json({ ok: true, config: runtimeConfig.getAllAppConfig() });
  } catch (err) {
    console.error(`[admin/app-config PATCH ${domain}]`, err.message);
    res.status(400).json({ error: err.message });
  }
});

router.recordAdminAction = recordAdminAction;

module.exports = router;