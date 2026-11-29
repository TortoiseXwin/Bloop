const OFFER_KEYS = {
  armByUser: 'offer_ab_arm_by_user',
  sessionMeta: 'offer_session_meta',
  impressions: 'offer_impressions',
  dismissUntil: 'offer_dismiss_until',
  purchaseUntil: 'offer_purchase_until',
  meaningfulActions: 'offer_meaningful_actions',
  eventLog: 'offer_event_log',
};

const ARMS = ['control', 'value_moment', 'coin_shortage'];
const SESSION_GAP_MS = 30 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DISMISS_SUPPRESS_MS = 48 * 60 * 60 * 1000;
const PURCHASE_SUPPRESS_MS = 7 * 24 * 60 * 60 * 1000;

function safeNow(nowOverride) {
  return Number.isFinite(nowOverride) ? nowOverride : Date.now();
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage write failures (private mode / quota)
  }
}

function stableHash(input) {
  let hash = 2166136261;
  const text = String(input || 'anon-user');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return Math.abs(hash >>> 0);
}

function pruneRecent(impressions, nowTs) {
  return (impressions || []).filter((ts) => nowTs - ts <= WEEK_MS);
}

export function assignOfferArm(userId) {
  const userKey = String(userId || 'anon-user');
  const map = readJson(OFFER_KEYS.armByUser, {});
  if (map[userKey]) return map[userKey];

  const arm = ARMS[stableHash(userKey) % ARMS.length];
  map[userKey] = arm;
  writeJson(OFFER_KEYS.armByUser, map);
  return arm;
}

export function beginSession(nowOverride) {
  const nowTs = safeNow(nowOverride);
  const meta = readJson(OFFER_KEYS.sessionMeta, null);

  if (!meta || !meta.lastSeenAt || nowTs - meta.lastSeenAt > SESSION_GAP_MS) {
    const nextMeta = {
      index: (meta?.index || 0) + 1,
      startedAt: nowTs,
      lastSeenAt: nowTs,
    };
    writeJson(OFFER_KEYS.sessionMeta, nextMeta);
    sessionStorage.removeItem('offer_shown_this_session');
    return nextMeta;
  }

  const nextMeta = { ...meta, lastSeenAt: nowTs };
  writeJson(OFFER_KEYS.sessionMeta, nextMeta);
  return nextMeta;
}

export function getSessionInfo() {
  return readJson(OFFER_KEYS.sessionMeta, { index: 1, startedAt: Date.now(), lastSeenAt: Date.now() });
}

export function incrementMeaningfulAction() {
  const count = Number(localStorage.getItem(OFFER_KEYS.meaningfulActions) || '0') + 1;
  localStorage.setItem(OFFER_KEYS.meaningfulActions, String(count));
  return count;
}

export function getMeaningfulActionCount() {
  return Number(localStorage.getItem(OFFER_KEYS.meaningfulActions) || '0');
}

export function recordOfferEvent(eventName, payload = {}) {
  const nowTs = Date.now();
  const events = readJson(OFFER_KEYS.eventLog, []);
  const next = [...events, { at: nowTs, event: eventName, ...payload }].slice(-120);
  writeJson(OFFER_KEYS.eventLog, next);
}

export function canShowOffer({
  trigger,
  arm,
  onboardingDone,
  meaningfulActions,
  sessionIndex,
  nowOverride,
}) {
  const nowTs = safeNow(nowOverride);

  if (arm === 'control') return { ok: false, reason: 'control_group' };
  if (!onboardingDone) return { ok: false, reason: 'onboarding_not_done' };

  const dismissUntil = Number(localStorage.getItem(OFFER_KEYS.dismissUntil) || '0');
  if (dismissUntil > nowTs) return { ok: false, reason: 'dismiss_suppression' };

  const purchaseUntil = Number(localStorage.getItem(OFFER_KEYS.purchaseUntil) || '0');
  if (purchaseUntil > nowTs) return { ok: false, reason: 'purchase_suppression' };

  if (sessionStorage.getItem('offer_shown_this_session') === '1') {
    return { ok: false, reason: 'shown_this_session' };
  }

  const impressions = pruneRecent(readJson(OFFER_KEYS.impressions, []), nowTs);
  writeJson(OFFER_KEYS.impressions, impressions);
  if (impressions.length >= 2) return { ok: false, reason: 'weekly_cap_reached' };

  if (trigger === 'value_moment') {
    if (arm !== 'value_moment') return { ok: false, reason: 'arm_mismatch' };
    if ((meaningfulActions || 0) < 1) return { ok: false, reason: 'needs_value_moment' };
    if ((sessionIndex || 1) < 2) return { ok: false, reason: 'too_early_session' };
  }

  if (trigger === 'coin_shortage' && arm !== 'coin_shortage') {
    return { ok: false, reason: 'arm_mismatch' };
  }

  return { ok: true, reason: 'eligible' };
}

export function markOfferShown(trigger, payload = {}) {
  const nowTs = Date.now();
  const impressions = pruneRecent(readJson(OFFER_KEYS.impressions, []), nowTs);
  impressions.push(nowTs);
  writeJson(OFFER_KEYS.impressions, impressions);
  sessionStorage.setItem('offer_shown_this_session', '1');
  sessionStorage.setItem('offer_shown', '1');
  recordOfferEvent('offer_shown', { trigger, ...payload });
}

export function markOfferDismissed(payload = {}) {
  const until = Date.now() + DISMISS_SUPPRESS_MS;
  localStorage.setItem(OFFER_KEYS.dismissUntil, String(until));
  recordOfferEvent('offer_dismissed', payload);
}