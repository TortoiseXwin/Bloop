import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCall, RING_TIMEOUT_MS } from '../../context/CallContext';
import { useCoins } from '../../context/CoinsContext';
import { useWallet } from '../../context/WalletContext';
import { CALL_PRICING, PAYER_RATES } from '../../config/callConfig';
import { useRateCard, earnerRatePaise } from '../../utils/rateCard';
import { profileAPI, friendsAPI, safetyAPI, callsAPI } from '../../api';
import { useTranslation } from 'react-i18next';
import { useFollow } from '../../context/FollowContext';
import { useToast } from '../../context/ToastContext';
import UserAvatar from '../shared/UserAvatar';
import { getSocket } from '../../utils/socketManager';
import { unlockAudio, playRingback, stopRingtone } from '../../utils/audioUnlock';
import IncomingCallScreen from '../calls/IncomingCallScreen';
import CallStage, { Notice, ShellPill, PeerIntro, shellTokens, SignalBars } from '../calls/CallStage';
import { useSignalStrength } from '../../hooks/useSignalStrength';
import FaceGate from '../calls/FaceGate';
import { useFaceDetection } from '../../hooks/useFaceDetection';
import { createPortal } from 'react-dom';
import { useTheme } from '../../context/ThemeContext';
import InCallTopUpSheet from './InCallTopUpSheet';
import { PreferencesModal, getStoredPrefs, pushLivePrefs, PREF_LANGUAGES, PREF_CITIES, localitiesForCity } from '../../config/matchPrefs';
import { isEarnerGender } from '../../utils/genderAccent';
import { Ban, Flag, ShieldAlert, ChevronRight, ChevronLeft } from 'lucide-react';
import styles from './CallOverlay.module.css';

const CAN_SET_SINK = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

const ICON_MIC = <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" /></svg>;

const ICON_MIC_OFF = <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
  <line x1="1" y1="1" x2="23" y2="23" /><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" /><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
  <line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" /></svg>;

const ICON_SPEAKER = <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /></svg>;

const ICON_SPEAKER_MUTE = <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" /></svg>;

const ICON_EARPIECE = <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
  <path d="M3 18v-6a9 9 0 0 1 18 0v6" /><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" /></svg>;

const iconCamera = off => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h412-3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4" />{off && <line x1="1" y1="1" x2="23" y2="23" />}</svg>;

const ICON_HANGUP = <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C2.8 8.11 7.12 6 12 6s9.2 2.11 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.66-1.85.998.998 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" /></svg>;

export function RingingOutScreen({ activeCall, endCall, localStream, isVideo, isMuted, speakerMode, onToggleMute, onCycleSpeaker, onToggleCamera, showSpeaker = true, darkMode, me }) {
  const RING_TIMEOUT = (activeCall.ringTimeoutMs || RING_TIMEOUT_MS) / 1000;
  const ringingVideoRef = useRef(null);
  const [ringProgress, setRingProgress] = useState(0);
  const [ringStatus, setRingStatus] = useState(null); // null | { phase: 'busy' | 'searching', name }

  useEffect(() => {
    if (activeCall.status !== 'ringing') return;
    let cancelled = false;
    const startRingback = async () => {
      if (document.visibilityState !== 'visible') return;
      const unlocked = await unlockAudio();
      if (!cancelled && unlocked) playRingback();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') startRingback();
      else stopRingtone();
    };
    startRingback();
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('pointerdown', startRingback);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('pointerdown', startRingback);
      stopRingtone();
    };
  }, [activeCall.callId, activeCall.status]);

  useEffect(() => {
    if (ringingVideoRef.current && localStream) ringingVideoRef.current.srcObject = localStream;
  }, [localStream]);

  // Progress display only - CallContext owns the ring timeout, teardown and re-queue.
  useEffect(() => {
    const start = Date.now();
    const name = activeCall.isAnonymous ? 'This person' : (activeCall.peerName || 'This person');
    const isRandom = activeCall.mode === 'random';
    const busyThreshold = Math.min(3.6, RING_TIMEOUT * 0.6);
    const searchThreshold = Math.min(1.8, RING_TIMEOUT * 0.3);
    const tick = setInterval(() => {
      const elapsed = (Date.now() - start) / 1000;
      setRingProgress(Math.min(100, (elapsed / RING_TIMEOUT) * 100));
      const left = RING_TIMEOUT - elapsed;

      if (left <= searchThreshold && isRandom) setRingStatus({ phase: 'searching', name });
      else if (left <= busyThreshold) setRingStatus({ phase: 'busy', name });
      if (left <= 0) clearInterval(tick);
    }, 120);
    return () => clearInterval(tick);
  }, [activeCall.callId, RING_TIMEOUT]); // eslint-disable-line react-hooks/exhaustive-deps

  const peer = { id: activeCall.peerId, name: activeCall.peerName, profile_picture: activeCall.peerPicture };
  const name = activeCall.isAnonymous ? 'your match' : (activeCall.peerName || 'your match');
  const secsLeft = Math.max(0, Math.ceil(((100 - ringProgress) / 100) * RING_TIMEOUT));
  const ringing = activeCall.status === 'ringing';

  const stage = ringStatus?.phase === 'searching' ? 'Connecting you with the next best person...'
    : ringing ? `Ringing ${secsLeft}s` : 'Setting up a secure connection...';

  const controls = [
    {
      key: 'mute', label: isMuted ? 'Unmute' : 'Mute', icon: isMuted ? ICON_MIC_OFF : ICON_MIC, on: isMuted, onClick: onToggleMute,
      ariaLabel: isMuted ? 'Unmute microphone' : 'Mute microphone'
    },
    showSpeaker && {
      key: 'speaker', label: speakerMode === 'earpiece' ? 'Earpiece' : speakerMode === 'mute' ? 'Muted' : 'Speaker',
      icon: speakerMode === 'earpiece' ? ICON_EARPIECE : speakerMode === 'mute' ? ICON_SPEAKER_MUTE : ICON_SPEAKER, on: speakerMode !== 'speaker',
      onClick: onCycleSpeaker, ariaLabel: speakerMode === 'speaker' ? 'Switch to mute' : speakerMode === 'mute' ? 'Switch to earpiece' : 'Switch to speaker'
    },
    isVideo && {
      key: 'cam', label: 'Camera', icon: iconCamera(activeCall.isCameraOff), on: activeCall.isCameraOff, onClick: onToggleCamera,
      ariaLabel: activeCall.isCameraOff ? 'Turn camera on' : 'Turn camera off'
    },
  ].filter(Boolean);

  return (
    <CallStage
      mode="outgoing"
      darkMode={darkMode}
      surface={isVideo ? 'video' : 'audio'}
      me={me}
      peer={peer}
      peerAnonymousId={activeCall.isAnonymous ? activeCall.callId : undefined}
      peerLabel={ringing ? 'Ringing...' : 'Connecting...'}
      title={ringing ? `Calling ${name}` : `Connecting you with ${name}`}
      stage={stage}
      progress={ringing ? {
        value: ringProgress, label: ringStatus?.phase === 'busy' ? 'Finding you a new companion...' : 'Your companion is on the way...',
        onCancel: () => endCall(true), cancelLabel: 'Cancel call'
      } : undefined}
      meMuted={isMuted}
      localPreviewRef={isVideo && !activeCall.isCameraOff ? ringingVideoRef : undefined}
      controls={controls}
      primary={undefined}
    >
      {ringStatus?.phase === 'busy' && (
        <Notice
          darkMode={darkMode}
          tone="warn"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
            aria-hidden><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>}
          title={`${ringStatus.name} is busy right now`}
          text="Looking for someone else for you..."
        />
      )}
    </CallStage>
  );
}

const IN_CALL_REPORT_REASONS = ['harassment', 'inappropriate', 'scam', 'spam', 'fake_profile', 'other'];

