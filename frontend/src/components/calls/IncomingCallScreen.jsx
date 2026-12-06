import React, { useCallback, useEffect, useState } from 'react';
import { playRingtone, stopRingtone } from '../../utils/audioUnlock';
import { EARNER_RATE_LABELS } from '../../config/callConfig';
import { useRateCard, earnerRatePaise } from '../../utils/rateCard';
import styles from './IncomingCallScreen.module.css';
import { useTranslation } from 'react-i18next';
import CallStage from './CallStage';

const AUTO_CONNECT_SECS = 10;

const VideoIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" />
  </svg>
);

const AcceptIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.37 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.33 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
);

const DeclineIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true">
    <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.66-1.85.998.998 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
  </svg>
);

const FlagIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" />
  </svg>
);

const BlockIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
  </svg>
);

export default function IncomingCallScreen({
  incomingCall,
  acceptCall,
  declineCall,
  isEarner,
  earnerTier,
  onReport,
  onBlock,
  darkMode = false,
  me,
}) {
  const { t } = useTranslation();
  const rateCard = useRateCard();
  const [uiState, setUiState] = useState('incoming'); // 'incoming' | 'connecting' | 'declined' | 'error'

  // Play ringtone only in visible tabs (1a). Stop on any dismiss.
  useEffect(() => {
    if (uiState !== 'incoming') { stopRingtone(); return; }
    playRingtone();
    const onVis = () => {
      if (document.visibilityState === 'visible') playRingtone();
      else stopRingtone();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopRingtone();
    };
  }, [uiState]);

  const isVideo = incomingCall.callType === 'video';
  const kind = isVideo ? 'video' : 'audio';
  const callerName = incomingCall.mode === 'matchmaking' ? 'Random connect' : (incomingCall.callerName || 'Unknown caller');
  const disabled = uiState === 'connecting' || uiState === 'declined';
  const verified = incomingCall.isVerified === true;

  const earnRateLabel = earnerTier
    ? `₹${(earnerRatePaise(rateCard, earnerTier, kind) / 100).toFixed(2)}/min`
    : EARNER_RATE_LABELS[kind];

  const caller = { id: incomingCall.callerId, name: incomingCall.callerName, profile_picture: incomingCall.callerPicture };

  const handleAnswer = useCallback(async () => {
    if (disabled) return;
    setUiState('connecting');
    try { await acceptCall(); }
    catch { setUiState('error'); }
  }, [disabled, acceptCall]);

  const handleDecline = useCallback(() => {
    if (disabled) return;
    setUiState('declined');
    declineCall();
  }, [disabled, declineCall]);

  // A live earner already opted in by going live, so a matchmaking ring connects on its own after a short
  // preview; it must land before her ring window (ringDismissMs) closes. Direct calls still need Accept.
  // Only live earners receive matchmaking rings, so the ring mode alone decides (the stored user's gender can be stale).
  const autoConnect = incomingCall.mode === 'matchmaking';
  const autoSecs = (() => {
    const ringStart = incomingCall.receivedAt || Date.now();
    const msRemaining = (incomingCall.ringDismissMs ?? 15_000) - (Date.now() - ringStart);
    if (msRemaining <= 2000) return 0; // ring window already expired
    return Math.max(1, Math.min(AUTO_CONNECT_SECS, Math.floor(msRemaining / 1000) - 1));
  })();
  const [countdown, setCountdown] = useState(autoSecs);

  useEffect(() => {
    if (!autoConnect || uiState !== 'incoming') return;
    if (autoSecs === 0) return; // ring window expired — do not auto-connect
    if (countdown <= 0) { handleAnswer(); return; }
    const id = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(id);
  }, [autoConnect, uiState, countdown, handleAnswer, autoSecs]);

  const stageByState = {
    error: "Couldn't connect — check your mic and network",
    connecting: 'Connecting...',
    declined: 'Call declined',
    incoming: autoConnect
      ? `Matched · connecting automatically in ${countdown}s`
      : `Incoming ${kind} call${verified ? ' · Verified caller' : ''}`,
  };

  let acceptLabel = 'Accept';
  if (uiState === 'connecting') acceptLabel = 'Connecting...';
  else if (autoConnect) acceptLabel = `Connect now · ${countdown}s`;

  const primary = uiState === 'error'
    ? { label: 'Try again', tone: 'success', onClick: () => setUiState('incoming') }
    : {
        label: acceptLabel, tone: 'success', onClick: handleAnswer, disabled,
        ariaLabel: autoConnect ? `Connect now, connects automatically in ${countdown} seconds` : `Accept incoming ${kind} call`,
        icon: isVideo ? <VideoIcon /> : <AcceptIcon />,
      };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 3000 }}>
      <div role="status" aria-live="polite" aria-atomic="true" className={styles.srOnly}>
        Incoming {kind} call from {callerName}
      </div>
      <CallStage
        mode="incoming"
        darkMode={darkMode}
        surface={kind}
        me={me}
        peer={caller}
        peerAnonymousId={incomingCall.isAnonymous ? incomingCall.callId : undefined}
        peerLabel={callerName}
        title={autoConnect ? `You're matched with ${incomingCall.callerName || 'a caller'}` : `${callerName} is calling you`}
        stage={stageByState[uiState]}
        stageTone={uiState === 'error' ? 'danger' : verified ? 'success' : undefined}
        chips={isEarner ? [{ key: 'rate', tone: 'success', text: `You earn ${earnRateLabel}` }] : []}
        controls={[]}
        secondary={{ label: autoConnect ? 'Skip' : 'Decline', icon: <DeclineIcon />, onClick: handleDecline, disabled, ariaLabel: `Decline incoming ${kind} call` }}
        primary={primary}
      />
    </div>
  );
}
