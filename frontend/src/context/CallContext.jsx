import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { getSocket } from '../utils/socketManager';
import { CallManager } from '../utils/callManager';
import { callsAPI } from '../api';
import { CALL_PRICING, STUN_FALLBACK } from '../config/callConfig';
import { nanoid } from 'nanoid';
import { useWallet } from './WalletContext';
import { useCoins } from './CoinsContext';
import { useToast } from './ToastContext';
import { showMediaBlocked } from '../utils/mediaPermissions';
import { useTheme } from './ThemeContext';
import { toMoodTag } from '../config/matchPrefs';
import { writeMmState } from '../utils/mmState';

const CallContext = createContext(null);

export const RING_TIMEOUT_MS = 60_000;
// Callee is already known to be busy/glare — no point waiting the full ring timeout,
// but the outgoing-call progress bar still plays out briefly before falling back to search.
export const BUSY_RING_TIMEOUT_MS = 9_000;
// Callee actively declined — give the outgoing-call screen a moment before falling back to search.
export const DECLINE_RING_TIMEOUT_MS = 10_000;
// A call restored from sessionStorage waits this long (from when it was persisted) for the server's
// call:reconnect before it is ended — the server's reconnect grace is 35 s.
const RESTORE_TIMEOUT_MS = 40_000;
// A matched call that never reaches media (peer vanished during a consent hold or before the
// offer) is ended after this long on "Connecting...". Covers the 5 s + 10 s holds plus setup.
const MATCH_CONNECT_TIMEOUT_MS = 30_000;

function buildMatchJoinPayload(surface) {
  try {
    const p = JSON.parse(localStorage.getItem('matchPrefs') || '{}');
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    const PURPOSES = ['friends', 'casual', 'love', 'open'];
    const rawPurpose = (p.purpose || p.intent || '').toLowerCase();
    const explicitAny = p.language && p.language.toLowerCase() === 'any';
    const language = explicitAny ? null : p.language || u.language || null;
    return {
      surface,
      crossLanguage: !language,
      purpose: PURPOSES.includes(rawPurpose) ? rawPurpose : 'open',
      mood: toMoodTag(p.mood),
      language,
    };
  } catch {
    return { surface, crossLanguage: true, purpose: 'open', mood: null, language: null };
  }
}

// Module-level ICE server cache — credentials are valid for 6 hours (TURN_CRED_TTL_SECS on
// the server, default 6h). Cache for 5.5h to stay well within that window.
let _iceServersCache = null;
let _iceCacheExpiry = 0;
let _iceServersFetch = null; // in-flight promise dedup

async function fetchIceServers() {
  if (_iceServersCache && Date.now() < _iceCacheExpiry) return _iceServersCache;
  if (_iceServersFetch) return _iceServersFetch;
  _iceServersFetch = callsAPI
    .getTurnCredentials()
    .then((res) => {
      _iceServersCache = res.data?.iceServers ?? STUN_FALLBACK.iceServers;
      _iceCacheExpiry = Date.now() + 5.5 * 60 * 60 * 1000;
      return _iceServersCache;
    })
    .catch(() => STUN_FALLBACK.iceServers)
    .finally(() => {
      _iceServersFetch = null;
    });
  return _iceServersFetch;
}

