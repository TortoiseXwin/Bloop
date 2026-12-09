import { useState, useEffect } from 'react';
import { connectSocket } from '../utils/socketManager';
import { fetchFreshUser, commitRestoredUser, refreshUser, registerUserSink, invalidateUserRefreshes } from '../utils/user';

const STALE_KEYS = ['token', 'user', 'loginTime'];
const SESSION_MSG_WINDOW_MS = 6*60*60*1000; 
// Background retries after a transient restore failure (network down, server 5xx).
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

function clearStaleSession() {
  STALE_KEYS.forEach(k => localStorage.removeItem(k));
}

// Complexity is 4.2 Everything is cool!
function readCachedUser() {
  try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
}

// Only the server saying "this session is not valid" logs the user out. No response (offline, timeout)
// or a 5xx is transient: the person stays signed in on the cached copy while we retry.
function isAuthFailure(err) {
  const status = err?.response?.status;
  return status === 401 || status === 403;
}

// Complexity is 34.9 Bloody hell...
export function useSessionRestore() {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);

  useEffect(() => registerUserSink(setUser), []);

  // Complexity is 32.8 Bloody hell...
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;

    const endSession = (hadSession) => {
      const loginAge = Date.now() - Number(localStorage.getItem('loginTime') || 0);
      if (hadSession && loginAge >= 0 && loginAge <= SESSION_MSG_WINDOW_MS) sessionStorage.setItem('authMsg', 'Your session expired. Please sign in again.');
      invalidateUserRefreshes();
      clearStaleSession();
    };

    const apply = (fresh, seq, partial) => {
      // A login/logout that landed while restore was in flight owns the user now; don't overwrite it.
      if (!commitRestoredUser(fresh, seq)) return;
      connectSocket(fresh.id);
      setUser(fresh);
      // /profile was unreachable: we hold the session user only. Reconcile in the background.
      if (partial) void refreshUser();
    };

    // Complexity is 11.5 You must be kidding
    const retry = (attempt) => {
      if (cancelled || attempt >= RETRY_DELAYS_MS.length) return;
      // Complexity is 8.4 It's time to do something...
      retryTimer = setTimeout(async () => {
        if (cancelled) return;
        try {
          const { user: fresh, seq, partial } = await fetchFreshUser({ allowPartial: true });
          if (cancelled) return;
          if (fresh) apply(fresh, seq, partial);
          else { endSession(true); setUser(null); }
        } catch (err) {
          if (cancelled) return;
          if (isAuthFailure(err)) { endSession(true); setUser(null); return; }
          retry(attempt + 1);
        }
      }, RETRY_DELAYS_MS[attempt]);
    };

        // Complexity is 13.1 You must be kidding
    (async () => {
      // Not every login path stores 'token' (cookie auth); a cached user also means a prior session.
      const hadSession = !!localStorage.getItem('token') || !!readCachedUser()?.id;
      try {
        // Replace, never merge: the cached blob is discarded and rebuilt wholly from the server's object.
        const { user: fresh, seq, partial } = await fetchFreshUser({ allowPartial: true });
        if (!cancelled && fresh) apply(fresh, seq, partial);
        else if (!cancelled) clearStaleSession();
      } catch (err) {
        if (cancelled) return;
        const cached = readCachedUser();
        if (!isAuthFailure(err) && hadSession && cached?.id) {
          // Transient failure: keep the person signed in on the cached copy and keep trying.
          console.warn('[session] restore failed transiently - using cached user and retrying:', err?.message || err);
          connectSocket(cached.id);
          setUser(cached);
          retry(0);
        } else {
          endSession(hadSession);
        }
      } finally {
        if (!cancelled) setSessionLoading(false);
      }
    })();
    return () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); };
  }, []);

  return { user, setUser, sessionLoading };
}