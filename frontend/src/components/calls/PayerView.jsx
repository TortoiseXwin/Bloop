import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { useCall } from '../../context/CallContext';
import { useCoins } from '../../context/CoinsContext';
import { callsAPI, premiumChatAPI, profileAPI, notificationsAPI } from '../../api';
import { useTranslation } from 'react-i18next';
import { subscribeToPush } from '../../utils/webPush';
import { getSocket } from '../../utils/socketManager';
import { PreferencesModal, getStoredPrefs, DEFAULT_PREFS, localitiesForCity, buildMatchmakingPayload, pushLivePrefs } from '../../config/matchPrefs';
import usePublicConfig from '../../hooks/usePublicConfig';
import PaymentModal from '../coins/PaymentModal';
import { ensureForSurface } from '../../utils/mediaPermissions';
import { unlockAudio } from '../../utils/audioUnlock';
import EarnerCard from './EarnerCard';
import ConnectSheet from './ConnectSheet';
import RandomConnectBar from './RandomConnectBar';
import EarnersLoadError from './EarnersLoadError';
import FiltersPopup from './FiltersPopup';
import { readMmStorage, writeMmStorage, clearMmStorage, leaveMmSearch } from './mmStorage';
import { enabledModes } from './callConnectUtils';

const LOAD_ERROR_COPY = {
  offline:     { status: 'No connection',        title: "You're offline",              body: "Check your Wi-Fi or mobile data. Companions reload the moment you're back." },
  unreachable: { status: 'Server not responding', title: 'Bloop is taking a breather', body: "Our servers aren't answering right now. This is usually brief — we're reconnecting for you." },
  auth:        { status: 'Signed out',           title: 'Your session has ended',      body: "Sign in again to see who's available to talk." },
  server:      { status: 'Something broke',      title: 'We hit a snag',               body: "Companions didn't load this time. We'll keep trying in the background." },
};

