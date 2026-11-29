import { authAPI, profileAPI } from '../api';

// ---------------------------------------------------------------------------
// Single owner of the current-user object.
//  React state : useSessionRestore's `user` (App passes it down as a prop).
//  Storage     : localStorage 'user' (read synchronously by many components).
// Both are written ONLY from here, and always as a whole-object replace, never a field patch.
// To change a user field: call the server mutation, then `await refreshUser()`.
//
// Sources: GET /auth/verify (the session user; id = uuid) and GET /profile (the DB row: naughty_mode,
// opener_message, gender_verified, ...). Neither response carries updated_at, so ordering is guarded by a
// monotonically increasing local sequence: a slower, older response never overwrites a newer one.
// ---------------------------------------------------------------------------
let issuedSeq = 0;   // handed to each fetch / seed at the moment it starts
let appliedSeq = 0;  // highest sequence already committed (or invalidated by login/logout)
let userSink = null; // React state setter registered by useSessionRestore

export function registerUserSink(fn) {
  userSink = fn;
  return () => { if (userSink === fn) userSink = null; };
}

// Profile (DB) fields that overlay the session user. id/uuid are deliberately excluded: the profile row's
// `id` is not the session id. A field is only overlaid when the profile response actually contains it.
const PROFILE_OVERLAY_KEYS = [
  'name', 'gender', 'profile_picture', 'is_earner', 'gender_verified', 'naughty_mode', 'opener_message',
  'city', 'locality', 'email_verified', 'phone_verified', 'onboarding_complete', 'language', 'country',
];

// Whole-object client copy kept in storage. Full PII stays in React state only.
export function toStoredUser(u) {
  if (!u) return null;
  const { id, name, profile_picture, gender, tier, is_earner, account_type, is_guest, gender_verified, opener_message, naughty_mode } = u;
  const out = { id, name, profile_picture, gender, tier, is_earner, account_type, is_guest };
  // Fields other components read synchronously from storage (default city/language seeding, country match,
  // onboarding gate, self-detection). Only copied when present so a missing value never becomes null.
  for (const k of ['uuid', 'city', 'locality', 'language', 'country', 'onboarding_complete']) {
    if (u[k] !== undefined) out[k] = u[k];
  }
  if (gender_verified !== undefined) out.gender_verified = !!gender_verified;
  if (opener_message !== undefined) out.opener_message = opener_message;
  if (naughty_mode !== undefined) out.naughty_mode = !!naughty_mode;
  return out;
}

function writeStoredUser(blob) {
  try {
    localStorage.setItem('user', JSON.stringify(blob));
  } catch (err) {
    console.error('[user] could not persist user to storage:', err?.message || err);
  }
}

function readStoredUserId() {
  try { return JSON.parse(localStorage.getItem('user') || 'null')?.id ?? null; } catch { return null; }
}

// A login/guest-conversion seeds a brand-new user: anything still in flight belongs to the old one.
export function setStoredUser(user) {
  issuedSeq += 1;
  appliedSeq = issuedSeq;
  writeStoredUser(user);
  window.dispatchEvent(new CustomEvent('user-logged-in'));
}

// Logout / session loss: drop every in-flight refresh so none can resurrect the user afterwards.
export function invalidateUserRefreshes() {
  issuedSeq += 1;
  appliedSeq = issuedSeq;
}

function isGuestUser(u) {
  return u?.is_guest === true || u?.account_type === 'guest';
}

// Fetch the complete, current user from the server. Returns { user, seq } or throws.
// `allowPartial` (session restore only): if /profile fails, still return the session user rather than
// logging the person out; the caller reconciles with refreshUser() afterwards.
export async function fetchFreshUser({ allowPartial = false } = {}) {
  const seq = ++issuedSeq;
  const [verifyRes, profileRes] = await Promise.allSettled([authAPI.verify(), profileAPI.getProfile()]);
  if (verifyRes.status === 'rejected') throw verifyRes.reason;
  const session = verifyRes.value.data;
  if (!session?.valid || !session.user) return { user: null, seq, partial: false };
  let user = { ...session.user };
  let partial = false;
  if (!isGuestUser(user)) {
    if (profileRes.status === 'fulfilled') {
      const p = profileRes.value.data?.profile ?? profileRes.value.data ?? {};
      for (const k of PROFILE_OVERLAY_KEYS) if (k in p) user[k] = p[k];
    } else if (allowPartial) {
      console.error('[user] /profile failed during restore; using session user only:', profileRes.reason?.message || profileRes.reason);
      partial = true;
    } else {
      throw profileRes.reason;
    }
  }
  return { user, seq, partial };
}

// Re-fetch the current user and atomically replace it in React state and storage.
// Resolves to the fresh user, or null if it was skipped/failed (state is then left untouched; the failure is
// logged, never thrown, so a successful server mutation is not reported as failed because the re-read hiccuped).
export async function refreshUser() {
  const startId = readStoredUserId();
  try {
    const { user, seq } = await fetchFreshUser();
    if (!user) return null;
    if (seq < appliedSeq) return null;             // a newer response/login already landed
    const currentId = readStoredUserId();
    if (currentId == null || String(currentId) !== String(user.id) || String(startId) !== String(user.id)) return null; // logged out or switched account mid-flight
    appliedSeq = seq;
    writeStoredUser(toStoredUser(user));
    userSink?.(prev => (prev && String(prev.id) === String(user.id) ? user : prev));
    window.dispatchEvent(new CustomEvent('bloop:user-updated'));
    return user;
  } catch (err) {
    console.error('[user] refreshUser failed:', err?.message || err);
    return null;
  }
}

// Fallback when a mutation's own response already carries the full user and the follow-up refresh failed:
// whole-object replace of the stored copy (never a field patch).
export function replaceStoredUser(user) {
  if (!user) return;
  // Never resurrect a user after logout / account switch.
  const currentId = readStoredUserId();
  if (currentId == null || String(currentId) !== String(user.id)) return;
  issuedSeq += 1;
  appliedSeq = issuedSeq;
  writeStoredUser(toStoredUser(user));
}

// Session restore: replace (never merge into) the cached blob with the server's object.
export function commitRestoredUser(user, seq) {
  if (seq < appliedSeq) return false;
  appliedSeq = seq;
  writeStoredUser(toStoredUser(user));
  return true;
}

// Single source of truth for the onboarding guard.
// Returns true only when the server has explicitly set onboarding_complete to false
// (a real boolean false, not undefined/null from a stale cache).
export function needsOnboarding(user) {
  return user != null && user.onboarding_complete === false;
}