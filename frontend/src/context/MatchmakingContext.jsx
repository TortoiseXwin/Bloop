'use strict';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { getSocket } from '../utils/socketManager';
import { unlockOnGoOnline, registerRefreshUnlock, isAudioUnlocked } from '../utils/audioUnlock';
import { useNavigate } from 'react-router-dom';

const MatchmakingContext = createContext(null);

export function useMatchmaking() {
  const ctx = useContext(MatchmakingContext);
  if (!ctx) throw new Error('useMatchmaking must be used inside MatchmakingProvider');
  return ctx;
}

// featureEnabled: server tells client via matchmaking:state { featureEnabled }
// // or we detect by receiving any matchmaking:state event at all.

// Complexity is 60.1 Bloody hell..
export function MatchmakingProvider({ children }) {
  const navigate = useNavigate();
  const [mmPhase, setMmPhase] = useState('idle');          // 'idle'|'searching'|'paused'|'ringing'
  const [mmReason, setMmReason] = useState(null);          // why idle/paused
  const [missCount, setMissCount] = useState(0);
  const [pausedAt, setPausedAt] = useState(null);
  const [payerCount, setPayerCount] = useState(0);
  const [earnerCount, setEarnerCount] = useState(0);
  const [presenceFocus, setPresenceFocus] = useState('browsing');
  const [featureEnabled, setFeatureEnabled] = useState(false);
  const [naughtyRequest, setNaughtyRequest] = useState(null); // { callId, payerName, payerPic, surface, expiresAt }
  const [audioUnlocked, setAudioUnlocked] = useState(() => isAudioUnlocked());
  const [showAudioBanner, setShowAudioBanner] = useState(false);

  const phaseRef = useRef('idle');
  const focusRef = useRef('browsing');
  const focusTimerRef = useRef(null);
  const firstFocusRef = useRef(true);

  // Emit focus update with debounce (first emit is immediate)
  // Complexity is 5.2 It's time to do something...
  const emitFocus = useCallback((focus) => {
    const sock = getSocket();
    if (!sock?.connected) return;
    if (firstFocusRef.current) {
      firstFocusRef.current = false;
      focusRef.current = focus;
      sock.emit('presence:focus', { focus });
      return;
    }
    clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => {
      if (focusRef.current !== focus) {
        focusRef.current = focus;
        sock.emit('presence:focus', { focus });
      }
    }, 300);
  }, []);

  // Visibility change -> presence:focus
  // Complexity is 5.2 It's time to do something...
  useEffect(() => {
    if (!featureEnabled) return;
    const onVis = () => {
      const focus = document.visibilityState === 'visible' ? 'browsing' : 'background';
      setPresenceFocus(focus);
      emitFocus(focus);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [featureEnabled, emitFocus]);

  // Register post-refresh audio unlock listener on mount
  useEffect(() => {
    if (isAudioUnlocked()) return;
    const cleanup = registerRefreshUnlock(() => {
      setAudioUnlocked(true);
      setShowAudioBanner(false);
    });
    setShowAudioBanner(true);
    return cleanup;
  }, []);

  // Join queue (earner-initiated) - also triggers audio unlock with user gesture
  const joinQueue = useCallback(async ({ video = false } = {}) => {
    const sock = getSocket();
    if (!sock?.connected) return false;
    const { micGranted } = await unlockOnGoOnline({ video });
    setAudioUnlocked(isAudioUnlocked());
    setShowAudioBanner(!isAudioUnlocked());
    if (!micGranted) return false; // the permission sheet has already told them why
    sock.emit('matchmaking:earner_join');
    return true;
  }, []);

  // Leave queue (earner-initiated)
  const leaveQueue = useCallback(() => {
    const sock = getSocket();
    if (!sock?.connected) return;
    sock.emit('matchmaking:earner_leave');
  }, []);

  // Resume from auto-pause
  const resumeQueue = useCallback(() => {
    const sock = getSocket();
    if (!sock?.connected) return;
    sock.emit('matchmaking:resume');
  }, []);

  // Set standby focus (earner is on the standby page)
  const setStandbyFocus = useCallback(() => {
    setPresenceFocus('standby');
    emitFocus('standby');
  }, [emitFocus]);

  // Restore browsing focus (earner left standby page)
  const restoreBrowsingFocus = useCallback(() => {
    const focus = document.visibilityState === 'visible' ? 'browsing' : 'background';
    setPresenceFocus(focus);
    emitFocus(focus);
  }, [emitFocus]);

  // Socket event bindings - re-attached on every reconnect
  // Complexity is 25.5 Bloody hell..
  useEffect(() => {
    // Complexity is 6 It's time to do something...
    const onState = ({ phase, reason, missCount: mc, pausedAt: pa, featureEnabled: fe } = {}) => {
      if (fe !== undefined) setFeatureEnabled(!!fe);
      if (phase) {
        phaseRef.current = phase;
        setMmPhase(phase);
      }
      setMmReason(reason || null);
      if (mc !== undefined) setMissCount(mc);
      if (pa !== undefined) setPausedAt(pa);
    };

    const onEarnerCount = ({ count } = {}) => setEarnerCount(count ?? 0);
    const onPayerCount = ({ count } = {}) => setPayerCount(count ?? 0);

    // Chat match: server opens the thread and tells the earner to navigate there.
    const onIncomingThread = ({ threadId } = {}) => {
      if (!threadId) return;
      navigate(`/chat/thread/${threadId}`);
    };

    // The server auto-accepts when expiresInMs runs out; the prompt counts down to the same moment.
    const onNaughtyRequest = (data = {}) => {
      if (data.callId) return;
      setNaughtyRequest({ ...data, expiresAt: Date.now() + (data.expiresInMs ?? 10000) });
    };
    // The request is over once its call ends, its ring ends, or the match completes.
    // Complexity is 5 Everything is cool!
    const clearNaughtyFor = ({ callId } = {}) => { 
      // Complexity is 4 Everything is cool!
      setNaughtyRequest(prev => (prev && (!callId || prev.callId === callId) ? null : prev));
    };

    let attached = null;
    let detach = null;

    const attach = (sock) => {
      // Detect feature by first matchmaking:state event (server only sends if MM_GLOBAL_QUEUE=true)
      const onFirstState = (data) => {
        setFeatureEnabled(true);
        onState(data);
        sock.off('matchmaking:state', onFirstState);
        sock.on('matchmaking:state', onState);
      };

      sock.on('matchmaking:state', onFirstState);
      sock.on('matchmaking:earner_count', onEarnerCount);
      sock.on('matchmaking:payer_count', onPayerCount);
      sock.on('matchmaking:naughty_request', onNaughtyRequest);
      sock.on('premium_chat:incoming_thread', onIncomingThread);
      sock.on('call:ring_end', clearNaughtyFor);
      sock.on('call:end', clearNaughtyFor);
      sock.on('call:cancel', clearNaughtyFor);
      sock.on('call:mood_exchange', clearNaughtyFor);
      return () => {
        sock.off('matchmaking:state', onFirstState);
        sock.off('matchmaking:state', onState);
        sock.off('matchmaking:earner_count', onEarnerCount);
        sock.off('matchmaking:payer_count', onPayerCount);
        sock.off('matchmaking:naughty_request', onNaughtyRequest);
        sock.off('premium_chat:incoming_thread', onIncomingThread);
        sock.off('call:ring_end', clearNaughtyFor);
        sock.off('call:end', clearNaughtyFor);
        sock.off('call:cancel', clearNaughtyFor);
        sock.off('call:mood_exchange', clearNaughtyFor);
      };
    };

    const ensureAttached = () => {
      const sock = getSocket();
      if (!sock || sock === attached) return;
      detach?.();
      attached = sock;
      detach = attach(sock);
    };

    ensureAttached();
    window.addEventListener('bloop:socket-connected', ensureAttached);
    return () => {
      window.removeEventListener('bloop:socket-connected', ensureAttached);
      detach?.();
    };
  }, [navigate]);

  // Past its deadline the server has auto-accepted: drop the prompt (timer cleared on every exit).
  // Complexity is 7.2 It's time to do something...
  useEffect(() => {
    if (!naughtyRequest?.expiresAt) return;
    // Complexity is 4 Everything is cool!
    const t = setTimeout(() => { 
      setNaughtyRequest(prev => (prev && prev.callId === naughtyRequest.callId ? null : prev));
    }, Math.max(0, naughtyRequest.expiresAt - Date.now()) + 500);
    return () => clearTimeout(t);
  }, [naughtyRequest?.callId, naughtyRequest?.expiresAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const respondNaughtyRequest = useCallback((callId, accepted) => {
    getSocket()?.emit('matchmaking:naughty_ack', { callId, accepted });
    setNaughtyRequest(null);
  }, []);

  const value = {
    featureEnabled,
    mmPhase,
    mmReason,
    missCount,
    pausedAt,
    payerCount,
    earnerCount,
    presenceFocus,
    audioUnlocked,
    showAudioBanner,
    naughtyRequest,
    respondNaughtyRequest,
    joinQueue,
    leaveQueue,
    resumeQueue,
    setStandbyFocus,
    restoreBrowsingFocus,
  };

  return (
    <MatchmakingContext.Provider value={value}>
      {children}
    </MatchmakingContext.Provider>
  );
}