import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { profileAPI, messagesAPI, callsAPI } from '../api';
import { usePaymentStatusQuery } from './usePaymentStatusQuery';
import { useProfileQuery } from './useProfileQuery';
import { getUnreadCount, getSocket } from '../utils/socketManager';
import { needsOnboarding } from '../utils/user';
import { useCall } from '../context/CallContext';
import { useCoins } from '../context/CoinsContext';
import { ensureForSurface } from '../utils/mediaPermissions';
import { buildMatchmakingPayload } from '../config/matchPrefs';
import { unlockAudio } from '../utils/audioUnlock';
import {
  assignOfferArm,
  beginSession,
  getSessionInfo,
  incrementMeaningfulAction,
  getMeaningfulActionCount,
  canShowOffer,
  markOfferShown,
  markOfferDismissed,
  recordOfferEvent,
} from '../utils/offerTiming';

const FREE_DAILY_LIMIT = 10;

function getDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    return data.date === today ? (data.count || 0) : 0;
  } catch { return 0; }
}

function incrementDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    const count = data.date === today ? (data.count || 0) + 1 : 1;
    localStorage.setItem('bloop_connects', JSON.stringify({ date: today, count }));
    return count;
  } catch { return 1; }
}

export default function useExpertConnect(mode) {
  const navigate = useNavigate();
  const location = useLocation();
  const { initiateCall } = useCall();
  const { balance } = useCoins();

  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stats, setStats] = useState({ totalUsers: 0, activeNow: 0 });
  const { data: paymentStatus } = usePaymentStatusQuery();
  const { data: profileData } = useProfileQuery();
  const isPremium = !!(paymentStatus?.isActive);
  const [audioCallsEnabled, setAudioCallsEnabled] = useState(true);
  const [videoCallsEnabled, setVideoCallsEnabled] = useState(true);
  const [languageFlexible, setLanguageFlexible] = useState(false);
  const [recentPartnerIds, setRecentPartnerIds] = useState(null); // null = not yet loaded

  // Earner: partner IDs from the 7 most-recently-active call days (null while loading)
  const [earnerPartnerIds, setEarnerPartnerIds] = useState(null);
  // Payer: known earner IDs from full call history (null while loading)
  const [payerKnownEarnerIds, setPayerKnownEarnerIds] = useState(null);

  // Matchmaking state (payer search flow)
  const [mmState,       setMmState]       = useState('idle'); // 'idle'|'searching'|'pending_accept'|'timeout'|'error'
  const [mmSurface,     setMmSurface]     = useState(null);
  const [mmError,       setMmError]       = useState(null);   // { code, message }
  const [crossLanguage, setCrossLanguage] = useState(false);

  // Earner suppression notifications
  const [earnerSuppressed, setEarnerSuppressed] = useState(null); // { durationSeconds, missCount }
  const [earnerAutoPaused, setEarnerAutoPaused]  = useState(false);

  const [showSignInModal, setShowSignInModal] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const [showRechargeModal, setShowRechargeModal] = useState(false);
  const [showOfferModal, setShowOfferModal] = useState(false);
  const [offerContext, setOfferContext] = useState({
    trigger: 'value_moment',
    deficitCoins: 0,
  });
  const [toast, setToast] = useState(null);
  const [unreadMsgs, setUnreadMsgs] = useState(getUnreadCount());

  const currentUser = useMemo(() => JSON.parse(localStorage.getItem('user') || '{}'), []);
  const isGuest = !!(currentUser?.is_guest || currentUser?.account_type === 'guest');
  const offerArm = useMemo(() => assignOfferArm(currentUser?.id), [currentUser?.id]);

  // canEarn: business-rule flag — gender check in one place, not in UI
  const canEarn = useMemo(() => {
    const g = (currentUser?.gender || '').toLowerCase();
    return g === 'female' || g === 'woman';
  }, [currentUser]);

  // activeCategory derived from URL ?category= param
  const activeCategory = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('category') || 'All';
  }, [location.search]);

  const setActiveCategory = useCallback((cat) => {
    const params = new URLSearchParams(location.search);
    if (cat === 'All') {
      params.delete('category');
    } else {
      params.set('category', cat);
    }
    navigate(`${location.pathname}?${params.toString()}`, { replace: true });
  }, [navigate, location.pathname, location.search]);

  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const closeOfferModal = useCallback((reason = 'dismiss') => {
    setShowOfferModal(false);
    if (reason === 'dismiss') {
      markOfferDismissed({ reason, trigger: offerContext.trigger, arm: offerArm });
      return;
    }
    recordOfferEvent('offer_interaction', { reason, trigger: offerContext.trigger, arm: offerArm });
  }, [offerContext.trigger, offerArm]);

  // Unread messages sync
  useEffect(() => {
    beginSession();
    recordOfferEvent('offer_session_seen', { arm: offerArm, mode });
  }, [offerArm, mode]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('offerDebug') !== '1') return;
    const deficit = Number(params.get('offerShort') || '0');
    const trigger = deficit > 0 ? 'coin_shortage' : 'value_moment';
    setOfferContext({ trigger, deficitCoins: Math.max(0, deficit) });
    setShowOfferModal(true);
    recordOfferEvent('offer_debug_open', { trigger, deficitCoins: Math.max(0, deficit), mode, arm: offerArm });
  }, [location.search, mode, offerArm]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (isGuest) return;

      const info = getSessionInfo();
      const onboardingDone = !needsOnboarding(currentUser);
      const eligibility = canShowOffer({
        trigger: 'value_moment',
        arm: offerArm,
        onboardingDone,
        meaningfulActions: getMeaningfulActionCount(),
        sessionIndex: info.index,
      });

      if (!eligibility.ok) {
        recordOfferEvent('offer_not_shown', {
          trigger: 'value_moment',
          arm: offerArm,
          reason: eligibility.reason,
        });
        return;
      }

      setOfferContext({ trigger: 'value_moment', deficitCoins: 0 });
      setShowOfferModal(true);
      markOfferShown('value_moment', { arm: offerArm, sessionIndex: info.index, mode });
    }, 8000);

    return () => clearTimeout(timer);
  }, [isGuest, currentUser?.onboarding_complete, offerArm, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onUnreadUpdate = (e) => setUnreadMsgs(e.detail);
    window.addEventListener('unread:update', onUnreadUpdate);
    return () => window.removeEventListener('unread:update', onUnreadUpdate);
  }, []);

  // Real-time presence updates via socket
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;
    const handler = ({ userId, status }) => {
      setMatches(prev =>
        prev.map(m => m.id === userId ? { ...m, is_online: status === 'online', status } : m)
      );
    };
    sock.on('user_status_change', handler);
    return () => sock.off('user_status_change', handler);
  }, []);

  // Socket: unread update + call unavailable
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;
    const onUnread = ({ count }) => setUnreadMsgs(count);
    sock.on('unread:update', onUnread);
    return () => sock.off('unread:update', onUnread);
  }, []);

  useEffect(() => {
    const onUnavailable = () => showToast("This user isn't available for calls", 'error');
    window.addEventListener('call:unavailable', onUnavailable);
    return () => window.removeEventListener('call:unavailable', onUnavailable);
  }, [showToast]);

  // Matchmaking socket events
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;

    const onQueued     = ()                => { setMmState('searching'); setMmError(null); };
    const onRestored   = ({ surface })     => {
      setMmState('searching'); setMmSurface(surface); setMmError(null);
      showToast('Reconnected — still searching for you', 'info');
    };
    const onMatched    = ()                => setMmState('pending_accept');
    const onStill      = ()                => setMmState('searching');
    const onTimeout    = ({ surface })     => { setMmState('timeout'); setMmSurface(surface); };
    const onCancelled  = ()                => { setMmState('idle'); setMmSurface(null); setMmError(null); };
    const onError      = ({ code, message }) => {
      setMmState('error'); setMmError({ code, message });
      if (code === 'INSUFFICIENT_COINS') setShowRechargeModal(true);
    };
    const onSuppressed = (data)            => setEarnerSuppressed(data);
    const onAutoPaused = ()                => setEarnerAutoPaused(true);

    sock.on('matchmaking:queued',          onQueued);
    sock.on('matchmaking:restored',        onRestored);
    sock.on('matchmaking:matched',         onMatched);
    sock.on('matchmaking:still_searching', onStill);
    sock.on('matchmaking:timeout',         onTimeout);
    sock.on('matchmaking:cancelled',       onCancelled);
    sock.on('matchmaking:error',           onError);
    sock.on('matchmaking:earner:suppressed', onSuppressed);
    sock.on('matchmaking:earner:autopaused', onAutoPaused);

    return () => {
      sock.off('matchmaking:queued',          onQueued);
      sock.off('matchmaking:restored',        onRestored);
      sock.off('matchmaking:matched',         onMatched);
      sock.off('matchmaking:still_searching', onStill);
      sock.off('matchmaking:timeout',         onTimeout);
      sock.off('matchmaking:cancelled',       onCancelled);
      sock.off('matchmaking:error',           onError);
      sock.off('matchmaking:earner:suppressed', onSuppressed);
      sock.off('matchmaking:earner:autopaused', onAutoPaused);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast]);

  // Sync own availability flags + language preference from cached profile
  useEffect(() => {
    if (!profileData || isGuest) return;
    if (canEarn) {
      if (profileData.audio_available !== undefined) setAudioCallsEnabled(!!profileData.audio_available);
      if (profileData.video_available !== undefined) setVideoCallsEnabled(!!profileData.video_available);
    } else {
      if (profileData.audio_calls_enabled !== undefined) setAudioCallsEnabled(profileData.audio_calls_enabled);
      if (profileData.video_calls_enabled !== undefined) setVideoCallsEnabled(profileData.video_calls_enabled);
    }
    if (profileData.language_flexible !== undefined) setLanguageFlexible(!!profileData.language_flexible);
  }, [profileData, isGuest, canEarn]);

  // For earners in chat mode: load recent conversation partner IDs
  useEffect(() => {
    if (!canEarn || mode !== 'chat' || isGuest) return;
    messagesAPI.getConversations()
      .then(r => {
        const ids = new Set((r.data?.conversations || []).map(c => c.other_user_id));
        setRecentPartnerIds(ids);
      })
      .catch(() => setRecentPartnerIds(new Set()));
  }, [canEarn, mode, isGuest]);

  // Earner: load call history to find partner IDs from the 7 most-recently-active call days
  useEffect(() => {
    if (!canEarn || isGuest || mode === 'chat') return;
    callsAPI.getHistory(500)
      .then(r => {
        const calls = r.data?.calls || [];
        // Group partner IDs by date
        const dayMap = new Map();
        calls.forEach(c => {
          const date = (c.startedAt || c.endedAt || '').slice(0, 10);
          if (!date) return;
          if (!dayMap.has(date)) dayMap.set(date, new Set());
          dayMap.get(date).add(c.expertId);
        });
        // Most-recent 7 days that had any calls
        const activeDates = Array.from(dayMap.keys()).sort().reverse().slice(0, 7);
        const ids = new Set();
        activeDates.forEach(d => dayMap.get(d).forEach(id => ids.add(id)));
        setEarnerPartnerIds(ids);
      })
      .catch(() => setEarnerPartnerIds(new Set()));
  }, [canEarn, isGuest, mode]);

  // Payer: load call history to find earners they've spoken with before
  useEffect(() => {
    if (canEarn || isGuest) return;
    callsAPI.getHistory(500)
      .then(r => {
        const calls = r.data?.calls || [];
        setPayerKnownEarnerIds(new Set(calls.map(c => c.expertId).filter(Boolean)));
      })
      .catch(() => setPayerKnownEarnerIds(new Set()));
  }, [canEarn, isGuest]);

  // Expert list fetch + 60s polling
  const fetchMatches = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await profileAPI.getMatches(500);
      setMatches(response.data.matches || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load');
      setMatches([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Toggle cross-language matching — optimistic + persist to DB
  const toggleLanguageFlexible = useCallback(async () => {
    const next = !languageFlexible;
    setLanguageFlexible(next);
    try {
      await profileAPI.updateProfile({ language_flexible: next });
      fetchMatches();
    } catch {
      setLanguageFlexible(!next);
    }
  }, [languageFlexible, fetchMatches]);

  const lastActivityRef = useRef(Date.now());

  useEffect(() => {
    fetchMatches();
    const updateActivity = () => { lastActivityRef.current = Date.now(); };
    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'click'];
    events.forEach(e => document.addEventListener(e, updateActivity));
    const refreshInterval = setInterval(() => {
      if (Date.now() - lastActivityRef.current < 120000 && document.visibilityState === 'visible') fetchMatches();
    }, 60000);
    const heartbeatInterval = setInterval(() => {
      if (Date.now() - lastActivityRef.current < 120000) {
        profileAPI.heartbeat().catch(() => {});
      }
    }, 60000);
    return () => {
      events.forEach(e => document.removeEventListener(e, updateActivity));
      clearInterval(refreshInterval);
      clearInterval(heartbeatInterval);
    };
  }, [fetchMatches]);

  // Stats fetch + 60s polling
  useEffect(() => {
    const fetchStats = async () => {
      try {
        const r = await profileAPI.getStats();
        setStats(r.data);
      } catch {}
    };
    fetchStats();
    const i = setInterval(() => { if (document.visibilityState === 'visible') fetchStats(); }, 60000);
    return () => clearInterval(i);
  }, []);

  // Derived expert lists
  const { regularUsers, newUsers, recommendedUsers, recentlyActiveUsers } = useMemo(() => {
    const fiveMinAgo = Date.now() - 5 * 60 * 1000;
    const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
    // Earner chat: show only recent conversation partners; mark paying payers
    let filtered = matches.filter(m => m.id !== currentUser.id);
    if (canEarn && mode === 'chat' && recentPartnerIds !== null) {
      filtered = filtered
        .filter(m => recentPartnerIds.has(m.id))
        .map(m => ({
          ...m,
          is_paying_payer: !!(m.subscription_plan || (m.premium_tier && m.premium_tier !== 'free')),
        }));
    }

    const newU = [], regU = [], recActive = [];
    filtered.forEach(m => {
      const loggedIn = m.last_login || m.created_at;
      const loginTime = loggedIn ? new Date(loggedIn).getTime() : 0;
      if (loginTime > fiveMinAgo) {
        newU.push(m);
      } else if (m.is_online || loginTime > thirtyMinAgo) {
        recActive.push(m);
      } else {
        regU.push(m);
      }
    });

    const recommended = filtered
      .filter(m => {
        const goalMatch = currentUser.relationship_goal && m.relationship_goal === currentUser.relationship_goal;
        const countryMatch = currentUser.country && m.country === currentUser.country;
        return (goalMatch || countryMatch) && (m.is_verified || m.gender_verified || m.profile_picture);
      })
      .slice(0, 10);

    return { regularUsers: regU, newUsers: newU, recommendedUsers: recommended, recentlyActiveUsers: recActive };
  }, [matches, currentUser, canEarn, mode, recentPartnerIds]);

  // Language-compatible check: match if either side has no language, or languages equal,
  // or the current user opted into cross-language matching.
  const langOk = useCallback((u) => {
    if (languageFlexible) return true;
    const myLang = (currentUser.language || '').trim().toLowerCase();
    const theirLang = (u.language || '').trim().toLowerCase();
    if (!myLang || !theirLang) return true; // one side has no language set → allow
    return myLang === theirLang;
  }, [languageFlexible, currentUser.language]);

  // True if the given user is an earner (female/woman gender)
  const isOtherEarner = useCallback((u) => {
    const g = (u.gender || '').toLowerCase();
    return g === 'female' || g === 'woman';
  }, []);

  // Filter by mode capability + language + role + partner history
  const modeFilter = useCallback((users) => {
    const langFiltered = users.filter(langOk);
    const roleFiltered = langFiltered.filter(u => canEarn ? !isOtherEarner(u) : isOtherEarner(u));

    if (canEarn) {
      // Earner sees only payers from their 7 most-recently-active call days.
      // While history is loading (null) show nothing; empty history → no partners yet.
      if (earnerPartnerIds === null) return [];
      if (earnerPartnerIds.size === 0) return [];
      return roleFiltered.filter(u => earnerPartnerIds.has(u.id));
    }

    // Payer: if they have call history, show only known online earners;
    // if no history yet (new payer), show all available earners for discovery.
    let result = roleFiltered;
    if (payerKnownEarnerIds !== null && payerKnownEarnerIds.size > 0) {
      result = result.filter(u => payerKnownEarnerIds.has(u.id) && u.is_online);
    }
    if (mode === 'video') return result.filter(u => u.video_available === true);
    if (mode === 'chat') return result.filter(u => u.chat_available === true);
    return result.filter(u => u.audio_available === true);
  }, [mode, canEarn, langOk, isOtherEarner, earnerPartnerIds, payerKnownEarnerIds]);

  const CATEGORY_MAP = {
    'Relationship': ['dating', 'serious'],
    'Marriage':     ['serious'],
    'Confidence':   ['friends', 'unsure'],
    'Star':         null,
  };

  const filterByCategory = useCallback((users) => {
    if (activeCategory === 'All') return users;
    if (activeCategory === 'Star') return users.filter(u => u.genderVerified);
    const goals = CATEGORY_MAP[activeCategory];
    if (goals) return users.filter(u => goals.includes(u.relationship_goal));
    return users;
  }, [activeCategory]);

  const filteredRecommended = filterByCategory(modeFilter(recommendedUsers));
  const filteredRecentlyActive = filterByCategory(modeFilter(recentlyActiveUsers));
  const filteredRegular = filterByCategory(modeFilter(regularUsers));
  const filteredNew = filterByCategory(modeFilter(newUsers));
  const totalFiltered = filteredRegular.length + filteredNew.length + filteredRecentlyActive.length + filteredRecommended.length;

  // Count of online opposite-role users available for the current mode, respecting partner constraints
  const modeOnlineCount = useMemo(() => {
    let base = matches.filter(m =>
      m.id !== currentUser.id && m.is_online && langOk(m) &&
      (canEarn ? !isOtherEarner(m) : isOtherEarner(m))
    );
    if (canEarn) {
      if (earnerPartnerIds && earnerPartnerIds.size > 0) base = base.filter(m => earnerPartnerIds.has(m.id));
      return base.length;
    }
    if (payerKnownEarnerIds && payerKnownEarnerIds.size > 0) base = base.filter(m => payerKnownEarnerIds.has(m.id));
    if (mode === 'video') return base.filter(u => u.video_available === true).length;
    if (mode === 'audio') return base.filter(u => u.audio_available === true).length;
    return base.length;
  }, [matches, currentUser, mode, canEarn, langOk, isOtherEarner, earnerPartnerIds, payerKnownEarnerIds]);

  // initiateConnect action — gates on balance, daily limit
  const startMatchmaking = useCallback(() => {
    const sock = getSocket();
    if (!sock || !sock.connected) {
      showToast('Connection issue — please check your network and try again', 'error');
      return;
    }
    if (mmState === 'searching' || mmState === 'pending_accept') return;
    const minCoins = mode === 'video' ? 28 : 20;
    if (balance < minCoins) {
      setShowRechargeModal(true);
      return;
    }

    // Check devices before queueing so a denial never wastes a reserved earner.
    unlockAudio();
    ensureForSurface(mode, 'search').then((ok) => {
      if (!ok) return;
      // The socket can drop while the permission prompt is open; emitting then would leave "searching" forever.
      if (!sock.connected) {
        showToast('Connection issue — please check your network and try again', 'error');
        return;
      }

      setMmState('searching');
      setMmSurface(mode);
      setMmError(null);
      // This page's own language toggle overrides the saved language preference.
      const payload = buildMatchmakingPayload(mode);
      sock.emit('matchmaking:join', crossLanguage
        ? { ...payload, crossLanguage: true, language: null }
        : { ...payload, crossLanguage: false });
    }).catch((err) => {
      console.error('[matchmaking] device check failed:', err.message);
      showToast('Could not access your microphone or camera. Check your device and try again.', 'error');
    });
  }, [mode, balance, crossLanguage, mmState, showToast]);

  const stopMatchmaking = useCallback(() => {
    const sock = getSocket();
    if (sock) sock.emit('matchmaking:leave');
    setMmState('idle');
    setMmSurface(null);
    setMmError(null);
  }, []);

  const toggleCrossLanguage = useCallback(() => setCrossLanguage(prev => !prev), []);

  const initiateConnect = useCallback((expert) => {
    if (!expert.is_online) {
      showToast('This person is currently offline', 'error');
      return;
    }
    if (!canEarn && mode === 'video' && expert.video_available === false) {
      showToast('Video calls not available for this person right now', 'error');
      return;
    }
    if (!canEarn && mode === 'audio' && expert.audio_available === false) {
      showToast('Audio calls not available for this person right now', 'error');
      return;
    }

    const sock = getSocket();
    if (!sock || !sock.connected) {
      showToast('Connection issue — please check your network and try again', 'error');
      return;
    }

    const count = getDailyConnectCount();
    if (!isPremium && count >= FREE_DAILY_LIMIT) {
      setShowPaywall(true);
      return;
    }
    if (balance < 5) {
      const deficitCoins = Math.max(0, 5 - balance);
      const info = getSessionInfo();
      const onboardingDone = !needsOnboarding(currentUser);
      const eligibility = canShowOffer({
        trigger: 'coin_shortage',
        arm: offerArm,
        onboardingDone,
        meaningfulActions: getMeaningfulActionCount(),
        sessionIndex: info.index,
      });

      if (eligibility.ok) {
        setOfferContext({ trigger: 'coin_shortage', deficitCoins });
        setShowOfferModal(true);
        markOfferShown('coin_shortage', { arm: offerArm, sessionIndex: info.index, deficitCoins, mode });
      } else {
        recordOfferEvent('offer_not_shown', {
          trigger: 'coin_shortage',
          arm: offerArm,
          reason: eligibility.reason,
          deficitCoins,
        });
        setShowRechargeModal(true);
      }
      return;
    }
    incrementDailyConnectCount();
    incrementMeaningfulAction();
    recordOfferEvent('meaningful_action', { mode, arm: offerArm });
    initiateCall(expert);
  }, [mode, isPremium, balance, initiateCall, showToast, canEarn, currentUser?.onboarding_complete, offerArm]);

  // toggleAvailability action — optimistic update + rollback on error
  // Earners toggle audio_available/video_available; non-earners toggle audio_calls_enabled/video_calls_enabled
  const toggleAvailability = useCallback(async (type = 'audio') => {
    const turningOn = type === 'video' ? !videoCallsEnabled : !audioCallsEnabled;
    if (turningOn) {
      unlockAudio();
      if (!(await ensureForSurface(type))) return;
    }
    if (type === 'video') {
      const next = !videoCallsEnabled;
      setVideoCallsEnabled(next);
      try {
        if (canEarn) {
          await profileAPI.updateAvailability({ video_available: next });
        } else {
          await profileAPI.updateProfile({ video_calls_enabled: next });
        }
      } catch {
        setVideoCallsEnabled(!next);
      }
    } else {
      const next = !audioCallsEnabled;
      setAudioCallsEnabled(next);
      try {
        if (canEarn) {
          await profileAPI.updateAvailability({ audio_available: next });
        } else {
          await profileAPI.updateProfile({ audio_calls_enabled: next });
        }
      } catch {
        setAudioCallsEnabled(!next);
      }
    }
  }, [audioCallsEnabled, videoCallsEnabled, canEarn]);

  // initiateRandomConnect — pick a random language-compatible, mode-capable, opposite-role online user
  const initiateRandomConnect = useCallback(() => {
    const pool = matches.filter(m => {
      if (m.id === currentUser.id || !m.is_online) return false;
      if (!langOk(m)) return false;
      if (canEarn ? isOtherEarner(m) : !isOtherEarner(m)) return false;
      // Earner: only call known partners; Payer with history: only known earners
      if (canEarn && earnerPartnerIds && earnerPartnerIds.size > 0 && !earnerPartnerIds.has(m.id)) return false;
      if (!canEarn && payerKnownEarnerIds && payerKnownEarnerIds.size > 0 && !payerKnownEarnerIds.has(m.id)) return false;
      if (canEarn) return true;
      if (mode === 'video') return m.video_available === true;
      if (mode === 'audio') return m.audio_available !== false;
      return true;
    });
    if (pool.length === 0) {
      showToast('No one available right now — try again shortly', 'error');
      return;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    initiateConnect(pick);
  }, [matches, currentUser, mode, initiateConnect, showToast, earnerPartnerIds, payerKnownEarnerIds, canEarn, langOk, isOtherEarner]);

  return {
    // data
    matches,
    loading,
    error,
    stats,
    isPremium,
    balance,
    audioCallsEnabled,
    videoCallsEnabled,
    canEarn,
    isGuest,
    currentUser,
    unreadMsgs,
    activeCategory,
    // lists
    filteredRecommended,
    filteredRecentlyActive,
    filteredRegular,
    filteredNew,
    totalFiltered,
    // modal state
    showSignInModal,
    showPaywall,
    showRechargeModal,
    showOfferModal,
    offerContext,
    offerArm,
    toast,
    // partner sets (for invite UI)
    earnerPartnerIds,
    // actions
    fetchMatches,
    setActiveCategory,
    initiateConnect,
    initiateRandomConnect,
    modeOnlineCount,
    toggleAvailability,
    languageFlexible,
    toggleLanguageFlexible,
    // matchmaking (payer flow)
    mmState,
    mmSurface,
    mmError,
    crossLanguage,
    toggleCrossLanguage,
    startMatchmaking,
    stopMatchmaking,
    // earner suppression notifications
    earnerSuppressed,
    earnerAutoPaused,
    setEarnerAutoPaused,
    setShowSignInModal,
    setShowPaywall,
    setShowRechargeModal,
    setShowOfferModal,
    closeOfferModal,
    showToast,
    navigate,
  };
}
