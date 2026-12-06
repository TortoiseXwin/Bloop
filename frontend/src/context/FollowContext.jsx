import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { followAPI } from '../api';
import { getSocket } from '../utils/socketManager';

/*
 * Follow store
 * Single source of truth for "do I follow this user?" across every heart /
 * Follow button. Seeded from GET /follow/ids on mount and on every socket
 * (re)connect; toggles are optimistic and rolled back on failure. Follow is the
 * only concept — favorites were merged into follows (2026-11-02).
 */

const sid = (v) => (v == null ? '' : String(v));

const isGuestUser = () => {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}') || {};
    return !u.id || u.account_type === 'guest' || u.is_guest;
  } catch {
    return true;
  }
};

const noop = () => {};
const FollowContext = createContext({
  ready: false,
  isFollowing: () => false,
  toggleFollow: async () => false,
  setFollowing: noop,
  refresh: noop,
});

export function FollowProvider({ children }) {
  const [ids, setIds] = useState(() => new Set());
  const [ready, setReady] = useState(false);
  const pending = useRef(new Set());

  const refresh = useCallback(async () => {
    if (isGuestUser()) {
      setIds(new Set());
      setReady(true);
      return;
    }
    try {
      const { data } = await followAPI.getIds();
      setIds(new Set((data?.ids || []).map(sid)));
    } catch {
      /* keep last known state */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    // Blocking severs follows both ways on the server — mirror it locally.
    const onBlock = ({ userId, blocked } = {}) => {
      if (!blocked || !userId) return;
      setIds((prev) => {
        const next = new Set(prev);
        next.delete(sid(userId));
        return next;
      });
    };

    // The socket may not exist at mount; (re)attach on every connect (off+on is idempotent).
    let socket = null;
    const attach = () => {
      socket?.off('block:changed', onBlock);
      socket = getSocket();
      socket?.on('block:changed', onBlock);
    };

    const onConnect = () => {
      attach();
      refresh();
    };

    attach();
    window.addEventListener('bloop:socket-connected', onConnect);
    return () => {
      window.removeEventListener('bloop:socket-connected', onConnect);
      socket?.off('block:changed', onBlock);
    };
  }, [refresh]);

  const setFollowing = useCallback((userId, value) => {
    const id = sid(userId);
    setIds((prev) => {
      if (prev.has(id) === value) return prev;
      const next = new Set(prev);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const isFollowing = useCallback((userId) => ids.has(sid(userId)), [ids]);

  /** Toggle follow; resolves to the new state (or the old one if the request failed). */
  const toggleFollow = useCallback(
    async (userId) => {
      const id = sid(userId);
      if (!id || pending.current.has(id)) return ids.has(id);
      const next = !ids.has(id);
      setFollowing(id, next);
      pending.current.add(id);
      try {
        if (next) await followAPI.follow(id);
        else await followAPI.unfollow(id);
        return next;
      } catch {
        setFollowing(id, !next);
        return !next;
      } finally {
        pending.current.delete(id);
      }
    },
    [ids, setFollowing]
  );

  const value = useMemo(
    () => ({ ready, isFollowing, toggleFollow, setFollowing, refresh }),
    [ready, isFollowing, toggleFollow, setFollowing, refresh]
  );

  return <FollowContext.Provider value={value}>{children}</FollowContext.Provider>;
}

export function useFollow() {
  return useContext(FollowContext);
}
