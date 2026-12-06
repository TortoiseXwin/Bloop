import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import {
  callsAPI,
  friendsAPI,
  messagesAPI,
  notificationsAPI,
  premiumChatAPI,
  profileAPI,
} from '../api';
import { getSocket, setUnreadCount } from '../utils/socketManager';
import { useCall } from './CallContext';

/*
 * Badge store
 * Single source of truth for every nav/section count. Counts are seeded from
 * the API on mount and on every socket (re)connect, then kept live by socket
 * events. Unread counts are per conversation/thread, not per message.
 */

const REQUEST_TTL_MS = 180_000;
const ROOM_POLL_MS = 20_000;
const NOTIFS_SEEN_KEY = 'bloop_notifs_seen_at';
const RECENTS_SEEN_KEY = 'bloop_recents_seen_at';

const sid = (v) => (v == null ? '' : String(v));

const readTs = (key) => {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};

const writeTs = (key, v) => {
  try {
    localStorage.setItem(key, String(v));
  } catch {}
};

const toTime = (v) => (v ? new Date(v).getTime() || 0 : 0);

const noop = () => {};
const DEFAULTS = {
  strangerUnreadCount: 0,
  strangerVipUnread: false,
  premiumUnreadCount: 0,
  strangerRequests: [],
  strangerRequestCount: 0,
  friendRequests: 0,
  notifs: 0,
  missedCalls: 0,
  roomOnline: 0,
  setActiveConversation: noop,
  syncStrangerConversations: noop,
  markStrangerRead: noop,
  setActivePremiumThread: noop,
  markPremiumRead: noop,
  resolveStrangerRequest: noop,
  markNotifsSeen: noop,
  refreshFriendRequests: noop,
  markRecentsSeen: noop,
};

const BadgeContext = createContext(DEFAULTS);

