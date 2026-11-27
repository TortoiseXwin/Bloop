'use strict';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET && process.env.NODE_ENV !== 'test') {
  console.error('[startup] JWT_SECRET env var is required - exiting');
  process.exit(1);
}

let _redis = null;

function setRedis(client) {
  _redis = client;
}

const { patchSession } = require('../services/sessionStore');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Statuses that may never hold a session. Ban/delete revoke sessions directly;
// this is only a cheap backstop on the cached payload (no extra Redis/DB call).
const BLOCKED_STATUSES = new Set(['banned', 'deleted']);

async function resolveSession(token) {
  const session = await _redis.get(`session:${token}`);
  if (!session) return null;
  const user = JSON.parse(session);
  if (BLOCKED_STATUSES.has(user.account_status)) return null;
  // Old sessions stored integer id - upgrade to uuid in-place (KEEPTTL + XX via patchSession)
  if (user.uuid && !UUID_RE.test(String(user.id || ''))) {
    user.id = user.uuid;
    await patchSession(_redis, token, user);
  }
  return user;
}

// Required auth - 401 if no valid session.
// Sets req.user, req.sessionToken, req.isGuest.
const authenticate = async (req, res, next) => {
  try {
    const token = req.cookies.authToken;
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    const user = await resolveSession(token);
    if (!user) return res.status(401).json({ error: 'Session expired' });
    req.user = user;
    req.sessionToken = token;
    req.isGuest = req.user.account_type === 'guest';
    next();
  } catch (err) {
    // A corrupt session payload is a bad credential (401). Anything else (Redis down/timeout)
    // is our outage: answer 503 so clients retry instead of treating the user as signed out.
    if (err instanceof SyntaxError) return res.status(401).json({ error: 'Authentication failed' });
    console.error('[auth] session lookup failed:', err.message);
    res.status(503).json({ error: 'Service temporarily unavailable. Please try again.', code: 'AUTH_UNAVAILABLE' });
  }
};

// Optional auth - passes through even with no token.
// Sets req.user = null and req.isGuest = true when unauthenticated.
const optionalAuthenticate = async (req, res, next) => {
  try {
    const token = req.cookies.authToken;
    if (token) {
      const user = await resolveSession(token);
      if (user) {
        req.user = user;
        req.sessionToken = token;
        req.isGuest = req.user.account_type === 'guest';
        return next();
      }
    }
    req.user = null;
    req.isGuest = true;
    req.guestSessionId = req.headers['x-guest-session'] || `guest_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    return next();
  } catch (err) {
    console.error('[auth] optional session lookup failed, treating as guest:', err.message);
    req.user = null;
    req.isGuest = true;
    req.guestSessionId = `guest_${Date.now()}`;
    next();
  }
};

// JWT-based verify (used by authRoutes to validate tokens directly).
const protect = (req, res, next) => {
  try {
    const token = req.cookies.authToken;
    if (!token) return res.status(401).json({ error: 'Not authorized, no token' });
    const jwt = require('jsonwebtoken');
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    req.user = decoded;
    req.sessionToken = token;
    next();
  } catch (err) {
    // jwt.verify failure (bad signature / expired / malformed) - a plain 401.
    return res.status(401).json({ error: 'Not authorized, token failed' });
  }
};

module.exports = { authenticate, optionalAuthenticate, protect, setRedis };