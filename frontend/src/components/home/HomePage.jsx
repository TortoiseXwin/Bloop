// NOTE: Transcribed from the scanned screenshots (lines ~4-1337).
// Lines 1-3 were not in the scan, so the first imports are reconstructed.
// Anything marked [unreadable] was cut off or illegible in the scan.
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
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
import ConversationRow from '../social/messages/ConversationRow';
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
import s from './HomePage.module.css';
import es from '../earner/earner.module.css';
import CoinIcon from '../shared/CoinIcon';
import GoOnlineCard from '../earner/GoOnlineCard';
import { PAYER_RATE_LABELS } from '../../config/callConfig';
import { useEarnerAvailability } from '../earner/useEarnerAvailability';
import GenderVerifyModal from '../coins/GenderVerifyModal';
import EmptySlate from './EmptySlate';
import HomeConnectBar from './HomeConnectBar';
import  HomeCommunityCard, { HomeAnnouncementBanner, HomeCommunityRulesCard, CommunityReminderSheet } from './HomeCommunityCard';
import FriendSheet from './FriendSheet';
import { coinsAPI } from '../../api';
import { useCoins } from '../../context/CoinsContext';

/* ── Constants ─────────────────────────────────────────── */

const fmtSecs = n => {
  if (!n || n < 60) return null;
  const m = Math.floor(n / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

/* ── Demo placeholders (shown when real data is absent) ── */
const DEMO_FRIENDS_HOME = [
  // [unreadable in scan]
];

/* ─────────────────────────────────────────────────────────
   HomePage
   ───────────────────────────────────────────────────────── */
export default function HomePage({ user }) {
  const navigate = useNavigate();
  const { darkMode, toggleDarkMode } = useTheme();
  const { initiateCall } = useCall();

  const isEarner = isEarnerGender(user?.gender);

  /* ── Fireflies wallpaper ── */
  const waveCanvasRef = useRef(null);
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const dm = darkMode;
    let raf, t = 0;

    const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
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
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [darkMode]);

  /* ── Scroll-to-bottom detector for connect bar + nav/banner hide ── */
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
      const isScrollable = total > window.innerHeight + 80;
      const nearBtm = scrolled >= total - 120;
      setNearBottom(nearBtm);
      dispatch( !isEarner && nearBtm);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      dispatch(false); // restore nav when leaving home page
    };
  }, []);

  /* ── State ── */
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
      // Migrate old 'intent' key → 'purpose'
      if (p.intent && !p.purpose) { p.purpose = p.intent; delete p.intent; }
      // Seed language and city from user profile when not yet saved
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      const userLang = u.language || 'Any';
      const userCity = u.city || (u.location || '').split(',')[0].trim() || 'Anywhere';
      const lang = PREF_LANGUAGES.includes(userLang) ? userLang : 'Any';
      const city = PREF_CITIES.includes(userCity) ? userCity : 'Anywhere';
      const userDefaults = { ...DEFAULT_PREFS, language: lang, city };
      return { ...userDefaults, ...p };
    } catch { return DEFAULT_PREFS; }
  });
  const [showPrefsModal, setShowPrefsModal] = useState(false);

  /* ── Data fetch ── */
  const fetchData = useCallback(() => {
    setErrors({ convs: false, friends: false, calls: false, threads: false });
    setLoading({ convs: true, friends: true, conf: true, calls: true, threads: true });
    const ld = (key, fn) => {
      fn()
        .catch(() => setErrors(p => ({ ...p, [key]: true })))
        .finally(() => setLoading(p => ({ ...p, [key]: false })));
    };
    ld('convs', () => messagesAPI.getConversations()
      .then(r => setConversations(r.data?.conversations || r.data || [].slice(0, 5))));
    premiumChatAPI.getThreads()
      .then(r => setPremiumThreads(r.data?.threads || [].slice(0, 8)))
      .catch(() => setErrors(p => ({ ...p, threads: true })))
      .finally(() => setLoading(p => ({ ...p, threads: false })));
    ld('friends', () => friendsAPI.getFriends()
      .then(r => setFriends(r.data?.friends || r.data || [])));
    ld('conf', () => confessionsAPI.getAll({ page: 1, limit: 1 })
      .then(r => { const l = r.data?.confessions || r.data || []; setTrendingConf(l[0] ?? null); }));
    ld('calls', () => callsAPI.getHistory(50)
      .then(r => setCallHistory(r.data?.calls || r.data || [])));
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  /* ── Real-time friend status updates via socket — re-attached on reconnect ── */
  useEffect(() => {
    const handleStatusChange = ({ userId, status }) => {
      setFriends(prev => prev.map(f => {
        const fid = String(f.id || f.friend_id);
        if (fid !== String(userId)) return f;
        return {
          ...f,
          is_online: status === 'online',
          last_active: status === 'offline' ? new Date().toISOString() : f.last_active,
        };
      }));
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

  /* ── Derived ── */
  // Ghost mode: current user has hidden their own status — they also cannot see others' statuses
  const isGhost = localStorage.getItem('settings_online_status') === 'false';
  const onlineFriends = useMemo(
    () => isGhost ? [] : friends.filter(f => f.is_online),
    [friends, isGhost],
  );
  const _rawFriends = onlineFriends.length > 0 ? onlineFriends : friends;
  const displayFriends = _rawFriends;

  const hasDataError = errors.convs || errors.friends || errors.calls;
  const dataErrorBanner = null;

  /* ── Shared reveal wrapper ── */
  const sectionReveal = {
    initial: { opacity: 0, y: 14 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: '-48px' },
    transition: { duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
  };

  /* ── Shared nodes ── */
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

  const hasRecentCalls = loading.calls || callHistory.filter(c => (c.callType || c.call_type || 'audio').toLowerCase() !== 'chat').length > 0;
  const hasRecentChats = loading.threads || premiumThreads.length > 0;

  const recentNode = (hasRecentCalls || hasRecentChats) && (
    <motion.div {...sectionReveal}>
      <RecentModule
        callHistory={callHistory} conversations={conversations}
        premiumThreads={premiumThreads}
        activeTab={activeTab} onTab={setActiveTab}
        loadingCalls={loading.calls} loadingConvs={loading.convs} loadingThreads={loading.threads}
        errorsThreads={errors.threads} onRetryThreads={fetchData}
        onNavigate={navigate}
        isEarner={isEarner}
        onCallPayer={callPayer}
        onCallPayerFree={callPayerFree}
        onInvitePayer={invitePayer}
        onInviteVoice={(peer) => initiateCall(peer, 'audio', 'normal')}
        onInviteVideo={(peer) => initiateCall(peer, 'video', 'normal')}
        onDiscover={() => navigate('/chat-with-strangers')}
      />
    </motion.div>
  );

  return (
    <div className={s.page} style={{ ...(isEarner ? {} : { paddingBottom:  !payerSearching ? 220 : 148 }), position: 'relative', zIndex: 1 }}>
      <CommunityReminderSheet />

      {/* ── Waveform wallpaper canvas ── */}
      <canvas
        ref={waveCanvasRef}
        aria-hidden
        style={{
          position: 'fixed', inset: 0,
          width: '100vw', height: '100vh',
          zIndex: -1, pointerEvents: 'none',
          background: darkMode ? '#070707' : '#f8f9ff',
        }}
      />

      {/* ── Friend action sheet ── */}
      <AnimatePresence>
        {selectedFriend && (
          <FriendSheet
            friend={friends.find(f => String(f.id || f.friend_id) === String(selectedFriend.id || selectedFriend.friend_id)) || selectedFriend}
            isEarner={isEarner} isGhost={isGhost}
            onClose={() => setSelectedFriend(null)}
            onMsg={() => { navigate('/chat-with-strangers/messages', { state: { friendId: selectedFriend.id || selectedFriend.friend_id } }); setSelectedFriend(null); }}
            onCall={async () => { await initiateCall(selectedFriend, 'audio', 'normal'); setSelectedFriend(null); }}
            onVideo={async () => { await initiateCall(selectedFriend, 'video', 'normal'); setSelectedFriend(null); }}
            onInvite={() => {
              navigate('/chat-with-strangers/messages', {
                state: {
                  friendId: selectedFriend.id || selectedFriend.friend_id,
                  prefilledMessage: "Hey! I'd love to connect – come online for a call when you're free! 🤙",
                },
              });
              setSelectedFriend(null);
            }}
          />
        )}
      </AnimatePresence>

      {isEarner ? (
        <>
          {/* Earner: community rules → go live → friends → recent → announcement → promo */}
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
            <PromoRow onNavigate={navigate} isEarner={true} />
          </motion.div>
          <motion.div {...sectionReveal}>
            <HomeCommunityCard isEarner={true} />
          </motion.div>
        </>
      ) : (
        <>
          {/* Payer: community rules → daily reward → friends → recent → announcement → promo */}
          <motion.div {...sectionReveal}>
            <HomeCommunityRulesCard />
          </motion.div>
          <motion.div {...sectionReveal}>
            <PromoCoinsBanner isGuest={user?.account_type === 'guest'} />
          </motion.div>
          {dataErrorBanner}
          {friendsNode}
          {recentNode}
          <motion.div {...sectionReveal}>
            <HomeAnnouncementBanner />
          </motion.div>
          <motion.div {...sectionReveal}>
            <PromoRow onNavigate={navigate} isEarner={false} />
          </motion.div>
          <motion.div {...sectionReveal}>
            <HomeCommunityCard isEarner={false} />
          </motion.div>
        </>
      )}

      {/* Audio/Video/Chat bar – payer only, visible when scrolled to bottom */}
      {!isEarner  && !payerSearching && (
        <HomeConnectBar
          onConnect={surface => navigate('/call-connect', { state: { autoConnect: surface, prefs } })}
          prefs={prefs}
          onChangePrefs={p => { localStorage.setItem('matchPrefs', JSON.stringify(p)); setPrefs(p); }}
          onOpenPrefsModal={() => setShowPrefsModal(true)}
          darkMode={darkMode}
          showButtons={nearBottom}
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
          <style>{`@keyframes bloop-toast-in{from{opacity:0;transform:translateX(-50%) translateY(12px) scale(0.92)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}`}</style>
          <div style={{
            position: 'fixed', bottom: isEarner ? 88 : 148, left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(10,12,20,0.88)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 18, padding: '12px 18px 12px 14px', zIndex: 200, whiteSpace: 'nowrap',
            fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.93)', letterSpacing: '0.015em',
            boxShadow: '0 24px 64px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.04), 0 6px 20px rgba(16,185,129,0.18)',
            backdropFilter: 'blur(28px) saturate(200%)', WebkitBackdropFilter: 'blur(28px) saturate(200%)',
            pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 11,
            animation: 'bloop-toast-in 0.28s cubic-bezier(0.34,1.56,0.64,1)',
          }}>
            <div style={{
              width: 30, height: 30, borderRadius: 9, flexShrink: 0,
              background: 'linear-gradient(135deg, rgba(5,150,105,0.22), rgba(16,185,129,0.12))',
              border: '1px solid rgba(16,185,129,0.32)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 0 12px rgba(16,185,129,0.2)',
            }}>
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

/* ─────────────────────────────────────────────────────────
   MODULE: Home Random Connect Bar (payer only – fixed above bottom nav)
   ───────────────────────────────────────────────────────── */
// [section header only in scan – implemented in ./HomeConnectBar]

/* ─────────────────────────────────────────────────────────
   MODULE: Earner Home Hero – Go Live (offline only; live status is the search pill)
   ───────────────────────────────────────────────────────── */
function EarnerHomeHero({ user }) {
  return <GoOnlineCard user={user} className={s.module} />;
}

/* ─────────────────────────────────────────────────────────
   MODULE: Random Connect
   ───────────────────────────────────────────────────────── */
// [empty in scan]

/* ─────────────────────────────────────────────────────────
   MODULE: Friends Rail
   ───────────────────────────────────────────────────────── */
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
        <Link to="/friends" className={s.seeAll}>All <ArrowRight size={11} /></Link>
      </div>

      {loading ? (
        <div className={s.friendRail}>
          {[1, 2, 3, 4, 5].map(i => <div key={i} className={`${s.friendSkel} ${s.shimmer}`} />)}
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
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.055 } } }}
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

/* ── Premium thread row — kept for use outside homepage ── */
function PremiumThreadRow({ thread, onSelect }) {
  const timeAgo = thread.last_message_at
    ? (() => {
        const diff = Date.now() - new Date(thread.last_message_at).getTime();
        const m = Math.floor(diff / 60000);
        if (m < 1) return 'now';
        if (m < 60) return `${m}m`;
        const h = Math.floor(m / 60);
        if (h < 24) return `${h}h`;
        return `${Math.floor(h / 24)}d`;
      })()
    : '';

  const name = thread.other_name || 'Unknown';
  const initials = name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <button
      onClick={onSelect}
      style={{
        display: 'flex', alignItems: 'center', gap: 11, width: '100%',
        padding: '9px 4px', border: 'none', background: 'none',
        cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
        borderRadius: 10, transition: 'background 0.12s',
      }}
      className={s.recentRow}
    >
      <div style={{ position: 'relative', flexShrink: 0 }}>
        <div style={{
          width: 38, height: 38, borderRadius: '50%',
          background: 'linear-gradient(135deg, var(--accent), #8b5cf6)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#fff', fontSize: 13, fontWeight: 700,
        }}>{initials}</div>
        {thread.other_online && (
          <span style={{
            position: 'absolute', bottom: 1, right: 1,
            width: 9, height: 9, borderRadius: '50%',
            background: '#22c55e', border: '2px solid var(--bg-card)',
          }} />
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
          <span className={s.recentRowName} style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          {timeAgo && <span style={{ fontSize: '0.63rem', color: 'var(--text-muted)', flexShrink: 0 }}>{timeAgo}</span>}
        </div>
        <div className={s.recentRowMeta} style={{
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontWeight: thread.unread_count > 0 ? 600 : 400,
          color: thread.unread_count > 0 ? 'var(--text-primary)' : undefined,
        }}>
          {thread.last_body || 'Say hi 👋'}
        </div>
      </div>
      {thread.unread_count > 0 && (
        <span style={{
          minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
          background: 'var(--accent)', color: '#fff',
          fontSize: 9.5, fontWeight: 800,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexShrink: 0,
        }}>{thread.unread_count}</span>
      )}
    </button>
  );
}

/* ─────────────────────────────────────────────────────────
   MODULE: Recent Activity
   ───────────────────────────────────────────────────────── */
function RecentModule({
  callHistory, conversations, premiumThreads = [], activeTab, onTab, loadingCalls, loadingConvs,
  loadingThreads, errorsThreads, onRetryThreads, onNavigate,
  isEarner, isDemoMode, isConvDemoMode, onCallPayer, onCallPayerFree, onInvitePayer,
  onInviteVoice, onInviteVideo, onDiscover,
}) {
  const { darkMode } = useTheme();
  const { isFollowing, toggleFollow } = useFollow();
  // Follow targets the peer's uuid only — never the call id.
  const toggleFollowHome = useCallback((peerId) => {
    const pid = String(peerId || '');
    if (!pid || pid.startsWith('dhu-')) return;
    toggleFollow(pid);
  }, [toggleFollow]);

  const FindPeopleRow = () => (
    <button
      onClick={onDiscover}
      style={{
        display: 'flex', alignItems: 'center', gap: 12, marginTop: 4,
        padding: '11px 12px', width: '100%', borderRadius: 10,
        border: '1.5px dashed var(--border-color, rgba(0,0,0,0.1))',
        background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
        textAlign: 'left', WebkitTapHighlightColor: 'transparent',
      }}
      aria-label="Find people to connect with"
    >
      <div style={{
        width: 34, height: 34, borderRadius: 9, flexShrink: 0,
        background: 'rgba(99,102,241,0.08)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366f1',
      }}>
        <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #0f172a)', lineHeight: 1 }}>Find People</div>
        <div style={{ fontSize: 11, color: 'var(--text-muted, #94a3b8)', marginTop: 3 }}>Discover new people to connect with</div>
      </div>
      <ArrowRight size={13} />
    </button>
  );

  const IcoCallType = ({ type }) => {
    if (type === 'video') return <Video size={13} />;
    if (type === 'chat') return <MessageCircle size={13} />;
    return <Phone size={13} />;
  };

  const displayThreads = premiumThreads;

  return (
    <section className={`${s.module} ${s.recentModule}`}>
      <div className={s.moduleHd}>
        <div className={s.tabRow} role="tablist">
          {[{ key: 'calls', label: 'Recent Calls' }, { key: 'chats', label: 'Recent Chats' }].map(({ key, label }) => (
            <button
              key={key}
              role="tab"
              aria-selected={activeTab === key}
              className={`${s.tab} ${activeTab === key ? s.tabOn : ''}`}
              onClick={() => onTab(key)}
            >
              {key === 'calls' ? <Phone size={11} /> : <MessageCircle size={11} />}
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className={s.recentBody}>
        {activeTab === 'calls' && (
          <RecentCallsStrip
            calls={callHistory.filter(c => (c.callType || c.call_type || 'audio').toLowerCase() !== 'chat').slice(0, 6).map(c => {
              const peer = c.other_user || { id: c.expertId, name: c.expertName, profile_picture: c.expertAvatar };
              const dur = c.durationSeconds || c.duration_seconds || c.duration || 0;
              return {
                id: c.callId || c.id,
                name: c.expertName || peer?.name || 'Unknown',
                avatarUrl: peer?.profile_picture || null,
                peer,
                callType: (c.callType || c.call_type || 'audio').toLowerCase(),
                outcome: ['missed', 'rejected'].includes(c.status) ? 'missed' : dur > 0 ? 'answered' : 'no-answer',
                direction: c.direction || (isEarner ? 'incoming' : 'outgoing'),
                durationSecs: dur,
                timestamp: c.createdAt || c.created_at || null,
                isFollowing: !!peer?.id && isFollowing(peer.id),
                isOnline: !!(c.expertIsOnline ?? c.other_user?.is_online),
              };
            })}
            loading={loadingCalls}
            darkMode={darkMode}
            isDemoMode={false}
            onToggleFollow={id => toggleFollowHome(id)}
            onInvite={id => {
              const c = callHistory.find(x => x.callId === id || x.id === id);
              const peer = c?.other_user || { id: c?.expertId, name: c?.expertName };
              if (isEarner) { if (peer?.id) onInvitePayer(peer); }
              else if (c?.other_user) onInvitePayer(c.other_user);
            }}
            onCallBack={(peer, callType) => {
              if (isEarner) onCallPayerFree(peer);
              else if (callType === 'video') onInviteVideo(peer);
              else onCallPayer(peer);
            }}
            onSeeAll={() => onNavigate('/recents')}
            emptyHint={isEarner ? 'Calls you take will appear here.' : 'Calls you make will appear here.'}
            emptyCtaLabel="Discover people"
            onEmptyCta={isEarner ? undefined : onDiscover}
          />
        )}

        {activeTab === 'chats' && (
          errorsThreads ? (
            <div style={{
              padding: '20px 0', textAlign: 'center',
              fontSize: 12, color: darkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.38)',
            }}>
              Couldn&apos;t load chats.{' '}
              <button
                onClick={onRetryThreads}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12,
                  color: darkMode ? '#fbbf24' : '#d97706', fontWeight: 700, fontFamily: 'inherit' }}
              >
                Retry
              </button>
            </div>
          ) : (
            <RecentChatsStrip
              threads={displayThreads}
              loading={loadingThreads}
              darkMode={darkMode}
              isDemoMode={false}
              onSelect={t => onNavigate('/premium-chat', { state: { openThread: t } })}
              onSeeAll={() => onNavigate('/premium-chat')}
              emptyHint={isEarner ? 'Messages from people you talk to will appear here.' : 'Chats you start will appear here.'}
              emptyCtaLabel={isEarner ? undefined : 'Start a chat'}
              onEmptyCta={isEarner ? undefined : () => onNavigate('/premium-chat')}
            />
          )
        )}
      </div>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────
   MODULE: Daily Reward Banner (payer only)
   ───────────────────────────────────────────────────────── */
function useCountdown() {
  const [secs, setSecs] = useState(() => {
    const now = new Date();
    const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
    return Math.max(0, Math.floor((midnight - now) / 1000));
  });
  useEffect(() => {
    const id = setInterval(() => {
      const now = new Date();
      const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
      setSecs(Math.max(0, Math.floor((midnight - now) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function PromoCoinsBanner({ isGuest = false }) {
  const navigate = useNavigate();
  const { darkMode } = useTheme();
  const { applyBalance, refreshBalance } = useCoins();
  const [claimed, setClaimed] = useState(!isGuest && isTodayClaimed());
  const [loading, setLoading] = useState(!isGuest && !isTodayClaimed());
  const [earned, setEarned] = useState(null);
  const [claimErr, setClaimErr] = useState(null);
  const [needsPhone, setNeedsPhone] = useState(false);
  const [expiresAt, setExpiresAt] = useState(null);
  const countdown = useCountdown();

  // Format expiry as "Nov 10"
  const expiryLabel = expiresAt
    ? new Date(expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    : null;

  useEffect(() => {
    if (isGuest || isTodayClaimed()) return;
    let cancelled = false;
    const check = async () => {
      try {
        const res = await coinsAPI.getDailyStatus();
        if (!cancelled && res.data?.claimed) { markTodayClaimed(); setClaimed(true); }
      } catch {
        // Status endpoint unavailable — let user tap
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    check();
    const handler = () => { markTodayClaimed(); setClaimed(true); };
    window.addEventListener(DAILY_CLAIM_EVENT, handler);
    return () => { cancelled = true; window.removeEventListener(DAILY_CLAIM_EVENT, handler); };
  }, []);

  const handleClaim = async () => {
    if (isGuest) {
      window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'));
      return;
    }
    if (loading || claimed) return;
    setCaimErr(null);
    setLoading(true);
    try {
      const res = await coinsAPI.earnDaily();
      markTodayClaimed();
      if (res.data?.balance != null) applyBalance(res.data.balance); else refreshBalance();
      setEarned(res.data?.earned ?? null);
      if (res.data?.promo_expires_at) setExpiresAt(res.data.promo_expires_at);
      setClaimed(true);
      window.dispatchEvent(new Event(DAILY_CLAIM_EVENT));
    } catch (err) {
      const data = err?.response?.data;
      if (data?.alreadyClaimed) {
        markTodayClaimed(); setClaimed(true); refreshBalance();
      } else if (data?.capReached) {
        setClaimErr("You've hit today's free coin limit. Come back tomorrow.");
      } else if (data?.code === 'PHONE_VERIFICATION_REQUIRED' || data?.code === 'VERIFICATION_REQUIRED') {
        setNeedsPhone(true);
        return;
      } else {
        setClaimErr('Something went wrong. Try again in a moment.');
      }
    } finally {
      setLoading(false);
    }
  };

  const dm = darkMode;
  return (
    <>
      <style>{`
        @keyframes promoBannerShimmer { 0%{transform:translateX(-180%) skewX(-16deg);opacity:0} 10%{opacity:1} 90%{opacity:1} 100%{transform:translateX(380%) skewX(-16deg);opacity:0} }
        @keyframes promoGiftPop { 0%{transform:scale(1) rotate(0deg)} 30%{transform:scale(1.18) rotate(-8deg)} 55%{transform:scale(1.12) rotate(6deg)} 80%{transform:scale(1.05) rotate(-3deg)} 100%{transform:scale(1) rotate(0deg)} }
        @keyframes promoPulseRing { 0%{transform:scale(0.88);opacity:0.7} 100%{transform:scale(1.55);opacity:0} }
      `}</style>
      {claimed ? (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 12,
          background: dm ? 'linear-gradient(90deg, rgba(16,185,129,0.10), rgba(251,191,36,0.08))' : 'linear-gradient(90deg, rgba(16,185,129,0.08), rgba(245,158,11,0.07))',
          outline: dm ? '1px solid rgba(52,211,153,0.22)' : '1px solid rgba(16,185,129,0.20)',
        }}>
          <span style={{ fontSize: 18, flexShrink: 0, lineHeight: 1 }}>✅</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: dm ? '#a7f3d0' : '#065f46' }}>
              {earned !== null ? `+${earned} daily promo coins added` : 'Daily promo coins claimed'}
            </div>
            <div style={{ fontSize: 11.5, color: dm ? 'rgba(253,230,138,0.60)' : 'rgba(120,53,15,0.55)', marginTop: 2 }}>
              {expiryLabel
                ? <>Promotional coins only — <strong style={{ fontWeight: 700 }}>expire {expiryLabel}</strong>. If your balance drops on that date, it's just expiry.</>
                : 'These coins are promotional and will expire after 7 days.'}
            </div>
          </div>
          <div style={{ flexShrink: 0, textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: dm ? 'rgba(253,230,138,0.40)' : 'rgba(146,64,14,0.45)', marginBottom: 1 }}>Next in</div>
            <div style={{ fontVariantNumeric: 'tabular-nums', fontSize: 12, fontWeight: 700, color: dm ? '#fbbf24' : '#b45309' }}>{countdown}</div>
          </div>
        </div>
      ) : (
        <div style={{
          position: 'relative', overflow: 'hidden', borderRadius: 16, padding: '13px 14px 13px 12px',
          background: dm ? 'linear-gradient(120deg,#1a1400 55%,#2d1f00)' : 'linear-gradient(120deg,#fffbeb,#fef3c7 60%,#fff8e0)',
          border: `1.5px solid ${dm ? 'rgba(217,119,6,0.24)' : 'rgba(245,158,11,0.18)'}`,
          boxShadow: dm ? '0 4px 20px rgba(245,158,11,0.18)' : '0 4px 18px rgba(245,158,11,0.18)',
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          {needsPhone ? (
            <>
              {/* — Phone verification required — same single-row layout as the claim row — */}
              <div style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 13, background: dm ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🔐</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 900, color: dm ? '#c7d2fe' : '#3730a3', lineHeight: 1.2 }}>Verify phone to claim</div>
                <div style={{ fontSize: 11, color: dm ? 'rgba(199,210,254,0.55)' : 'rgba(55,48,163,0.55)', marginTop: 3, lineHeight: 1.45 }}>Required to unlock free daily coins</div>
              </div>
              <motion.button onClick={() => navigate('/verify')} whileHover={{ scale: 1.05, y: -1 }} whileTap={{ scale: 0.93 }}
                style={{
                  flexShrink: 0, padding: '8px 18px', borderRadius: 50, border: 'none', cursor: 'pointer',
                  background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', boxShadow: '0 4px 14px rgba(99,102,241,0.38)',
                  color: '#fff', fontSize: 12, fontWeight: 800, fontFamily: 'inherit', whiteSpace: 'nowrap',
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                }}>
                Verify
              </motion.button>
            </>
          ) : claimErr ? (
            <>
              <span style={{ fontSize: 22, flexShrink: 0 }}>{claimErr.startsWith("You've hit") ? '⏳' : '⚠️'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: dm ? '#fca5a5' : '#991b1b', lineHeight: 1.3 }}>{claimErr}</div>
              </div>
              {!claimErr.startsWith("You've hit") && (
                <motion.button onClick={handleClaim} disabled={loading} whileTap={{ scale: 0.93 }}
                  style={{ flexShrink: 0, padding: '7px 14px', borderRadius: 50, border: `1px solid ${dm ? 'rgba(252,165,165,0.35)' : 'rgba(185,28,28,0.25)'}`,
                    background: 'transparent', color: dm ? '#fca5a5' : '#b91c1c', fontSize: 12, fontWeight: 700, fontFamily: 'inherit', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                  Retry
                </motion.button>
              )}
            </>
          ) : (
            <>
              <span style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'linear-gradient(105deg,transparent 30%,rgba(255,255,255,0.11) 50%,transparent 70%)', animation: 'promoBannerShimmer 3.5s ease-in-out 1s infinite' }} />
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <div style={{ position: 'absolute', inset: -4, borderRadius: '50%', border: `1.5px solid ${dm ? 'rgba(251,191,36,0.28)' : 'rgba(245,158,11,0.35)'}`, animation: 'promoPulseRing 2.5s ease-out 0.5s infinite' }} />
                <div style={{ width: 44, height: 44, borderRadius: 13, background: dm ? 'rgba(251,191,36,0.16)' : 'rgba(251,191,36,0.30)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, animation: 'promoGiftPop 3s ease-in-out 2s infinite' }}>🎁</div>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 900, color: dm ? '#fde68a' : '#78350f', lineHeight: 1.2 }}>Daily Promo Coins</div>
                <div style={{ fontSize: 11, color: dm ? 'rgba(253,230,138,0.55)' : 'rgba(120,53,15,0.55)', marginTop: 3, lineHeight: 1.45 }}>
                  <span style={{ fontWeight: 700, color: dm ? 'rgba(253,230,138,0.80)' : 'rgba(120,53,15,0.80)' }}>Expire 7 days after you claim</span>
                </div>
              </div>
              <motion.button onClick={handleClaim} disabled={loading} whileHover={{ scale: 1.05, y: -1 }} whileTap={{ scale: 0.93 }}
                style={{
                  flexShrink: 0, padding: '8px 18px', borderRadius: 50, border: '1px solid rgba(255,255,255,0.22)', cursor: loading ? 'default' : 'pointer',
                  background: 'linear-gradient(135deg,#f59e0b,#d97706 60%,#b45309)', boxShadow: '0 4px 14px rgba(245,158,11,0.42)',
                  color: '#fff', fontSize: 12, fontWeight: 800, fontFamily: 'inherit', opacity: loading ? 0.65 : 1,
                  whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5,
                }}>
                {loading ? <span>Claiming…</span> : <><span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>Claim 75 <CoinIcon size={17} /></span></>}
              </motion.button>
            </>
          )}
        </div>
      )}
    </>
  );
}

/* ─────────────────────────────────────────────────────────
   MODULE: Find Strangers for Free (both roles)
   ───────────────────────────────────────────────────────── */
function FindStrangersModule({ onNavigate }) {
  return (
    <section className={s.module}>
      <button
        onClick={() => onNavigate('/chat-with-strangers')}
        style={{
          display: 'flex', alignItems: 'center', gap: 13, width: '100%',
          padding: '14px 15px', borderRadius: 16, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
          background: 'linear-gradient(135deg, rgba(99,102,241,0.1), rgba(16,185,129,0.07))',
          border: '1px solid rgba(99,102,241,0.2)',
          position: 'relative', overflow: 'hidden', WebkitTapHighlightColor: 'transparent',
        }}
        aria-label="Find strangers for free"
      >
        {/* Corner ribbon */}
        <span style={{
          position: 'absolute', textAlign: 'center', bottom: 10, right: -22,
          width: 80, transform: 'rotate(-35deg)',
          background: 'linear-gradient(135deg, #22c55e, #16a34a)',
          color: '#fff', fontSize: 9, fontWeight: 900, letterSpacing: '0.08em',
          padding: '3px 0', boxShadow: '0 2px 6px rgba(34,197,94,0.45)',
          pointerEvents: 'none', userSelect: 'none',
        }}>FREE</span>
        <span style={{
          width: 46, height: 46, borderRadius: 14, flexShrink: 0, color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'linear-gradient(135deg, #6366f1, #10b981)', boxShadow: '0 4px 14px rgba(99,102,241,0.3)',
        }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', marginBottom: 2 }}>
            Find strangers for free
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500, lineHeight: 1.35 }}>
            Chat with them — no coins needed
          </div>
        </div>
        <ArrowRight size={14} />
      </button>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────
   MODULE: Earner Tier card
   ───────────────────────────────────────────────────────── */
// Tier config aligned with backend earnerTiers.js (starter/growth/premium/elite)
const TIER_CFG_HP = {
  starter: { label: 'Starter', color: '#10b981', audioRate: '₹0.50' },
  growth: { label: 'Growth', color: '#f59e0b', audioRate: '₹1.00' },
  premium: { label: 'Premium', color: '#6366f1', audioRate: '₹1.50' },
  elite: { label: 'Elite', color: '#ec4899', audioRate: '₹2.00' },
};
function EarnerTierCard({ onNavigate, cardStyle, iconBox, dm, tc, na }) {
  const [dash, setDash] = useState(null);

  useEffect(() => {
    earnerAPI.getDashboard().then(r => setDash(r.data)).catch(() => {});
  }, []);

  if (dash && !dash.tierVisible) return null;

  const tier = TIER_CFG_HP[dash?.tier] ?? TIER_CFG_HP.starter;

  return (
    <button
      onClick={() => onNavigate('/my-tier')}
      style={cardStyle('#6366f1')}
      aria-label="My Tier"
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {/* [icon path unreadable in scan] */}
          </svg>
        </div>
        <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>My Tier</span>
      </div>
      <div style={{ width: '100%' }}>
        <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 4 }}>{tier.label}</div>
        <div style={{ fontSize: 16, fontWeight: 800, color: tc, marginBottom: 14 }}>{tier.audioRate}/min</div>
        <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}>
          <span style={{ color: '#6366f1' }}>View details →</span>
        </div>
      </div>
    </button>
  );
}

/* ─────────────────────────────────────────────────────────
   MODULE: Promo Row — Refer & Earn + Confessions side by side
   ───────────────────────────────────────────────────────── */
function FindPeopleButton({ onDiscover }) {
  const { darkMode } = useTheme();
  return (
    <button
      onClick={onDiscover}
      style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '13px 14px', width: '100%', borderRadius: 14,
        border: `1.5px dashed ${darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'}`,
        background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
        WebkitTapHighlightColor: 'transparent', textAlign: 'left',
        margin: '0 0 8px',
      }}
    >
      <div style={{
        width: 36, height: 36, borderRadius: 10, flexShrink: 0,
        background: 'rgba(99,102,241,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366f1',
      }}>
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: darkMode ? '#fff' : '#0f172a', lineHeight: 1 }}>Find People</div>
        <div style={{ fontSize: 11, color: darkMode ? 'rgba(255,255,255,0.38)' : '#94a3b8', marginTop: 3 }}>Discover new people to connect with</div>
      </div>
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={darkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.25)'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

function PromoRow({ onNavigate, isEarner }) {
  const { darkMode } = useTheme();
  const dm = darkMode;
  const tc = 'var(--text-primary)';

  // Shared card button style factory — unified neutral
  const cardStyle = (accent = null) => ({
    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    alignItems: 'center', textAlign: 'center',
    padding: '14px 10px 12px', borderRadius: 18, minHeight: 130,
    border: accent
      ? `1.5px solid ${dm ? `${accent}28` : `${accent}22`}`
      : `1.5px solid ${dm ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)'}`,
    background: accent
      ? dm
        ? `linear-gradient(145deg, ${accent}18 0%, rgba(20,20,35,0.85) 100%)`
        : `linear-gradient(145deg, ${accent}10 0%, #ffffff 100%)`
      : dm ? 'rgba(255,255,255,0.07)' : '#fff',
    boxShadow: accent
      ? dm
        ? `0 4px 24px rgba(0,0,0,0.35), 0 0 0 0.5px ${accent}22`
        : `0 4px 20px ${accent}18`
      : dm ? '0 4px 24px rgba(0,0,0,0.4)' : '0 4px 20px rgba(0,0,0,0.10)',
    cursor: 'pointer', fontFamily: 'inherit',
    position: 'relative', overflow: 'hidden',
    WebkitTapHighlightColor: 'transparent',
  });

  const neutralAccent = dm ? '#94a3b8' : '#64748b';

  const iconBox = () => ({
    width: 40, height: 40,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    marginBottom: 0, flexShrink: 0,
  });

  return (
    <section className={s.module}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {/* ROW 1: Refer & Earn | Buy Coins (payer) or Earnings/Wallet (earner) */}
        <button
          onClick={() => onNavigate('/referrals')}
          style={cardStyle('#f97316')}
          aria-label="Refer & Earn"
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div style={{ ...iconBox('#f97316'), marginBottom: 0 }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="20 12 20 22 4 22 4 12" />
                <rect x="2" y="7" width="20" height="5" />
                <line x1="12" y1="22" x2="12" y2="7" />
                <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
              </svg>
            </div>
            <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Refer &amp; Earn</span>
          </div>
          <div style={{ width: '100%' }}>
            <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 4 }}>Earn up to</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: tc, marginBottom: 14 }}>₹10,000/month</div>
            <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#f97316' }}>Invite now →</span></div>
          </div>
        </button>

        {/* Buy Coins (payer) / Wallet (earner) — same row as Refer & Earn */}
        {isEarner ? (
          <button
            onClick={() => onNavigate('/earner-earnings')}
            style={cardStyle('#14b8a6')}
            aria-label="Earnings"
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ ...iconBox('#14b8a6'), marginBottom: 0 }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" />
                </svg>
              </div>
              <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Earnings</span>
            </div>
            <div style={{ width: '100%' }}>
              <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 14 }}>Track payouts and history</div>
              <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#14b8a6' }}>View earnings →</span></div>
            </div>
          </button>
        ) : (
          <button
            onClick={() => onNavigate('/buy-coins')}
            style={cardStyle('#3b82f6')}
            aria-label="Buy Coins"
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ ...iconBox('#3b82f6'), marginBottom: 0 }}>
                <CoinIcon size={28} />
              </div>
              <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>
                Buy Coins
              </span>
            </div>
            <div style={{ width: '100%' }}>
              <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 14 }}>Add coins and never miss a moment.</div>
              <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#3b82f6' }}>Top up →</span></div>
            </div>
          </button>
        )}

        {/* Payer top-4: Premium Chat + Wallet always visible */}
        {!isEarner && (
          <button onClick={() => onNavigate('/premium-chat')} style={cardStyle('#8b5cf6')} aria-label="Premium Chat">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ ...iconBox('#10b981'), marginBottom: 0 }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  <line x1="9" y1="10" x2="15" y2="10" /><line x1="9" y1="14" x2="13" y2="14" />
                </svg>
              </div>
              <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Premium Chat</span>
            </div>
            <div style={{ width: '100%' }}>
              <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 14 }}>Message verified companions, anytime.</div>
              <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#10b981' }}>Start chatting →</span></div>
            </div>
          </button>
        )}
        {!isEarner && (
          <button onClick={() => onNavigate('/coins')} style={cardStyle('#14b8a6')} aria-label="Wallet">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ ...iconBox('#14b8a6'), marginBottom: 0 }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" />
                </svg>
              </div>
              <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Wallet</span>
            </div>
            <div style={{ width: '100%' }}>
              <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 14 }}>View balance and transactions</div>
              <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#14b8a6' }}>Open wallet →</span></div>
            </div>
          </button>
        )}

        {/* Earner top-4: My Tier (3rd visible card) */}
        {isEarner && (
          <EarnerTierCard onNavigate={onNavigate} cardStyle={cardStyle} iconBox={iconBox} dm={dm} tc={tc} na={neutralAccent} />
        )}

        {/* Payer extra cards — always visible */}
        {!isEarner && (
          <>
            <button onClick={() => onNavigate('/chat-with-strangers')} style={{
              ...cardStyle('#6366f1'), animationName: 'hpCardReveal', animationDuration: '0.32s',
              animationTimingFunction: 'cubic-bezier(0.16,1,0.3,1)', animationFillMode: 'both', animationDelay: '0ms',
            }} aria-label="Find strangers for free">
              <span style={{
                position: 'absolute', bottom: 14, right: -24, width: 88, textAlign: 'center',
                transform: 'rotate(-35deg)',
                background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: 9,
                fontWeight: 900, letterSpacing: '0.08em', padding: '3px 0',
                boxShadow: '0 2px 6px rgba(34,197,94,0.45)', pointerEvents: 'none', userSelect: 'none',
              }}>FREE</span>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Find Strangers</span>
              </div>
              <div style={{ width: '100%' }}>
                <div style={{ fontSize: 12, color: dm ? 'rgba(148,163,184,0.75)' : '#475569', fontWeight: 500, lineHeight: 1.35, marginBottom: 9 }}>Chat for free —<br />no coins needed</div>
                <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#6366f1' }}>Explore now →</span></div>
              </div>
            </button>
            <button onClick={() => onNavigate('/confessions')} style={{
              ...cardStyle('#8b5cf6'), animationName: 'hpCardReveal', animationDuration: '0.32s',
              animationTimingFunction: 'cubic-bezier(0.16,1,0.3,1)', animationFillMode: 'both', animationDelay: '60ms',
            }} aria-label="Confessions">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden stroke="#6366f1" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 10h.01" /><path d="M15 10h.01" />
                    <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
                  </svg>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Confessions</span>
              </div>
              <div style={{ width: '100%' }}>
                <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 14 }}>Ask anonymously &amp; share thoughts</div>
                <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#6366f1' }}>Enter now →</span></div>
              </div>
            </button>
            <button onClick={() => onNavigate('/friends')} style={{
              ...cardStyle('#ec4899'), animationName: 'hpCardReveal', animationDuration: '0.32s',
              animationTimingFunction: 'cubic-bezier(0.16,1,0.3,1)', animationFillMode: 'both', animationDelay: '120ms',
            }} aria-label="Friends">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                    <line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" />
                  </svg>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Friends</span>
              </div>
              <div style={{ width: '100%' }}>
                <div style={{ fontSize: 12, color: dm ? 'rgba(148,163,184,0.75)' : '#475569', fontWeight: 500, lineHeight: 1.35, marginBottom: 9 }}>See who's online<br />and reconnect</div>
                <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#6366f1' }}>View friends →</span></div>
              </div>
            </button>
          </>
        )}

        {/* Earner extra cards — always visible */}
        {isEarner && (
          <>
            <button
              onClick={() => onNavigate('/confessions')}
              style={{ ...cardStyle('#8b5cf6'), animationName: 'hpCardReveal', animationDuration: '0.32s', animationTimingFunction: 'cubic-bezier(0.16,1,0.3,1)', animationFillMode: 'both', animationDelay: '0ms' }}
              aria-label="Confessions"
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden stroke="#6366f1" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 10h.01" /><path d="M15 10h.01" />
                    <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
                  </svg>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Confessions</span>
              </div>
              <div style={{ width: '100%' }}>
                <div style={{ fontSize: 11.5, color: dm ? 'rgba(148,163,184,0.7)' : '#64748b', fontWeight: 500, marginBottom: 14 }}>Ask anonymously &amp; share thoughts</div>
                <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#6366f1' }}>Enter now →</span></div>
              </div>
            </button>
            <button
              onClick={() => onNavigate('/friends')}
              style={{ ...cardStyle('#ec4899'), animationName: 'hpCardReveal', animationDuration: '0.32s', animationTimingFunction: 'cubic-bezier(0.16,1,0.3,1)', animationFillMode: 'both', animationDelay: '60ms' }}
              aria-label="Friends"
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                    <line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" />
                  </svg>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Friends</span>
              </div>
              <div style={{ width: '100%' }}>
                <div style={{ fontSize: 12, color: dm ? 'rgba(148,163,184,0.75)' : '#475569', fontWeight: 500, lineHeight: 1.35, marginBottom: 9 }}>See who's online<br />and reconnect</div>
                <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#6366f1' }}>View friends →</span></div>
              </div>
            </button>
            <button
              onClick={() => onNavigate('/chat-with-strangers')}
              style={{ ...cardStyle('#6366f1'), animationName: 'hpCardReveal', animationDuration: '0.32s', animationTimingFunction: 'cubic-bezier(0.16,1,0.3,1)', animationFillMode: 'both', animationDelay: '120ms' }}
              aria-label="Find strangers for free"
            >
              <span style={{
                position: 'absolute', bottom: 14, right: -24, width: 88, textAlign: 'center',
                background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: 9,
                fontWeight: 900, letterSpacing: '0.08em', padding: '3px 0',
                transform: 'rotate(-35deg)', pointerEvents: 'none', userSelect: 'none',
              }}>FREE</span>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ ...iconBox('#6366f1'), marginBottom: 0 }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                  </svg>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: tc, fontFamily: 'var(--font-heading)' }}>Find Strangers</span>
              </div>
              <div style={{ width: '100%' }}>
                <div style={{ fontSize: 12, color: dm ? 'rgba(148,163,184,0.75)' : '#475569', fontWeight: 500, lineHeight: 1.35, marginBottom: 9 }}>Chat for free —<br />no coins needed</div>
                <div className={s.promoCta} style={{ fontWeight: 700, color: tc }}><span style={{ color: '#6366f1' }}>Explore now →</span></div>
              </div>
            </button>
          </>
        )}
      </div>
    </section>
  );
}