export function CallSafetyModal({ peerName, onBlock, onReport, onBlockAndReport, onCancel, busy, callEnded = false }) {
  const { t } = useTranslation();
  // 'choose' | 'report' | 'blockAndReport' | 'confirmBlock'
  const [phase, setPhase] = useState('choose');
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');

  const reasonLabels = {
    harassment: t('profile.report.reasons.harassment', 'Harassment'),
    inappropriate: t('profile.report.reasons.inappropriate', 'Inappropriate content'),
    scam: t('profile.report.reasons.scam', 'Scam or fraud'),
    spam: t('profile.report.reasons.spam', 'Spam'),
    fake_profile: t('profile.report.reasons.fake_profile', 'Fake profile'),
    other: t('profile.report.reasons.other', 'Other'),
  };

  const handleSubmitReport = (e) => {
    e.preventDefault();
    if (!reason || busy) return;
    if (phase === 'report') onReport(reason, details.trim());
    else onBlockAndReport(reason, details.trim());
  };

  return (
    <div className={styles.safetyBackdrop} style={callEnded ? { '--co-text': '#e2e8f0' } : undefined} onClick={busy ? undefined : onCancel}>
      <div className={styles.safetySheet} role="dialog" aria-modal="true" aria-labelledby="call-safety-title"
        aria-describedby="call-safety-description" aria-busy={busy} onClick={e => e.stopPropagation()}>
        <div className={styles.safetyHandle} aria-hidden="true" />
        {phase === 'choose' && (
          <>
            <div className={styles.safetyHeader}>
              <span className={styles.safetyHeaderIcon}><ShieldAlert size={24} aria-hidden="true" /></span>
              <div>
                <h2 id="call-safety-title" className={styles.safetyTitle}>
                  {t('block.reportOrBlock', 'Report or block caller')}
                </h2>
                <p id="call-safety-description" className={styles.safetyDescription}>
                  {peerName || t('block.thisUser')}
                </p>
              </div>
            </div>

            <div className={styles.safetyOptions}>
              <button type="button" onClick={() => setPhase('report')} disabled={busy}
                className={`${styles.safetyOption} ${styles.safetyReport}`}>
                <span className={styles.safetyOptionIcon}><Flag size={20} aria-hidden="true" /></span>
                <span className={styles.safetyOptionCopy}>
                  <strong>{t('profile.actions.report', 'Report')}</strong>
                  <span>{callEnded ? 'Flag this caller for review' : 'Flag without ending the call'}</span>
                </span>
                <ChevronRight size={18} className={styles.safetyChevron} aria-hidden="true" />
              </button>

              <button type="button" onClick={() => setPhase('confirmBlock')} disabled={busy} className={styles.safetyOption}>
                <span className={styles.safetyOptionIcon}><Ban size={20} aria-hidden="true" /></span>
                <span className={styles.safetyOptionCopy}>
                  <strong>{t('block.block', 'Block')}</strong>
                  <span>{callEnded ? 'Block this person from contacting you' : 'End the call and block this person'}</span>
                </span>
                <ChevronRight size={18} className={styles.safetyChevron} aria-hidden="true" />
              </button>

              <button type="button" onClick={() => setPhase('blockAndReport')} disabled={busy}
                className={`${styles.safetyOption} ${styles.safetyCombined}`}>
                <span className={styles.safetyOptionIcon}><ShieldAlert size={20} aria-hidden="true" /></span>
                <span className={styles.safetyOptionCopy}>
                  <strong>{t('profile.actions.blockAndReport', 'Block & report')}</strong>
                  <span>{callEnded ? 'Block and flag for review' : 'End call, block, and flag for review'}</span>
                </span>
                <ChevronRight size={18} className={styles.safetyChevron} aria-hidden="true" />
              </button>
            </div>

            <button type="button" onClick={onCancel} disabled={busy} className={styles.safetyCancel}>
              {t('common.cancel')}
            </button>
          </>
        )}

        {phase === 'confirmBlock' && (
          <>
            <button type="button" disabled={busy} className={styles.safetyBack}
              onClick={() => setPhase('choose')}>
              <ChevronLeft size={16} aria-hidden="true" />
              {t('common.back', 'Back')}
            </button>
            <div className={styles.safetyHeader}>
              <span className={styles.safetyHeaderIcon} style={{
                color: '#f87171',
                background: 'rgba(248,113,113,.12)', border: '1px solid rgba(248,113,113,.25)', boxShadow: '0 0 0 6px rgba(248,113,113,.07)'
              }}>
                <Ban size={22} aria-hidden="true" />
              </span>
              <div>
                <h2 id="call-safety-title" className={styles.safetyTitle}>Block {peerName || 'this person'}?</h2>
                <p className={styles.safetyDescription} style={{ margin: '5px 0 0' }}>
                  {callEnded ? "You won't see each other again." : "The call will end and you won't see each other again."}
                </p>
              </div>
            </div>

            <div className={styles.safetyActions}>
              <button type="button" onClick={() => setPhase('choose')} disabled={busy} className={styles.safetyCancel} style={{ margin: 0, flex: 1, width: 'auto' }}>
                Cancel
              </button>
              <button type="button" onClick={onBlock} disabled={busy} className={styles.safetySubmit} style={{ flex: 2 }}>
                {busy ? 'Blocking...' : 'Yes, block'}
              </button>
            </div>
          </>
        )}

        {(phase === 'report' || phase === 'blockAndReport') && (
          <form onSubmit={handleSubmitReport}>
            <button type="button" disabled={busy} className={styles.safetyBack}
              onClick={() => { setPhase('choose'); setReason(''); setDetails(''); }}>
              <ChevronLeft size={16} aria-hidden="true" />
              {t('common.back', 'Back')}
            </button>
            <h2 id="call-safety-title" className={styles.safetyTitle} style={{ marginBottom: 6 }}>
              {phase === 'blockAndReport' ? 'Block & report' : 'Report'} {peerName ? `${peerName}` : ''}
            </h2>
            <p id="call-safety-description" className={styles.safetyDescription} style={{ margin: '0 0 20px' }}>
              {phase === 'blockAndReport'
                ? (callEnded ? "They'll be blocked, and your report will be reviewed." : "The call will end, they'll be blocked, and your report will be reviewed.")
                : (callEnded ? 'Your report will be reviewed.' : 'Your report will be reviewed. The call continues.')}
            </p>

            <div className={styles.safetyReasons} role="radiogroup" aria-labelledby="call-safety-title">
              {IN_CALL_REPORT_REASONS.map(r => (
                <label key={r} className={`${styles.safetyReason} ${reason === r ? styles.safetyReasonSelected : ''}`}>
                  <input type="radio" name="call-report-reason" value={r} checked={reason === r}
                    disabled={busy} onChange={() => setReason(r)} />
                  {reasonLabels[r]}
                </label>
              ))}
            </div>

            <textarea
              value={details} maxLength={500} disabled={busy} onChange={e => setDetails(e.target.value)}
              placeholder={t('profile.report.detailsPlaceholder', 'Optional details...')}
              aria-label={t('profile.report.details', 'Optional details')} className={styles.safetyDetails}
            />

            <div className={styles.safetyActions}>
              <button type="button" onClick={onCancel} disabled={busy} className={styles.safetyCancel}>
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={!reason || busy} className={styles.safetySubmit}>
                {busy ? 'Sending...' : phase === 'blockAndReport' ? 'Block & report' : 'Send report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function formatTime(secs) {
  secs = Math.max(0, Math.floor(secs));
  if (secs >= 3600) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  }
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

const BRAND_ROSE = '#f43f5e';
const PURPOSE_OPTS = ['Friends', 'Casual', 'Love', 'Exploring'];
const VIBE_OPTS = ['Exploring', 'Playful', 'Hyped', 'Lonely'];
const POPULAR_LANGS = ['Any', 'Hindi', 'English', 'Telugu', 'Tamil', 'Kannada', 'Bengali', 'Marathi', 'Punjabi'];
const POPULAR_CITIES = ['Anywhere', 'Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Chennai', 'Pune', 'Kolkata', 'Ahmedabad'];

/* Popup rendered in a portal, centred over the sheet */
function FieldPopup({ fieldKey, draft, darkMode, onPick, onToggleLocality, onClose }) {
  const [search, setSearch] = React.useState('');
  const dm = darkMode;
  const ink = dm ? '#f1f5f9' : '#0f172a';
  const sub = dm ? 'rgba(148,163,184,0.85)' : '#64748b';
  const bg = dm ? '#1e1e2e' : '#ffffff';
  const fill = dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
  const line = dm ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  const muted = dm ? 'rgba(255,255,255,0.4)' : 'rgba(15,23,42,0.42)';
  const acc = BRAND_ROSE;
  const accL = dm ? 'rgba(244,63,94,0.18)' : 'rgba(244,63,94,0.09)';
  const locs = Array.isArray(draft.localities) ? draft.localities : [];

  const checkIco = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="3" strokeLinecap="round" aria-hidden><polyline points="20 6 9 17 4 12" /></svg>;

  React.useEffect(() => {
    const fn = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', fn);
    return () => document.removeEventListener('keydown', fn);
  }, [onClose]);

  const title = { language: 'Language', city: 'City', locality: 'Locality', purpose: 'Purpose', vibe: 'Vibe' }[fieldKey];

  /* Pills for Purpose / Vibe */
  if (fieldKey === 'purpose' || fieldKey === 'vibe') {
    const opts = fieldKey === 'purpose' ? PURPOSE_OPTS : VIBE_OPTS;
    const cur = fieldKey === 'purpose' ? draft.purpose : draft.mood;
    const labels = fieldKey === 'purpose'
      ? { Friends: 'Friends', Casual: 'Casual', Love: 'Romance', Exploring: 'Open to anything' }
      : { Exploring: 'Any vibe', Playful: 'Playful', Hyped: 'Hyped', Lonely: 'Lonely' };
    return createPortal(
      <>
        <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 4200, background: 'rgba(0,0,0,0.3)' }} />
        <div role="dialog" aria-label={title} style={{
          position: 'fixed', left: 24, right: 24, top: '50%', transform: 'translateY(-50%)',
          zIndex: 4201, borderRadius: 18, background: bg, boxShadow: dm ? '0 20px 56px rgba(0,0,0,0.65)' : '0 20px 56px rgba(0,0,0,0.22)',
          padding: '16px 16px 18px', animation: 'csMsgIn .18s ease-out both'
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: acc, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 12 }}>{title}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {opts.map(o => {
              const sel = cur === o;
              return (
                <button key={o} onClick={() => onPick(fieldKey === 'purpose' ? 'purpose' : 'mood', o)}
                  style={{
                    flex: '1 1 calc(50% - 4px)', padding: '9px 8px', borderRadius: 12, border: `1.5px solid ${sel ? acc : line}`,
                    background: sel ? acc : fill, color: sel ? '#fff' : sub, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s'
                  }}>
                  {labels[o] || o}
                </button>
              );
            })}
          </div>
        </div>
      </>,
      document.body
    );
  }

  /* Searchable list for Language / City / Locality */
  const isLocality = fieldKey === 'locality';
  let allOpts = [];
  if (fieldKey === 'language') allOpts = PREF_LANGUAGES;
  else if (fieldKey === 'city') allOpts = PREF_CITIES;
  else if (isLocality) allOpts = localitiesForCity(draft.city);

  const q = search.trim().toLowerCase();
  const filtered = q ? allOpts.filter(o => o.toLowerCase().includes(q)) : allOpts;
  const popular = fieldKey === 'language' ? POPULAR_LANGS : fieldKey === 'city' ? POPULAR_CITIES : [];
  const display = q ? filtered : (popular.length ? popular : filtered);
  const rest = !q && popular.length ? filtered.filter(o => !popular.includes(o)) : [];
  const cur = isLocality ? locs : (fieldKey === 'language' ? draft.language : draft.city);

  return createPortal(
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 4200, background: 'rgba(0,0,0,0.3)' }} />
      <div role="dialog" aria-label={title} style={{
        position: 'fixed', left: 24, right: 24, top: '50%', transform: 'translateY(-50%)',
        zIndex: 4201, borderRadius: 18, background: bg, boxShadow: dm ? '0 20px 56px rgba(0,0,0,0.65)' : '0 20px 56px rgba(0,0,0,0.22)',
        overflow: 'hidden', animation: 'csMsgIn .18s ease-out both', display: 'flex', flexDirection: 'column', maxHeight: '60vh'
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px 8px', flexShrink: 0 }}>
          <span style={{ flex: 1, fontSize: 11, fontWeight: 800, color: acc, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{title}</span>
          <button onClick={onClose} aria-label="Close" style={{
            width: 26, height: 26, borderRadius: '50%', border: 'none', background: fill,
            color: sub, cursor: 'pointer', display: 'grid', placeItems: 'center'
          }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
        {/* Search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '5px 14px', borderBottom: `1px solid ${line}`, flexShrink: 0 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={muted} strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
          <input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder={`Search ${title.toLowerCase()}`}
            style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 13, color: ink, fontFamily: 'inherit' }} />
          {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: muted, padding: 0, display: 'grid', placeItems: 'center' }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>}
        </div>
        {/* List */}
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {display.map(o => {
            const sel = isLocality ? locs.includes(o) : cur === o;
            return (
              <button key={o} onClick={() => isLocality ? onToggleLocality(o) : onPick(fieldKey, o)}
                style={{ display: 'flex', alignItems: 'center', width: '100%', padding: '10px 14px', border: 'none', background: sel ? accL : 'transparent', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', gap: 8 }}>
                <span style={{ flex: 1, fontSize: 13, fontWeight: sel ? 700 : 400, color: sel ? acc : ink }}>{o}</span>
                {sel && <span style={{ width: 18, height: 18, borderRadius: '50%', background: acc, display: 'grid', placeItems: 'center', flexShrink: 0, color: '#fff' }}>{checkIco}</span>}
              </button>
            );
          })}
          {rest.length > 0 && <>
            <div style={{ padding: '6px 14px 2px', fontSize: 10, fontWeight: 700, color: muted, letterSpacing: '0.06em', textTransform: 'uppercase' }}>All</div>
            {rest.map(o => {
              const sel = isLocality ? locs.includes(o) : cur === o;
              return (
                <button key={o} onClick={() => isLocality ? onToggleLocality(o) : onPick(fieldKey, o)}
                  style={{ display: 'flex', alignItems: 'center', width: '100%', padding: '10px 14px', border: 'none', background: sel ? accL : 'transparent', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', gap: 8 }}>
                  <span style={{ flex: 1, fontSize: 13, fontWeight: sel ? 700 : 400, color: sel ? acc : ink }}>{o}</span>
                  {sel && <span style={{ width: 18, height: 18, borderRadius: '50%', background: acc, display: 'grid', placeItems: 'center', flexShrink: 0, color: '#fff' }}>{checkIco}</span>}
                </button>
              );
            })}
          </>}
          {filtered.length === 0 && <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: sub }}>No results</div>}
        </div>
      </div>
    </>,
    document.body
  );
}

function MatchingOnSheet({ prefs, darkMode, onClose, onEdit }) {
  const [openField, setOpenField] = React.useState(null);
  const [draft, setDraft] = React.useState(prefs || {});
  const dm = darkMode;
  const ink = dm ? '#f1f5f9' : '#0f172a';
  const sub = dm ? 'rgba(148,163,184,0.85)' : '#64748b';
  const bg = dm ? '#1a1a2e' : '#ffffff';
  const fill = dm ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)';
  const line = dm ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  const muted = dm ? 'rgba(255,255,255,0.4)' : 'rgba(15,23,42,0.42)';
  const acc = BRAND_ROSE;

  const commit = next => { setDraft(next); onEdit(next); };

  const handlePick = (field, val) => {
    commit({ ...draft, [field]: val });
    setOpenField(null);
  };

  const handleToggleLocality = loc => {
    const cur = Array.isArray(draft.localities) ? draft.localities : [];
    commit({ ...draft, localities: cur.includes(loc) ? cur.filter(l => l !== loc) : [...cur, loc] });
  };

  React.useEffect(() => {
    if (openField) return; // let FieldPopup handle Escape
    const fn = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', fn);
    return () => document.removeEventListener('keydown', fn);
  }, [openField, onClose]);

  const chips = [
    { key: 'language', k: 'Language', v: draft.language && draft.language !== 'Any' ? draft.language : 'Any language', any: !draft.language || draft.language === 'Any' },
    { key: 'purpose', k: 'Purpose', v: draft.purpose && !['Exploring', 'Any'].includes(draft.purpose) ? draft.purpose : 'Open to anything', any: !draft.purpose || ['Exploring', 'Any'].includes(draft.purpose) },
    { key: 'vibe', k: 'Vibe', v: draft.mood && draft.mood !== 'Exploring' ? draft.mood : 'Any vibe', any: !draft.mood || draft.mood === 'Exploring' },
  ];

  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 4100, background: dm ? 'rgba(0,0,0,0.55)' : 'rgba(15,15,30,0.38)', backdropFilter: 'blur(2px)' }} />
      <div role="dialog" aria-label="Your search preferences" style={{
        position: 'fixed', left: 16, right: 16, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
        zIndex: 4101, borderRadius: 20, background: bg,
        boxShadow: dm ? '0 24px 64px rgba(0,0,0,0.65)' : '0 24px 64px rgba(0,0,0,0.22)',
        animation: 'csMsgIn .22s cubic-bezier(0.22,1,0.36,1) both',
        padding: '14px 16px 18px',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={acc} strokeWidth="2.4" strokeLinecap="round" aria-hidden>
            <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="17" x2="20" y2="17" />
            <circle cx="9" cy="7" r="2.2" fill={acc} /><circle cx="15" cy="17" r="2.2" fill={acc} />
          </svg>
          <span style={{ fontSize: 10.5, fontWeight: 800, color: acc, letterSpacing: '0.08em', textTransform: 'uppercase', flex: 1 }}>Matching on</span>
          <button onClick={onClose} aria-label="Close" style={{ width: 26, height: 26, borderRadius: '50%', border: 'none', background: fill, color: sub, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>

        {/* Chip grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 14px', marginBottom: 10 }}>
          {chips.map(c => (
            <button key={c.key} onClick={() => setOpenField(c.key)}
              style={{
                minWidth: 0, paddingLeft: 10, paddingRight: 6, paddingTop: 6, paddingBottom: 6, borderLeft: `2px solid ${c.any ? line : `${acc}66`}`, border: `1px solid ${line}`,
                borderLeftWidth: 2, borderLeftColor: c.any ? line : `${acc}66`, borderRadius: 10, background: fill, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between'
              }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10, fontWeight: 600, color: muted }}>{c.k}</div>
                <div style={{ fontSize: 12.5, fontWeight: c.any ? 500 : 700, color: c.any ? sub : ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.v}</div>
              </div>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={muted} strokeWidth="2.6" strokeLinecap="round" style={{ flexShrink: 0, marginLeft: 4 }} aria-hidden><polyline points="6 9 12 15 18 9" /></svg>
            </button>
          ))}
        </div>
        <div style={{ fontSize: 10.5, color: sub, lineHeight: 1.45 }}>Changes apply from your next call.</div>
      </div>
      {openField && (
        <FieldPopup
          fieldKey={openField}
          draft={draft}
          darkMode={darkMode}
          onPick={handlePick}
          onToggleLocality={handleToggleLocality}
          onClose={() => setOpenField(null)}
        />
      )}
    </>
  );
}

export default function CallOverlay() {
  const navigate = useNavigate();
  const { activeCall, incomingCall, remoteStream, localStream, callPhase, acceptCall, declineCall, endCall, blockAndEndCall,
    toggleMute, toggleCamera, peerFaceVisible, reportFaceVisible, connectionQuality, incomingFriendRequests, dismissFriendRequest, rejoinPrompt, acceptRejoin, declineRejoin, videoUpgrade, requestVideo, respondVideo } = useCall();
  const { balance } = useCoins();
  const { earnerTier } = useWallet();
  const { t } = useTranslation();
  const toast = useToast();
  const { isFollowing, toggleFollow } = useFollow();
  const { level: signalLevel, ms: signalMs } = useSignalStrength();
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const [endSummary, setEndSummary] = useState(null);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [showPrefsSheet, setShowPrefsSheet] = useState(false);
  const [livePrefs, setLivePrefs] = useState(() => getStoredPrefs());
  const [blocking, setBlocking] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const { darkMode } = useTheme();
  const [inCallFriendReq, setInCallFriendReq] = useState(null);
  const [photoUnlockPrompt, setPhotoUnlockPrompt] = useState(null); // { callId, photoId, payerName }
  const [photoUnlockPending, setPhotoUnlockPending] = useState(false);
  const overlayRef = useRef(null);
  const [speakerMode, setSpeakerMode] = useState('speaker'); // 'speaker' | 'mute' | 'earpiece'
  const [friendReqState, setFriendReqState] = useState('idle');
  const [peerProfile, setPeerProfile] = useState(null);
  const [warnDismissed, setWarnDismissed] = useState({ safeMode: false, blockHist: false, funMode: false });
  const [faceDetectToast, setFaceDetectToast] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [videoUpgradeNudge, setVideoUpgradeNudge] = useState(false);
  const videoNudgeTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(videoNudgeTimerRef.current), []);

  const callIsActive = activeCall?.status === 'active';
  const isVideoCall = activeCall?.callType === 'video';

  const [controlsVisible, setControlsVisible] = useState(true);
  const controlsHideTimerRef = useRef(null);
  useEffect(() => {
    if (!isVideoCall || !callIsActive) {
      setControlsVisible(true);
      clearTimeout(controlsHideTimerRef.current);
      return;
    }
    clearTimeout(controlsHideTimerRef.current);
    controlsHideTimerRef.current = setTimeout(() => setControlsVisible(false), 2000);
    return () => clearTimeout(controlsHideTimerRef.current);
  }, [isVideoCall, callIsActive]);

  const handleVideoTap = useCallback(() => {
    if (!isVideoCall) return;
    setControlsVisible(true);
    clearTimeout(controlsHideTimerRef.current);
    controlsHideTimerRef.current = setTimeout(() => setControlsVisible(false), 2000);
  }, [isVideoCall]);

  const callKey = activeCall?.callId ?? incomingCall?.callId;
  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, [callKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const isEarner = isEarnerGender(currentUser.gender);

  const [callCautionDismissed, setCallCautionDismissed] = useState(() => { try { return !!sessionStorage.getItem('call_caution_dismissed'); } catch { return false; } });
  const rateCard = useRateCard();
  const paisePerMin = earnerRatePaise(rateCard, earnerTier, activeCall?.callType === 'video' ? 'video' : 'audio');
  const promoSecsForEarner = activeCall?.promoSecs ?? 0;
  const billableElapsed = Math.max(0, (activeCall?.secondsElapsed || 0) - promoSecsForEarner);
  const paiseEarned = isEarner && activeCall
    ? Math.floor(billableElapsed / 60) * paisePerMin
    : 0;

  // The connected-call video elements mount only once the call is active, so re-attach on that change too.
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
  }, [remoteStream, callIsActive]);
  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream, callIsActive]);
  useEffect(() => {
    if (remoteAudioRef.current && remoteStream && !isVideoCall) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, isVideoCall]);

  // Mobile browsers pause media when the tab is backgrounded and may block autoplay: resume on
  // return / first tap, and tell the user once instead of leaving a silent call.
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const playBlockedToastRef = useRef(false);
  useEffect(() => {
    if (!remoteStream) return undefined;
    const resume = () => {
      [remoteAudioRef.current, remoteVideoRef.current].forEach(el => {
        if (!el || !el.srcObject || !el.paused) return;
        el.play().catch(err => {
          if (err?.name === 'NotAllowedError' && !playBlockedToastRef.current) {
            playBlockedToastRef.current = true;
            toastRef.current.info('Tap the screen to turn on call sound');
          }
        });
      });
    };
    resume();
    const onVis = () => { if (document.visibilityState === 'visible') resume(); };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('pointerdown', resume);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('pointerdown', resume);
    };
  }, [remoteStream, callIsActive, isVideoCall]);

  useEffect(() => {
    if (!CAN_SET_SINK || !activeCall) return;
    const el = isVideoCall ? remoteVideoRef.current : remoteAudioRef.current;
    if (!el) return;
    let cancelled = false;
    navigator.mediaDevices?.enumerateDevices?.().then(devices => {
      if (cancelled) return;
      const outs = devices.filter(d => d.kind === 'audiooutput');
      let pick;
      if (speakerMode === 'earpiece') {
        pick = outs.find(d => /earpiece|receiver|communications|headset|headphone/i.test(d.label));
      } else if (speakerMode === 'mute') {
        if (el.muted !== undefined) el.muted = true;
        return;
      } else {
        if (el.muted) el.muted = false;
        pick = outs.find(d => /speaker/i.test(d.label)) || outs.find(d => d.deviceId === 'default');
      }
      if (pick) el.setSinkId(pick.deviceId).catch(() => { });
    }).catch(() => { });
    return () => { cancelled = true; };
  }, [speakerMode, isVideoCall, remoteStream, activeCall?.callId, callIsActive]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-end the call if the network connection doesn't recover within 30 s.
  // Billing runs against server elapsed time; ending sooner limits dead-time charges.
  const reconnectEndTimerRef = useRef(null);
  useEffect(() => {
    clearTimeout(reconnectEndTimerRef.current);
    if (activeCall?.status === 'reconnecting') {
      reconnectEndTimerRef.current = setTimeout(() => { endCall(true); }, 30_000);
    }
    return () => clearTimeout(reconnectEndTimerRef.current);
  }, [activeCall?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const { faceDetected, toastPending: faceDetectToastPending, clearToast: clearFaceDetectToast } = useFaceDetection({
    videoRef: localVideoRef,
    enabled: isVideoCall && !!activeCall,
  });

  useEffect(() => {
    if (isVideoCall && activeCall) reportFaceVisible(faceDetected);
  }, [faceDetected, isVideoCall, activeCall, reportFaceVisible]);

  useEffect(() => {
    if (!faceDetectToastPending) return;
    clearFaceDetectToast();
    setFaceDetectToast(true);
    const t = setTimeout(() => setFaceDetectToast(false), 4000);
    return () => clearTimeout(t);
  }, [faceDetectToastPending]);

  // One AudioContext for both speaking meters, sampled at 10 Hz. Booleans only change on speech
  // start/stop, so the call screen re-renders a few times a second instead of every frame.
  useEffect(() => {
    if (activeCall?.status !== 'active' || (!remoteStream && !localStream)) {
      setRemoteSpeaking(false); setLocalSpeaking(false); return;
    }
    let ctx, id;
    try {
      ctx = new AudioContext();
      const meter = stream => {
        if (!stream?.getAudioTracks().length) return null;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        return () => { analyser.getByteFrequencyData(data); return data.reduce((a, b) => a + b, 0) / data.length; };
      };
      const remote = meter(remoteStream);
      const local = activeCall?.isMuted ? null : meter(localStream);
      id = setInterval(() => {
        setRemoteSpeaking(remote ? remote() > 8 : false);
        setLocalSpeaking(local ? local() > 1 : false);
      }, 100);
    } catch { /* AudioContext unavailable - meters stay off */ }
    return () => { clearInterval(id); ctx?.close(); };
  }, [remoteStream, localStream, activeCall?.status, activeCall?.isMuted]);

  useEffect(() => {
    if (!activeCall?.peerId || activeCall.isAnonymous) return;
    setPeerProfile(null);
    setWarnDismissed({ safeMode: false, blockHist: false, funMode: false });
    profileAPI.getUser(activeCall.peerId)
      .then(r => setPeerProfile(r.data.profile))
      .catch(() => { });
  }, [activeCall?.peerId]);

  useEffect(() => {
    if (!activeCall?.peerId || activeCall.isAnonymous) return;
    clearTimeout(friendErrTimerRef.current);
    setFriendReqState('idle');
    let cancelled = false;
    Promise.allSettled([
      friendsAPI.getFriends?.(),
      friendsAPI.getSentRequests?.(),
    ]).then(([friendsRes, sentRes]) => {
      if (cancelled) return;
      const friends = friendsRes.status === 'fulfilled' ? (friendsRes.value?.data?.friends ?? []) : [];
      const sent = sentRes.status === 'fulfilled' ? (sentRes.value?.data?.requests ?? []) : [];
      if (friends.some(f => String(f.id) === String(activeCall.peerId) || String(f.friend_id) === String(activeCall.peerId))) {
        setFriendReqState('already');
      } else if (sent.some(r => String(r.receiver_id) === String(activeCall.peerId))) {
        setFriendReqState('sent');
      }
    });
    return () => {
      cancelled = true;
      clearTimeout(friendErrTimerRef.current);
    };
  }, [activeCall?.peerId]);

  const handleBlock = useCallback(async () => {
    if (!activeCall) return;
    setBlocking(true);
    setSafetyBusy(true);
    if (isEarner && paiseEarned > 0) {
      setEndSummary({ earned: paiseEarned });
      setTimeout(() => setEndSummary(null), 2500);
    }
    const peerName = activeCall.peerName;
    const ok = await blockAndEndCall(activeCall.peerId);
    setBlocking(false);
    setSafetyBusy(false);
    setShowBlockModal(false);
    if (ok) toast.success(t('block.blocked', { name: peerName || t('block.thisUser') }));
    else toast.error(t('block.failedEnded'));
  }, [activeCall, blockAndEndCall, isEarner, paiseEarned, t, toast]);

  const handleReport = useCallback(async (reason, details) => {
    if (!activeCall?.peerId) return;
    setSafetyBusy(true);
    try {
      await safetyAPI.report({ reportedUserId: activeCall.peerId, reason, category: 'in_call', description: details || undefined });
      toast.success(t('profile.report.sent', 'Report sent'));
    } catch (err) {
      const already = err?.response?.status === 409;
      toast.error(already ? t('profile.report.already', 'Already reported') : t('profile.report.failed', 'Could not send report'));
    } finally {
      setSafetyBusy(false);
      setShowBlockModal(false);
    }
  }, [activeCall, t, toast]);

  const handleBlockAndReport = useCallback(async (reason, details) => {
    if (!activeCall?.peerId) return;
    setSafetyBusy(true);
    if (isEarner && paiseEarned > 0) {
      setEndSummary({ earned: paiseEarned });
      setTimeout(() => setEndSummary(null), 2500);
    }
    const peerName = activeCall.peerName;
    const [blockOk] = await Promise.allSettled([
      blockAndEndCall(activeCall.peerId),
      safetyAPI.report({ reportedUserId: activeCall.peerId, reason, category: 'in_call', description: details || undefined }).catch(() => { }),
    ]);
    setSafetyBusy(false);
    setShowBlockModal(false);
    if (blockOk.value) toast.success(t('block.blocked', { name: peerName || t('block.thisUser') }));
    else toast.error(t('block.failedEnded'));
  }, [activeCall, blockAndEndCall, isEarner, paiseEarned, t, toast]);

  const isActive = activeCall?.status === 'active';
  const [blockerState, setBlockerState] = useState('unblocked'); // 'unblocked' | 'blocked'

  // Ending a connected call is only offered from this prompt: the back gesture on phones, Escape on desktop.
  useEffect(() => {
    if (!activeCall) { setBlockerState('unblocked'); return; }
    // Push a sentinel entry so the back gesture fires popstate instead of navigating away.
    window.history.pushState(null, '', window.location.href);
    const handlePopState = () => {
      // Restore sentinel immediately so another back press can be caught.
      window.history.pushState(null, '', window.location.href);
      setBlockerState('blocked');
    };
    const handleKey = e => {
      if (e.key !== 'Escape') return;
      setBlockerState(s => (s === 'blocked' ? 'unblocked' : 'blocked'));
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKey);
    };
  }, [!!activeCall]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocker = {
    state: blockerState,
    reset: useCallback(() => setBlockerState('unblocked'), []),
  };

  useEffect(() => {
    if (!activeCall) return;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = 'You are currently on a call. If you leave, the call will end.';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [!!activeCall]); // eslint-disable-line react-hooks/exhaustive-deps

  const isFavored = !!activeCall?.peerId && isFollowing(activeCall.peerId);
  // Server's locked rate (call:billing info) when known; the client constant only until it arrives.
  const coinsPerMin = activeCall?.rateCoinsPerMin
    || (activeCall?.callType === 'video' ? PAYER_RATES.VIDEO_PER_MIN : PAYER_RATES.AUDIO_PER_MIN);
  const callPromoSecs = activeCall?.promoSecs ?? 0;
  let payerRemainSecs = null;
  if (!isEarner && activeCall && callPhase === 'paid') {
    const elapsed = activeCall.secondsElapsed || 0;
    const exhaustAt = activeCall.billingExhaustAt ?? (activeCall.billingEndsAt ? activeCall.billingEndsAt - 30_000 : null);
    if (exhaustAt) {
      payerRemainSecs = Math.max(0, Math.round((exhaustAt - Date.now()) / 1000));
    } else {
      const paidElapsed = Math.max(0, elapsed - callPromoSecs);
      const spent = Math.ceil(paidElapsed / 60) * coinsPerMin;
      payerRemainSecs = Math.max(0, Math.round(((balance - spent) / coinsPerMin) * 60));
    }
  }
  const isLowBalance = payerRemainSecs !== null && payerRemainSecs < 180;
  const autoTopUpShownFor = useRef(null);
  const topUpCallKey = activeCall?.callId ?? activeCall?.id ?? null;
  useEffect(() => {
    if (payerRemainSecs === null || payerRemainSecs > 90 || !topUpCallKey) return;
    if (autoTopUpShownFor.current === topUpCallKey) return;
    autoTopUpShownFor.current = topUpCallKey;
    setTopUpOpen(true);
  }, [payerRemainSecs, topUpCallKey]);

  const peer = activeCall
    ? { id: activeCall.peerId, name: activeCall.peerName, profile_picture: activeCall.peerPicture }
    : null;

  const showBlockHistWarn = isEarner && (Number(peerProfile?.times_blocked) || 0) > 0 && !warnDismissed.blockHist;
  const friendErrTimerRef = useRef(null);
  const handleAddFriend = useCallback(async (e) => {
    e.stopPropagation();
    if (friendReqState === 'sending' || friendReqState === 'sent' || friendReqState === 'already') return;
    clearTimeout(friendErrTimerRef.current);
    setFriendReqState('sending');
    try {
      await friendsAPI.sendRequest(activeCall.peerId);
      setFriendReqState('sent');
    } catch (err) {
      const status = err?.response?.status;
      if (status === 409) {
        setFriendReqState('already');
      } else {
        setFriendReqState('error');
        // Auto-clear error so the button resets if the user ignores it
        friendErrTimerRef.current = setTimeout(
          () => setFriendReqState(s => s === 'error' ? 'idle' : s),
          8000
        );
      }
    }
  }, [activeCall?.peerId, friendReqState]);

  const [friendReqPending, setFriendReqPending] = useState(null); // 'accepting' | 'declining' | null

  const respondPhotoUnlock = useCallback((approved) => {
    if (!photoUnlockPrompt || photoUnlockPending) return;
    setPhotoUnlockPending(true);
    getSocket()?.emit('photo:unlock_respond', { callId: photoUnlockPrompt.callId, photoId: photoUnlockPrompt.photoId, approved });
    setPhotoUnlockPrompt(null);
    setPhotoUnlockPending(false);
  }, [photoUnlockPrompt, photoUnlockPending]);

  const handleAcceptFriendReq = useCallback(async () => {
    if (!inCallFriendReq || friendReqPending) return;
    const saved = inCallFriendReq;
    setFriendReqPending('accepting');
    try {
      await friendsAPI.acceptRequest(saved.requestId);
      setInCallFriendReq(null);
      setFriendReqPending(null);
      setFriendReqState('already');
      dismissFriendRequest(saved.requestId);
      getSocket()?.emit('friend:join_status_room', { friendId: saved.senderId });
    } catch {
      setFriendReqPending(null);
      setInCallFriendReq(saved);
    }
  }, [inCallFriendReq, friendReqPending, dismissFriendRequest]);

  const handleDeclineFriendReq = useCallback(async () => {
    if (!inCallFriendReq || friendReqPending) return;
    const saved = inCallFriendReq;
    setFriendReqPending('declining');
    try {
      await friendsAPI.rejectRequest(saved.requestId);
      setInCallFriendReq(null);
      setFriendReqPending(null);
      dismissFriendRequest(saved.requestId);
    } catch {
      setFriendReqPending(null);
      setInCallFriendReq(saved);
    }
  }, [inCallFriendReq, friendReqPending, dismissFriendRequest]);

  // Re-register on peerId change to avoid stale closure capturing wrong peer's state.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onFriendResp = ({ status, responderId }) => {
      // Only react if the response is from the current call peer.
      if (activeCall?.peerId && String(responderId) !== String(activeCall.peerId)) return;
      if (status === 'accepted') {
        setFriendReqState('already');
        // Sender joins peer's status-watcher room on accept.
        if (responderId) socket.emit('friend:join_status_room', { friendId: responderId });
      } else {
        setFriendReqState('error');
        setTimeout(() => setFriendReqState(s => s === 'error' ? 'idle' : s), 10000);
      }
    };
    socket.on('friend:request_response', onFriendResp);
    return () => socket.off('friend:request_response', onFriendResp);
  }, [activeCall?.peerId]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !activeCall?.peerId) return;
    const onIncomingReq = (payload) => {
      if (String(payload.senderId) === String(activeCall.peerId)) {
        setInCallFriendReq(payload);
      }
    };
    socket.on('friend:request', onIncomingReq);
    return () => socket.off('friend:request', onIncomingReq);
  }, [activeCall?.peerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // D35: earner-side incoming request to unlock a private photo, in-call only.
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !isEarner || !activeCall?.callId) return;
    const onPrompt = (payload) => {
      if (payload.callId !== activeCall.callId) return;
      setPhotoUnlockPrompt(payload);
    };
    socket.on('photo:unlock_prompt', onPrompt);
    return () => socket.off('photo:unlock_prompt', onPrompt);
  }, [activeCall?.callId, isEarner]);

  // Listen for friend:accepted so both sides join status-watcher rooms immediately
  // and friend:removed so they leave - no reconnect required.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onAccepted = ({ userIdA, userIdB }) => {
      const myId = currentUser.id;
      const otherId = String(userIdA) === String(myId) ? userIdB : userIdA;
      socket.emit('friend:join_status_room', { friendId: otherId });
    };
    const onRemoved = ({ userIdA, userIdB }) => {
      const myId = currentUser.id;
      const otherId = String(userIdA) === String(myId) ? userIdB : userIdA;
      socket.emit('friend:leave_status_room', { friendId: otherId });
      if (activeCall?.peerId && String(otherId) === String(activeCall.peerId)) {
        setFriendReqState('idle');
      }
    };
    socket.on('friend:accepted', onAccepted);
    socket.on('friend:removed', onRemoved);
    return () => {
      socket.off('friend:accepted', onAccepted);
      socket.off('friend:removed', onRemoved);
    };
  }, [activeCall?.peerId, currentUser.id]);

  const shell = shellTokens(darkMode);
  // Rendered outside the call screen so it survives the call ending (activeCall clears right away).
  const endSummaryToast = endSummary && (
    <div role="status" style={{
      position: 'fixed', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)', left: '50%', transform: 'translateX(-50%)', zIndex: 3100, whiteSpace: 'nowrap',
      display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 16px', borderRadius: 999,
      background: shell.base, border: `1px solid ${shell.line}`, boxShadow: shell.shadow, color: shell.ink, fontSize: 13.5, fontWeight: 700,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10b981' }} />
      Call ended <span style={{ color: '#10b981' }}>· ₹{((endSummary.earned ?? 0) / 100).toFixed(2)} earned</span>
    </div>
  );

  if (incomingCall && !activeCall) {
    return (
      <IncomingCallScreen
        key={incomingCall.callId}
        incomingCall={incomingCall}
        acceptCall={acceptCall}
        declineCall={declineCall}
        isEarner={isEarner}
        earnerTier={earnerTier}
        darkMode={darkMode}
        me={currentUser}
        onReport={(userId) => {
          safetyAPI.report({ reportedUserId: userId, reason: 'Reported from incoming call', category: 'harassment' }).catch(() => { });
          declineCall();
        }}
        onBlock={async (userId) => {
          // Block from the ringing screen: /calls/block ties it to this call; fall back to a plain block.
          let ok = false;
          try { await callsAPI.block(incomingCall.callId, userId); ok = true; }
          catch { try { await safetyAPI.block(userId); ok = true; } catch { /* ignore */ } }
          declineCall();
          if (ok) toast.success(t('block.blocked', { name: incomingCall.callerName || t('block.thisUser') }));
          else toast.error(t('block.failed'));
        }}
      />
    );
  }

  if (rejoinPrompt) {
  const who = rejoinPrompt.peerName || 'your match';
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 20px' }}>
      <div style={{ background: shell.bg, borderRadius: 24, width: '100%', maxWidth: 340,
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)', overflow: 'hidden' }}>
        <div style={{ padding: '24px 20px 16px', textAlign: 'center' }}>
          <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>
            Rejoin your call with {who}?
          </div>
          <div style={{ fontSize: 13, color: shell.sub }}>
            The call is still active. Do you want to reconnect?
          </div>
        </div>
        <div style={{ height: 1, background: shell.line }} />
        <div style={{ padding: '16px 18px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button type="button" className="cs-act" autoFocus onClick={acceptRejoin}
            style={{ height: 48, borderRadius: 15, border: 'none', width: '100%',
              background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 50%, #fbbf24 100%)',
              color: '#fff', fontSize: 14.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
            Rejoin call
          </button>
          <button type="button" className="cs-act" onClick={declineRejoin}
            style={{ height: 42, borderRadius: 13, border: 'none', background: 'transparent',
              color: shell.sub, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            End call
          </button>
        </div>
      </div>
    </div>
  );
}

  if (!activeCall) return endSummaryToast || null;

  // Network disruption: keep the full call overlay visible with issue indicators instead of
  // showing a separate blank "reconnecting" screen. Auto-end after 30s if no recovery.
  const isReconnecting = activeCall.status === 'reconnecting';
  const isVideo = activeCall.callType === 'video';

  const handleEndCall = () => {
    if (isEarner && paiseEarned > 0) {
      setEndSummary({ earned: paiseEarned });
      setTimeout(() => setEndSummary(null), 2500);
    }
    endCall(true);
  };

  // Payers see time remaining in the top timer (free promo time first, then paid balance); earners see call length.
  const inPromo = !isEarner && callPromoSecs > 0 && callPhase === 'promo';
  let timerText = formatTime(activeCall.secondsElapsed);
  let timerLabel = 'Call duration';
  if (inPromo) {
    timerText = `Free ${formatTime(Math.max(0, callPromoSecs - activeCall.secondsElapsed))} left`;
    timerLabel = 'Free time left';
  } else if (!isEarner && payerRemainSecs !== null) {
    timerText = `${formatTime(payerRemainSecs)} left`;
    timerLabel = 'Call time left';
  }
  const timerLow = !isEarner && !inPromo && isLowBalance;

  const callChips = [];
  if (isActive && isEarner) {
    const rate = (paisePerMin / 100) % 1 === 0 ? paisePerMin / 100 : (paisePerMin / 100).toFixed(2);
    callChips.push({ key: 'earned', tone: 'success', text: paiseEarned > 0 ? `₹${(paiseEarned / 100).toFixed(2)} earned · ₹${rate}/min` : `₹${rate}/min` });
  }

  const activeControls = [
    {
      key: 'mute', label: activeCall.isMuted ? 'Unmute' : 'Mute', icon: activeCall.isMuted ? ICON_MIC_OFF : ICON_MIC, on: activeCall.isMuted,
      onClick: toggleMute, ariaLabel: activeCall.isMuted ? 'Unmute microphone' : 'Mute microphone'
    },
    {
      key: 'speaker', label: speakerMode === 'earpiece' ? 'Earpiece' : speakerMode === 'mute' ? 'Muted' : 'Speaker',
      icon: speakerMode === 'earpiece' ? ICON_EARPIECE : speakerMode === 'mute' ? ICON_SPEAKER_MUTE : ICON_SPEAKER, on: speakerMode !== 'speaker',
      onClick: () => setSpeakerMode(m => m === 'speaker' ? 'mute' : m === 'mute' ? 'earpiece' : 'speaker'),
      ariaLabel: speakerMode === 'speaker' ? 'Switch to mute' : speakerMode === 'mute' ? 'Switch to earpiece' : 'Switch to speaker'
    },
    isVideo && {
      key: 'cam', label: 'Camera', icon: iconCamera(activeCall.isCameraOff), on: activeCall.isCameraOff,
      onClick: toggleCamera, ariaLabel: activeCall.isCameraOff ? 'Turn camera on' : 'Turn camera off'
    },
    isVideo && !isEarner && isActive && {
      key: 'video', label: videoUpgrade?.phase === 'pending' ? 'Asking…' : 'Video',
      icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg>,
      onClick: () => { if (!videoUpgrade) requestVideo(); }
    },
    {
      key: 'prefs', label: 'Preferences', ariaLabel: 'Edit preferences',
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" />
        <line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></svg>,
      onClick: () => setShowPrefsSheet(true)
    },
  ].filter(Boolean);

  // Follow sits under the peer's name on the stage instead of in the control row.
  const followButton = activeCall.peerId ? (
    <button type="button" className="cs-act" onClick={() => toggleFollow(activeCall.peerId)}
      aria-pressed={isFavored} aria-label={isFavored ? t('follow.following') : t('follow.follow')}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4, padding: '3px 9px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
        fontSize: 10.5, fontWeight: 700,
        border: `1px solid ${isFavored ? 'rgba(239,68,68,0.35)' : shell.line}`,
        background: isFavored ? 'rgba(239,68,68,0.1)' : 'transparent',
        color: isFavored ? '#ef4444' : shell.ink,
      }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill={isFavored ? '#ef4444' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
      {isFavored ? 'Following' : 'Follow'}
    </button>
  ) : null;

  const reportBlockButton = activeCall.peerId ? (
    <ShellPill darkMode={darkMode} tone="danger" label="Report/Block" onClick={() => setShowBlockModal(true)}
      ariaLabel={t('block.reportOrBlock', 'Report or block caller')} />
  ) : null;

  const callClock = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <span role="timer" aria-label={isReconnecting ? 'Network issue' : timerLabel} style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 999, fontSize: 13, fontWeight: 800,
        fontVariantNumeric: 'tabular-nums', letterSpacing: '0.02em', whiteSpace: 'nowrap',
        ...(isReconnecting
          ? { background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.38)', color: darkMode ? '#fbbf24' : '#b45309', animation: 'csUrgent 1.8s ease-in-out infinite' }
          : timerLow
            ? { background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.38)', color: darkMode ? '#f87171' : '#dc2626', animation: 'csUrgent 1.8s ease-in-out infinite' }
            : { background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.32)', color: darkMode ? '#34d399' : '#047857' }),
      }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: isReconnecting ? '#f59e0b' : (timerLow ? '#ef4444' : '#10b981'), animation: 'csPulse 1.4s ease-in-out infinite' }} />
        {isReconnecting ? 'Reconnecting...' : timerText}
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, fontWeight: 600, color: shell.sub, whiteSpace: 'nowrap' }}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
          <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
        End-to-end encrypted
      </span>
    </div>
  );

  const friendLabel = { sending: 'Adding', sent: 'Requested', already: 'Friends', error: 'Retry' }[friendReqState] || 'Add friend';
  const friendDone = friendReqState === 'sent' || friendReqState === 'already';
  const addFriendButton = activeCall.isAnonymous ? null : (
    <ShellPill darkMode={darkMode} tone={friendDone ? 'success' : friendReqState === 'error' ? 'danger' : 'indigo'}
      label={friendLabel} onClick={handleAddFriend}
      disabled={friendReqState === 'sending' || friendDone}
      ariaLabel={friendReqState === 'sent' ? 'Request sent' : friendReqState === 'already' ? 'Already friends' : friendReqState === 'error' ? 'Failed - tap to retry' : 'Add friend'}
      icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 14, height: 14 }}>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />{friendDone ? <polyline points="16 11 18 13 22 9" /> : <><line x1="19" y1="8" x2="19" y2="14" />
          <line x1="22" y1="11" x2="16" y2="11" /></>}</svg>} />
  );

  return (
    <div
      ref={overlayRef}
      onClick={isVideo && isActive ? handleVideoTap : undefined}
      style={{ position: 'fixed', inset: 0, zIndex: 3000, pointerEvents: activeCall.status === 'ended' ? 'none' : undefined }}
    >
      <style>{`@keyframes co-spin { to { transform: rotate(360deg); } }`}</style>

      <audio ref={remoteAudioRef} autoPlay style={{ display: 'none' }} />

      {/* Caution header - fixed strip at the very top of the call screen */}
      {activeCall.status !== 'ended' && isActive && !callCautionDismissed && (
        <div style={{
          position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
          display: 'flex', alignItems: 'center', gap: 5, padding: 'calc(env(safe-area-inset-top, 0px) + 4px) 10px 4px',
          background: darkMode ? 'rgba(251,191,36,0.12)' : '#fef3c7',
          borderBottom: '1px solid rgba(251,191,36,0.2)',
          borderLeft: '2px solid #fbbf24',
        }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden>
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span style={{ fontSize: 9.5, color: darkMode ? 'rgba(251,191,36,0.9)' : '#92400e', lineHeight: 1.3, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <strong style={{ color: darkMode ? '#fbbf24' : '#78350f' }}>Keep personal info private</strong>
            {' · no phone numbers, addresses or financial details.'}
          </span>
        </div>
      )}

      {/* Call card: the search card's shell, grown to full screen once connected */}
      {activeCall.status !== 'ended' && (
        <div style={{ position: 'absolute', inset: 0 }}>
          {(isActive || isReconnecting) ? (
            <CallStage
              mode="active"
              darkMode={darkMode}
              surface={isVideo ? 'video' : 'audio'}
              networkIssue={isReconnecting}
              extraTopPad={!callCautionDismissed ? 26 : 0}
              extraBottomPad={!isEarner ? 68 : 0}
              me={currentUser}
              peer={peer}
              peerAnonymousId={activeCall.isAnonymous ? activeCall.callId : undefined}
              ariaLabel={`On a call with ${activeCall.peerName || 'your match'}`}
              meMuted={activeCall.isMuted}
              meSpeaking={isReconnecting ? false : localSpeaking}
              peerMuted={activeCall.peerIsMuted}
              peerIssue={isReconnecting || !!activeCall.peerReconnecting}
              peerSpeaking={isReconnecting ? false : remoteSpeaking}
              peerLabel={isReconnecting ? 'No signal' : (activeCall.peerName || 'Them')}
              chips={callChips}
              topLeft={reportBlockButton}
              topCenter={callClock}
              topRight={addFriendButton}
              mePing={<SignalBars level={signalLevel} ms={connectionQuality?.rtt ?? signalMs} darkMode={darkMode} />}
              video={isVideo ? {
                remoteRef: remoteVideoRef,
                localRef: localVideoRef,
                faceVisible: peerFaceVisible,
                faceDetected,
                faceGate: !faceDetected ? <FaceGate /> : null,
                faceAwayText: `Waiting for ${activeCall.peerName || 'them'} to return to camera...`,
              } : undefined}
              controls={isVideo && !controlsVisible ? [] : activeControls}
              onEnd={isVideo && !controlsVisible ? undefined : handleEndCall}
              peerAction={followButton}
              primary={isVideo && !controlsVisible ? undefined : (!isEarner ? {
                label: isLowBalance && payerRemainSecs !== null ? `Add time · ${formatTime(payerRemainSecs)} left` : 'Add time',
                tone: payerRemainSecs !== null && payerRemainSecs < 60 ? 'urgent' : isLowBalance ? 'warn' : undefined, icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="13" r="8" /><polyline points="12 9 12 13 14.5 14.5" />
                  <line x1="9" y1="2" x2="15" y2="2" /><line x1="19" y1="2" x2="19" y2="7" /><line x1="16.5" y1="4.5" x2="21.5" y2="4.5"
                  /></svg>, onClick: () => setTopUpOpen(true)
              } : undefined)}
            >
              {isReconnecting && (
                <Notice darkMode={darkMode} tone="warn"
                  icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <line x1="1" y1="1" x2="23" y2="23" /><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" /><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" /><path d="M10.71 5.05A16 16 0 0 1 22.56 9" />
                    <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" /><path d="M8.53 16.11a6 6 0 0 1 6.95 0" /><line x1="12" y1="20" x2="12.01" y2="20" /></svg>}
                  title="Network issue · call will end in 30 s if not recovered"
                  text="The connection dropped. Trying to reconnect automatically."
                  actions={[{ label: 'End call', onClick: handleEndCall, primary: true }]} />
              )}
              {!isVideo && peerProfile && !activeCall.isAnonymous && (
                <PeerIntro darkMode={darkMode} name={activeCall.peerName}
                  purpose={peerProfile.match_purpose} vibe={peerProfile.match_mood}
                  safeMode={!!peerProfile.safe_mode} funMode={!!peerProfile.naughty_mode} />
              )}
              {isActive && !isVideo && videoUpgrade?.phase === 'pending' && (
                <Notice darkMode={darkMode} tone="brand"
                  icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg>}
                  title="Asking to switch to video…"
                  text={`If ${activeCall.peerName || 'they'} accept${activeCall.peerName ? 's' : ''}, the rest of the call is billed at the video rate.`} />
              )}
              {isActive && !isVideo && videoUpgrade?.phase === 'incoming' && (
                <Notice darkMode={darkMode} tone="brand"
                  icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg>}
                  title={`${activeCall.peerName || 'Your caller'} wants to switch to video`}
                  text="You'll earn the video rate from when you accept. Your camera turns on."
                  actions={[
                    { label: 'Stay on audio', onClick: () => respondVideo(false) },
                    { label: 'Switch to video', onClick: () => respondVideo(true), primary: true },
                  ]} />
              )}
              {showBlockHistWarn && (
                <Notice darkMode={darkMode} tone="danger"
                  icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
                    strokeLinejoin="round" aria-hidden><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" /></svg>}
                  title="Stay safe on this call"
                  text={`${activeCall.peerName || 'This caller'} has been blocked ${peerProfile?.times_blocked} ${Number(peerProfile?.times_blocked) === 1 ? 'time' : 'times'} by others. You can end or block anytime.`}
                  onClose={() => setWarnDismissed(p => ({ ...p, blockHist: true }))} />
              )}
              {isActive && isEarner && callPromoSecs > 0 && (
                <Notice darkMode={darkMode} tone="brand" icon={<span style={{ fontSize: 13 }}>🎁</span>}
                  title={callPhase === 'promo' ? 'Promotional period' : 'Promotional period ended'}
                  text={callPhase === 'promo' ? "Payer's promo coins are active. You earn ₹0 for the first minute." : "You're earning normally now."} />
              )}
              {isActive && inCallFriendReq && (
                <Notice darkMode={darkMode} tone="success"
                  avatar={<UserAvatar user={{ name: activeCall.peerName, profile_picture: inCallFriendReq.senderPicture }} size={30} />}
                  title={activeCall.peerName} text="wants to be friends"
                  actions={[
                    { label: friendReqPending === 'declining' ? '...' : 'Decline', onClick: handleDeclineFriendReq, disabled: !!friendReqPending },
                    { label: friendReqPending === 'accepting' ? '...' : 'Accept', onClick: handleAcceptFriendReq, disabled: !!friendReqPending, primary: true },
                  ]} />
              )}
              {isActive && isEarner && photoUnlockPrompt && (
                <Notice darkMode={darkMode} tone="brand"
                  title={photoUnlockPrompt.payerName || activeCall.peerName} text="wants to unlock a photo for ₹10"
                  actions={[
                    { label: 'Decline', onClick: () => respondPhotoUnlock(false), disabled: photoUnlockPending },
                    { label: 'Approve', onClick: () => respondPhotoUnlock(true), disabled: photoUnlockPending, primary: true },
                  ]} />
              )}
              {isActive && !isEarner && isLowBalance && (
                <Notice darkMode={darkMode} tone="warn" icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>}
                  title="Low balance" text={payerRemainSecs !== null ? `About ${formatTime(payerRemainSecs)} left on this call` : 'Top up to keep talking'}
                  actions={[{ label: 'Top up', onClick: e => { e.stopPropagation(); setTopUpOpen(true); }, primary: true }]} />
              )}
              {topUpOpen && isActive && !isEarner && createPortal(
                <InCallTopUpSheet
                  open
                  onClose={() => setTopUpOpen(false)}
                  rateCoinsPerMin={coinsPerMin}
                  secondsLeft={payerRemainSecs}
                  darkMode={darkMode}
                />,
                document.body
              )}
            </CallStage>
          ) : (
            <RingingOutScreen
              activeCall={activeCall}
              endCall={endCall}
              localStream={localStream}
              isVideo={isVideo}
              isMuted={activeCall.isMuted}
              speakerMode={speakerMode}
              onToggleMute={toggleMute}
              onCycleSpeaker={() => setSpeakerMode(m => m === 'speaker' ? 'mute' : m === 'mute' ? 'earpiece' : 'speaker')}
              onToggleCamera={toggleCamera}
              showSpeaker={false}
              darkMode={darkMode}
              me={currentUser}
            />
          )}
        </div>
      )}

      {/* Leave call confirmation banner */}
      {blocker.state === 'blocked' && (
        <div role="dialog" aria-modal="true" aria-labelledby="leave-call-title" onClick={() => blocker.reset()}
          style={{
            position: 'absolute', inset: 0, zIndex: 100, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            background: shell.scrim, backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', padding: '14px 14px calc(env(safe-area-inset-bottom, 0px) + 14px)',
            animation: 'csFade .2s ease-out both'
          }}>
          <div onClick={e => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: 340, borderRadius: 24, background: shell.base, border: `1px solid ${shell.line}`,
              boxShadow: `0 24px 60px -12px rgba(244,63,94,0.25), ${shell.shadow}`, color: shell.ink, animation: 'csMsgIn .28s cubic-bezier(.25,.8,.3,1) both',
              textAlign: 'center', overflow: 'hidden'
            }}>
            {/* Glow header band */}
            <div style={{
              padding: '26px 18px 18px', background: darkMode ? 'linear-gradient(180deg, rgba(244,63,94,0.14), transparent)' :
                'linear-gradient(180deg, rgba(244,63,94,0.08), transparent)'
            }}>
              <div aria-hidden style={{ position: 'relative', width: 60, height: 60, margin: '0 auto 14px' }}>
                <div style={{ position: 'absolute', inset: -6, borderRadius: '50%', background: 'radial-gradient(circle, rgba(244,63,94,0.35), transparent 70%)' }} />
                {activeCall?.peerPicture && !activeCall?.isAnonymous ? (
                  <UserAvatar user={{ name: activeCall.peerName, profile_picture: activeCall.peerPicture }} size={60} />
                ) : (
                  <div style={{
                    width: 60, height: 60, borderRadius: '50%', background: 'rgba(244,63,94,0.12)', border: '1.5px solid rgba(244,63,94,0.3)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative'
                  }}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
                  </div>
                )}
              </div>
              <div id="leave-call-title" style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.01em', marginBottom: 5 }}>End the call?</div>
              <div style={{ fontSize: 12.5, fontWeight: 500, color: shell.sub, lineHeight: 1.45, padding: '0 10px' }}>
                {activeCall?.peerName ? `Your call with ${activeCall.peerName} will end.` : 'This call will end for both of you.'}
              </div>
            </div>

            <div style={{ height: 1, background: shell.line }} />

            <div style={{ padding: '16px 18px 18px' }}>
              <button type="button" className="cs-act" autoFocus onClick={() => blocker.reset()}
                style={{
                  display: 'block', width: '100%', height: 48, borderRadius: 15, border: 'none',
                  background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 50%, #fbbf24 100%)', color: '#fff', fontSize: 14.5, fontWeight: 800, cursor: 'pointer',
                  fontFamily: 'inherit', boxShadow: '0 10px 24px -8px rgba(244,63,94,0.65)'
                }}>
                Stay on the call
              </button>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {!isEarner && (activeCall?.callType === 'audio' || activeCall?.callType === 'video') && (
                  <button type="button" className="cs-act"
                    onClick={() => { const surface = activeCall.callType; endCall(true); navigate('/call-connect', { state: { autoConnect: surface } }); blocker.reset(); }}
                    style={{
                      flex: 1, height: 42, borderRadius: 13, border: '1px solid rgba(139,92,246,0.35)',
                      background: 'rgba(139,92,246,0.1)', color: '#8b5cf6', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                      fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6
                    }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden><polygon points="5 4 15 12 5 20 5 4" />
                      <rect x="17" y="4" width="3" height="16" rx="1" /></svg>
                    Next call
                  </button>
                )}
                <button type="button" className="cs-act" onClick={() => { handleEndCall(); blocker.reset(); }}
                  style={{
                    flex: 1, height: 42, borderRadius: 13, border: 'none', background: 'transparent', color: '#f43f5e', fontSize: 12.5,
                    fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6
                  }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
                    aria-hidden><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
                  End call
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {faceDetectToast && (
        <div role="status" style={{
          position: 'absolute', top: 'calc(env(safe-area-inset-top, 0px) + 60px)', left: '50%', transform: 'translateX(-50%)', zIndex: 50, whiteSpace: 'nowrap',
          padding: '8px 16px', borderRadius: 999, background: shell.base, border: `1px solid ${shell.line}`, boxShadow: shell.shadow,
          fontSize: 12.5, fontWeight: 600, color: shell.sub,
        }}>
          Face detection isn't supported on this browser.
        </div>
      )}

      {/* In-call preferences "Matching on" sheet */}
      {showPrefsSheet && createPortal(
        <MatchingOnSheet
          prefs={livePrefs}
          darkMode={darkMode}
          onClose={() => setShowPrefsSheet(false)}
          onEdit={next => {
            setLivePrefs(next);
            try { localStorage.setItem('matchPrefs', JSON.stringify(next)); } catch { }
            pushLivePrefs(activeCall?.surface || 'audio');
          }}
        />,
        document.body
      )}

      {/* Safety modal - Report / Block / Block & Report */}
      {showBlockModal && activeCall && (
        <CallSafetyModal
          peerName={activeCall.peerName}
          onBlock={handleBlock}
          onReport={handleReport}
          onBlockAndReport={handleBlockAndReport}
          onCancel={() => setShowBlockModal(false)}
          busy={safetyBusy}
        />
      )}
    </div>
  );
}
