import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import {
  ShieldCheck, Phone, Video, MessageCircle, ArrowRight, Globe, MapPin,
  Sliders, Sparkles, Check, ChevronDown, ChevronUp,
  MessageSquare, UserPlus, Briefcase, Search, Info,
} from 'lucide-react';
import { useCall } from '../../context/CallContext';
import { useTheme } from '../../context/ThemeContext';
import UserAvatar from '../shared/UserAvatar';
import { messagesAPI, friendsAPI, confessionsAPI, profileAPI, callsAPI, earnerAPI, premiumChatAPI } from '../../api';
import { useFollow } from '../../context/FollowContext';
import RecentCallsStrip, { RecentChatsStrip } from './RecentCallsStrip';
import { DAILY_CLAIM_EVENT, isTodayClaimed, markTodayClaimed } from '../../utils/dailyReward';
import { isPayerSearching } from '../../utils/mmState';
import { isEarnerGender } from '../../utils/genderAccent';
import useDemandBoost from '../../hooks/useDemandBoost';
import BoostChip from '../calls/BoostChip';
import { getSocket } from '../../utils/socketManager';
import {
  IcoFriends, IcoCasual, IcoRomantic, IcoOpen,
  IcoChillM, IcoPlayfulM, IcoHypedM, IcoLonelyM,
  PREF_PURPOSE_OPTS, PREF_MOOD_OPTS, PREF_LANGUAGES, PREF_CITIES, DEFAULT_PREFS,
  PrefsDropPortal, PreferencesModal,
} from '../../config/matchPrefs';
import es from '../earner/earner.module.css';
import s from './HomePage.module.css';
import CoinIcon from '../shared/CoinIcon';
import { PAYER_RATE_LABELS } from '../../config/callConfig';
import GoOnlineCard from '../earner/GoOnlineCard';
// Temporarily disabled until the gender verification modal source is restored.
// import GenderVerifyModal from '../coins/GenderVerifyModal';
import { useEarnerAvailability } from '../earner/useEarnerAvailability';
import EmptySlate from './EmptySlate';
import HomeConnectBar from './HomeConnectBar';
import HomeCommunityCard, { HomeAnnouncementBanner, HomeCommunityRulesCard, CommunityReminderSheet } from './HomeCommunityCard';
import FriendSheet from './FriendSheet';