export default function PayerView({ darkMode, navigate }) {
  const { initiateCall } = useCall();
  const { balance, balanceLoaded } = useCoins();
  const balanceRef = useRef({ balance, loaded: balanceLoaded });
  balanceRef.current = { balance, loaded: balanceLoaded };
  const { config: pubConfig } = usePublicConfig();
  const coinGate = (surface) => pubConfig?.connect_min_coins?.[surface] ?? (surface === 'video' ? 28 : 20);

  const currentUser = useMemo(() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } }, []);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const filterMode = searchParams.get('surface') || 'all';
  const [filterOpen, setFilterOpen] = useState(false);
  const [showPrefsModal, setShowPrefsModal] = useState(false);
  const [filterLangs, setFilterLangs] = useState(() => {
    const p = getStoredPrefs();
    return p.language && p.language !== 'Any' ? [p.language] : [];
  });
  const [filterCities, setFilterCities] = useState(() => {
    const p = getStoredPrefs();
    return p.city && p.city !== 'Anywhere' ? [p.city] : [];
  });
  const [topEarners, setTopEarners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [freeOnline, setFreeOnline] = useState(0);
  const [notifyState, setNotifyState] = useState('idle');
  const [lastEarnerActiveAt, setLastEarnerActiveAt] = useState(null);
  const [showNotifPrompt, setShowNotifPrompt] = useState(false);
  const _stored = readMmStorage();
  const [mmState, setMmState] = useState(_stored ? 'searching' : 'idle');
  const [mmSurface, setMmSurface] = useState(_stored?.surface ?? null);
  const [toast, setToast] = useState(null);
  const [inviteToast, setInviteToast] = useState(null);
  const [connectEarner, setConnectEarner] = useState(null);
  const [paymentIntent, setPaymentIntent] = useState(null);
  const [mmProgress, setMmProgress] = useState(null);
  const [mmRinging, setMmRinging] = useState(null);
  const [mmMatchedEarner, setMmMatchedEarner] = useState(null);
  const [mmSafeWarning, setMmSafeWarning] = useState(null);
  const [prefs, setPrefs] = useState(() => getStoredPrefs());
  const appliedPrefsRef = useRef(null);

  const savePrefs = useCallback((np) => {
    localStorage.setItem('matchPrefs', JSON.stringify(np));
    setPrefs(np);
    const live = readMmStorage();
    if (live) pushLivePrefs(live.surface);
  }, []);

  const [showSurfaceDrop, setShowSurfaceDrop] = useState(false);
  const surfaceDropRef = useRef(null);
  const inviteToastTimerRef = useRef(null);
  const tickerPaused = useRef(false);

  useEffect(() => {
    const handler = () => setShowPrefsModal(true);
    window.addEventListener('bloop:open-prefs', handler);
    return () => window.removeEventListener('bloop:open-prefs', handler);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      const el = document.getElementById('locality-ticker');
      if (!el || tickerPaused.current) return;
      el.scrollLeft += 0.5;
      if (el.scrollLeft >= el.scrollWidth / 2) el.scrollLeft = 0;
    }, 16);
    const pause = () => { tickerPaused.current = true; };
    const resume = () => { setTimeout(() => { tickerPaused.current = false; }, 1200); };
    document.addEventListener('touchstart', (e) => { if (e.target?.closest('#locality-ticker')) pause(); }, { passive: true });
    document.addEventListener('touchend', (e) => { if (e.target?.closest('#locality-ticker')) resume(); }, { passive: true });
    return () => clearInterval(interval);
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const topEarnersRef = useRef(topEarners);
  topEarnersRef.current = topEarners;
  const retryAttemptRef = useRef(0);
  const [failSeq, setFailSeq] = useState(0);
  const [retryIn, setRetryIn] = useState(0);
  const [retryTotal, setRetryTotal] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const errorRef = useRef(error);
  errorRef.current = error;

  const fetchTopEarners = useCallback(async () => {
    const hasList = topEarnersRef.current.length > 0;
    const recovering = hasList && !!errorRef.current;
    try {
      if (recovering) setRetrying(true);
      else if (!hasList) setLoading(true);
      const res = await callsAPI.getTopEarners('all');
      const earners = res.data?.earners || [];
      setTopEarners(earners);
      setLastEarnerActiveAt(res.data?.lastEarnerActiveAt ?? null);
      setError('');
      retryAttemptRef.current = 0;
      if (earners.length > 0) setNotifyState('idle');
    } catch (err) {
      const status = err?.response?.status;
      const emptyBody = !err?.response?.data || (typeof err.response.data === 'string' && !err.response.data.trim());
      let kind = 'server';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) kind = 'offline';
      else if (!err?.response || [502, 503, 504].includes(status) || (status === 500 && emptyBody)) kind = 'unreachable';
      else if (status === 401 || status === 403) kind = 'auth';
      if (hasList) showToast(kind === 'offline' ? "You're offline — showing the last list" : "Couldn't refresh companions");
      else { setError(kind); setFailSeq(n => n + 1); }
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [showToast]);

  useEffect(() => { fetchTopEarners(); }, [fetchTopEarners]);

  useEffect(() => {
    if (!error || error === 'auth') { setRetryIn(0); return; }
    const delay = Math.min(30, 5 * 2 ** retryAttemptRef.current);
    retryAttemptRef.current += 1;
    let left = delay;
    setRetryIn(left);
    setRetryTotal(delay);
    const tick = setInterval(() => {
      left -= 1;
      setRetryIn(left);
      if (left <= 0) { clearInterval(tick); fetchTopEarners(); }
    }, 1000);
    const onOnline = () => { clearInterval(tick); fetchTopEarners(); };
    window.addEventListener('online', onOnline);
    return () => { clearInterval(tick); window.removeEventListener('online', onOnline); };
  }, [error, failSeq, fetchTopEarners]);

  useEffect(() => {
    const handler = () => { if (document.visibilityState === 'visible') fetchTopEarners(); };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, [fetchTopEarners]);

  useEffect(() => {
    if (topEarners.length > 0 || loading) return;
    const id = setInterval(fetchTopEarners, 30000);
    return () => clearInterval(id);
  }, [topEarners.length, loading, fetchTopEarners]);

  const doRegisterAlert = useCallback(async () => {
    setNotifyState('loading');
    try {
      const ok = await subscribeToPush();
      if (!ok) {
        setNotifyState('idle');
        showToast('Could not set up notifications — check browser settings');
        return;
      }
      await notificationsAPI.registerHostAlert();
      setNotifyState('registered');
    } catch {
      setNotifyState('idle');
      showToast('Could not set up notification');
    }
  }, [showToast]);

  const handleCancelAlert = useCallback(async () => {
    setNotifyState('loading');
    try {
      await notificationsAPI.cancelHostAlert();
      setNotifyState('idle');
    } catch {
      setNotifyState('registered');
      showToast('Could not turn off the alert');
    }
  }, [showToast]);

  const handleNotifyMe = useCallback(() => {
    if (!('Notification' in window)) {
      showToast('Notifications are not supported in this browser');
      return;
    }
    if (Notification.permission === 'denied') {
      showToast('Notifications are blocked — please enable them in your browser settings');
      return;
    }
    if (Notification.permission === 'default') {
      setShowNotifPrompt(true);
      return;
    }
    doRegisterAlert();
  }, [doRegisterAlert, showToast]);

  useEffect(() => {
    let cancelled = false;
    profileAPI.getStats().then(res => {
      if (!cancelled) setFreeOnline(res.data?.activeNow ?? 0);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const toggleLang = useCallback(l => setFilterLangs(p => p.includes(l) ? p.filter(x => x !== l) : [...p, l]), []);
  const toggleCity = useCallback(c => setFilterCities(p => p.includes(c) ? p.filter(x => x !== c) : [...p, c]), []);
  const clearFilters = useCallback(() => {
    navigate(location.pathname, { replace: true });
    setFilterLangs([]);
    setFilterCities([]);
    savePrefs({ ...getStoredPrefs(), language: 'Any', city: 'Anywhere', localities: [], mood: DEFAULT_PREFS.mood, purpose: DEFAULT_PREFS.purpose });
  }, [savePrefs, navigate, location.pathname]);

  const activeFilterCount = (filterMode !== 'all' ? 1 : 0) + filterLangs.length + filterCities.length
    + (prefs.mood && prefs.mood !== DEFAULT_PREFS.mood ? 1 : 0) + (prefs.purpose && prefs.purpose !== DEFAULT_PREFS.purpose ? 1 : 0);

  const filteredEarners = useMemo(() => {
    let list = topEarners;
    if (filterMode !== 'all') {
      list = list.filter(e =>
        filterMode === 'audio' ? e.audio_available :
        filterMode === 'video' ? e.video_available :
        filterMode === 'chat' ? e.chat_available : true
      );
    }
    const activeLangs = filterLangs.length ? filterLangs
      : (prefs?.language && prefs.language !== 'Any') ? [prefs.language] : [];
    const activeCities = filterCities.length ? filterCities
      : (prefs?.city && prefs.city !== 'Anywhere') ? [prefs.city] : [];
    const earnerCityField = e => e.city || (e.location || '').split(',')[0].trim() || e.country || '';
    if (activeLangs.length) list = list.filter(e => activeLangs.includes(e.language));
    if (activeCities.length) list = list.filter(e => activeCities.includes(earnerCityField(e)));
    const activeLocalities = (Array.isArray(prefs?.localities) ? prefs.localities : []).filter(l => l && l !== 'Anywhere');
    if (activeLocalities.length) list = list.filter(e => activeLocalities.includes(e.locality));
    return list;
  }, [topEarners, filterMode, filterLangs, filterCities, prefs]);

  const suggestedEarners = useMemo(() => {
    if (topEarners.length === 0) return [];
    if (filteredEarners.length > 0) return [];

    const aCities = filterCities.length ? filterCities : (prefs?.city && prefs.city !== 'Anywhere' ? [prefs.city] : []);
    const aLangs = filterLangs.length ? filterLangs : (prefs?.language && prefs.language !== 'Any' ? [prefs.language] : []);
    const aLocalities = (Array.isArray(prefs?.localities) ? prefs.localities : []).filter(l => l && l !== 'Anywhere');

    const eCity = e => (e.city || (e.location || '').split(',')[0].trim() || e.country || '').trim().toLowerCase();
    const isOnline = e => (e.status || (e.expertIsOnline || e.isOnline ? 'online' : 'offline')) === 'online';
    const surfaceOk = e => filterMode === 'all' || (
      filterMode === 'audio' ? e.audio_available :
      filterMode === 'video' ? e.video_available : e.chat_available
    );

    const score = (e, cityNorm) => {
      let s = 0;
      if (aLangs.length && aLangs.includes(e.language)) s += 100;
      if (cityNorm && cityNorm.includes(eCity(e))) s += 50;
      s += Math.min(40, Math.round((parseFloat(e.rating || e.average_rating || 0) / 5) * 40));
      return s;
    };
    const sorted = (list, cityNorm) =>
      list.map(e => ({ ...e, _score: score(e, cityNorm) })).sort((a, b) => b._score - a._score);

    const cityNorm = aCities.map(c => c.trim().toLowerCase());
    const inCity = e => cityNorm.length ? cityNorm.includes(eCity(e)) : true;
    const langOk = e => !aLangs.length || aLangs.includes(e.language);

    if (aLocalities.length && aCities.length) {
      const t1 = topEarners.filter(e =>
        isOnline(e) && surfaceOk(e) && inCity(e) && langOk(e) && !aLocalities.includes(e.locality)
      );
      if (t1.length) return sorted(t1, cityNorm);
    }

    if (aCities.length) {
      const t3 = topEarners.filter(e =>
        isOnline(e) && surfaceOk(e) && !inCity(e) && langOk(e)
      );
      if (t3.length) return sorted(t3, null);
    }

    if (aLangs.length) {
      const t4 = topEarners.filter(e => isOnline(e) && surfaceOk(e) && langOk(e));
      if (t4.length) return sorted(t4, null);
    }

    const offline = topEarners.filter(e => !isOnline(e) && surfaceOk(e));
    if (offline.length) return sorted(offline, cityNorm);

    const t6 = topEarners.filter(e => isOnline(e) && surfaceOk(e));
    if (t6.length) return sorted(t6, null);

    return [];
  }, [filteredEarners, topEarners, filterCities, filterLangs, filterMode, prefs]);

  useEffect(() => {
    let sock = getSocket();
    let retryTimer = null;

    function attach(s) {
      const resetMmLiveState = () => { setMmProgress(null); setMmRinging(null); setMmMatchedEarner(null); setMmSafeWarning(null); };

      const onQueued = ({ surface } = {}) => { console.log('[mm] queued', surface); appliedPrefsRef.current = getStoredPrefs(); resetMmLiveState(); setMmState('searching'); if (surface) setMmSurface(surface); };
      const onRestored = ({ surface } = {}) => { console.log('[mm] restored', surface); appliedPrefsRef.current = getStoredPrefs(); resetMmLiveState(); setMmState('searching'); if (surface) setMmSurface(surface); };
      const onPrefsUpdated = ({ status, poolChanged } = {}) => {
        console.log('[mm] prefs_updated', status, poolChanged);
        if (status === 'applied') {
          appliedPrefsRef.current = getStoredPrefs();
          if (poolChanged) {
            const live = readMmStorage();
            if (live) writeMmStorage(live.surface);
            showToast('Filters updated · search restarted');
          }
        } else if (status === 'deferred') {
          showToast('New filters apply if this ring goes unanswered');
        } else if (status !== 'not_searching' && appliedPrefsRef.current) {
          const prev = appliedPrefsRef.current;
          localStorage.setItem('matchPrefs', JSON.stringify(prev));
          setPrefs(prev);
          setFilterLangs(prev.language && prev.language !== 'Any' ? [prev.language] : []);
          setFilterCities(prev.city && prev.city !== 'Anywhere' ? [prev.city] : []);
          showToast(status === 'queue_full'
            ? 'That language is busy right now — kept your previous filters'
            : "Couldn't update filters — kept your previous ones");
        }
      };
      const onMatched = ({ earnerName, earnerPic, earnerMoodLabel, matchReasons } = {}) => {
        console.log('[mm] matched', earnerName);
        clearMmStorage();
        setMmRinging(null);
        setMmProgress(null);
        setMmSafeWarning(null);
        if (earnerName) setMmMatchedEarner({ name: earnerName, pic: earnerPic, moodLabel: earnerMoodLabel, reasons: Array.isArray(matchReasons) ? matchReasons : [] });
        setMmState('pending_accept');
      };
      const onTimeout = ({ reason } = {}) => {
        console.log('[mm] timeout', reason);
        clearMmStorage(); resetMmLiveState(); setMmState('idle'); setMmSurface(null);
        const msg = reason === 'pool_exhausted'
          ? 'Everyone available has been tried — widen your filters and search again'
          : 'No one accepted in time — try again';
        showToast(msg);
        fetchTopEarners();
      };
      const onCancelled = () => { console.log('[mm] cancelled'); clearMmStorage(); resetMmLiveState(); setMmState('idle'); setMmSurface(null); };
      const onError = ({ code, message } = {}) => {
        console.log('[mm] error', code, message);
        if (code === 'ALREADY_QUEUED') {
          const stored = readMmStorage();
          setMmState('searching');
          if (stored?.surface) setMmSurface(stored.surface);
        } else {
          clearMmStorage(); resetMmLiveState(); setMmState('idle'); setMmSurface(null);
          showToast(message || 'Could not connect');
        }
      };
      const onInsufficientBalance = ({ required, available, coinsPerMin, surface: sf } = {}) => {
        console.log('[mm] insufficient_balance', required, available);
        clearMmStorage(); resetMmLiveState(); setMmState('idle'); setMmSurface(null);
        setPaymentIntent({ type: 'random', surface: sf || mmSurface, minCoins: required });
      };
      const onSafetyBlocked = () => {
        console.log('[mm] safety_blocked');
        clearMmStorage(); resetMmLiveState(); setMmState('idle'); setMmSurface(null);
        showToast('Search paused — your safety score needs to improve before you can connect');
      };
      const onSafeModeWarning = ({ callId, earnerName, earnerPic, surface: sf } = {}) => {
        console.log('[mm] safe_mode_warning', callId, earnerName);
        setMmSafeWarning({ callId, earnerName, earnerPic, surface: sf });
      };
      const onProgress = ({ budgetRemainingMs, coinsPerMin } = {}) => {
        setMmProgress({ budgetRemainingMs, coinsPerMin });
      };
      const onNearTimeout = ({ budgetRemainingMs } = {}) => {
        setMmProgress(p => p ? { ...p, budgetRemainingMs } : { budgetRemainingMs });
      };
      const onRinging = ({ earnerCount } = {}) => { setMmRinging(earnerCount); };
      const onStillSearching = () => { setMmRinging(null); };

      s.on('matchmaking:queued',               onQueued);
      s.on('matchmaking:restored',             onRestored);
      s.on('matchmaking:matched',              onMatched);
      s.on('matchmaking:timeout',              onTimeout);
      s.on('matchmaking:cancelled',            onCancelled);
      s.on('matchmaking:error',                onError);
      s.on('matchmaking:insufficient_balance', onInsufficientBalance);
      s.on('matchmaking:safety_blocked',       onSafetyBlocked);
      s.on('matchmaking:safe_mode_warning',    onSafeModeWarning);
      s.on('matchmaking:progress',             onProgress);
      s.on('matchmaking:near_timeout',         onNearTimeout);
      s.on('matchmaking:ringing',              onRinging);
      s.on('matchmaking:still_searching',      onStillSearching);
      s.on('matchmaking:prefs_updated',        onPrefsUpdated);

      try { const u = JSON.parse(localStorage.getItem('user') || '{}'); if (u.id) s.emit('rejoin_rooms', { userId: u.id }); } catch {}

      return () => {
        s.off('matchmaking:queued',               onQueued);
        s.off('matchmaking:restored',             onRestored);
        s.off('matchmaking:matched',              onMatched);
        s.off('matchmaking:timeout',              onTimeout);
        s.off('matchmaking:cancelled',            onCancelled);
        s.off('matchmaking:error',                onError);
        s.off('matchmaking:insufficient_balance', onInsufficientBalance);
        s.off('matchmaking:safety_blocked',       onSafetyBlocked);
        s.off('matchmaking:safe_mode_warning',    onSafeModeWarning);
        s.off('matchmaking:progress',             onProgress);
        s.off('matchmaking:near_timeout',         onNearTimeout);
        s.off('matchmaking:ringing',              onRinging);
        s.off('matchmaking:still_searching',      onStillSearching);
        s.off('matchmaking:prefs_updated',        onPrefsUpdated);
      };
    }

    if (sock) return attach(sock);
    let detach = null;
    retryTimer = setTimeout(() => {
      sock = getSocket();
      if (sock) detach = attach(sock);
    }, 3000);
    return () => { clearTimeout(retryTimer); detach?.(); };
  }, [showToast]);

  useEffect(() => {
    if (mmState !== 'pending_accept') return;
    const reset = () => { setMmState('idle'); setMmSurface(null); setMmMatchedEarner(null); };
    const events = ['call:declined', 'call:unavailable', 'call:force_end', 'bloop:call-ended', 'call:connection_failed'];
    events.forEach(e => window.addEventListener(e, reset));
    const fallback = setTimeout(reset, 45_000);
    return () => { events.forEach(e => window.removeEventListener(e, reset)); clearTimeout(fallback); };
  }, [mmState]);

  useEffect(() => {
    const surface = location.state?.autoConnect;
    if (!surface) return;
    navigate(location.pathname, { replace: true, state: {} });
    let attempts = 0;
    let timer = null;
    const tryConnect = () => {
      const sock = getSocket();
      if (sock && sock.connected) {
        const minCoins = coinGate(surface);
        const { balance: bal, loaded } = balanceRef.current;
        if (loaded && bal < minCoins) { setPaymentIntent({ type: 'random', surface, minCoins }); return; }
        if (surface === 'chat') { navigate('/payer-chat-search'); return; }
        handleRandomConnectRef.current?.(surface);
      } else if (++attempts < 20) {
        timer = setTimeout(tryConnect, 300);
      } else {
        showToast('Connection issue — try again');
      }
    };
    tryConnect();
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!showSurfaceDrop) return;
    const handler = (e) => { if (surfaceDropRef.current && !surfaceDropRef.current.contains(e.target)) setShowSurfaceDrop(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showSurfaceDrop]);

  const handleRandomConnectRef = useRef(null);
  const handleRandomConnect = useCallback(async (surface) => {
    const sock = getSocket();
    console.log('[handleRandomConnect]', surface, 'sock:', sock?.id, 'connected:', sock?.connected, 'balance:', balance, 'loaded:', balanceLoaded);
    if (!sock || !sock.connected) { showToast('Connection issue — try again'); return; }
    const minCoins = coinGate(surface);
    if (balanceLoaded && balance < minCoins) { setPaymentIntent({ type: 'random', surface, minCoins }); return; }

    if (surface === 'chat') {
      navigate('/payer-chat-search');
      return;
    }

    if (mmState === 'searching' || mmState === 'pending_accept') return;
    if (!(await ensureForSurface(surface, 'search'))) return;
    unlockAudio();
    setMmState('searching'); setMmSurface(surface); writeMmStorage(surface);
    navigate(`/call-connect?surface=${surface}`, { replace: true });
    sock.emit('matchmaking:join', buildMatchmakingPayload(surface));
  }, [mmState, balance, balanceLoaded, showToast, navigate]);
  handleRandomConnectRef.current = handleRandomConnect;

  const handleCancelSearch = useCallback(() => {
    const sock = getSocket();
    if (!sock) return;
    sock.emit('matchmaking:leave');
    clearMmStorage(); setMmState('idle'); setMmSurface(null);
  }, []);

  const leaveSearchIfActive = useCallback(() => {
    if (mmState !== 'searching' && mmState !== 'pending_accept' && !readMmStorage()) return;
    getSocket()?.emit('matchmaking:leave');
    clearMmStorage(); setMmState('idle'); setMmSurface(null);
  }, [mmState]);

  const handleCall = useCallback((item) => {
    leaveSearchIfActive();
    initiateCall({ id: item.id || item.expertId, name: item.name || item.expertName, profile_picture: item.avatar || item.expertAvatar });
  }, [initiateCall, leaveSearchIfActive]);

  const handlePick = useCallback(async (item, mode) => {
    const peer = {
      id: item.id || item.expertId,
      name: item.name || item.expertName,
      profile_picture: item.avatar || item.expertAvatar || item.profile_picture,
    };
    if (mode === 'chat') {
      try {
        const res = await premiumChatAPI.ensureThread(peer.id);
        navigate(`/chat/thread/${res.data.threadId}`);
      } catch {
        navigate('/premium-chat', { state: { openEarner: peer } });
      }
      return;
    }
    const minCoins = coinGate(mode);
    if (balanceLoaded && balance < minCoins) {
      setPaymentIntent({ type: 'earner', surface: mode, item, minCoins });
      return;
    }
    leaveSearchIfActive();
    initiateCall(peer, mode);
  }, [initiateCall, navigate, balance, balanceLoaded, leaveSearchIfActive]);

  const handleInvite = useCallback(async (item) => {
    const id = item.id || item.expertId;
    const name = item.name || item.expertName;
    if (!id || String(id).startsWith('demo-')) return;
    try {
      await callsAPI.invitePayer(id);
      setInviteToast(`Invite sent to ${name}!`);
    } catch { setInviteToast('Could not send invite'); }
    clearTimeout(inviteToastTimerRef.current);
    inviteToastTimerRef.current = setTimeout(() => setInviteToast(null), 3000);
  }, []);

  const bg = darkMode ? '#0d0d1a' : '#f0f2f7';
  const card = darkMode ? '#15152a' : '#ffffff';
  const text = darkMode ? '#eeeef8' : '#17172e';
  const sub = darkMode ? 'rgba(238,238,248,0.38)' : 'rgba(23,23,46,0.42)';
  const bdr = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';

  const isSearching = mmState === 'searching' || mmState === 'pending_accept';

  return (
    <div className="desktop-call-page" style={{ minHeight: '100vh', background: bg, paddingBottom: 'calc(160px + env(safe-area-inset-bottom))' }}>
      <FiltersPopup open={filterOpen} onClose={() => setFilterOpen(false)}
        filterLangs={filterLangs} filterCities={filterCities}
        onToggleLang={toggleLang} onToggleCity={toggleCity}
        onClear={clearFilters} darkMode={darkMode} />

      {(() => {
        const city = prefs?.city && prefs.city !== 'Anywhere' ? prefs.city : null;
        const localities = city ? localitiesForCity(city) : [];
        if (!localities.length) return null;
        const items = [...localities, ...localities];
        return (
          <div id="locality-ticker" style={{ overflowX: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none',
            WebkitOverflowScrolling: 'touch', borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'}`,
            background: darkMode ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)' }}>
            <style>{`.ticker-track::-webkit-scrollbar { display: none }`}</style>
            <div style={{ display: 'flex', alignItems: 'center', width: 'max-content', padding: '6px 0' }}>
              {items.map((loc, i) => {
                const selectedLocalities = Array.isArray(prefs?.localities) ? prefs.localities : [];
                const isSelected = selectedLocalities.includes(loc);
                return (
                  <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, margin: '0 6px', whiteSpace: 'nowrap' }}>
                    <button
                      onClick={() => {
                        const next = isSelected
                          ? selectedLocalities.filter(l => l !== loc)
                          : [...selectedLocalities, loc];
                        savePrefs({ ...prefs, localities: next });
                      }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        padding: '3px 9px 3px 6px', borderRadius: 20, cursor: 'pointer',
                        fontFamily: 'inherit', fontSize: 10.5, fontWeight: isSelected ? 800 : 600,
                        background: isSelected ? (darkMode ? 'rgba(244,114,182,0.16)' : 'rgba(244,114,182,0.09)') : (darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                        color: isSelected ? (darkMode ? '#f9a8d4' : '#be185d') : (darkMode ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.38)'),
                        border: `1px solid ${isSelected ? (darkMode ? 'rgba(244,114,182,0.22)' : 'rgba(244,114,182,0.2)') : (darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)')}`,
                        boxShadow: 'none',
                      }}>
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                        strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        <polyline points="9 22 9 12 15 12 15 22" /></svg>
                      {loc}
                    </button>
                    <span style={{ opacity: 0.18, fontSize: 10, color: darkMode ? '#fff' : '#000' }}>·</span>
                  </span>
                );
              })}
            </div>
          </div>
        );
      })()}

      <div className="desktop-call-content" style={{ padding: '8px 0 0', maxWidth: 680, margin: '0 auto' }}>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 8 }}>
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} style={{
                background: 'var(--bg-card)', borderRadius: 16,
                border: '1px solid var(--border-color)',
                padding: '14px 16px',
                display: 'flex', alignItems: 'center', gap: 14,
                animation: 'callConnectPulse 1.4s ease-in-out infinite',
                animationDelay: `${i * 100}ms`,
              }}>
                <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--bg-input)', flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ height: 13, width: '45%', borderRadius: 6, background: 'var(--bg-input)', marginBottom: 8 }} />
                  <div style={{ height: 11, width: '65%', borderRadius: 6, background: 'var(--bg-input)', marginBottom: 6 }} />
                  <div style={{ height: 11, width: '35%', borderRadius: 6, background: 'var(--bg-input)' }} />
                </div>
                <div style={{ width: 72, height: 34, borderRadius: 10, background: 'var(--bg-input)', flexShrink: 0 }} />
              </div>
            ))}
            <style>{`@keyframes callConnectPulse { 0%, 100% { opacity: 1 } 50% { opacity: 0.4 } }`}</style>
          </div>
        ) : error ? (
          <EarnersLoadError
            kind={error}
            darkMode={darkMode}
            retrying={retrying}
            attempt={retryAttemptRef.current}
            retryTotal={retryTotal}
            retryIn={retryIn}
            onRetry={() => { retryAttemptRef.current = 0; fetchTopEarners(); }}
            onLogin={() => navigate('/login')}
          />
        ) : filteredEarners.length === 0 ? (
          <div style={{ padding: '6px 14px 80px', maxWidth: 420, margin: '0 auto' }}>
            {topEarners.length === 0 ? (
              (() => {
                const c = darkMode ? {
                  card: '#14141f', shadow: '0 18px 48px -18px rgba(0,0,0,0.6)',
                  fg: '#f5f5f7', soft: 'rgba(255,255,255,0.64)', faint: 'rgba(255,255,255,0.42)',
                  accent: '#fb7185', gradText: 'linear-gradient(90deg, #f43f5e, #fb7185 55%, #f472b6)',
                  ring: 'rgba(244,63,94,', glass: 'rgba(255,255,255,0.04)', hair: 'rgba(255,255,255,0.1)',
                  core: 'rgba(244,63,94,0.16)', coreIcon: '#fb7185',
                  primary: '#f5f5f7', primaryFg: '#0f0f1a',
                  ghost: 'transparent', ghostFg: '#fb7185', ghostLine: 'rgba(244,63,94,0.3)',
                } : {
                  card: '#ffffff', shadow: '0 18px 44px -20px rgba(15,23,42,0.22)',
                  fg: '#0f172a', soft: 'rgba(15,23,42,0.64)', faint: 'rgba(15,23,42,0.45)',
                  accent: '#e11d48', gradText: 'linear-gradient(90deg, #e11d48, #f43f5e 55%, #fb7185)',
                  ring: 'rgba(244,63,94,', glass: 'rgba(15,23,42,0.03)', hair: 'rgba(15,23,42,0.09)',
                  core: 'rgba(244,63,94,0.09)', coreIcon: '#f43f5e',
                  primary: '#0f172a', primaryFg: '#ffffff',
                  ghost: 'rgba(244,63,94,0.06)', ghostFg: '#e11d48', ghostLine: 'rgba(244,63,94,0.28)',
                };
                const mins = lastEarnerActiveAt ? Math.floor((Date.now() - new Date(lastEarnerActiveAt).getTime()) / 60000) : null;
                const lastSeen = mins == null || mins < 0 || mins > 1440 ? null
                  : mins < 1 ? 'just now'
                  : mins < 60 ? `${mins} min ago`
                  : `${Math.floor(mins / 60)} hr ago`;
                const registered = notifyState === 'registered';
                const btnBase = {
                  width: '100%', height: 42, borderRadius: 999, fontFamily: 'inherit',
                  fontSize: 13, fontWeight: 700, letterSpacing: '-0.005em',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                };
                return (
                  <div style={{
                    position: 'relative', borderRadius: 24, overflow: 'hidden',
                    border: `1px solid ${c.hair}`, background: c.card, boxShadow: c.shadow,
                  }}>
                    <style>{`
                      @keyframes noCompSweep { to { transform: rotate(360deg); } }
                      @keyframes noCompPing { 0%, 100% { opacity: .25; transform: scale(.9) } 50% { opacity: 1; transform: scale(1) } }
                      .no-comp-ghost { animation: noCompPing 3.6s ease-in-out infinite both; }
                      @keyframes noCompBlink { 0%, 80%, 100% { opacity: .2 } 40% { opacity: 1 } }
                      .no-comp-dots span { animation: noCompBlink 1.4s infinite both; }
                      .no-comp-dots span:nth-child(2) { animation-delay: .2s; }
                      .no-comp-dots span:nth-child(3) { animation-delay: .4s; }
                      .no-comp-btn { transition: transform .18s ease, filter .18s ease; }
                      .no-comp-btn:not(:disabled):hover { transform: translateY(-1px); filter: brightness(1.04); }
                      .no-comp-btn:not(:disabled):active { transform: scale(.985); }
                      .no-comp-btn:focus-visible { outline: 2px solid ${c.accent}; outline-offset: 3px; }
                      @media (prefers-reduced-motion: reduce) {
                        .no-comp-sweep, .no-comp-dots span, .no-comp-ghost { animation: none !important; }
                        .no-comp-dots span { opacity: 1; }
                        .no-comp-btn { transition: none; }
                      }
                      .no-comp-grad-text {
                        background: ${c.gradText};
                        -webkit-background-clip: text;
                        background-clip: text;
                        -webkit-text-fill-color: transparent;
                        color: transparent;
                        display: inline-block;
                      }
                    `}</style>

                    <div style={{ padding: '32px 24px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
                      <div aria-hidden style={{ position: 'relative', width: 132, height: 132, marginBottom: 20, display: 'grid', placeItems: 'center' }}>
                        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: `1px solid ${c.hair}` }} />
                        <div style={{ position: 'absolute', inset: 20, borderRadius: '50%', border: `1px dashed ${c.hair}` }} />
                        <div style={{ position: 'absolute', inset: 40, borderRadius: '50%', border: `1px solid ${c.ring}0.18)` }} />
                        <div className="no-comp-sweep" style={{
                          position: 'absolute', inset: 0, borderRadius: '50%',
                          background: `conic-gradient(from 0deg, ${c.ring}0) 0deg, ${c.ring}0) 290deg, ${c.ring}0.22) 360deg)`,
                          animation: 'noCompSweep 4s linear infinite',
                        }} />
                        {[{ top: 4, left: 84 }, { top: 72, left: 2 }, { top: 98, left: 96 }].map((p, i) => (
                          <div key={i} className="no-comp-ghost" style={{
                            position: 'absolute', top: p.top, left: p.left, width: 24, height: 24, borderRadius: '50%',
                            display: 'grid', placeItems: 'center', background: c.card, border: `1px dashed ${c.faint}`,
                            animationDelay: `${i * 1.2}s`,
                          }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={c.faint} strokeWidth="2" strokeLinecap="round">
                              <circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>
                          </div>
                        ))}
                        <div style={{
                          position: 'relative', width: 48, height: 48, borderRadius: '50%',
                          display: 'grid', placeItems: 'center', background: c.core,
                        }}>
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={c.coreIcon} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                          </svg>
                        </div>
                      </div>

                      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: c.accent, marginBottom: 10 }}>
                        Scanning for companions<span className="no-comp-dots" aria-hidden><span>.</span><span>.</span><span>.</span></span>
                      </div>

                      <h2 style={{ margin: '0 0 8px', fontSize: 20, lineHeight: 1.25, fontWeight: 800, letterSpacing: '-0.02em', color: c.fg, textWrap: 'balance' }}>
                        It's quiet on Bloop{' '}
                        <span className="no-comp-grad-text">right now</span>
                      </h2>

                      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: c.soft, maxWidth: '32ch', textWrap: 'pretty' }}>
                        No one's available to talk at the moment. Get a ping when someone goes live, or start a search and we'll connect you if anyone joins in the next 2 minutes.
                      </p>

                      {lastSeen && (
                        <div style={{
                          marginTop: 22, width: '100%', display: 'flex', alignItems: 'center', gap: 12,
                          padding: '11px 14px', borderRadius: 16, background: c.glass, border: `1px solid ${c.hair}`, textAlign: 'left',
                        }}>
                          <div aria-hidden style={{
                            width: 34, height: 34, borderRadius: 10, flexShrink: 0, display: 'grid', placeItems: 'center',
                            background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.24)', color: darkMode ? '#fbbf24' : '#645309',
                          }}>
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" />
                              <path d="M12 7v5l3 2" /></svg>
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 12, color: c.faint }}>Someone was last online</div>
                            <div style={{ fontSize: 14, fontWeight: 700, color: c.fg, fontVariantNumeric: 'tabular-nums' }}>{lastSeen}</div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div style={{ padding: '18px 24px 0', display: 'flex', flexDirection: 'column', gap: 10, borderTop: `1px solid ${c.hair}` }}>
                      {registered ? (
                        <button type="button" className="no-comp-btn" onClick={handleCancelAlert} aria-pressed="true" style={{
                          ...btnBase, cursor: 'pointer', border: 'none', color: c.accent, background: c.glass,
                          boxShadow: `inset 0 0 0 1px ${c.ring}0.4)`,
                        }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 6 9 17l-5-5" /></svg>
                          Alert on. We'll ping you
                        </button>
                      ) : (
                        <button type="button" className="no-comp-btn" onClick={handleNotifyMe} disabled={notifyState === 'loading'} style={{
                          ...btnBase, border: 'none', color: c.primaryFg, background: c.primary,
                          boxShadow: darkMode ? 'none' : '0 6px 16px -6px rgba(15,23,42,0.35)',
                          cursor: notifyState === 'loading' ? 'default' : 'pointer',
                          opacity: notifyState === 'loading' ? 0.72 : 1,
                        }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>
                          {notifyState === 'loading' ? 'Turning on alerts…' : "Notify me when someone's live"}
                        </button>
                      )}

                      <button type="button" className="no-comp-btn" onClick={() => handleRandomConnect('audio')} style={{
                        ...btnBase, cursor: 'pointer', color: c.ghostFg, background: c.ghost, border: `1px solid ${c.ghostLine}`,
                      }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                          <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                        Start a voice search
                      </button>

                      {freeOnline > 0 && (
                        <button type="button" className="no-comp-btn" onClick={() => navigate('/chat-with-strangers')} style={{
                          ...btnBase, height: 34, cursor: 'pointer', color: c.soft, background: 'transparent', border: 'none', fontSize: 12.5, fontWeight: 600,
                        }}>
                          Or chat free with {freeOnline} {freeOnline === 1 ? 'person' : 'people'} on Discover
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <polyline points="9 18 15 12 9 6" /></svg>
                        </button>
                      )}
                    </div>

                    <p style={{ margin: 0, padding: '14px 24px 20px', fontSize: 12, lineHeight: 1.5, textAlign: 'center', color: c.faint }}>
                      {registered
                        ? "You'll get one push notification when the next caller goes live. Tap again to turn it off."
                        : 'One alert only. No spam, and you can turn it off anytime.'}
                    </p>
                  </div>
                );
              })()
            ) : (
              (() => {
                const aLangs = filterLangs.length ? filterLangs : (prefs?.language && prefs.language !== 'Any' ? [prefs.language] : []);
                const aCities = filterCities.length ? filterCities : (prefs?.city && prefs.city !== 'Anywhere' ? [prefs.city] : []);
                const aLocalities = (Array.isArray(prefs?.localities) ? prefs.localities : []).filter(l => l && l !== 'Anywhere');

                const hasLocality = aLocalities.length > 0 && aCities.length > 0;
                const hasCity = aCities.length > 0;
                const hasLang = aLangs.length > 0;
                const selectedArea = aLocalities.length === 1 ? aLocalities[0] : 'your areas';
                let title = 'No matches yet';
                if (hasLocality) title = `No one in ${selectedArea} yet`;
                else if (hasCity) title = `No one in ${aCities.length === 1 ? aCities[0] : 'your cities'} yet`;
                else if (hasLang) title = `No ${aLangs[0]} speakers yet`;
                else if (filterMode !== 'all') title = `No ${filterMode} matches yet`;

                const chips = [];
                if (filterMode !== 'all') chips.push({ key: 'surface', label: filterMode.charAt(0).toUpperCase() + filterMode.slice(1) });
                aLangs.forEach((l, i) => chips.push({ key: `l${i}`, label: l }));
                aCities.forEach((c, i) => chips.push({ key: `c${i}`, label: c }));
                aLocalities.forEach((l, i) => chips.push({ key: `loc${i}`, label: l }));
                if (prefs?.mood && prefs.mood !== 'any' && prefs.mood !== DEFAULT_PREFS.mood) chips.push({ key: 'mood', label: prefs.mood });

                const accentFg = darkMode ? '#fb7185' : '#e11d48';
                const accentBg = darkMode ? 'rgba(251,113,133,0.12)' : 'rgba(244,63,94,0.08)';
                const accentLine = darkMode ? 'rgba(251,113,133,0.22)' : 'rgba(244,63,94,0.2)';
                const chipBg = darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)';

                return (
                  <div style={{
                    borderRadius: 20, overflow: 'hidden',
                    border: `1px solid ${bdr}`, background: card,
                    boxShadow: darkMode ? '0 10px 30px -16px rgba(0,0,0,0.55)' : '0 8px 24px -16px rgba(15,23,42,0.18)',
                  }}>
                    <style>{`
                      .fn-btn { transition: transform .16s ease, filter .16s ease; }
                      .fn-btn:not(:disabled):hover { transform: translateY(-1px); filter: brightness(1.04); }
                      .fn-btn:not(:disabled):active { transform: scale(.985); }
                      .fn-btn:focus-visible { outline: 2px solid ${accentFg}; outline-offset: 3px; }
                      @media (prefers-reduced-motion: reduce) { .fn-btn { transition: none; } }
                    `}</style>
                    <div style={{ padding: '18px 18px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
                      <div aria-hidden style={{ width: 38, height: 38, borderRadius: 11, display: 'grid', placeItems: 'center', background: accentBg, marginBottom: 10 }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={accentFg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="6" x2="20" y2="6" />
                          <line x1="7" y1="12" x2="17" y2="12" /><line x1="10" y1="18" x2="14" y2="18" /></svg>
                      </div>

                      <h3 style={{ margin: '0 0 12px', fontSize: 15.5, lineHeight: 1.3, fontWeight: 800, letterSpacing: '-0.015em', color: text, textWrap: 'balance' }}>{title}</h3>

                      {chips.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 5, marginBottom: 14 }}>
                          {chips.map(ch => (
                            <span key={ch.key} style={{
                              display: 'inline-flex', alignItems: 'center', padding: '3px 9px', borderRadius: 999,
                              fontSize: 11, fontWeight: 600, color: sub, background: chipBg, border: `1px solid ${bdr}`,
                            }}>{ch.label}</span>
                          ))}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 8, width: '100%', maxWidth: 320 }}>
                        <button type="button" className="fn-btn" onClick={() => setShowPrefsModal(true)} style={{
                          flex: 1, height: 42, borderRadius: 999, border: 'none', cursor: 'pointer',
                          fontFamily: 'inherit', fontSize: 13, fontWeight: 700, letterSpacing: '-0.005em',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                          color: card, background: text,
                          boxShadow: darkMode ? 'none' : '0 6px 16px -7px rgba(15,23,42,0.4)',
                        }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" />
                            <line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
                            <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></svg>
                          Edit filters
                        </button>

                        <button type="button" className="fn-btn" onClick={() => handleRandomConnect('audio')} style={{
                          flex: 1, height: 42, borderRadius: 999, cursor: 'pointer',
                          fontFamily: 'inherit', fontSize: 13, fontWeight: 700, letterSpacing: '-0.005em',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                          color: accentFg, background: accentBg, border: `1px solid ${accentLine}`,
                        }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"
                            strokeLinecap="round" strokeLinejoin="round" aria-hidden><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                          Connect now
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}

            {suggestedEarners.length > 0 && (() => {
              const aLangs = filterLangs.length ? filterLangs : (prefs?.language && prefs.language !== 'Any' ? [prefs.language] : []);
              const aCities = filterCities.length ? filterCities : (prefs?.city && prefs.city !== 'Anywhere' ? [prefs.city] : []);
              const sameSelectedCity = aCities.length === 1 && suggestedEarners.every(e =>
                (e.city || (e.location || '').split(',')[0].trim() || e.country || '').trim().toLowerCase() === aCities[0].trim().toLowerCase()
              );
              const sameSelectedLanguage = aLangs.length === 1 && suggestedEarners.every(e => e.language === aLangs[0]);
              const label = sameSelectedCity
                ? `More profiles in ${aCities[0]}`
                : sameSelectedLanguage
                  ? `More ${aLangs[0]}-speaking profiles`
                  : 'More profiles to explore';
              return (
                <div style={{ marginTop: 10 }}>
                  {label && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <div style={{ flex: 1, height: 1, background: bdr }} />
                      <span style={{ fontSize: 11, fontWeight: 500, color: sub, textAlign: 'center', overflowWrap: 'anywhere' }}>{label}</span>
                      <div style={{ flex: 1, height: 1, background: bdr }} />
                    </div>
                  )}
                  <div style={{ borderRadius: 16, overflow: 'hidden', background: card, border: `1px solid ${bdr}`,
                    boxShadow: darkMode ? '0 4px 24px rgba(0,0,0,0.4)' : '0 2px 12px rgba(0,0,0,0.05)' }}>
                    {suggestedEarners.map((earner, idx) => (
                      <EarnerCard
                        key={earner.id}
                        idx={idx}
                        item={earner}
                        section={filterMode}
                        onPick={handlePick}
                        onConnect={setConnectEarner}
                        onInvite={handleInvite}
                        darkMode={darkMode}
                        isLast={idx === suggestedEarners.length - 1}
                        payerLang={prefs?.language}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
          <div className="desktop-call-grid" style={{ margin: '6px 14px', borderRadius: 16, overflow: 'hidden', background: card,
            boxShadow: darkMode ? '0 4px 24px rgba(0,0,0,0.5)' : '0 2px 16px rgba(0,0,0,0.06)', border: `1px solid ${bdr}` }}>
            {filteredEarners.map((earner, idx) => (
              <EarnerCard
                key={earner.id}
                idx={idx}
                item={earner}
                section={filterMode}
                onPick={handlePick}
                onConnect={setConnectEarner}
                onInvite={handleInvite}
                darkMode={darkMode}
                isLast={idx === filteredEarners.length - 1}
                payerLang={prefs?.language}
              />
            ))}
          </div>
        )}
      </div>

      {!loading && <RandomConnectBar
        onConnect={handleRandomConnect}
        onCancel={handleCancelSearch}
        mmState={mmState}
        mmSurface={mmSurface}
        darkMode={darkMode}
        prefs={prefs}
        onChangePrefs={np => {
          savePrefs(np);
          setFilterLangs(np.language && np.language !== 'Any' ? [np.language] : []);
          setFilterCities(np.city && np.city !== 'Anywhere' ? [np.city] : []);
        }}
        onOpenPrefsModal={() => setShowPrefsModal(true)}
        currentUser={currentUser}
        mmProgress={mmProgress}
        mmRinging={mmRinging}
        mmMatchedEarner={mmMatchedEarner}
        mmSafeWarning={mmSafeWarning}
        onSafeAck={(callId, accepted = true) => {
          const sock = getSocket();
          if (sock) sock.emit('matchmaking:safe_mode_ack', { callId, accepted });
          setMmSafeWarning(null);
        }}
      />}

      {connectEarner && (
        <ConnectSheet
          earner={connectEarner}
          modes={(() => {
            const all = enabledModes(connectEarner);
            return filterMode === 'all' ? all : all.filter(m => m === filterMode);
          })()}
          darkMode={darkMode}
          onClose={() => setConnectEarner(null)}
          onPick={(mode) => { const e = connectEarner; setConnectEarner(null); handlePick(e, mode); }}
        />
      )}

      <PaymentModal
        isOpen={!!paymentIntent}
        onClose={() => setPaymentIntent(null)}
        cost={paymentIntent?.minCoins ?? 20}
        label={paymentIntent?.surface === 'video' ? 'Video call' : 'Audio call'}
        onSuccess={() => {
          const intent = paymentIntent;
          setPaymentIntent(null);
          if (!intent) return;
          if (intent.type === 'random') {
            handleRandomConnect(intent.surface);
          } else if (intent.type === 'earner' && intent.item) {
            handlePick(intent.item, intent.surface);
          }
        }}
      />

      {toast && (
        <div style={{ position: 'fixed', bottom: 'calc(216px + env(safe-area-inset-bottom))', left: '50%', transform: 'translateX(-50%)',
          background: 'rgba(30,30,50,0.92)', borderRadius: 50, padding: '9px 20px', zIndex: 300,
          fontSize: 13, fontWeight: 700, color: '#fff', boxShadow: '0 4px 16px rgba(0,0,0,0.3)', whiteSpace: 'nowrap', pointerEvents: 'none' }}>
          {toast}
        </div>
      )}

      {inviteToast && (
        <>
          <style>{`@keyframes bloop-toast-in{from{opacity:0;transform:translateX(-50%) translateY(12px) scale(0.92)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}`}</style>
          <div style={{
            position: 'fixed', bottom: 'calc(216px + env(safe-area-inset-bottom))', left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(10,12,20,0.88)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 18, padding: '12px 18px 12px 14px', zIndex: 300, whiteSpace: 'nowrap',
            fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.93)', letterSpacing: '0.015em',
            boxShadow: '0 24px 64px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.04), 0 6px 20px rgba(16,185,129,0.18)',
            backdropFilter: 'blur(28px) saturate(200%)', WebkitBackdropFilter: 'blur(28px) saturate(200%)',
            animation: 'bloop-toast-in 0.28s cubic-bezier(0.34,1.56,0.64,1)',
            pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 11,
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

      <PreferencesModal
        open={showPrefsModal}
        prefs={prefs}
        onChange={newPrefs => {
          savePrefs(newPrefs);
          setFilterLangs(newPrefs.language && newPrefs.language !== 'Any' ? [newPrefs.language] : []);
          setFilterCities(newPrefs.city && newPrefs.city !== 'Anywhere' ? [newPrefs.city] : []);
        }}
        onClose={() => setShowPrefsModal(false)}
        darkMode={darkMode}
        centered
      />

      {showNotifPrompt && createPortal(
        <div style={{
          position: 'fixed', inset: 0, zIndex: 2000,
          background: 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        }} onClick={() => setShowNotifPrompt(false)}>
          <div onClick={e => e.stopPropagation()} style={{
            width: '100%', maxWidth: 480,
            background: darkMode ? '#1a1a2e' : '#fff',
            borderRadius: '24px 24px 0 0',
            padding: '28px 24px calc(28px + env(safe-area-inset-bottom))',
            boxShadow: '0 -8px 40px rgba(0,0,0,0.25)',
            textAlign: 'center',
          }}>
            <div style={{
              width: 64, height: 64, borderRadius: '50%', margin: '0 auto 18px',
              background: darkMode ? 'rgba(99,102,241,0.14)' : 'rgba(99,102,241,0.09)',
              border: `1.5px solid ${darkMode ? 'rgba(99,102,241,0.3)' : 'rgba(99,102,241,0.2)'}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 28,
            }}>🔔</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: darkMode ? '#f0f0fa' : '#0f172a', marginBottom: 8 }}>
              Get notified instantly
            </div>
            <div style={{ fontSize: 13.5, color: darkMode ? 'rgba(238,238,248,0.55)' : 'rgba(23,23,46,0.5)', lineHeight: 1.6, marginBottom: 24 }}>
              We'll send you a ping the moment a companion comes online so you don't have to keep checking.
            </div>
            <button
              onClick={async () => {
                setShowNotifPrompt(false);
                const permission = await Notification.requestPermission();
                if (permission === 'granted') {
                  await doRegisterAlert();
                } else {
                  showToast(
                    permission === 'denied'
                      ? 'Notifications blocked — enable them in your browser settings'
                      : 'Notification permission not granted'
                  );
                }
              }}
              style={{
                width: '100%', padding: '13px 16px', borderRadius: 14, border: 'none',
                background: 'linear-gradient(135deg, #fb7185, #fb923c)',
                color: '#fff', fontSize: 14, fontWeight: 700, fontFamily: 'inherit',
                cursor: 'pointer', marginBottom: 10,
              }}
            >
              Turn on notifications
            </button>
            <button
              onClick={() => setShowNotifPrompt(false)}
              style={{
                width: '100%', padding: '12px 16px', borderRadius: 14, fontFamily: 'inherit',
                border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
                background: 'transparent', color: darkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.35)',
                fontSize: 13.5, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Maybe later
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
