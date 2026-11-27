'use strict';

// Admin Routes — referral & commission management, earner tier assignment.
// Protected by named admin accounts with roles + TOTP (ADMIN_ACCOUNTS) or the shared env login;
// see middleware/adminAuth.js.
// Mount at /api/admin in server.js.

const express = require('express');
const router = express.Router();
const { runDailyCommission } = require('../services/commissionService');
const withdrawalService = require('../services/withdrawalService');
const { restoreWithdrawal } = require('../services/earnerMinutesService');
const emailService = require('../services/emailService');
const pushService = require('../services/pushService');
const fieldCrypto = require('../utils/fieldCrypto');
const mm = require('../services/matchmakingService');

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
  const decoded = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString('utf8');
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

// For actions that already took effect (or cannot be rolled back with the audit row):
// a failed audit write is logged loudly instead of turning a successful action into an error response.
async function recordAdminActionLogged(db, req, entry) {
  try {
    await recordAdminAction(db, req, entry);
  } catch (err) {
    console.error('[audit] admin action NOT recorded:', entry.action, entry.targetId, err.message);
  }
}

// Required free-text justification. Sends the 400 itself and returns null when missing.
function requireReason(req, res, field = 'reason') {
  const value = typeof req.body?.[field] === 'string' ? req.body[field].trim() : '';
  if (value.length < 3 || value.length > 500) {
    res.status(400).json({ error: `${field} is required (3-500 characters)` });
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
  return domain ? `${handle.slice(0, 2)}***@${domain}` : `${handle.slice(0, 2)}****`;
};
const maskAcct = (acct) => { acct = dec(acct); return acct ? `****${String(acct).slice(-4)}` : null; };
const maskPan = (pan) => { pan = dec(pan); return pan ? `******${String(pan).slice(-4)}` : null; };

const WITHDRAWAL_STATUSES = ['pending', 'processing', 'paid', 'failed', 'rejected', 'cancelled'];
const COMMISSION_STATUSES = ['pending', 'approved', 'paid', 'rejected'];
const VALID_TIERS = require('../config/earnerTiers');
const COIN_PACKS = require('../config/coinPacks');
const runtimeConfig = require('../services/runtimeConfig');
const presence = require('../services/presenceService');
const p2p = require('../services/p2pService');
const redis = require('../services/redisClient');
const sessionStore = require('../services/sessionStore');

// [SOURCE UNCLEAR] The screenshot shows a dependency/dependency-injection setup beginning here.
// [PLACEHOLDER: transcribe the complete router.setDependencies(...) setup from the PDF.]

// [SOURCE UNCLEAR] The next visible section defines role gates for named accounts and super-admins.
// [PLACEHOLDER: transcribe the complete role-gate middleware and its route checks from the PDF.]

// [SOURCE UNCLEAR] The screenshots after this point continue the admin API routes and SQL queries.
// [PLACEHOLDER: pages 5–51 — remaining adminRoutes.js implementation not reliably legible in the scan.]

module.exports = router;
