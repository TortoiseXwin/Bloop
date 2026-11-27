'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS;
const isProduction = process.env.NODE_ENV === 'production';

// Named admin accounts (roadmap B13). ADMIN_ACCOUNTS is a JSON array:
// [{"user":"asha","passwordHash":"<bcrypt>","role":"finance","totpSecret":"<base32>"}]
// role: super | finance | support | viewer. With a totpSecret the Basic-auth password is "<password>.<6-digit code>".
// The shared ADMIN_USER/ADMIN_PASS login keeps working (as super) unless ADMIN_DISABLE_SHARED=true.
const ROLES = ['super', 'finance', 'support', 'viewer'];
function loadAccounts() {
  try {
    const list = JSON.parse(process.env.ADMIN_ACCOUNTS || '[]');
    return (Array.isArray(list) ? list : [])
      .filter(a => a && typeof a.user === 'string' && typeof a.passwordHash === 'string')
      .map(a => ({ ...a, role: ROLES.includes(a.role) ? a.role : 'viewer' }));
  } catch {
    console.error('[adminAuth] ADMIN_ACCOUNTS is not valid JSON - ignoring it');
    return [];
  }
}
const ACCOUNTS = loadAccounts();
const SHARED_DISABLED = process.env.ADMIN_DISABLE_SHARED === 'true' && ACCOUNTS.length > 0;

// Constant-time credential comparison - hash both sides to a fixed length so neither
// the match result nor the input length leaks through timing.
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function base32Decode(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of String(str).toUpperCase().replace(/=+$/, '').replace(/\s/g, '')) {
    const v = alphabet.indexOf(ch);
    if (v < 0) return null;
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

// RFC 6238 TOTP (SHA-1, 30 s step, 6 digits), accepting one step either side for clock drift.
function totpValid(secret, code) {
  if (!/^\d{6}$/.test(String(code))) return false;
  const key = base32Decode(secret);
  if (!key?.length) return false;
  const step = Math.floor(Date.now() / 30000);
  for (let w = -1; w <= 1; w++) {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(step + w));
    const h = crypto.createHmac('sha1', key).update(buf).digest();
    const o = h[19] & 0xf;
    const bin = ((h[o] & 0x7f) << 24) | ((h[o + 1] & 0xff) << 16) | ((h[o + 2] & 0xff) << 8) | (h[o + 3] & 0xff);
    if (safeEqual(String(bin % 1000000).padStart(6, '0'), code)) return true;
  }
  return false;
}

// A successful Basic login (with its one-time TOTP code) is exchanged for a signed 8-hour cookie, because the
// browser re-sends the same Basic header on every request and a TOTP code only lives ~30 s.
const SESSION_COOKIE = 'adminsess';
const SESSION_MS = 8 * 60 * 60 * 1000;
let _warnedSessionSecret = false;
const sessionSecret = () => {
  if (!process.env.ADMIN_SESSION_SECRET && !_warnedSessionSecret) {
    _warnedSessionSecret = true;
    console.warn('[adminAuth] ADMIN_SESSION_SECRET not set - falling back to JWT_SECRET. Set a dedicated secret in production');
  }
  const secret = process.env.ADMIN_SESSION_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('ADMIN_SESSION_SECRET or JWT_SECRET must be set');
  return secret;
};
const sign = (payload) => crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');

function issueSession(res, admin) {
  const payload = Buffer.from(JSON.stringify({ u: admin.user, r: admin.role, e: Date.now() + SESSION_MS })).toString('base64url');
  res.cookie(SESSION_COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true, secure: isProduction, sameSite: 'strict', maxAge: SESSION_MS,
  });
}

function adminFromCookie(req) {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (typeof raw !== 'string') return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const { u, r, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!(e > Date.now())) return null;
    // A removed or demoted account loses access immediately, not at cookie expiry
    if (u === ADMIN_USER && !SHARED_DISABLED && r === 'super') return { user: u, role: 'super' };
    const acct = ACCOUNTS.find(a => a.user === u);
    return acct && acct.role === r ? { user: acct.user, role: acct.role } : null;
  } catch { return null; }
}

async function adminFromBasic(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Basic ')) return null;
  const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return null;
  const user = decoded.slice(0, colon);
  const pass = decoded.slice(colon + 1);

  const acct = ACCOUNTS.find(a => safeEqual(a.user, user));
  if (acct) {
    let password = pass;
    if (acct.totpSecret) {
      const dot = pass.lastIndexOf('.');
      const code = dot >= 0 ? pass.slice(dot + 1) : '';
      if (!totpValid(acct.totpSecret, code)) return null;
      password = pass.slice(0, dot);
    }
    return (await bcrypt.compare(password, acct.passwordHash)) ? { user: acct.user, role: acct.role, fresh: true } : null;
  }
  if (!SHARED_DISABLED && ADMIN_USER && ADMIN_PASS && safeEqual(user, ADMIN_USER) && safeEqual(pass, ADMIN_PASS)) {
    return { user: ADMIN_USER, role: 'super' };
  }
  return null;
}

if (!ACCOUNTS.length && !(ADMIN_USER && ADMIN_PASS)) {
  if (isProduction) {
    console.error('[startup] ADMIN_USER and ADMIN_PASSWORD (or ADMIN_ACCOUNTS) are required in production - exiting');
    process.exit(1);
  } else {
    console.warn('[adminAuth] no admin credentials set - admin routes will reject every request in this environment');
  }
}

async function resolveAdmin(req, res) {
  const admin = adminFromCookie(req) || await adminFromBasic(req);
  if (admin?.fresh) issueSession(res, admin);
  return admin;
}

async function requireAdmin(req, res, next) {
  try {
    const admin = await resolveAdmin(req, res);
    if (!admin) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Bloop Admin"');
      return res.status(401).json({ error: req.headers['authorization'] ? 'Invalid credentials' : 'Authentication required' });
    }
    req.admin = { user: admin.user, role: admin.role };
    next();
  } catch (err) {
    console.error('[adminAuth]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = { requireAdmin, totpValid };