/* Constants */
const fmtSecs = n => {
  if (!n || n < 60) return null;
  const m = Math.floor(n / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

/* Demo placeholders (shown when real data is absent) */
const DEMO_FRIENDS_HOME = [
  { id: 'df-1', name: 'Sofia Nguyen', is_online: true, profile_picture: null },
  { id: 'df-2', name: 'Priya Kapoor', is_online: true, profile_picture: null },
  { id: 'df-3', name: 'Emma Laurent', is_online: false, profile_picture: null },
  { id: 'df-4', name: 'Yuki Tanaka', is_online: true, profile_picture: null },
  { id: 'df-5', name: 'Layla Hassan', is_online: false, profile_picture: null },
];

/* HomePage */
export default function HomePage({ user }) {
  const navigate = useNavigate();
  const { darkMode, toggleDarkMode } = useTheme();
  const { initiateCall } = useCall();
  const { isFollowing, toggleFollow } = useFollow();

  const isEarner = isEarnerGender(user?.gender);

  /* Fireflies wallpaper */
  const waveCanvasRef = useRef(null);

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const dm = darkMode;
    let raf, t = 0;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const COLORS = dm
      ? ['#a78bfa', '#818cf8', '#34d399', '#f9a8d4', '#67e8f9', '#fcd34d']
      : ['#6366f1', '#8b5cf6', '#10b981', '#f472b6', '#38bdf8', '#f59e0b'];

    const flies = Array.from({ length: 8 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      speed: 0.12 + Math.random() * 0.22,
      angle: Math.random() * Math.PI * 2,
      wiggle: 0.008 + Math.random() * 0.016,
      wiggleAmp: 0.4 + Math.random() * 0.8,
      r: 1.6 + Math.random() * 2.8,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      pulseSpeed: 0.018 + Math.random() * 0.032,
      pulseOffset: Math.random() * Math.PI * 2,
      glowR: 6 + Math.random() * 10,
    }));

    const draw = () => {
      const { width: W, height: H } = canvas;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      t++;

      for (const f of flies) {
        f.angle += f.wiggle * Math.sin(t * f.wiggleAmp * 0.01);
        f.x += Math.cos(f.angle) * f.speed;
        f.y += Math.sin(f.angle) * f.speed;
        if (f.x < -30) f.x = W + 30;
        if (f.x > W + 30) f.x = -30;
        if (f.y < -30) f.y = H + 30;
        if (f.y > H + 30) f.y = -30;

        const pulse = 0.5 + 0.5 * Math.sin(t * f.pulseSpeed + f.pulseOffset);
        const coreAlpha = dm ? 0.5 + pulse * 0.5 : 0.25 + pulse * 0.35;
        const glowAlpha = dm ? 0.08 + pulse * 0.14 : 0.03 + pulse * 0.07;
        const ah = a => Math.round(Math.min(1, a) * 255).toString(16).padStart(2, '0');

        const grd = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.glowR * (1 + pulse * 0.4));
        grd.addColorStop(0, f.color + ah(glowAlpha));
        grd.addColorStop(1, f.color + '00');
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.glowR * (1 + pulse * 0.4), 0, Math.PI * 2);
        ctx.fillStyle = grd;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = f.color + ah(coreAlpha);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [darkMode]);

  /* Scroll-to-bottom detector for connect bar nav/banner hide */
  const [payerSearching, setPayerSearching] = useState(isPayerSearching);
  useEffect(() => {
    const sync = () => setPayerSearching(isPayerSearching());
    window.addEventListener('bloop:mm-change', sync);
    return () => window.removeEventListener('bloop:mm-change', sync);
  }, []);

  const [nearBottom, setNearBottom] = useState(false);
  useEffect(() => {
    const dispatch = (hidden) =>
      window.dispatchEvent(new CustomEvent('bloop:nav-hidden', { detail: hidden }));
    const onScroll = () => {
      const scrolled = window.scrollY + window.innerHeight;
      const total = document.documentElement.scrollHeight;
      const atBottom = scrolled >= total - 60;
      setNearBottom(scrolled >= total - 120);
      dispatch(atBottom);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      dispatch(false);
    };
  }, []);

  /* State */
  const [conversations, setConversations] = useState([]);
  const [premiumThreads, setPremiumThreads] = useState([]);
  const [friends, setFriends] = useState([]);
  const [trendingConf, setTrendingConf] = useState(null);
  const [callHistory, setCallHistory] = useState([]);
  const [activeTab, setActiveTab] = useState('calls');
  const [selectedFriend, setSelectedFriend] = useState(null);
  const [loading, setLoading] = useState({ convs: true, friends: true, conf: true, calls: true, threads: true });
  const [errors, setErrors] = useState({ convs: false, friends: false, calls: false, threads: false });
  const [inviteToast, setInviteToast] = useState(null);

  const [prefs, setPrefs] = useState(() => {
    try {
      const p = JSON.parse(localStorage.getItem('matchPrefs')) || {};
      if (p.intent && !p.purpose) {
        p.purpose = p.intent;
        delete p.intent;
      }
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      const userLang = u.language || 'Any';
      const userCity = u.city || (u.location || '').split(',')[0].trim() || 'Anywhere';
      const lang = PREF_LANGUAGES.includes(userLang) ? userLang : 'Any';
      const city = PREF_CITIES.includes(userCity) ? userCity : 'Anywhere';
      const userDefaults = { ...DEFAULT_PREFS, language: lang, city };
      return { ...userDefaults, ...p };
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [showPrefsModal, setShowPrefsModal] = useState(false);

  /* Data fetch */
  const fetchData = useCallback(() => {
    setErrors({ convs: false, friends: false, calls: false, threads: false });
    setLoading({ convs: true, friends: true, conf: true, calls: true, threads: true });

    const ld = (key, fn) =>
      fn()
        .catch(() => setErrors(p => ({ ...p, [key]: true })))
        .finally(() => setLoading(p => ({ ...p, [key]: false })));

    ld('convs', () =>
      messagesAPI.getConversations()
        .then(r => setConversations((r.data?.conversations || r.data || []).slice(0, 5)))
    );

    premiumChatAPI.getThreads()
      .then(r => setPremiumThreads((r.data?.threads || []).slice(0, 8)))
      .catch(() => setErrors(p => ({ ...p, threads: true })))
      .finally(() => setLoading(p => ({ ...p, threads: false })));

    ld('friends', () =>
      friendsAPI.getFriends()
        .then(r => setFriends(r.data?.friends || r.data || []))
    );

    ld('conf', () =>
      confessionsAPI.getAll({ page: 1, limit: 1 })
        .then(r => {
          const l = r.data?.confessions || r.data || [];
          setTrendingConf(l[0] ?? null);
        })
    );

    ld('calls', () =>
      callsAPI.getHistory(50)
        .then(r => setCallHistory(r.data?.calls || r.data || []))
    );
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  /* Real-time friend status updates via socket */
  useEffect(() => {
    const handleStatusChange = ({ userId, status }) => {
      setFriends(prev =>
        prev.map(f => {
          const fId = String(f.id || f.friend_id);
          if (fId !== String(userId)) return f;
          return {
            ...f,
            is_online: status === 'online',
            last_active: status === 'offline' ? new Date().toISOString() : f.last_active,
          };
        })
      );
    };

    let attached = null;
    let detach = null;
    const ensureAttached = () => {
      const socket = getSocket();
      if (!socket || socket === attached) return;
      detach?.();
      attached = socket;
      socket.on('user_status_change', handleStatusChange);
      detach = () => socket.off('user_status_change', handleStatusChange);
    };

    ensureAttached();
    window.addEventListener('bloop:socket-connected', ensureAttached);
    return () => {
      window.removeEventListener('bloop:socket-connected', ensureAttached);
      detach?.();
    };
  }, []);

  /* Derived */
  const isGhost = localStorage.getItem('settings_online_status') === 'false';
  const onlineFriends = useMemo(
    () => (isGhost ? [] : friends.filter(f => f.is_online)),
    [friends, isGhost]
  );
  const _rawFriends = onlineFriends.length > 0 ? onlineFriends : friends;
  const displayFriends = !loading.friends && _rawFriends.length === 0 ? DEMO_FRIENDS_HOME : _rawFriends;

  const hasDataError = errors.convs || errors.friends || errors.calls;
  const dataErrorBanner = null;

  /* Shared reveal wrapper */
  const sectionReveal = {
    initial: { opacity: 0, y: 14 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: '-48px' },
    transition: { duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
  };

  /* Shared nodes */
  const friendsNode = (loading.friends || friends.length >= 5) && (
    <motion.div {...sectionReveal}>
      <FriendsModule
        friends={displayFriends}
        onlineFriends={onlineFriends}
        loading={loading.friends}
        isGhost={isGhost}
        onTap={setSelectedFriend}
        onMore={() => navigate('/friends')}
        onDiscover={() => navigate('/chat-with-strangers')}
      />
    </motion.div>
  );

  const callPayer = useCallback(async (peer) => {
    await initiateCall(peer, 'audio', 'normal');
  }, [initiateCall]);

  const callPayerFree = useCallback(async (peer) => {
    await initiateCall(peer, 'audio', 'earner_free', { maxDurationSecs: 300 });
  }, [initiateCall]);

  const invitePayer = useCallback(async (peer) => {
    if (!peer?.id) return;
    try {
      await callsAPI.invitePayer(peer.id);
      setInviteToast(`Invite sent to ${peer.name || 'them'}!`);
    } catch {
      setInviteToast('Could not send invite');
    }
    setTimeout(() => setInviteToast(null), 3000);
  }, []);

  const recentCallItems = callHistory
    .filter(call => (call.callType || call.call_type || 'audio').toLowerCase() !== 'chat')
    .map(call => {
      const peer = {
        id: call.expertId || call.expert_id,
        name: call.expertName || call.name || 'Unknown',
        profile_picture: call.expertAvatar || call.avatarUrl || null,
      };
      return {
        ...call,
        id: call.callId || call.id,
        name: peer.name,
        callType: call.callType || call.call_type || 'audio',
        durationSecs: call.durationSeconds ?? call.durationSecs ?? call.duration_seconds,
        isOnline: call.expertIsOnline ?? call.isOnline ?? false,
        isFollowing: peer.id ? isFollowing(peer.id) : false,
        peer,
        avatarUrl: peer.profile_picture,
      };
    });
  const recentCallPeers = new Map(recentCallItems.map(call => [call.id, call.peer]));
  const recentChatItems = [
    ...conversations.map(conversation => ({
      id: `conversation-${conversation.id}`,
      kind: 'conversation',
      other_id: conversation.other_user_id,
      other_name: conversation.other_user_name,
      other_online: conversation.other_user_is_online,
      other_picture: conversation.other_user_picture,
      last_body: conversation.last_message,
      last_message_at: conversation.last_message_at,
      unread_count: conversation.unread_count,
    })),
    ...premiumThreads.map(thread => ({ ...thread, kind: 'premium' })),
  ].sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));
  const hasRecentCalls = loading.calls || recentCallItems.length > 0;
  const hasRecentChats = loading.convs || loading.threads || recentChatItems.length > 0;
  const recentNode = (hasRecentCalls || hasRecentChats) && (
    <motion.div {...sectionReveal}>
      <div role="tablist" aria-label="Recent activity" style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        {[
          { key: 'calls', label: 'Calls' },
          { key: 'chats', label: 'Chats' },
        ].map(tab => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.key}
            onClick={() => setActiveTab(tab.key)}
            style={{
              padding: '6px 12px',
              border: 'none',
              borderRadius: 999,
              background: activeTab === tab.key
                ? (darkMode ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.09)')
                : 'transparent',
              color: darkMode ? '#fff' : '#171717',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {activeTab === 'calls' ? (
        <RecentCallsStrip
          calls={recentCallItems}
          loading={loading.calls}
          darkMode={darkMode}
          isDemoMode={isGhost}
          onToggleFollow={toggleFollow}
          onInvite={callId => {
            const peer = recentCallPeers.get(callId);
            if (peer?.id) invitePayer(peer.id);
          }}
          onCallBack={(peer, callType) => {
            if (isEarner) return callPayerFree(peer);
            if (callType === 'audio') return callPayer(peer);
            return initiateCall(peer, callType, 'normal');
          }}
          onSeeAll={() => navigate('/recents')}
          emptyCtaLabel="Discover people"
          onEmptyCta={() => navigate('/chat-with-strangers')}
        />
      ) : (
        <>
          <RecentChatsStrip
            threads={recentChatItems}
            loading={loading.convs || loading.threads}
            darkMode={darkMode}
            isDemoMode={isGhost}
            onSelect={thread => {
              if (thread.kind === 'conversation') {
                navigate('/chat-with-strangers/messages', { state: { friendId: thread.other_id } });
              } else {
                navigate('/premium-chat', { state: { openThread: thread } });
              }
            }}
            onSeeAll={() => navigate('/messages')}
            emptyHint="Your recent conversations will appear here."
            emptyCtaLabel="Open messages"
            onEmptyCta={() => navigate('/messages')}
          />
          {(errors.convs || errors.threads) && (
            <div role="alert" style={{ marginTop: 8, color: darkMode ? '#fca5a5' : '#b91c1c', fontSize: 12 }}>
              Could not load recent chats.{' '}
              <button type="button" onClick={fetchData} style={{ border: 0, background: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>
                Retry
              </button>
            </div>
          )}
        </>
      )}
    </motion.div>
  );

  return (
    <div className={s.page} style={{ ...(isEarner ? {} : { paddingBottom: nearBottom && !payerSearching ? 220 : 148 }), position: 'relative', zIndex: 1 }}>
      <CommunityReminderSheet />

      {/* Waveform wallpaper canvas */}
      <canvas
        aria-hidden
        ref={waveCanvasRef}
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          zIndex: 1,
          pointerEvents: 'none',
          background: darkMode ? '#07070f' : '#f8f9ff',
        }}
      />

      {/* Friend action sheet */}
      <AnimatePresence>
        {selectedFriend && (
          <FriendSheet
            friend={friends.find(f => String(f.id || f.friend_id) === String(selectedFriend.id || selectedFriend.friend_id)) || selectedFriend}
            isEarner={isEarner}
            isGhost={isGhost}
            onClose={() => setSelectedFriend(null)}
            onMsg={() => {
              navigate('/chat-with-strangers/messages', { state: { friendId: selectedFriend.id || selectedFriend.friend_id } });
              setSelectedFriend(null);
            }}
            onCall={async () => {
              await initiateCall(selectedFriend, 'audio', 'normal');
              setSelectedFriend(null);
            }}
            onVideo={async () => {
              await initiateCall(selectedFriend, 'video', 'normal');
              setSelectedFriend(null);
            }}
            onInvite={() => {
              navigate('/chat-with-strangers/messages', {
                state: { friendId: selectedFriend.id || selectedFriend.friend_id, prefilledMessage: "Hey! I'd love to connect come online for a call when you're free!" },
              });
              setSelectedFriend(null);
            }}
          />
        )}
      </AnimatePresence>

      {isEarner ? (
        <>
          <motion.div {...sectionReveal}>
            <HomeCommunityRulesCard />
          </motion.div>
          <motion.div {...sectionReveal}>
            <EarnerHomeHero user={user} />
          </motion.div>
          {dataErrorBanner}
          {friendsNode}
          {recentNode}
          <motion.div {...sectionReveal}>
            <HomeAnnouncementBanner />
          </motion.div>
          <motion.div {...sectionReveal}>
            <HomeCommunityCard isEarner={true} />
          </motion.div>
        </>
      ) : (
        <>
          <motion.div {...sectionReveal}>
            <HomeCommunityRulesCard />
          </motion.div>
          {dataErrorBanner}
          {friendsNode}
          {recentNode}
          <motion.div {...sectionReveal}>
            <HomeAnnouncementBanner />
          </motion.div>
          <motion.div {...sectionReveal}>
            <HomeCommunityCard isEarner={false} />
          </motion.div>
        </>
      )}

      {/* Audio/Video/Chat bar (payer only, visible when scrolled to bottom) */}
      {!isEarner && nearBottom && !payerSearching && (
        <HomeConnectBar
          onConnect={surface => navigate('/call-connect', { state: { autoConnect: surface, prefs } })}
          prefs={prefs}
          onChangePrefs={p => {
            localStorage.setItem('matchPrefs', JSON.stringify(p));
            setPrefs(p);
          }}
          onOpenPrefsModal={() => setShowPrefsModal(true)}
          darkMode={darkMode}
        />
      )}

      <PreferencesModal
        open={showPrefsModal}
        prefs={prefs}
        onChange={newPrefs => {
          localStorage.setItem('matchPrefs', JSON.stringify(newPrefs));
          setPrefs(newPrefs);
        }}
        onClose={() => setShowPrefsModal(false)}
        darkMode={darkMode}
      />

      {inviteToast && (
        <>
          <style>{`@keyframes bloop-toast-in { from { opacity: 0; transform: translateX(-50%) translateY(12px) scale(0.92); } to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); } }`}</style>
          <div
            style={{
              position: 'fixed',
              bottom: isEarner ? 88 : 148,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(10,12,20,0.88)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 18,
              padding: '12px 18px 12px 14px',
              zIndex: 200,
              whiteSpace: 'nowrap',
              fontSize: 13.5,
              fontWeight: 500,
              color: 'rgba(255,255,255,0.93)',
              letterSpacing: '0.015em',
              boxShadow: '0 24px 64px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.04), 0 6px 20px rgba(16,185,129,0.18)',
              backdropFilter: 'blur(28px) saturate(200%)',
              WebkitBackdropFilter: 'blur(28px) saturate(200%)',
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 11,
              animation: 'bloop-toast-in 0.28s cubic-bezier(0.34,1.56,0.64,1)',
            }}
          >
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                flexShrink: 0,
                background: 'linear-gradient(135deg, rgba(5,150,105,0.22), rgba(16,185,129,0.12))',
                border: '1px solid rgba(16,185,129,0.32)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 12px rgba(16,185,129,0.2)',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden>
                <path d="M4 10.5l4.5 4.5 7.5-9" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            {inviteToast}
          </div>
        </>
      )}
    </div>
  );
}

/* MODULE: Earner Home Hero Go Live */
function EarnerHomeHero({ user }) {
  return <GoOnlineCard user={user} className={s.module} />;
}

/* MODULE: Friends Rail */
function FriendsModule({ friends, onlineFriends, loading, isGhost, onTap, onMore, onDiscover }) {
  const hasOnline = onlineFriends.length > 0;
  const visible = friends.slice(0, 8);

  return (
    <section className={s.module}>
      <div className={s.moduleHd}>
        <span className={s.moduleTag}>
          {hasOnline ? 'Online Now' : 'Friends'}
          {hasOnline && <span className={s.onlineBadge}>{onlineFriends.length}</span>}
        </span>
        <Link to="/friends" className={s.seeAll}>
          All <ArrowRight size={11} />
        </Link>
      </div>

      {loading ? (
        <div className={s.friendRail}>
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className={`${s.friendSkel} ${s.shimmer}`} />
          ))}
        </div>
      ) : friends.length === 0 ? (
        <EmptySlate
          icon={null}
          label="You haven't added friends yet. Start chatting and save people you want to reconnect with."
          cta="Find people"
          onCta={onDiscover}
        />
      ) : (
        <motion.div
          className={s.friendRail}
          variants={{
            hidden: {},
            show: { transition: { staggerChildren: 0.055 } },
          }}
          initial="hidden"
          animate="show"
        >
          {visible.map(f => {
            const uid = f.id || f.friend_id;
            return (
              <motion.button
                key={uid}
                className={s.friendItem}
                variants={{
                  hidden: { opacity: 0, y: 10 },
                  show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 380, damping: 24 } },
                }}
                onClick={() => onTap(f)}
              >
                <motion.div className={s.friendAv} layoutId={`friend-av-${uid}`}>
                  <UserAvatar user={f} size={46} />
                  {!isGhost && f.is_online && <span className={s.friendOnlineDot} />}
                </motion.div>
                <span className={s.friendName}>{(f.name || '').split(' ')[0].slice(0, 9)}</span>
              </motion.button>
            );
          })}

          {friends.length > 8 && (
            <motion.button
              className={s.friendItem}
              variants={{
                hidden: { opacity: 0, y: 10 },
                show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 380, damping: 24 } },
              }}
              onClick={onMore}
            >
              <div className={s.friendMore}>+{friends.length - 8}</div>
              <span className={s.friendName}>More</span>
            </motion.button>
          )}
        </motion.div>
      )}
    </section>
  );
}