export function BadgeProvider({ children }) {
  const { pathname } = useLocation();
  const { incomingCall } = useCall();
  const [strangerUnread, setStrangerUnread] = useState(() => new Set());
  const [strangerVip, setStrangerVip] = useState(() => new Set());
  const [premiumUnread, setPremiumUnread] = useState(() => new Set());
  const [requests, setRequests] = useState({});
  const [friendRequests, setFriendRequests] = useState(0);
  const [notifs, setNotifs] = useState(0);
  const [missedCalls, setMissedCalls] = useState(0);
  const [roomOnline, setRoomOnline] = useState(0);

  const activeConv = useRef('');
  const activeThread = useRef('');
  const requestTimers = useRef({});
  const lastLoadAt = useRef(0);

  const removeFrom = (setter, id) =>
    setter((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

  const addTo = (setter, id) =>
    setter((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });

  // Cache current user IDs in a ref so hot socket handlers don't re-parse localStorage
  const meRef = useRef(new Set());
  useEffect(() => {
    const refresh = () => {
      try {
        const u = JSON.parse(localStorage.getItem('user') || '{}') || {};
        meRef.current = new Set([sid(u.id), sid(u.uuid)].filter(Boolean));
      } catch {
        meRef.current = new Set();
      }
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  // Stranger messages
  const syncStrangerConversations = useCallback((list) => {
    const unread = (list || []).filter(
      (c) => (c.unread_count || 0) > 0 && sid(c.id) !== activeConv.current
    );
    setStrangerUnread(new Set(unread.map((c) => sid(c.id))));
    setStrangerVip(new Set(unread.filter((c) => c.has_unread_vip).map((c) => sid(c.id))));
  }, []);

  const markStrangerRead = useCallback((convId) => {
    const id = sid(convId);
    removeFrom(setStrangerUnread, id);
    removeFrom(setStrangerVip, id);
  }, []);

  const setActiveConversation = useCallback(
    (convId) => {
      activeConv.current = sid(convId);
      if (convId != null) markStrangerRead(convId);
    },
    [markStrangerRead]
  );

  // Premium chat
  const markPremiumRead = useCallback(
    (threadId) => removeFrom(setPremiumUnread, sid(threadId)),
    []
  );

  const setActivePremiumThread = useCallback(
    (threadId) => {
      activeThread.current = sid(threadId);
      if (threadId != null) markPremiumRead(threadId);
    },
    [markPremiumRead]
  );

  // Stranger chat requests
  const resolveStrangerRequest = useCallback((fromId) => {
    const id = sid(fromId);
    clearTimeout(requestTimers.current[id]);
    delete requestTimers.current[id];
    setRequests((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const addStrangerRequest = useCallback(
    ({ fromId, fromName }) => {
      const id = sid(fromId);
      if (!id) return;
      clearTimeout(requestTimers.current[id]);
      requestTimers.current[id] = setTimeout(() => resolveStrangerRequest(id), REQUEST_TTL_MS);
      setRequests((prev) => ({
        ...prev,
        [id]: {
          fromId: id,
          fromName: fromName || 'Someone',
          expiresAt: Date.now() + REQUEST_TTL_MS,
        },
      }));
    },
    [resolveStrangerRequest]
  );

  // Loaders
  const loadStranger = useCallback(
    () =>
      messagesAPI
        .getConversations()
        .then((res) => syncStrangerConversations(res.data?.conversations || []))
        .catch(() => {}),
    [syncStrangerConversations]
  );

  const loadPremium = useCallback(
    () =>
      premiumChatAPI
        .getThreads()
        .then((res) => {
          const threads = res.data?.connections || res.data?.threads || [];
          setPremiumUnread(
            new Set(
              threads
                .filter((t) => (t.unread_count || 0) > 0)
                .map((t) => sid(t.id ?? t.connectionId))
                .filter((id) => id && id !== activeThread.current)
            )
          );
        })
        .catch(() => {}),
    []
  );

  const refreshFriendRequests = useCallback(
    () =>
      friendsAPI
        .getReceivedRequests()
        .then((res) => {
          const reqs = res.data?.requests || [];
          setFriendRequests(reqs.filter((r) => !r.status || r.status === 'pending').length);
        })
        .catch(() => {}),
    []
  );

  const loadNotifs = useCallback(
    () =>
      notificationsAPI
        .getAll()
        .then((res) => {
          const seenAt = readTs(NOTIFS_SEEN_KEY);
          const list = res.data?.notifications || [];
          setNotifs(list.filter((n) => !n.is_read && toTime(n.created_at) > seenAt).length);
        })
        .catch(() => {}),
    []
  );

  const loadMissedCalls = useCallback(() => {
    // First run: start counting from now so old history doesn't light up the badge
    if (!readTs(RECENTS_SEEN_KEY)) writeTs(RECENTS_SEEN_KEY, Date.now());
    const seenAt = readTs(RECENTS_SEEN_KEY);
    return callsAPI
      .getMissedCount(seenAt)
      .then((res) => setMissedCalls(res.data?.count ?? 0))
      .catch(() => {});
  }, []);

  const loadAll = useCallback(() => {
    if (Date.now() - lastLoadAt.current < 5000) return;
    lastLoadAt.current = Date.now();
    loadStranger();
    loadPremium();
    refreshFriendRequests();
    loadNotifs();
    loadMissedCalls();
  }, [loadStranger, loadPremium, refreshFriendRequests, loadNotifs, loadMissedCalls]);

  // Seen markers
  const markNotifsSeen = useCallback(() => {
    writeTs(NOTIFS_SEEN_KEY, Date.now());
    setNotifs(0);
  }, []);

  const markRecentsSeen = useCallback(() => {
    writeTs(RECENTS_SEEN_KEY, Date.now());
    setMissedCalls(0);
  }, []);

  // Socket wiring (registered once; re-attached on reconnect)
  useEffect(() => {
    const onReceiveMessage = (data) => {
      const msg = data?.message || data || {};
      const convId = sid(data?.conversationId ?? msg.conversation_id);
      if (!convId || convId === activeConv.current) return;
      if (meRef.current.has(sid(msg.sender_uuid ?? msg.sender_id))) return;
      addTo(setStrangerUnread, convId);
      if (msg.is_vip) addTo(setStrangerVip, convId);
    };

    const onWiped = ({ conversationId } = {}) => markStrangerRead(conversationId);

    const onPremiumMessage = (payload) => {
      const threadId = sid(payload?.threadId ?? payload?.connectionId ?? payload?.thread_id);
      if (!threadId || threadId === activeThread.current) return;
      if (meRef.current.has(sid(payload?.senderId))) return;
      addTo(setPremiumUnread, threadId);
    };

    const onChatStarted = ({ partnerId } = {}) => resolveStrangerRequest(partnerId);
    const onNotification = () => setNotifs((c) => c + 1);

    const events = [
      ['receive_message', onReceiveMessage],
      ['conversation_wiped', onWiped],
      ['premium_chat:message', onPremiumMessage],
      ['stranger:chat_request', addStrangerRequest],
      ['stranger:chat_started', onChatStarted],
      ['friend:request', refreshFriendRequests],
      ['friend:accepted', refreshFriendRequests],
      ['friend:removed', refreshFriendRequests],
      ['notification:new', onNotification],
    ];

    let bound = null;
    const detach = () => {
      if (bound) events.forEach(([e, h]) => bound.off(e, h));
      bound = null;
    };

    const attach = () => {
      const sock = getSocket();
      if (!sock) return;
      detach();
      events.forEach(([e, h]) => sock.on(e, h));
      bound = sock;
    };

    const onConnected = () => {
      attach();
      loadAll();
    };

    attach();
    loadAll();
    window.addEventListener('bloop:socket-connected', onConnected);
    window.addEventListener('bloop:call-ended', loadMissedCalls);
    return () => {
      window.removeEventListener('bloop:socket-connected', onConnected);
      window.removeEventListener('bloop:call-ended', loadMissedCalls);
      detach();
      Object.values(requestTimers.current).forEach(clearTimeout);
    };
  }, [
    addStrangerRequest,
    loadAll,
    loadMissedCalls,
    markStrangerRead,
    refreshFriendRequests,
    resolveStrangerRequest,
  ]);

  // A ring that stops without being answered may be a missed call
  const hadIncoming = useRef(false);
  useEffect(() => {
    if (incomingCall) {
      hadIncoming.current = true;
      return;
    }
    if (!hadIncoming.current) return;
    hadIncoming.current = false;
    const t = setTimeout(loadMissedCalls, 1500);
    return () => clearTimeout(t);
  }, [incomingCall, loadMissedCalls]);

  // Room count only polled while on Discover / Messages
  const onDiscover = pathname.startsWith('/chat-with-strangers');
  useEffect(() => {
    if (!onDiscover) return;
    let cancelled = false;
    const fetchRoom = () =>
      profileAPI
        .getRoomStats()
        .then((res) => {
          if (!cancelled) setRoomOnline(res.data?.online || 0);
        })
        .catch(() => {});
    fetchRoom();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') fetchRoom();
    }, ROOM_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [onDiscover]);

  // Mirror for legacy readers of socketManager's counter
  useEffect(() => {
    setUnreadCount(strangerUnread.size);
  }, [strangerUnread]);

  const strangerRequests = useMemo(
    () => Object.values(requests).sort((a, b) => a.expiresAt - b.expiresAt),
    [requests]
  );

  const value = useMemo(
    () => ({
      strangerUnreadCount: strangerUnread.size,
      strangerVipUnread: strangerVip.size > 0,
      premiumUnreadCount: premiumUnread.size,
      strangerRequests,
      strangerRequestCount: strangerRequests.length,
      friendRequests,
      notifs,
      missedCalls,
      roomOnline,
      setActiveConversation,
      syncStrangerConversations,
      markStrangerRead,
      setActivePremiumThread,
      markPremiumRead,
      resolveStrangerRequest,
      markNotifsSeen,
      refreshFriendRequests,
      markRecentsSeen,
    }),
    [
      strangerUnread,
      strangerVip,
      premiumUnread,
      strangerRequests,
      friendRequests,
      notifs,
      missedCalls,
      roomOnline,
      setActiveConversation,
      syncStrangerConversations,
      markStrangerRead,
      setActivePremiumThread,
      markPremiumRead,
      resolveStrangerRequest,
      markNotifsSeen,
      refreshFriendRequests,
      markRecentsSeen,
    ]
  );

  return <BadgeContext.Provider value={value}>{children}</BadgeContext.Provider>;
}

export const useBadges = () => useContext(BadgeContext);

export const formatBadge = (n, max = 9) => (n > max ? `${max}+` : String(n));
