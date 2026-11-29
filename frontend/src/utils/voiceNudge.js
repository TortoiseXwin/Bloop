// Frequency rules for "add your voice intro" nudges.
// Each dismissal snoozes every nudge for 3 days; after 3 dismissals only the passive
// surfaces (completeness card, profile dot) remain. At most one pop-up nudge per session.

const KEY = 'bloop_voice_nudge';
const SESSION_KEY = 'bloop_voice_nudge_shown';
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_DISMISSALS = 3;

function read() {
  try { return { dismissals: 0, snoozeUntil: 0, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { dismissals: 0, snoozeUntil: 0 }; }
}

export function canNudge({ popup = false } = {}) {
  const s = read();
  if (s.dismissals >= MAX_DISMISSALS || Date.now() < s.snoozeUntil) return false;
  if (popup) {
    try { if (sessionStorage.getItem(SESSION_KEY)) return false; } catch {}
  }
  return true;
}

export function markNudgeShown() {
  try { sessionStorage.setItem(SESSION_KEY, '1'); } catch {}
}

export function snoozeNudge() {
  const s = read();
  try {
    localStorage.setItem(KEY, JSON.stringify({ dismissals: s.dismissals + 1, snoozeUntil: Date.now() + SNOOZE_MS }));
  } catch {}
}