export function CallProvider({ children }) {
  const toast = useToast();
  const { darkMode } = useTheme();
  const { refreshBalance: refreshWalletBalance } = useWallet();
  const { refreshBalance: refreshCoinsBalance } = useCoins();

  // Keep refs so _teardown (empty-deps callback) always calls the latest versions.
  const refreshWalletRef = useRef(refreshWalletBalance);
  refreshWalletRef.current = refreshWalletBalance;
  const refreshCoinsRef = useRef(refreshCoinsBalance);
  refreshCoinsRef.current = refreshCoinsBalance;
  function isEarnerUser() {
    try {
      const g = JSON.parse(localStorage.getItem('user') || '{}').gender;
      return g === 'female' || g === 'woman';
    } catch {
      return false;
    }
  }
  function readPersistedCall() {
    try {
      const raw = sessionStorage.getItem('bloop_active_call');
      if (!raw) return null;
      const data = JSON.parse(raw);
      // Discard if older than 40s (beyond reconnect grace window)
      if (!data.persistedAt || Date.now() - data.persistedAt > 40_000) {
        sessionStorage.removeItem('bloop_active_call');
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  const persistedCall = readPersistedCall();
  const [activeCall, setActiveCall] = useState(() => {
    if (!persistedCall) return null;
    let secondsElapsed = 0;
    try {
      const ts = Number(sessionStorage.getItem('bloop_call_ts'));
      if (ts) secondsElapsed = Math.max(0, Math.round((Date.now() - ts) / 1000));
    } catch { }
    return {
      ...persistedCall,
      status: 'reconnecting',
      secondsElapsed,
      isMuted: false,
      isCameraOff: false,
      restoredAt: persistedCall.persistedAt,
    };
  });
  // activeCall shape: { callId, peerId, peerName, peerPicture, callType, mode, status, secondsElapsed, isMuted, isCameraOff }
  const [incomingCall, setIncomingCall] = useState(null);
  // incomingCall shape: { callId, callerId, callerName, callerPicture, callType, mode }
  const [endedCallMeta, setEndedCallMeta] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [peerFaceVisible, setPeerFaceVisible] = useState(true);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState([]);
  const [connectionQuality, setConnectionQuality] = useState(null); // { packetLoss, rtt, jitter } | null

  const managerRef = useRef(null);
  const timerRef = useRef(null);
  const activeCallRef = useRef(null); // kept in sync so socket callbacks read latest value
  const ringTimeoutRef = useRef(null); // payer-side 60s ring timeout
  const earnerRingTimerRef = useRef(null); // earner-side 60s auto-dismiss
  const incomingCallRef = useRef(null); // kept in sync for socket handlers
  const tearingDownRef = useRef(false); // prevents double teardown
  const endSentRef = useRef(false); // prevents duplicate callsAPI.end — never reset once set per call
  const iceFlushOffRef = useRef(null); // removes the current call's socket 'connect' ICE-flush listener
  const joinMatchedCallRef = useRef(null); // latest joinMatchedCall for the socket effect
  const [pendingGenderVote, setPendingGenderVote] = useState(null); // { earnerUserId, callId, callDurationSeconds } if earner under investigation
  const rebuildCallRef = useRef(null);
  const addCameraAfterAnswerRef = useRef(null);
  const [videoUpgrade, setVideoUpgrade] = useState(null);
  const [rejoinPrompt, setRejoinPrompt] = useState(null);
  // Keep the ref in sync with state so closures over activeCall always see the latest.
  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);
  useEffect(() => {
    incomingCallRef.current = incomingCall;
  }, [incomingCall]);
  useEffect(() => {
    persistCallState(activeCall);
  }, [activeCall]);

  const getManager = () => {
    if (!managerRef.current) managerRef.current = new CallManager();
    return managerRef.current;
  };

  const stopTimer = () => {
    clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const pauseTimer = () => {
    clearInterval(timerRef.current);
    timerRef.current = null;
  };

  // Persist enough call metadata to sessionStorage so a page refresh can immediately
  // restore the overlay while the socket reconnect handshake completes.
  function persistCallState(call) {
    if (!call || (call.status !== 'active' && call.status !== 'reconnecting')) return;
    try {
      const {
        callId,
        peerId,
        peerName,
        peerPicture,
        callType,
        mode,
        isAnonymous,
        promoSecs,
        maxDurationSecs,
      } = call;
      sessionStorage.setItem(
        'bloop_active_call',
        JSON.stringify({
          callId,
          peerId,
          peerName,
          peerPicture,
          callType,
          mode,
          isAnonymous: isAnonymous || false,
          promoSecs: promoSecs ?? 0,
          maxDurationSecs: maxDurationSecs ?? null,
          persistedAt: Date.now(),
        })
      );
    } catch { }
  }

  // Shared cleanup used by endCall, blockAndEndCall, and connection-failure handler.
  // opts.skipFeedback = true suppresses the post-call rating page (used after a block).
  const _teardown = useCallback((call, notifyPeer, opts = {}) => {
    if (tearingDownRef.current) return;
    tearingDownRef.current = true;
    setRejoinPrompt(null);
    setVideoUpgrade(null);
    addCameraAfterAnswerRef.current = null;
    clearTimeout(ringTimeoutRef.current);
    ringTimeoutRef.current = null;
    clearTimeout(earnerRingTimerRef.current);
    earnerRingTimerRef.current = null;
    stopTimer();
    iceFlushOffRef.current?.();
    iceFlushOffRef.current = null;
    sessionStorage.removeItem('bloop_call_ts');
    sessionStorage.removeItem('bloop_active_call');
    if (notifyPeer && call) {
      getSocket()?.emit('call:end', { callId: call.callId, peerId: call.peerId });
    }
    if (call?.callId && !endSentRef.current) {
      endSentRef.current = true;
      const endPayload = { callId: call.callId, durationSeconds: call.secondsElapsed ?? 0 };
      // /calls/end is idempotent and server-timed: retry once on a network blip or 5xx so a dropped
      // request at hang-up does not leave the call unsettled until the server-side sweeper runs.
      callsAPI
        .end(endPayload)
        .catch(async (err) => {
          const st = err?.response?.status;
          if (st && st < 500) throw err;
          await new Promise((r) => setTimeout(r, 2000));
          return callsAPI.end(endPayload);
        })
        .then((res) => {
          const data = res?.data || {};
          if (data.gender_investigation_active && data.earner_id) {
            setPendingGenderVote({
              earnerUserId: data.earner_id,
              callId: call.callId,
              callDurationSeconds: call.secondsElapsed ?? 0,
            });
          }
          setEndedCallMeta((prev) =>
            prev && prev.callId === call.callId
              ? {
                ...prev,
                coinsSpent: data.coins_charged ?? null,
                earnedPaise: data.base_earning_paise ?? null,
              }
              : prev
          );
        })
        .catch((err) => console.error('[call:end] billing API failed:', err.message))
        .finally(() => {
          setTimeout(() => {
            refreshWalletRef.current?.();
            refreshCoinsRef.current?.();
          }, 1200);
          window.dispatchEvent(new CustomEvent('bloop:call-ended'));
        });
    }
    getManager().hangup();
    managerRef.current = null;
    setActiveCall(null);
    setRemoteStream(null);
    setLocalStream(null);
    setConnectionQuality(null);
    setPeerFaceVisible(true); // reset for next call
    // Show optional post-call rating — skip after a block (the block is the signal)
    if (!opts.skipFeedback && call?.callId && (call.secondsElapsed ?? 0) > 0) {
      setEndedCallMeta({
        callId: call.callId,
        peerId: call.peerId,
        peerName: call.peerName,
        peerPicture: call.peerPicture,
        isAnonymous: call.isAnonymous || false,
        durationSecs: call.secondsElapsed,
        mode: call.callType,
        endReason: opts.endReason || null,
      });
    }
    // Ask for notifications after a real call, never stacked on the mic prompt before one.
    if (
      (call?.secondsElapsed ?? 0) > 0 &&
      'Notification' in window &&
      Notification.permission === 'default' &&
      !localStorage.getItem('notif_permission_asked')
    ) {
      setTimeout(() => setShowNotifPrompt(true), 1500);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startTimer = useCallback(() => {
    stopTimer();
    if (!sessionStorage.getItem('bloop_call_ts')) {
      sessionStorage.setItem('bloop_call_ts', String(Date.now()));
    }
    timerRef.current = setInterval(() => {
      setActiveCall((prev) => {
        if (!prev) return null;
        const elapsed = (prev.secondsElapsed || 0) + 1;
        // Hard cap reached
        if (prev.maxDurationSecs && elapsed >= prev.maxDurationSecs) {
          setTimeout(() => {
            if (activeCallRef.current) _teardown(activeCallRef.current, true);
          }, 0); // schedule teardown outside this state-update tick
          return prev;
        }
        return { ...prev, secondsElapsed: elapsed };
      });
    }, 1000);
  }, [_teardown]);

  // Socket event listeners
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    socket.emit('user:register');
    // Re-register on every reconnect so the user:${id} room is always joined.
    const onConnect = () => socket.emit('user:register');
    socket.on('connect', onConnect);

    const onInitiate = (data) => {
      let myId;
      try {
        myId = JSON.parse(localStorage.getItem('user') || '{}').id;
      } catch { }
      if (data.callerId === myId) return; // we are the caller, ignore
      if (activeCallRef.current && activeCallRef.current.status !== 'ended') {
        if (
          !data.ringGroup &&
          activeCallRef.current.status === 'active' &&
          activeCallRef.current.callId !== data.callId
        ) {
          socket.emit('call:reject', { callId: data.callId, callerId: data.callerId });
        }
        return;
      }
      const prevIncoming = incomingCallRef.current;
      if (prevIncoming && prevIncoming.callId !== data.callId && !prevIncoming.ringGroup) {
        socket.emit('call:reject', {
          callId: prevIncoming.callId,
          callerId: prevIncoming.callerId,
        });
      }
      const anon = data.isAnonymous || false;
      // Widen ring window for matchmaking rings so the 10s auto-connect countdown has enough room.
      const ringDismissMs = data.ringDismissMs ?? (data.ringGroup ? 15000 : 60000);
      setIncomingCall({
        callId: data.callId,
        callerId: data.callerId,
        callerName: anon ? 'Anonymous' : data.callerName || 'Someone',
        callerPicture: anon ? null : data.callerPicture || null,
        callType: data.callType,
        mode: data.mode || 'normal',
        isAnonymous: anon,
        ringGroup: !!data.ringGroup,
        ringDismissMs,
      });

      // Auto-dismiss earner ring: 10s for matchmaking ring-group calls, 60s for direct calls.
      // Server rejects late accepts after RING_TTL_MS (10s) so the 10s timer closes the overlay safely.
      // A ring restored after a refresh carries the time it has left.
      clearTimeout(earnerRingTimerRef.current);
      earnerRingTimerRef.current = setTimeout(() => {
        if (incomingCallRef.current?.callId === data.callId) {
          if (!data.ringGroup) {
            getSocket()?.emit('call:reject', { callId: data.callId, callerId: data.callerId });
          }
          setIncomingCall(null);
        }
      }, ringDismissMs);
    };

    const onAccept = async ({ callId }) => {
      const call = activeCallRef.current;
      if (!call || call.callId !== callId) return;
      const mgr = getManager();
      try {
        const offer = await mgr.createOffer();
        getSocket()?.emit('call:offer', { callId, sdp: offer, peerId: call.peerId });
      } catch (err) {
        console.error('[call] createOffer failed:', err.message);
        _teardown(call, false);
      }
    };

    let lastOfferKey = null;
    const onOffer = async ({ callId, sdp, from }) => {
      const call = activeCallRef.current;
      if (!call || call.callId !== callId) return;
      const mgr = getManager();
      if (!mgr.pc) return;
      // A replayed offer (reconnect, duplicate delivery) must not be answered twice.
      const offerKey = `${callId}:${sdp?.sdp || ''}`;
      if (offerKey === lastOfferKey) return;
      lastOfferKey = offerKey;
      try {
        // Both sides rebuilt after a reconnect and offered at once: lower id yields, the other ignores.
        if (mgr.pc.signalingState === 'have-local-offer') {
          let myId;
          try {
            myId = JSON.parse(localStorage.getItem('user') || '{}').id;
          } catch { }
          if (String(myId) > String(from)) return;
          await mgr.pc.setLocalDescription({ type: 'rollback' });
        }
        const answer = await mgr.createAnswer(sdp);
        getSocket()?.emit('call:answer', { callId, sdp: answer, peerId: from });
        setActiveCall((prev) => (prev ? { ...prev, status: 'active' } : null));
        startTimer();
      } catch (err) {
        console.error('[call] createAnswer failed:', err.message);
        // Media already flowing: a bad renegotiation must not kill a live call.
        if (mgr.pc?.connectionState === 'connected') return;
        _teardown(call, false);
      }
    };

    // Handle ICE restart offers sent by the peer after a connection failure.
    const onIceRestartOffer = async ({ callId, sdp, from }) => {
      if (callId !== activeCallRef.current?.callId) return;
      const mgr = getManager();
      if (!mgr.pc) return;
      try {
        // Both sides restarted at once: the lower user id yields (rolls back), the other ignores.
        if (mgr.pc.signalingState === 'have-local-offer') {
          let myId;
          try {
            myId = JSON.parse(localStorage.getItem('user') || '{}').id;
          } catch { }
          if (String(myId) > String(from)) return;
          await mgr.pc.setLocalDescription({ type: 'rollback' });
        }
        const answer = await mgr.createAnswer(sdp);
        getSocket()?.emit('call:answer', { callId, sdp: answer, peerId: from, isIceRestart: true });
        if (addCameraAfterAnswerRef.current === callId) {
          addCameraAfterAnswerRef.current = null;
          await addCameraAndOffer(callId, from);
        }
      } catch (err) {
        console.error('[call] createAnswer (ice restart) failed:', err.message);
      }
    };

    // Adds our camera to the live call and sends the renegotiation offer. A refused camera leaves us
    // on video with our camera off — we still see the other person.
    const addCameraAndOffer = async (callId, peerId) => {
      const mgr = getManager();
      try {
        await mgr.addVideoTrack();
        setLocalStream(new MediaStream(mgr.localStream.getTracks()));
      } catch {
        setActiveCall((prev) => (prev.callId === callId ? { ...prev, isCameraOff: true } : prev));
        toast.error('Camera blocked — you\'re on video with your camera off. Allow camera access to turn it on.');
        return;
      }
      const offer = await mgr.renegotiate();
      if (offer) getSocket()?.emit('call:ice_restart_offer', { callId, sdp: offer, peerId });
    };

    const onVideoPending = ({ callId }) => {
      if (callId !== activeCallRef.current?.callId) return;
      setVideoUpgrade({ phase: 'pending', callId });
    };
    const onVideoRequest = ({ callId, rateCoinsPerMin }) => {
      if (callId !== activeCallRef.current?.callId) return;
      setVideoUpgrade({ phase: 'incoming', callId, rateCoinsPerMin });
    };
    const onVideoDeclined = ({ callId }) => {
      if (callId !== activeCallRef.current?.callId) return;
      setVideoUpgrade(null);
      toast.info('They\'d rather stay on audio for now.');
    };
    const onVideoDenied = ({ callId, message }) => {
      if (callId !== activeCallRef.current?.callId) return;
      setVideoUpgrade(null);
      toast.error(message || 'Couldn\'t switch to video.');
    };
    const onVideoUpgraded = async ({ callId, rateCoinsPerMin }) => {
      const call = activeCallRef.current;
      if (!call || callId !== call.callId) return;
      setVideoUpgrade(null);
      setActiveCall((prev) => (prev ? { ...prev, callType: 'video', isCameraOff: false, rateCoinsPerMin } : prev));
      const mgr = getManager();
      if (mgr.pc && !mgr._videoTrackListener) {
        mgr._videoTrackListener = true;
        mgr.pc.addEventListener('track', ({ streams }) => {
          if (streams[0]) setRemoteStream(new MediaStream(streams[0].getTracks()));
        });
      }
      // The payer offers first; the earner adds its camera after answering that offer.
      if (isEarnerUser()) addCameraAfterAnswerRef.current = callId;
      else await addCameraAndOffer(callId, call.peerId);
    };

    const onAnswer = async ({ callId, sdp, isIceRestart }) => {
      if (!callId || callId !== activeCallRef.current?.callId) return;
      const mgr = getManager();
      // Late answer to an offer we rolled back — nothing to apply.
      if (mgr.pc?.signalingState !== 'have-local-offer') return;
      try {
        await mgr.setRemoteAnswer(sdp);
      } catch (err) {
        console.warn('[call] setRemoteAnswer failed:', err.message);
        return;
      }
      if (!isIceRestart) {
        setActiveCall((prev) => (prev ? { ...prev, status: 'active' } : null));
        if (!timerRef.current) startTimer();
      }
    };

    const onIce = ({ candidate }) => {
      getManager()
        .addIceCandidate(candidate)
        .catch((err) => console.warn('[ice] addIceCandidate failed:', err.message));
    };

    const onIceBatch = ({ candidates }) => {
      if (!Array.isArray(candidates)) return;
      candidates.forEach((c) =>
        getManager()
          .addIceCandidate(c)
          .catch(() => { })
      );
    };

    // Only the call (or ring) this event names: a stale or forged call:end must not end another call.
    const onEnd = ({ callId, reason } = {}) => {
      if (!callId) return;
      // If earner has an incoming call and payer cancels, dismiss it
      if (incomingCallRef.current?.callId === callId && !activeCallRef.current) {
        clearTimeout(earnerRingTimerRef.current);
        earnerRingTimerRef.current = null;
        setIncomingCall(null);
        return;
      }
      const call = activeCallRef.current;
      if (!call || call.callId !== callId) return;
      // Also clear earner ring timer if it's somehow still running when active call ends
      clearTimeout(earnerRingTimerRef.current);
      earnerRingTimerRef.current = null;
      // This tab accepted a match another of her tabs already won: stand down without ending
      // (or billing) the call the other tab is on.
      if (reason === 'answered_elsewhere') endSentRef.current = true;
      // The server refused to start the call: the payer can't fund one minute any more.
      if (reason === 'insufficient_coins') {
        _teardown(call, false, { skipFeedback: true });
        toast.error('Not enough coins for a 1-minute call — top up to continue');
        window.dispatchEvent(new CustomEvent('call:insufficient_coins', { detail: { callId } }));
        return;
      }
      _teardown(
        call,
        false,
        reason === 'answered_elsewhere' || reason === 'blocked' ? { skipFeedback: true } : {}
      );
    };

    // Server force-ends the call when the payer's coin balance is exhausted.
    const onForceEnd = ({ callId, reason } = {}) => {
      const call = activeCallRef.current;
      if (callId && call?.callId !== callId) return;
      _teardown(call, false, { endReason: reason || 'force_end' });
      window.dispatchEvent(new CustomEvent('call:force_end', { detail: { callId, reason } }));
      try {
        const u = JSON.parse(localStorage.getItem('user') || '{}');
        const earner = u?.gender === 'female' || u?.gender === 'woman';
        if (earner) {
          const secs = call?.secondsElapsed ?? 0;
          if (secs >= 45) toast.info('Call ended — your earnings have been saved.');
          else toast.info('Call ended early — it was under a minute, so no charge was made.');
        }
      } catch { }
    };

    const onRejected = ({ callId, reason } = {}) => {
      const call = activeCallRef.current;
      if (!callId || !call || call.callId !== callId) return;
      const isDirect = call.mode !== 'matchmaking' && call.mode !== 'random';
      if (!isDirect) {
        _teardown(call, false);
        window.dispatchEvent(
          new CustomEvent(reason === 'declined' ? 'call:declined' : 'call:unavailable')
        );
        return;
      }
      // Keep the outgoing-call screen up (progress bar still running) for a moment before
      // actually ending the call and falling back into matchmaking search.
      const delayedCall = { ...call, ringTimeoutMs: DECLINE_RING_TIMEOUT_MS };
      activeCallRef.current = delayedCall;
      setActiveCall(delayedCall);
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = setTimeout(() => {
        if (activeCallRef.current?.callId !== callId) return;
        _teardown(activeCallRef.current, false, { skipFeedback: true });
        getSocket()?.emit('matchmaking:join', buildMatchJoinPayload(call.callType));
        writeMmState(call.callType);
        window.dispatchEvent(
          new CustomEvent('call:fallback_to_matchmaking', {
            detail: {
              peerName: call.peerName,
              reason: reason === 'declined' ? 'declined' : 'unavailable',
              surface: call.callType,
            },
          })
        );
      }, DECLINE_RING_TIMEOUT_MS);
    };

    const onFaceStatus = ({ visible }) => setPeerFaceVisible(!!visible);
    const onPeerReconnecting = ({ callId } = {}) => {
      if (!callId || callId !== activeCallRef.current?.callId) return;
      setActiveCall((prev) => (prev ? { ...prev, peerReconnecting: true } : null));
    };
    const onPeerGone = ({ callId } = {}) => {
      const call = activeCallRef.current;
      if (!callId || !call || call.callId !== callId) return;
      _teardown(call, false, { endReason: 'peer_disconnected' });
      try {
        const u = JSON.parse(localStorage.getItem('user') || '{}');
        const earner = u?.gender === 'female' || u?.gender === 'woman';
        if (earner && (call?.secondsElapsed ?? 0) >= 45)
          toast.info('Call ended — your earnings have been saved.');
      } catch { }
    };

    // Server detected we rejoined during the grace window (page refresh or a socket-only blip).
    // Same page (network blip): resume silently. After a reload: ask before rejoining.
    const onCallReconnect = (data) => {
      const { callId, peerId } = data;
      const mgr = getManager();
      const current = activeCallRef.current;
      const live =
        current?.callId === callId &&
        mgr.pc &&
        ['connected', 'connecting', 'new'].includes(mgr.pc.connectionState);
      if (live) {
        getSocket()?.emit('call:rejoin', { callId });
        getSocket()?.emit('call:reconnect_ready', { callId, peerId });
        return;
      }
      if (current?.callId === callId && !current.restoredAt) {
        getSocket()?.emit('call:rejoin', { callId });
        rebuildCall(data);
        return;
      }
      setRejoinPrompt(data);
    };

    const rebuildCall = async ({ callId, peerId, peerName, peerPicture, callType, mode }) => {
      const mgr = getManager();
      _wireManager(mgr, callId, peerId);
      try {
        clearTimeout(mgr._disconnectTimer);
        const live =
          activeCallRef.current?.callId === callId &&
          mgr.pc &&
          ['connected', 'connecting', 'new'].includes(mgr.pc.connectionState);
        if (live) {
          getSocket()?.emit('call:reconnect_ready', { callId, peerId });
          return;
        }
        _wireManager(mgr, callId, peerId);
        try {
          clearTimeout(mgr._disconnectTimer);
          clearTimeout(mgr._iceRestartTimer);
          clearTimeout(mgr._iceFollowTimer);
          if (mgr.pc) {
            try {
              mgr.pc.close();
            } catch { }
            mgr.pc = null;
          }
          mgr.pendingCandidates = [];
          const [stream, iceServers] = await Promise.all([
            mgr.localStream?.active ? mgr.localStream : mgr.getLocalStream(callType),
            fetchIceServers(),
          ]);
          setLocalStream(stream);
          mgr.createPeerConnection(iceServers);
          const stored = sessionStorage.getItem('bloop_call_ts');
          const elapsedSecs = stored
            ? Math.max(0, Math.round((Date.now() - Number(stored)) / 1000))
            : 0;
          // Keep billing fields (billingEndsAt, rateCoinsPerMin, ...) of a restored call with the same id.
          setActiveCall((prev) => ({
            ...(prev?.callId === callId ? prev : {}),
            callId,
            peerId,
            peerName: peerName || 'Unknown',
            peerPicture: peerPicture || null,
            callType,
            mode: mode || 'normal',
            status: 'active',
            secondsElapsed: elapsedSecs,
            isMuted: false,
            isCameraOff: false,
            restoredAt: undefined,
          }));
          if (!timerRef.current) startTimer();
          // rebuilt: our PC is new, so the peer must re-offer even if its old PC still reads 'connected'.
          getSocket()?.emit('call:reconnect_ready', { callId, peerId, rebuilt: true });
        } catch {
          /* media unavailable — call will self-end via payer disconnect timer */
        }
      } catch{}
    };
      rebuildCallRef.current = rebuildCall;

      // Payer side: earner has reconnected and is ready for a new offer.
      const onReconnectReady = async ({ callId, rebuilt }) => {
        const call = activeCallRef.current;
        if (!call || call.callId !== callId) return;
        const mgr = getManager();
        if (!mgr) return;
        setActiveCall((prev) =>
          prev ? { ...prev, peerReconnecting: false, status: 'active' } : null
        );
        if (!timerRef.current) startTimer();
        // Peer only lost its socket — the media path is still up (or a fresh negotiation is in
        // progress), so don't tear it down. A peer that rebuilt its PC always needs a new offer.
        if (!rebuilt && ['connected', 'connecting'].includes(mgr.pc?.connectionState)) return;
        // Close the stale PC, create a fresh one (local stream stays alive)
        clearTimeout(mgr._disconnectTimer);
        clearTimeout(mgr._iceRestartTimer);
        clearTimeout(mgr._iceFollowTimer);
        mgr._disconnectTimer = null;
        if (mgr.pc) {
          try {
            mgr.pc.close();
          } catch { }
          mgr.pc = null;
        }
        mgr.pendingCandidates = [];
        const iceServers = await fetchIceServers();
        _wireManager(mgr, callId, call.peerId);
        mgr.createPeerConnection(iceServers);
        const offer = await mgr.createOffer();
        getSocket()?.emit('call:offer', { callId, sdp: offer, peerId: call.peerId });
      };

      const onBillingInfo = ({
        callId,
        affordableMinutes,
        rateCoinsPerMin,
        endsAt,
        exhaustAt,
        promoCoins,
        promoSecs,
      }) => {
        setActiveCall((prev) => {
          if (!prev || prev.callId !== callId) return prev;
          return {
            ...prev,
            billingEndsAt: endsAt,
            billingExhaustAt: exhaustAt ?? (endsAt ? endsAt - 30_000 : null),
            affordableMinutes,
            // The server's (locked, surge-aware) rate — the top-up sheet and remaining-time maths use it
            rateCoinsPerMin: rateCoinsPerMin || prev.rateCoinsPerMin || null,
            promoCoins: promoCoins ?? prev.promoCoins ?? 0,
            promoSecs: promoSecs ?? prev.promoSecs ?? 0,
          };
        });
      };

      const onPeerMuted = ({ muted }) => {
        setActiveCall((prev) => (prev ? { ...prev, peerIsMuted: !!muted } : null));
      };

      // Matchmaking match (audio/video): this tab's search found an earner who accepted (consent holds
      // done) — join as the caller. Only the searching socket receives this event.
      const onMatchmakingMatched = (data) => {
        joinMatchedCallRef.current?.(data);
      };

      // Earner refreshed mid-ring: the server re-sends the ring with the time it has left.
      const onRingRestored = ({
        callId,
        callerId,
        callerName,
        callerPicture,
        surface,
        ringRemainingMs,
        ringGroup,
      } = {}) => {
        if (!callId || !callerId || !(ringRemainingMs > 0) || activeCallRef.current) return;
        onInitiate({
          callId,
          callerId,
          callerName,
          callerPicture,
          callType: surface,
          mode: 'matchmaking',
          ringGroup: ringGroup !== false,
          ringDismissMs: ringRemainingMs,
        });
      };

      // A block between me and the other party, made anywhere (not just the call screen), ends our
      // active call through the normal end path (peer notified, /calls/end settles up to now) and
      // drops any ring from them. blockService sends { userId: <other party>, blockerId, blockedId, blocked }.
      const onBlockChanged = ({ userId, blockerId, blockedId, blocked } = {}) => {
        if (!blocked) return;
        let myId;
        try {
          myId = String(JSON.parse(localStorage.getItem('user') || '{}').id || '');
        } catch {
          myId = '';
        }
        const other =
          userId != null
            ? String(userId)
            : String(blockerId) === myId
              ? String(blockedId)
              : String(blockedId) === myId
                ? String(blockerId)
                : null;
        if (!other || other === myId) return;
        const call = activeCallRef.current;
        if (call && String(call.peerId) === other) _teardown(call, true, { skipFeedback: true });
        if (incomingCallRef.current && String(incomingCallRef.current.callerId) === other) {
          clearTimeout(earnerRingTimerRef.current);
          earnerRingTimerRef.current = null;
          setIncomingCall(null);
        }
      };

      socket.on('call:initiate', onInitiate);
      socket.on('call:accept', onAccept);
      socket.on('call:offer', onOffer);
      socket.on('call:ice_restart_offer', onIceRestartOffer);
      socket.on('call:answer', onAnswer);
      socket.on('call:ice', onIce);
      socket.on('call:ice_batch', onIceBatch);
      socket.on('call:end', onEnd);
      socket.on('call:force_end', onForceEnd);
      socket.on('call:rejected', onRejected);
      socket.on('call:face_status', onFaceStatus);
      socket.on('call:reconnect', onCallReconnect);
      socket.on('call:reconnect_ready', onReconnectReady);
      socket.on('call:billing_info', onBillingInfo);
      socket.on('call:peer_muted', onPeerMuted);
      socket.on('call:peer_reconnecting', onPeerReconnecting);
      socket.on('call:peer_gone', onPeerGone);
      socket.on('matchmaking:matched', onMatchmakingMatched);
      socket.on('matchmaking:earner:ring_restored', onRingRestored);
      socket.on('block:changed', onBlockChanged);

      const onCancel = () => {
        clearTimeout(earnerRingTimerRef.current);
        earnerRingTimerRef.current = null;
        setIncomingCall(null);
      };
      socket.on('call:cancel', onCancel);

      // Global queue: ring ended (accepted elsewhere, timeout, or payer cancelled)
      const onRingEnd = ({ callId } = {}) => {
        if (incomingCallRef.current?.callId === callId || !callId) {
          clearTimeout(earnerRingTimerRef.current);
          earnerRingTimerRef.current = null;
          setIncomingCall(null);
        }
      };
      socket.on('call:ring_end', onRingEnd);

      const onFriendRequest = (payload) => {
        setIncomingFriendRequests((prev) =>
          prev.some((r) => r.requestId === payload.requestId) ? prev : [...prev, payload]
        );
        if (activeCallRef.current?.peerId !== String(payload.senderId)) {
          toast.info(`${payload.senderName} wants to be friends`);
        }
      };

      const onFriendRequestResponse = (payload) => {
        // Suppress toast when in a call AND the response is from the current peer —
        // CallOverlay already handles that case with button state feedback.
        const inCallWithPeer =
          activeCallRef.current &&
          String(payload.responderId) === String(activeCallRef.current.peerId);
        if (!inCallWithPeer) {
          toast.info(
            payload.status === 'accepted' ? 'Friend request accepted' : 'Friend request declined'
          );
        }
      };

      socket.on('friend:request', onFriendRequest);
      socket.on('friend:request_response', onFriendRequestResponse);

      // Join / leave status-watcher rooms immediately when friendship changes
      // so user_status_change events arrive without requiring a full reconnect.
      const onFriendAccepted = ({ userIdA, userIdB }) => {
        let myId;
        try {
          myId = JSON.parse(localStorage.getItem('user') || '{}').id;
        } catch { }
        const otherId = String(userIdA) === String(myId) ? userIdB : userIdA;
        socket.emit('friend:join_status_room', { friendId: otherId });
      };
      const onFriendRemoved = ({ userIdA, userIdB }) => {
        let myId;
        try {
          myId = JSON.parse(localStorage.getItem('user') || '{}').id;
        } catch { }
        const otherId = String(userIdA) === String(myId) ? userIdB : userIdA;
        socket.emit('friend:leave_status_room', { friendId: otherId });
      };
      socket.on('friend:accepted', onFriendAccepted);
      socket.on('friend:removed', onFriendRemoved);

      const onEarnerOnline = ({ earnerName }) => {
        toast.info(`${earnerName} is live now!`);
      };
      socket.on('notification:earner_online', onEarnerOnline);

      return () => {
        socket.off('connect', onConnect);
        socket.off('call:initiate', onInitiate);
        socket.off('call:accept', onAccept);
        socket.off('call:offer', onOffer);
        socket.off('call:ice_restart_offer', onIceRestartOffer);
        socket.off('call:answer', onAnswer);
        socket.off('call:ice', onIce);
        socket.off('call:ice_batch', onIceBatch);
        socket.off('call:end', onEnd);
        socket.off('call:force_end', onForceEnd);
        socket.off('call:rejected', onRejected);
        socket.off('call:cancel', onCancel);
        socket.off('call:ring_end', onRingEnd);
        socket.off('call:face_status', onFaceStatus);
        socket.off('call:reconnect', onCallReconnect);
        socket.off('call:reconnect_ready', onReconnectReady);
        socket.off('call:billing_info', onBillingInfo);
        socket.off('call:peer_muted', onPeerMuted);
        socket.off('call:peer_reconnecting', onPeerReconnecting);
        socket.off('call:peer_gone', onPeerGone);
        socket.off('matchmaking:matched', onMatchmakingMatched);
        socket.off('matchmaking:earner:ring_restored', onRingRestored);
        socket.off('block:changed', onBlockChanged);
        iceFlushOffRef.current?.();
        iceFlushOffRef.current = null;
        socket.off('friend:request', onFriendRequest);
        socket.off('friend:request_response', onFriendRequestResponse);
        socket.off('friend:accepted', onFriendAccepted);
        socket.off('friend:removed', onFriendRemoved);
        socket.off('notification:earner_online', onEarnerOnline);
      };
    }, [startTimer, _teardown]); // eslint-disable-line react-hooks/exhaustive-deps

  const _wireManager = useCallback(
    (mgr, callId, peerId) => {
      let _pendingIceBatches = [];
      // Flush queued batches once socket reconnects.
      const _flushIceQueue = () => {
        const sock = getSocket();
        if (!sock || !_pendingIceBatches.length) return;
        _pendingIceBatches.forEach((candidates) =>
          sock.emit('call:ice_batch', { callId, candidates, peerId })
        );
        _pendingIceBatches = [];
      };

      // One flush listener at a time: replaced on every wiring, removed on teardown.
      iceFlushOffRef.current?.();
      const wiredSocket = getSocket();
      wiredSocket?.on('connect', _flushIceQueue);
      iceFlushOffRef.current = wiredSocket
        ? () => wiredSocket.off('connect', _flushIceQueue)
        : null;

      mgr.onIceCandidate = (candidates) => {
        const sock = getSocket();
        if (sock) {
          sock.emit('call:ice_batch', { callId, candidates, peerId });
        } else {
          _pendingIceBatches.push(candidates);
        }
      };

      mgr.onRemoteStream = (stream) => setRemoteStream(stream);

      mgr.onConnectionFailed = (state) => {
        console.warn(`[Call] Connection ${state} — ending call and prorating billing`);
        getSocket()?.emit('call:connection_failed', { callId, state });
        _teardown(activeCallRef.current, true, { endReason: 'connection_failed' });
        window.dispatchEvent(new CustomEvent('call:connection_failed', { detail: { state } }));
      };

      mgr.onConnectionPaused = () => {
        pauseTimer();
        setActiveCall((prev) => (prev ? { ...prev, status: 'reconnecting' } : null));
      };

      mgr.onConnectionResumed = () => {
        setActiveCall((prev) =>
          prev ? { ...prev, status: 'active', peerReconnecting: false } : null
        );
        if (!timerRef.current) startTimer();
      };

      // A null offer means a negotiation is already running; the follow-up timer retries.
      mgr.onIceRestart = async () => {
        const offer = await mgr.restartIce().catch(() => null);
        if (offer) getSocket()?.emit('call:ice_restart_offer', { callId, sdp: offer, peerId });
      };

      mgr.onQualityUpdate = ({ packetLoss, rtt, jitter, candidateType }) => {
        setConnectionQuality({ packetLoss, rtt, jitter });
        getSocket()?.emit('call:quality', {
          callId,
          peerId,
          packetLoss,
          rtt,
          jitter,
          candidateType,
        });
      };

      mgr.onNoAudio = () => {
        toast.info('We are not hearing the other person. Check your connection.');
        getSocket()?.emit('call:quality', { callId, peerId, noAudio: true });
      };

      mgr.onVideoDroppedForLoss = () => {
        toast.info('Poor connection: video paused to keep the audio clear');
      };

      mgr.onAudioFallback = (reason) => {
        toast.info(
          reason === 'camera_denied'
            ? 'Camera access is off — continuing with audio only'
            : 'Camera unavailable — switched to audio-only'
        );
        setActiveCall((prev) => (prev ? { ...prev, callType: 'audio', isCameraOff: true } : null));
      };
    },
    [_teardown, toast]
  );

  const dismissFriendRequest = useCallback((requestId) => {
    setIncomingFriendRequests((prev) => prev.filter((r) => r.requestId !== requestId));
  }, []);

  const [showNotifPrompt, setShowNotifPrompt] = useState(false);
  const pendingCallRef = useRef(null);

  const _showCallError = useCallback(
    (msg) => {
      toast.error(msg);
    },
    [toast]
  );

  // options.maxDurationSecs: hard-cap the call at this many seconds (used for direct-section calls)
  const _doInitiateCall = useCallback(
    async (peer, callType = 'audio', mode = 'normal', options = {}) => {
      const callId = nanoid(20);
      tearingDownRef.current = false;
      endSentRef.current = false;
      const mgr = getManager();
      _wireManager(mgr, callId, peer.id);

      // Show the outgoing-call screen right away — the create request below either confirms it
      // with a real ring, or fails (e.g. callee busy) and we hand off to the error+fallback path
      // below instead of leaving the payer stuck on no screen at all.
      const ringingCall = {
        callId,
        peerId: peer.id,
        peerName: peer.name,
        peerPicture: peer.profile_picture,
        callType,
        mode,
        status: 'ringing',
        secondsElapsed: 0,
        isMuted: false,
        isCameraOff: callType === 'video',
        maxDurationSecs: options.maxDurationSecs || null,
        ringTimeoutMs: RING_TIMEOUT_MS,
      };
      activeCallRef.current = ringingCall;
      setActiveCall(ringingCall);

      const fallbackToSearch = (call, reason) => {
        _teardown(call, true, { skipFeedback: true });
        const isDirect = call.mode !== 'matchmaking' && call.mode !== 'random';
        if (!isDirect) {
          window.dispatchEvent(new CustomEvent('call:unavailable'));
          return;
        }
        getSocket()?.emit('matchmaking:join', buildMatchJoinPayload(call.callType));
        writeMmState(call.callType);
        window.dispatchEvent(
          new CustomEvent('call:fallback_to_matchmaking', {
            detail: { peerName: call.peerName, reason, surface: call.callType },
          })
        );
      };

      try {
        const [stream, iceServers] = await Promise.all([
          mgr.getLocalStream(callType),
          fetchIceServers(),
        ]);

        // Hung up (e.g. user cancelled) while media was starting.
        if (activeCallRef.current?.callId !== callId) {
          mgr.hangup();
          return;
        }
        if (callType === 'video') stream.VideoTracks().forEach(t => {t.enabled = false;});
        setLocalStream(stream);
        mgr.createPeerConnection(iceServers);

        await callsAPI.create({ callId, receiverId: peer.id, callType, mode });
        getSocket()?.emit('call:initiate', { callId, receiverId: peer.id, callType, mode });

        clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = setTimeout(() => {
          if (activeCallRef.current?.status === 'ringing') {
            const call = activeCallRef.current;
            getSocket()?.emit('call:missed', { callId: call.callId, receiverId: call.peerId });
            fallbackToSearch(call, 'unavailable');
          }
        }, RING_TIMEOUT_MS);
      } catch (err) {
        console.error('Failed to start call:', err);
        mgr.hangup();
        const name = err?.name;
        const code = err?.response?.data?.code;
        if (code === 'BUSY' || code === 'GLARE') {
          // Callee is unreachable right now — keep the outgoing-call screen up (progress bar still
          // running) for a moment, then fall back into matchmaking search, same as an unanswered ring.
          if (activeCallRef.current?.callId !== callId) return;
          const call = { ...activeCallRef.current, ringTimeoutMs: BUSY_RING_TIMEOUT_MS };
          activeCallRef.current = call;
          setActiveCall(call);
          clearTimeout(ringTimeoutRef.current);
          ringTimeoutRef.current = setTimeout(() => {
            if (activeCallRef.current?.callId === callId) {
              fallbackToSearch(
                activeCallRef.current,
                code === 'GLARE' ? 'declined' : 'unavailable'
              );
            }
          }, BUSY_RING_TIMEOUT_MS);
          return;
        }
        if (activeCallRef.current?.callId === callId) {
          _teardown(activeCallRef.current, true, { skipFeedback: true });
        }
        activeCallRef.current = null;
        setActiveCall(null);
        if (code === 'INSUFFICIENT_COINS') {
          const need = err?.response?.data?.requiredCoins;
          _showCallError(
            need
              ? `You need ${need} coins for a 1-minute call — top up to continue`
              : 'Not enough coins for a 1-minute call — top up to continue'
          );
          window.dispatchEvent(
            new CustomEvent('call:insufficient_coins', { detail: { callId, requiredCoins: need } })
          );
        } else if (code === 'COIN_DEBT') {
          _showCallError(
            err?.response?.data?.error ||
            'A refunded purchase left coins unpaid — buy coins to keep calling'
          );
          window.dispatchEvent(
            new CustomEvent('call:insufficient_coins', { detail: { callId, debt: true } })
          );
        } else if (code === 'RECEIVER_NOT_EARNER' || code === 'CALL_NOT_ALLOWED') {
          _showCallError(err?.response?.data?.error || 'This call is not available');
        } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          showMediaBlocked({ audio: true, video: callType === 'video', reason: 'call' }).then(
            (fixed) => {
              if (fixed) _doInitiateCall(peer, callType, mode, options);
            }
          );
        } else if (name === 'NotFoundError') {
          _showCallError(
            callType === 'video'
              ? 'No camera or microphone found — check your devices'
              : 'No microphone found — check your audio device'
          );
        } else if (name === 'NotReadableError') {
          _showCallError(
            callType === 'video'
              ? 'Camera is already in use by another app — close it and try again'
              : 'Microphone is already in use by another app — close it and try again'
          );
        } else if (name === 'InsecureContextError') {
          _showCallError(
            'Open the app on localhost or HTTPS — microphone requires a secure context'
          );
        } else {
          const detail = err?.response?.data?.error || err?.message || name || 'unknown';
          _showCallError(`Call failed: ${detail}`);
        }
      }
    },
    [_wireManager, _showCallError, _teardown]
  );

  // Payer side of a matchmaking match (audio/video). The server has already rung and the winning
  // earner is waiting on "Connecting..." with a peer connection, so this is the direct-call caller path
  // minus the ring: same media → offer → answer flow. The call row is already 'ringing'; the offer
  // starts billing server-side (startCallBilling), so nothing before media is billed.
  const joinMatchedCall = useCallback(
    async ({ callId, earnerId, earnerName, earnerPic, surface } = {}) => {
      if (!callId || !earnerId || (surface !== 'audio' && surface !== 'video')) return; // chat opens a thread
      if (activeCallRef.current) {
        // Already in a call: free the earner rather than leave her waiting.
        getSocket()?.emit('call:end', { callId, peerId: earnerId });
        return;
      }
      tearingDownRef.current = false;
      endSentRef.current = false;
      const mgr = getManager();
      _wireManager(mgr, callId, earnerId);
      const call = {
        callId,
        peerId: earnerId,
        peerName: earnerName || 'Someone',
        peerPicture: earnerPic || null,
        callType: surface,
        mode: 'matchmaking',
        status: 'connecting',
        secondsElapsed: 0,
        isMuted: false,
        isCameraOff: surface === 'video',
      };
      activeCallRef.current = call;
      setActiveCall(call);
      try {
        const [stream, iceServers] = await Promise.all([
          mgr.getLocalStream(surface),
          fetchIceServers(),
        ]);
        // Ended while media was starting (earner left, timeout): release the tracks just acquired.
        if (activeCallRef.current?.callId !== callId) {
          mgr.hangup();
          return;
        }
        if (surface === 'video') stream.VideoTracks().forEach(t => {t.enabled = false;});
        setLocalStream(stream);
        mgr.createPeerConnection(iceServers);
        const offer = await mgr.createOffer();
        getSocket()?.emit('call:offer', { callId, sdp: offer, peerId: earnerId });
      } catch (err) {
        console.error('[call] matched call setup failed:', err?.message);
        if (activeCallRef.current?.callId === callId) {
          _teardown(activeCallRef.current, true, { skipFeedback: true });
        } else {
          mgr.hangup();
        }
        const name = err?.name;
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          showMediaBlocked({ audio: true, video: surface === 'video', reason: 'call' });
        } else {
          _showCallError(`Could not start ${surface} — ${err?.message || name || 'unknown error'}`);
        }
      }
    },
    [_wireManager, _teardown, _showCallError]
  );
  joinMatchedCallRef.current = joinMatchedCall;

  const initiateCall = useCallback(
    async (peer, callType = 'audio', mode = 'normal', options = {}) => {
      // Guard: real users are identified by uuid (POST /calls/create requires one).
      // Demo/placeholder entries (e.g. 'dhu-1') aren't callable — skip the request.
      // (Was an integer-id check, which silently dropped every real call after the uuid move.)
      if (
        peer?.id == null ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(peer.id))
      ) {
        console.warn('[call] ignoring call to non-user target:', peer?.id);
        window.dispatchEvent(new CustomEvent('call:unavailable'));
        return;
      }
      await _doInitiateCall(peer, callType, mode, options);
    },
    [_doInitiateCall]
  );

  const _handleNotifAllow = useCallback(async () => {
    setShowNotifPrompt(false);
    localStorage.setItem('notif_permission_asked', '1');
    try {
      await Notification.requestPermission();
    } catch { }
    const pending = pendingCallRef.current;
    pendingCallRef.current = null;
    if (pending)
      await _doInitiateCall(pending.peer, pending.callType, pending.mode, pending.options);
  }, [_doInitiateCall]);

  const _handleNotifDecline = useCallback(async () => {
    setShowNotifPrompt(false);
    localStorage.setItem('notif_permission_asked', '1');
    const pending = pendingCallRef.current;
    pendingCallRef.current = null;
    if (pending)
      await _doInitiateCall(pending.peer, pending.callType, pending.mode, pending.options);
  }, [_doInitiateCall]);

  const acceptCall = useCallback(async () => {
    if (!incomingCall) return;
    clearTimeout(earnerRingTimerRef.current);
    earnerRingTimerRef.current = null;
    const { callId, callerId, callerName, callerPicture, callType, mode, isAnonymous } =
      incomingCall;
    setIncomingCall(null);

    tearingDownRef.current = false;
    endSentRef.current = false;
    const mgr = getManager();
    _wireManager(mgr, callId, callerId);

    // Show connecting screen immediately — before media/ICE setup which can take 500ms-2s.
    const connectingCall = {
      callId,
      peerId: callerId,
      peerName: isAnonymous ? 'Anonymous' : callerName,
      peerPicture: isAnonymous ? null : callerPicture,
      callType,
      mode,
      status: 'connecting',
      secondsElapsed: 0,
      isMuted: false,
      isCameraOff: false,
      isAnonymous: isAnonymous || false,
    };
    activeCallRef.current = connectingCall;
    setActiveCall(connectingCall);

    try {
      const [stream, iceServers] = await Promise.all([
        mgr.getLocalStream(callType),
        fetchIceServers(),
      ]);

      setLocalStream(stream);
      mgr.createPeerConnection(iceServers);

      getSocket()?.emit('call:accept', { callId, callerId });
    } catch (err) {
      console.error('Failed to accept call:', err);
      const name = err?.name;
      mgr.hangup();
      managerRef.current = null;
      activeCallRef.current = null;
      setActiveCall(null);
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        getSocket()?.emit('call:reject', { callId, callerId });
        showMediaBlocked({ audio: true, video: callType === 'video', reason: 'call' });
      } else if (name === 'NotReadableError') {
        declineCall();
        _showCallError(
          callType === 'video'
            ? 'Camera is already in use by another app — close it and try again'
            : 'Microphone is already in use by another app — close it and try again'
        );
      } else if (name === 'NotFoundError') {
        declineCall();
        _showCallError(
          callType === 'video'
            ? 'No camera found — check your device'
            : 'No microphone found — check your device'
        );
      } else if (name === 'OverconstrainedError') {
        declineCall();
        _showCallError('Camera does not support the required resolution — try on another device');
      } else {
        declineCall();
        _showCallError(`Could not start ${callType} — ${err?.message || name || 'unknown error'}`);
      }
    }
  }, [incomingCall, _wireManager]); // eslint-disable-line react-hooks/exhaustive-deps

  const declineCall = useCallback(() => {
    if (!incomingCall) return;
    clearTimeout(earnerRingTimerRef.current);
    earnerRingTimerRef.current = null;
    getSocket()?.emit('call:reject', {
      callId: incomingCall.callId,
      callerId: incomingCall.callerId,
    });
    setIncomingCall(null);
  }, [incomingCall]);

  const endCall = useCallback(
    async (notifyPeer = true) => {
      _teardown(activeCallRef.current, notifyPeer);
    },
    [_teardown]
  );

  // Block the other participant (either role), then end the call. Block write must
  // complete before teardown so matchmaking cannot re-pair the two users.
  // Resolves true when the block was saved. An optional reason also files a report.
  const blockAndEndCall = useCallback(
    async (blockedUserId, reason, description) => {
      const call = activeCallRef.current;
      if (!call) return false;
      let ok = false;
      try {
        await callsAPI.block(call.callId, blockedUserId || call.peerId, reason, description);
        ok = true;
      } catch {
        /* block write failure must never prevent call teardown */
      }
      _teardown(call, true, { skipFeedback: true });
      return ok;
    },
    [_teardown]
  );

  const toggleMute = useCallback(() => {
    const muted = getManager().toggleMute();
    setActiveCall((prev) => (prev ? { ...prev, isMuted: muted } : null));
    const { callId, peerId } = activeCallRef.current || {};
    if (callId && peerId) getSocket()?.emit('call:mute_toggle', { callId, peerId, muted });
  }, []);

  const toggleCamera = useCallback(() => {
    const off = getManager().toggleCamera();
    setActiveCall((prev) => (prev ? { ...prev, isCameraOff: off } : null));
  }, []);

  const requestVideo = useCallback(() => {
  const { callId } = activeCallRef.current || {};
  if (!callId) return;
  getSocket()?.emit('call:video_request', { callId });
}, []);

const respondVideo = useCallback((accept) => {
  const up = videoUpgrade;
  if (!up?.callId) return;
  getSocket()?.emit('call:video_respond', { callId: up.callId, accept });
  if (!accept) setVideoUpgrade(null);
}, [videoUpgrade]);

const acceptRejoin = useCallback(() => {
  const p = rejoinPrompt;
  if (!p) return;
  setRejoinPrompt(null);
  getSocket()?.emit('call:rejoin', { callId: p.callId });
  rebuildCallRef.current?.(p);
}, [rejoinPrompt]);

const declineRejoin = useCallback(() => {
  const p = rejoinPrompt;
  if (!p) return;
  setRejoinPrompt(null);
  _teardown({ callId: p.callId, peerId: p.peerId }, true);
}, [rejoinPrompt, _teardown]);

  const reportFaceVisible = useCallback((visible) => {
    const socket = getSocket();
    const { callId, peerId } = activeCallRef.current || {};
    if (socket && callId && peerId) {
      socket.emit('call:face_status', { callId, peerId, visible });
    }
  }, []);

  // Backgrounded tabs throttle the 1 s timer, so the on-screen duration (and earnings estimate) falls
  // behind the server's clock. Re-sync from the call's start stamp whenever the tab is visible again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !timerRef.current) return;
      let ts = 0;
      try {
        ts = Number(sessionStorage.getItem('bloop_call_ts'));
      } catch {
        return;
      }
      if (!ts) return;
      const wall = Math.max(0, Math.round((Date.now() - ts) / 1000));
      setActiveCall((prev) =>
        prev && prev.status === 'active' && wall > (prev.secondsElapsed || 0)
          ? { ...prev, secondsElapsed: wall }
          : prev
      );
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Restored from sessionStorage after a refresh: if the server's call:reconnect never comes,
  // end the call (peer notified, billing settled) instead of showing "Reconnecting..." forever.
  useEffect(() => {
    if (!activeCall?.restoredAt || activeCall.status !== 'reconnecting') return;
    const { callId, restoredAt } = activeCall;
    const t = setTimeout(
      () => {
        const call = activeCallRef.current;
        if (call?.callId === callId && call.restoredAt && call.status === 'reconnecting') {
          _teardown(call, true);
        }
      },
      Math.max(0, RESTORE_TIMEOUT_MS - (Date.now() - restoredAt))
    );
    return () => clearTimeout(t);
  }, [activeCall?.callId, activeCall?.status, activeCall?.restoredAt, _teardown]); // eslint-disable-line react-hooks/exhaustive-deps

  // A matched call stuck on "Connecting..." (the other side vanished before media) ends like a hang-up.
  useEffect(() => {
    if (activeCall?.mode !== 'matchmaking' || activeCall.status !== 'connecting') return;
    const { callId } = activeCall;
    const t = setTimeout(() => {
      const call = activeCallRef.current;
      if (call?.callId === callId && call.status === 'connecting') {
        _teardown(call, true, { skipFeedback: true });
      }
    }, MATCH_CONNECT_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [activeCall?.callId, activeCall?.status, activeCall?.mode, _teardown]); // eslint-disable-line react-hooks/exhaustive-deps

  const promoSecs = activeCall?.promoSecs ?? 0;
  const callPhase = !activeCall
    ? 'idle'
    : promoSecs > 0 && activeCall.secondsElapsed < promoSecs
      ? 'promo'
      : 'paid';

  return (
    <CallContext.Provider
      value={{
        activeCall,
        incomingCall,
        remoteStream,
        localStream,
        callPhase,
        initiateCall,
        acceptCall,
        declineCall,
        endCall,
        blockAndEndCall,
        toggleMute,
        toggleCamera,
        peerFaceVisible,
        reportFaceVisible,
        connectionQuality,
        endedCallMeta,
        clearEndedCallMeta: () => setEndedCallMeta(null),
        pendingGenderVote,
        clearPendingGenderVote: () => setPendingGenderVote(null),
        incomingFriendRequests,
        dismissFriendRequest,
        rejoinPrompt,
        videoUpgrade,
        requestVideo,
        respondVideo,
        acceptRejoin,
        declineRejoin,
      }}
    >
      {children}
      {showNotifPrompt && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            backdropFilter: 'blur(4px)',
          }}
        >
          <div
            style={{
              background: darkMode ? '#1a1a2e' : '#fff',
              borderRadius: '24px 24px 0 0',
              padding: '28px 24px 40px',
              maxWidth: 460,
              width: '100%',
              boxShadow: darkMode
                ? '0 -8px 48px rgba(0,0,0,0.55)'
                : '0 -8px 48px rgba(0,0,0,0.22)',
              animation: 'notifSheetUp 0.28s cubic-bezier(0.32,0.72,0,1)',
            }}
          >
            <div
              style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                background: darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)',
                margin: '0 auto 24px',
              }}
            />
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <div style={{ fontSize: 44, marginBottom: 14, lineHeight: 1 }}>🔔</div>
              <h3
                style={{
                  margin: 0,
                  fontSize: 20,
                  fontWeight: 800,
                  color: darkMode ? '#eeeef8' : '#120f2e',
                  fontFamily: '"Poppins", "Inter", system-ui, sans-serif',
                  letterSpacing: '-0.3px',
                }}
              >
                Allow Notifications
              </h3>
              <p
                style={{
                  margin: '10px 0 0',
                  fontSize: 13.5,
                  color: darkMode ? 'rgba(238,238,248,0.55)' : '#7c7caa',
                  lineHeight: 1.55,
                  fontFamily: '"Inter", system-ui, sans-serif',
                }}
              >
                Get notified when someone calls you back or sends you a message even when the app
                is in the background.
              </p>
            </div>
            <button
              onClick={_handleNotifAllow}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: 14,
                border: 'none',
                background: 'linear-gradient(135deg, #6d59d6, #4f46e5)',
                color: '#fff',
                fontWeight: 800,
                fontSize: 15,
                cursor: 'pointer',
                marginBottom: 10,
                fontFamily: '"Inter", system-ui, sans-serif',
                boxShadow: '0 6px 20px rgba(99,102,241,0.35)',
              }}
            >
              Allow Notifications
            </button>
            <button
              onClick={_handleNotifDecline}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: 14,
                color: darkMode ? 'rgba(238,238,248,0.55)' : '#7c7caa',
                border: `1px solid ${darkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(100, 90, 200, 0.15)'}`,
                background: 'transparent',
                cursor: 'pointer',
                fontSize: 14,
                fontFamily: '"Inter", system-ui, sans-serif',
                fontWeight: 500,
              }}
            >
              Not Now
            </button>
          </div>
          <style>{`@keyframes notifSheetUp { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }`}</style>
        </div>
      )}
    </CallContext.Provider>
  );
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}
