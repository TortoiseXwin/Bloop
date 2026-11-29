// Payer matchmaking search state, shared by every surface that shows "search in progress".
//
// CallConnectPage writes the entry when a random search starts; the bottom bar, the
// floating search pill, the home connect bar and the messages list all read it to decide
// whether a search is still running. Readers used to disagree - some compared the entry's
// age against the per-surface timeout, others treated mere presence as "searching" - so a
// search that had already timed out still looked live on some screens. One reader here
// keeps them consistent: a stale entry is expired (and cleared) for everyone.

export const MM_STORAGE_KEY = 'bloop_mm_state';

// How long a search of each surface may sit in storage before it counts as stale.
export const SURFACE_TIMEOUT_MS = { audio: 120_000, video: 90_000, chat: 150_000 };
const DEFAULT_TIMEOUT_MS = 60_000;

// Notifies readers in this tab; storage events only fire in *other* tabs.
function notify() {
  window.dispatchEvent(new Event('bloop:mm-change'));
}

// Several components call readMmState() from a useState initializer, i.e. during render.
// Expiring an entry there must not synchronously setState in the *other* components
// listening for 'bloop:mm-change', so that one notification is deferred a microtask.
function notifyDeferred() {
  queueMicrotask(notify);
}

// Returns { surface, ts } while the search is live, else null.
// A stale entry is removed so later reads (and other tabs) don't see it either.
export function readMmState() {
  try {
    const raw = sessionStorage.getItem(MM_STORAGE_KEY);
    if (!raw) return null;
    const { surface, ts } = JSON.parse(raw);
    if (Date.now() - ts > (SURFACE_TIMEOUT_MS[surface] ?? DEFAULT_TIMEOUT_MS)) {
      sessionStorage.removeItem(MM_STORAGE_KEY);
      notifyDeferred();
      return null;
    }
    return { surface, ts };
  } catch { return null; }
}

export function writeMmState(surface) {
  try { sessionStorage.setItem(MM_STORAGE_KEY, JSON.stringify({ surface, ts: Date.now() })); } catch {}
  notify();
}

export function clearMmState() {
  try { sessionStorage.removeItem(MM_STORAGE_KEY); } catch {}
  notify();
}

// Convenience for callers that only need the boolean.
export function isPayerSearching() {
  return readMmState() !== null;
}