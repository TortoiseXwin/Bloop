import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useExpertConnect from '../../hooks/useExpertConnect';
import ExpertCard from './ExpertCard';
import CategoryChips from './CategoryChips';
import EmptyState from './EmptyState';
import AdSlot from '../shared/AdSlot';
import OfferModal from '../shared/OfferModal';
import RechargeModal from '../shared/RechargeModal';
import { callsAPI } from '../../api';
import styles from './ExpertConnectPage.module.css';
import { useSafeMode } from '../../context/SafeModeContext';

const FREE_DAILY_LIMIT = 10;
const PREMIUM_MODE_MAX = 15;

const EP_DEMO_CALLS = {
  audio: [
    { callId: 'ep-a1', callType: 'audio', durationSeconds: 354, expertName: 'Aria Patel', expertIsOnline: true },
    { callId: 'ep-a2', callType: 'audio', durationSeconds: 182, expertName: 'Zara Kim', expertIsOnline: false },
    { callId: 'ep-a3', callType: 'audio', durationSeconds: 693, expertName: 'Luna Chen', expertIsOnline: false },
    { callId: 'ep-a4', callType: 'audio', durationSeconds: 0, expertName: 'Maya Ross', expertIsOnline: true },
  ],
  video: [
    { callId: 'ep-v1', callType: 'video', durationSeconds: 427, expertName: 'Sofia Nguyen', expertIsOnline: true },
    { callId: 'ep-v2', callType: 'video', durationSeconds: 247, expertName: 'Priya Kapoor', expertIsOnline: false },
    { callId: 'ep-v3', callType: 'video', durationSeconds: 0, expertName: 'Emma Laurent', expertIsOnline: false },
    { callId: 'ep-v4', callType: 'video', durationSeconds: 521, expertName: 'Yuki Tanaka', expertIsOnline: true },
  ],
};

function getDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    return data.date === today ? (data.count || 0) : 0;
  } catch { return 0; }
}

const MODE_TITLES = {
  audio: 'Voice Calls',
  video: 'Video Calls',
  chat: 'Chat Experts',
};

function ModeIcon({ mode }) {
  if (mode === 'audio') {
    return (
      <div style={{
        width: 34, height: 34, borderRadius: 10, flexShrink: 0,
        background: 'linear-gradient(145deg, rgba(99,102,241,0.09) 0%, rgba(139,92,246,0.05) 100%)',
        border: '1.5px solid rgba(99,102,241,0.28)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxShadow: '0 0 4px rgba(99,102,241,0.06), 0 2px 12px rgba(99,102,241,0.22), inset 0 1px 0 rgba(255,255,255,0.14)',
      }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
          <defs>
            <linearGradient id="voiceIconGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="100%" stopColor="#a78bfa" />
            </linearGradient>
          </defs>
          <path
            stroke="url(#voiceIconGrad)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11l-1.91 1.6a16 16 0 0 0 5.7 5.71l1.6-1.91a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 15.18z"
          />
        </svg>
      </div>
    );
  }
  if (mode === 'video') {
    return (
      <div style={{
        width: 32, height: 32, borderRadius: 9, flexShrink: 0,
        background: 'linear-gradient(135deg, #8b5cf6, #06b6d4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxShadow: '0 4px 12px rgba(139,92,246,0.38)',
      }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <polygon points="23 7 16 12 23 17 23 7" />
          <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
        </svg>
      </div>
    );
  }
  return null;
}

function SponsoredAdRow() {
  return <AdSlot style={{ margin: '4px 0', borderRadius: 12 }} />;
}

function epFmtSecs(n) {
  if (!n || n < 60) return null;
  const m = Math.floor(n / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

function EarnerPanel({ mode, modeOnlineCount, earnerIsOnline, onToggle, onRefresh, earnerSuppressed, earnerAutoPaused, onGoLiveAgain, calls = [] }) {
  const { safeMode, toggleSafeMode } = useSafeMode();
  const [earnerInviteToast, setEarnerInviteToast] = useState(null);
  const modeTypeCalls = calls.filter(c => (c.callType || c.call_type || 'audio').toLowerCase() === mode);
  const recentCalls = modeTypeCalls.length > 0 ? modeTypeCalls.slice(0, 4) : (EP_DEMO_CALLS[mode] || EP_DEMO_CALLS.audio);
  const isCallsDemo = modeTypeCalls.length === 0;

  return (
    <div style={{ marginBottom: 14 }}>
      {earnerAutoPaused && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 10, padding: '10px 14px', borderRadius: 12, marginBottom: 8,
          background: 'rgba(251,146,60,0.08)', border: '1px solid rgba(251,146,60,0.28)',
        }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#fb923c' }}>Auto-paused due to missed connections</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Tap to go live again when you're ready</div>
          </div>
          <button
            onClick={onGoLiveAgain}
            style={{
              padding: '6px 12px', borderRadius: 8, border: 'none', cursor: 'pointer',
              background: '#fb923c', color: '#fff', fontSize: 11, fontWeight: 800,
              flexShrink: 0, fontFamily: 'inherit',
            }}
          >
            Go Live
          </button>
        </div>
      )}

      {!earnerAutoPaused && earnerSuppressed && (
        <div style={{
          padding: '8px 14px', borderRadius: 12, marginBottom: 8,
          background: 'rgba(251,146,60,0.06)', border: '1px solid rgba(251,146,60,0.2)',
          fontSize: 11, color: '#fb923c',
        }}>
          {earnerSuppressed.missCount >= 2
            ? `Paused for ${Math.round(earnerSuppressed.durationSeconds / 60)} min after multiple missed connections`
            : `You missed a connection - paused for ${Math.round(earnerSuppressed.durationSeconds / 60)} min`}
        </div>
      )}

      {onToggle && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{
            fontSize: 11, fontWeight: 700, color: 'var(--text-muted)',
            fontFamily: 'var(--font-heading)',
          }}>
            {earnerIsOnline ? 'Online' : 'Go Live'}
          </span>
          <button
            onClick={onToggle}
            aria-pressed={earnerIsOnline}
            aria-label={earnerIsOnline ? 'Go offline' : 'Go live'}
            style={{
              width: 38, height: 22, borderRadius: 99, flexShrink: 0, position: 'relative',
              background: earnerIsOnline ? '#34d399' : 'var(--border-color)',
              boxShadow: earnerIsOnline ? '0 1px 6px rgba(52,211,153,0.4)' : 'none',
              border: 'none', cursor: 'pointer', padding: 0,
              transition: 'background 0.2s, box-shadow 0.25s',
            }}
          >
            <div style={{
              position: 'absolute', top: 3,
              left: earnerIsOnline ? 19 : 3,
              width: 16, height: 16, borderRadius: '50%',
              background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
              transition: 'left 0.25s cubic-bezier(0.34,1.2,0.64,1)',
            }} />
          </button>
        </div>
      )}

      <button
        onClick={toggleSafeMode}
        aria-pressed={safeMode}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          width: '100%', padding: '11px 14px', borderRadius: 14, cursor: 'pointer',
          marginBottom: 8, textAlign: 'left',
          border: safeMode ? '1px solid rgba(16,185,129,0.32)' : '1px solid var(--border-color)',
          background: safeMode
            ? 'linear-gradient(135deg, rgba(16,185,129,0.07) 0%, rgba(5,150,105,0.03) 100%)'
            : 'var(--bg-card)',
          boxShadow: safeMode ? '0 0 0 3px rgba(16,185,129,0.1)' : '0 1px 3px rgba(0,0,0,0.04)',
          transition: 'all 0.25s',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 32, height: 32, borderRadius: 9, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: safeMode ? 'rgba(16,185,129,0.12)' : 'var(--border-color)',
            border: safeMode ? '1px solid rgba(16,185,129,0.28)' : '1px solid var(--border-color)',
            color: safeMode ? '#10b981' : 'var(--text-muted)',
            transition: 'all 0.25s',
          }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <polyline points="9 12 11 14 15 10" />
            </svg>
          </div>
          <div>
            <div style={{
              fontSize: 12, fontWeight: 800, lineHeight: 1.15,
              color: safeMode ? '#10b981' : 'var(--text-primary)',
              fontFamily: 'var(--font-heading)',
              transition: 'color 0.25s',
            }}>
              Romantic Mode
            </div>
            <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', marginTop: 1 }}>
              {safeMode ? 'On sweet conversations' : 'Turn on Romantic Mode'}
            </div>
          </div>
        </div>
        <div style={{
          width: 38, height: 22, borderRadius: 99, flexShrink: 0, position: 'relative',
          background: safeMode ? '#10b981' : 'var(--border-color)',
          boxShadow: safeMode ? '0 1px 6px rgba(16,185,129,0.4)' : 'none',
          transition: 'background 0.2s, box-shadow 0.2s',
        }}>
          <div style={{
            position: 'absolute', top: 3,
            left: safeMode ? 19 : 3,
            width: 16, height: 16, borderRadius: '50%',
            background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
            transition: 'left 0.2s cubic-bezier(0.34,1.2,0.64,1)',
          }} />
        </div>
      </button>

      <div style={{
        padding: '11px 13px', borderRadius: 11, marginBottom: 8,
        background: 'var(--bg-card)', border: '1px solid var(--border-color)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', fontFamily: 'var(--font-heading)' }}>
            Recent {mode === 'video' ? 'Video' : 'Voice'} Calls
            {isCallsDemo && (
              <span style={{ fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 4, background: 'rgba(99,102,241,0.1)', color: '#6366f1', letterSpacing: '0.06em', textTransform: 'uppercase', marginLeft: 5 }}>preview</span>
            )}
          </span>
          <button
            onClick={() => window.location.assign('/recents')}
            style={{ fontSize: 11, color: '#6366f1', fontWeight: 700, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}
          >
            All →
          </button>
        </div>
        {recentCalls.map((c, i) => {
          const dur = c.durationSeconds || c.duration_seconds || 0;
          const name = c.expertName || c.other_user?.name || 'Unknown';
          const isOnline = !!(c.expertIsOnline ?? c.other_user?.is_online);
          const durLabel = dur > 0 ? (epFmtSecs(dur) ?? `${dur}s`) : 'No answer';
          return (
            <div key={c.callId || i} style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0',
              borderBottom: i < recentCalls.length - 1 ? '1px solid var(--border-color, rgba(0,0,0,0.06))' : 'none',
            }}>
              <div style={{
                width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                background: mode === 'video' ? 'rgba(139,92,246,0.1)' : 'rgba(99,102,241,0.1)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: mode === 'video' ? '#8b5cf6' : '#6366f1',
              }}>
                {mode === 'video'
                  ? <svg width="11" height="11" viewBox="0 0 16 16" fill="none"><rect x="1" y="4" width="10" height="8" rx="2" fill="currentColor" /><path d="M11 6.5l4-2v7l-4-2v-3z" fill="currentColor" /></svg>
                  : <svg width="11" height="11" viewBox="0 0 16 16" fill="none"><path d="M3 2h3l1.5 3.5-2 1.28c1.24 2.51 3.3 4.57 5.81 5.81l1.28-2L14 10v3a1 1 0 0 1-1 1C6.37 14 2 9.63 2 3a1 1 0 0 1 1-1z" fill="currentColor" /></svg>}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                  {name}
                  <span style={{ width: 5, height: 5, borderRadius: '50%', flexShrink: 0, background: isOnline ? '#22c55e' : 'rgba(128,128,128,0.28)' }} />
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>{durLabel}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                {isOnline ? (
                  <button
                    onClick={() => {
                      if (isCallsDemo || !c.other_user?.id) return;
                      window.location.assign('/call-connect');
                    }}
                    aria-label={`${mode === 'video' ? 'Video' : 'Audio'} call ${name}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 4,
                      padding: '4px 9px', borderRadius: 9999, flexShrink: 0,
                      border: `1px solid ${mode === 'video' ? 'rgba(139,92,246,0.35)' : 'rgba(99,102,241,0.35)'}`,
                      background: mode === 'video' ? 'rgba(139,92,246,0.1)' : 'rgba(99,102,241,0.1)',
                      color: mode === 'video' ? (isCallsDemo ? 'rgba(139,92,246,0.4)' : '#8b5cf6') : (isCallsDemo ? 'rgba(99,102,241,0.4)' : '#6366f1'),
                      fontSize: 10, fontWeight: 700,
                      cursor: isCallsDemo ? 'default' : 'pointer',
                      fontFamily: 'inherit', whiteSpace: 'nowrap',
                    }}
                  >
                    {mode === 'video'
                      ? <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" /></svg>
                      : <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11l-1.91 1.6a16 16 0 0 0 5.7 5.71l1.6-1.91a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 15.18z" /></svg>}
                    {mode === 'video' ? 'Video Call' : 'Audio Call'}
                  </button>
                ) : (
                  <button
                    onClick={async () => {
                      if (isCallsDemo || !c.other_user?.id) return;
                      try {
                        await callsAPI.invitePayer(c.other_user.id);
                        setEarnerInviteToast(`Invite sent to ${name}!`);
                      } catch {
                        setEarnerInviteToast('Could not send invite');
                      }
                      setTimeout(() => setEarnerInviteToast(null), 3000);
                    }}
                    aria-label={`Invite ${name}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 3,
                      padding: '4px 8px', borderRadius: 9999, flexShrink: 0,
                      border: `1px solid ${mode === 'video' ? 'rgba(139,92,246,0.28)' : 'rgba(99,102,241,0.28)'}`,
                      background: mode === 'video' ? 'rgba(139,92,246,0.07)' : 'rgba(99,102,241,0.07)',
                      color: mode === 'video' ? (isCallsDemo ? 'rgba(139,92,246,0.4)' : '#8b5cf6') : (isCallsDemo ? 'rgba(99,102,241,0.4)' : '#6366f1'),
                      fontSize: 10, fontWeight: 700,
                      cursor: isCallsDemo ? 'default' : 'pointer',
                      fontFamily: 'inherit', whiteSpace: 'nowrap',
                    }}
                  >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    Invite
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {earnerInviteToast && (
        <>
          <style>{`@keyframes bloop-toast-in{from{opacity:0;transform:translateX(-50%) translateY(12px) scale(0.92)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}`}</style>
          <div style={{
            position: 'fixed', bottom: 88, left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(10,12,20,0.88)', borderRadius: 18, padding: '12px 18px 12px 14px', zIndex: 200, whiteSpace: 'nowrap',
            fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.93)', letterSpacing: '0.015em',
            boxShadow: '0 24px 64px rgba(0,0,0,0.55), 0 0 1px rgba(255,255,255,0.04), 0 6px 20px rgba(16,185,129,0.18)',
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
                <path d="M4 10.5l4 4.5 7.5-9" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            {earnerInviteToast}
          </div>
        </>
      )}
    </div>
  );
}

const VIBES = ['Chill', 'Flirty', 'Deep Talk', 'Funny', 'Motivational', 'Spiritual'];
const INTERESTS = ['Music', 'Movies', 'Fitness', 'Travel', 'Gaming', 'Books', 'Cooking', 'Art'];

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function ExpertConnectPage({ mode = 'audio' }) {
  const navigate = useNavigate();
  const h1Ref = useRef(null);
  const [refreshSeed, setRefreshSeed] = useState(0);
  const [notifyRequested, setNotifyRequested] = useState(false);
  const [filterOnline, setFilterOnline] = useState(false);
  const [filterVerified, setFilterVerified] = useState(false);
  const [filterAge, setFilterAge] = useState(null);
  const [filterVibe, setFilterVibe] = useState(null);
  const [filterInterests, setFilterInterests] = useState([]);
  const [filterLanguage, setFilterLanguage] = useState('');
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [callHistory, setCallHistory] = useState([]);
  const [loadingCalls, setLoadingCalls] = useState(true);
  const [stagedOnline, setStagedOnline] = useState(false);
  const [stagedVerified, setStagedVerified] = useState(false);
  const [stagedAge, setStagedAge] = useState(null);
  const [stagedVibe, setStagedVibe] = useState(null);
  const [stagedInterests, setStagedInterests] = useState([]);
  const [stagedLanguage, setStagedLanguage] = useState('');
  const [inviteToast, setInviteToast] = useState(null);

  const activeFilterCount = [filterOnline, filterVerified, filterAge !== null, filterVibe !== null, filterInterests.length > 0, filterLanguage !== ''].filter(Boolean).length;

  const {
    loading,
    error,
    isPremium,
    canEarn,
    isGuest,
    currentUser,
    activeCategory,
    filteredRecommended,
    filteredRecentlyActive,
    filteredRegular,
    filteredNew,
    totalFiltered,
    showPaywall,
    showRechargeModal,
    showOfferModal,
    offerContext,
    toast,
    audioCallsEnabled,
    videoCallsEnabled,
    balance,
    fetchMatches,
    setActiveCategory,
    initiateConnect,
    initiateRandomConnect,
    modeOnlineCount,
    toggleAvailability,
    mmState,
    mmError,
    crossLanguage,
    toggleCrossLanguage,
    startMatchmaking,
    stopMatchmaking,
    earnerSuppressed,
    earnerAutoPaused,
    setEarnerAutoPaused,
    setShowPaywall,
    setShowRechargeModal,
    closeOfferModal,
  } = useExpertConnect(mode);

  useEffect(() => {
    if (h1Ref.current) {
      h1Ref.current.focus();
    }
  }, [mode]);

  useEffect(() => { setNotifyRequested(false); }, [mode]);

  const fetchCallHistoryNow = useCallback(() => {
    if (canEarn) { setLoadingCalls(false); return; }
    setLoadingCalls(true);
    callsAPI.getHistory(50)
      .then(r => setCallHistory(r.data?.calls ?? []))
      .catch(() => {})
      .finally(() => setLoadingCalls(false));
  }, [canEarn]);

  useEffect(() => { fetchCallHistoryNow(); }, [fetchCallHistoryNow, mode]);

  useEffect(() => {
    const handler = () => fetchCallHistoryNow();
    window.addEventListener('bloop:call-ended', handler);
    return () => window.removeEventListener('bloop:call-ended', handler);
  }, [fetchCallHistoryNow]);

  const isPremiumMode = mode === 'audio' || mode === 'video';

  const audioVideoDisplayList = useMemo(() => {
    if (!isPremiumMode) return [];
    const all = [
      ...filteredRecommended,
      ...filteredRecentlyActive,
      ...filteredRegular,
      ...filteredNew,
    ];
    const seen = new Set();
    const unique = all.filter(u => { if (seen.has(u.id)) return false; seen.add(u.id); return true; });
    const online = unique.filter(u => u.is_online);
    const offline = unique.filter(u => !u.is_online);
    return [...shuffleArray(online), ...shuffleArray(offline)].slice(0, PREMIUM_MODE_MAX);
  }, [isPremiumMode, filteredRecommended, filteredRecentlyActive, filteredRegular, filteredNew, refreshSeed]);

  const availableLanguages = useMemo(() => {
    const langs = new Set();
    audioVideoDisplayList.forEach(u => { if (u.language) langs.add(u.language); });
    return Array.from(langs).sort();
  }, [audioVideoDisplayList]);

  const AGE_RANGES = ['18-22', '23-27', '28-35', '35+'];

  const displayList = useMemo(() => {
    let list = audioVideoDisplayList;
    if (filterOnline) list = list.filter(u => u.is_online);
    if (filterVerified) list = list.filter(u => u.is_verified || u.gender_verified);
    if (filterAge) {
      const isPlus = filterAge.endsWith('+');
      const min = parseInt(filterAge);
      const max = isPlus ? 999 : parseInt(filterAge.split('-')[1]);
      list = list.filter(u => u.age != null && u.age >= min && u.age <= max);
    }
    if (filterVibe) list = list.filter(u => u.vibe === filterVibe);
    if (filterInterests.length > 0) list = list.filter(u => (u.interests || []).some(i => filterInterests.includes(i)));
    if (filterLanguage) list = list.filter(u => u.language === filterLanguage);
    return list;
  }, [audioVideoDisplayList, filterOnline, filterVerified, filterAge, filterVibe, filterInterests, filterLanguage]);

  const handleRefresh = useCallback(() => {
    setRefreshSeed(s => s + 1);
  }, []);

  useEffect(() => {
    if (!isPremiumMode || canEarn) return;
    const tick = setInterval(() => setRefreshSeed(s => s + 1), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') setRefreshSeed(s => s + 1); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', onVisible); };
  }, [isPremiumMode, canEarn]);

  const earnerIsOnline = canEarn && (mode === 'video' ? videoCallsEnabled : audioCallsEnabled);
  const paddingTop = canEarn && !isGuest ? 104 : 56;

  const renderExpertList = (users) => {
    if (!users || users.length === 0) return null;
    const elements = [];
    users.forEach((u, i) => {
      if (i > 0 && i % 4 === 0) {
        elements.push(<SponsoredAdRow key={`ad-${u.id}-${i}`} />);
      }
      elements.push(
        <ExpertCard
          key={u.id}
          expert={u}
          mode={mode}
          isGuest={isGuest}
          onConnect={initiateConnect}
          onGuestGate={() => initiateConnect(u)}
        />
      );
    });
    return elements;
  };

  return (
    <div className={styles.page}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      {toast && (
        <div className={styles.toastWrap} role="alert" aria-live="assertive">
          <div className={`${styles.toast} ${styles[toast.type.charAt(0).toUpperCase() + toast.type.slice(1)]}`}>
            {toast.msg}
          </div>
        </div>
      )}

      {inviteToast && (
        <>
          <style>{`@keyframes bloop-toast-in{from{opacity:0;transform:translateX(-50%) translateY(12px) scale(0.92)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}`}</style>
          <div style={{
            position: 'fixed', bottom: 88, left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(10,12,20,0.88)',
            borderRadius: 18, padding: '12px 18px 12px 14px', zIndex: 200, whiteSpace: 'nowrap',
            fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.93)', letterSpacing: '0.015em',
            boxShadow: '0 24px 64px rgba(0,0,0,0.55), 0 0 1px rgba(255,255,255,0.04), 0 6px 20px rgba(16,185,129,0.18)',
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
                <path d="M4 10.5l4 4.5 7.5-9" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            {inviteToast}
          </div>
        </>
      )}

      {showPaywall && (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Daily limit reached">
          <div className={styles.modalCard}>
            <div style={{ fontSize: 44, marginBottom: 12 }}>🔒</div>
            <h2 style={{ color: 'var(--text-primary)', margin: '0 0 8px', fontSize: 20 }}>
              You've reached your daily limit
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.6, marginBottom: 6 }}>
              Free users can connect with <strong style={{ color: 'var(--text-primary)' }}>{FREE_DAILY_LIMIT} people per day</strong>.
            </p>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
              Review Premium plans for additional connection options. Paid calls still require coins, and matching depends on availability.
            </p>
            <button
              onClick={() => { setShowPaywall(false); navigate('/premium'); }}
              style={{
                width: '100%', padding: 13, borderRadius: 10, border: 'none',
                background: 'linear-gradient(135deg, #667eea, #764ba2)',
                color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', marginBottom: 10,
              }}
            >
              View Premium plans
            </button>
            <button
              onClick={() => setShowPaywall(false)}
              style={{
                width: '100%', padding: 10, borderRadius: 10,
                border: '1px solid var(--border-color)', background: 'transparent',
                color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 13,
              }}
            >
              Come back tomorrow
            </button>
          </div>
        </div>
      )}

      {showOfferModal && (
        <OfferModal
          trigger={offerContext.trigger}
          deficitCoins={offerContext.deficitCoins}
          onClose={closeOfferModal}
        />
      )}

      {showRechargeModal && (
        <RechargeModal
          onClose={() => setShowRechargeModal(false)}
          shortfall={Math.max(0, 15 - balance)}
        />
      )}

      {!canEarn && !isGuest && (() => {
        const used = getDailyConnectCount();
        const pct = Math.min((used / FREE_DAILY_LIMIT) * 100, 100);
        const isNearLimit = used >= FREE_DAILY_LIMIT;
        return (
          <div style={{
            background: isNearLimit ? 'rgba(239,68,68,0.05)' : 'var(--color-primary-light, rgba(99,102,241,0.05))',
            border: `1px solid ${isNearLimit ? 'rgba(239,68,68,0.3)' : 'rgba(99,102,241,0.2)'}`,
            borderRadius: 10, padding: '8px 14px', marginBottom: 10,
            display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 11, fontWeight: 600, color: isNearLimit ? '#ef4444' : 'var(--color-primary, #6366f1)' }}>
                <span>{isNearLimit ? 'Daily limit reached' : `${used} of ${FREE_DAILY_LIMIT} connections used`}</span>
                <span>{used}/{FREE_DAILY_LIMIT}</span>
              </div>
              <div className={styles.limitBar}>
                <div className={isNearLimit ? styles.limitFillDanger : styles.limitFill} style={{ width: `${pct}%` }} />
              </div>
            </div>
            {isNearLimit && (
              <button
                onClick={() => navigate('/premium')}
                style={{
                  padding: '4px 10px', borderRadius: 6, border: 'none', background: 'var(--color-primary, #6366f1)',
                  color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                }}
              >
                Upgrade
              </button>
            )}
          </div>
        );
      })()}

      <style>{`
        @keyframes expertHeroPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
        @keyframes expertHeroRing1 { 0% { transform: scale(1); opacity: .7; } 100% { transform: scale(2.4); opacity: 0; } }
        @keyframes filterFadeIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes demandPulse { 0%, 100% { opacity: 1; box-shadow: 0 0 6px currentColor; } 50% { opacity: 0.85; box-shadow: 0 0 12px currentColor; } }
        @keyframes bonusBarShimmer { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
      `}</style>

      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <span ref={h1Ref} tabIndex={-1} style={{ outline: 'none' }} aria-label={MODE_TITLES[mode] || 'Experts'} />
        </div>

        {isPremiumMode && !isGuest && !canEarn && (
          <div style={{ marginBottom: 8, marginTop: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => setShowSettingsSheet(true)}
              aria-haspopup="dialog"
              aria-label="Settings"
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 34, height: 34, borderRadius: 10, border: 'none', cursor: 'pointer',
                background: activeFilterCount > 0
                  ? 'linear-gradient(135deg, rgba(99,102,241,0.14), rgba(139,92,246,0.14))'
                  : 'var(--bg-hover, rgba(100,116,139,0.08))',
                outline: activeFilterCount > 0 ? '1px solid rgba(99,102,241,0.3)' : '1px solid transparent',
                color: activeFilterCount > 0 ? '#6366f1' : 'var(--text-muted)',
                position: 'relative', transition: 'all 0.18s',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.69 0 1.34.4 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              {activeFilterCount > 0 && (
                <span style={{
                  position: 'absolute', top: -4, right: -4,
                  minWidth: 16, height: 16, borderRadius: 999, padding: '0 4px',
                  background: '#6366f1', color: '#fff',
                  fontSize: 9, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        )}

        {showSettingsSheet && (
          <>
            <div
              onClick={() => setShowSettingsSheet(false)}
              style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(3px)' }}
            />
            <div style={{
              position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 51,
              background: 'var(--bg-card, #0f1628)',
              borderRadius: '20px 20px 0 0',
              padding: '8px 0 calc(env(safe-area-inset-bottom) + 20px)',
              boxShadow: '0 -8px 32px rgba(0,0,0,0.18)',
              animation: 'filterSheetUp 0.22s cubic-bezier(0.34,1.56,0.64,1)',
            }}>
              <div style={{ width: 36, height: 4, borderRadius: 999, background: 'rgba(128,128,128,0.3)', margin: '0 auto 16px' }} />
              <button
                onClick={() => {
                  setShowSettingsSheet(false);
                  setStagedOnline(filterOnline);
                  setStagedVerified(filterVerified);
                  setStagedAge(filterAge);
                  setStagedVibe(filterVibe);
                  setStagedInterests(filterInterests);
                  setStagedLanguage(filterLanguage);
                  setShowFilterPanel(true);
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 14,
                  width: '100%', padding: '14px 20px', border: 'none', cursor: 'pointer',
                  background: 'transparent', textAlign: 'left',
                  color: 'var(--text-primary)',
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="4" y1="6" x2="20" y2="6" /><line x1="8" y1="12" x2="16" y2="12" /><line x1="11" y1="18" x2="13" y2="18" />
                </svg>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>Filters</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 1 }}>
                    {activeFilterCount > 0 ? `${activeFilterCount} active` : 'Vibe, age, language & more'}
                  </div>
                </div>
              </button>
              <div style={{ height: 1, background: 'var(--border-color)', margin: '0 20px' }} />
              <button
                onClick={() => { setShowSettingsSheet(false); navigate('/profile'); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 14,
                  width: '100%', padding: '14px 20px', border: 'none', cursor: 'pointer',
                  background: 'transparent', textAlign: 'left',
                  color: 'var(--text-primary)',
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                </svg>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>My Profile</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 1 }}>View and edit your profile</div>
                </div>
              </button>
            </div>
          </>
        )}

        {showFilterPanel && (
          <>
            <div
              onClick={() => setShowFilterPanel(false)}
              style={{
                position: 'fixed', inset: 0, zIndex: 50,
                background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(3px)',
                animation: 'filterBackdropIn 0.2s ease',
              }}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Filter options"
              style={{
                position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 51,
                maxHeight: '88vh', overflowY: 'auto',
                background: 'var(--bg-card, #0f1628)',
                borderRadius: '20px 20px 0 0',
                padding: '0 20px 40px',
                boxShadow: '0 -8px 48px rgba(0,0,0,0.45)',
                animation: 'filterSheetUp 0.28s cubic-bezier(0.34,1.2,0.64,1)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'center', padding: '14px 0 18px' }}>
                <div style={{ width: 36, height: 4, borderRadius: 2, background: 'rgba(100,116,139,0.35)' }} />
              </div>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', marginBottom: 20 }}>
                Filter People
              </div>

              {/* Vibe */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontFamily: 'var(--font-heading)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Vibe</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                  {VIBES.map(vibe => (
                    <button
                      key={vibe}
                      onClick={() => setStagedVibe(stagedVibe === vibe ? null : vibe)}
                      aria-pressed={stagedVibe === vibe}
                      style={{
                        padding: '6px 14px', borderRadius: 999, border: 'none', cursor: 'pointer',
                        background: stagedVibe === vibe
                          ? 'linear-gradient(135deg, rgba(99,102,241,0.18), rgba(139,92,246,0.18))'
                          : 'var(--bg-hover, rgba(100,116,139,0.08))',
                        outline: stagedVibe === vibe ? '1.5px solid rgba(99,102,241,0.45)' : '1px solid rgba(100,116,139,0.15)',
                        color: stagedVibe === vibe ? '#818cf8' : 'var(--text-secondary)',
                        fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-heading)', transition: 'all 0.15s',
                      }}
                    >
                      {vibe}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interests */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontFamily: 'var(--font-heading)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Interests</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                  {INTERESTS.map(interest => {
                    const active = stagedInterests.includes(interest);
                    return (
                      <button
                        key={interest}
                        onClick={() => setStagedInterests(prev =>
                          active ? prev.filter(i => i !== interest) : [...prev, interest]
                        )}
                        aria-pressed={active}
                        style={{
                          padding: '6px 14px', borderRadius: 999, border: 'none', cursor: 'pointer',
                          background: active
                            ? 'linear-gradient(135deg, rgba(56,189,248,0.15), rgba(14,165,233,0.15))'
                            : 'var(--bg-hover, rgba(100,116,139,0.08))',
                          outline: active ? '1.5px solid rgba(14,165,233,0.4)' : '1px solid rgba(100,116,139,0.15)',
                          color: active ? '#38bdf8' : 'var(--text-secondary)',
                          fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-heading)', transition: 'all 0.15s',
                        }}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Language */}
              {availableLanguages.length > 0 && (
                <div style={{ marginBottom: 18 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontFamily: 'var(--font-heading)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Language</div>
                  <select
                    value={stagedLanguage}
                    onChange={e => setStagedLanguage(e.target.value)}
                    style={{
                      width: '100%', padding: '9px 12px', borderRadius: 10,
                      border: '1px solid var(--border-color)', cursor: 'pointer',
                      background: 'var(--bg-hover, rgba(100,116,139,0.08))',
                      color: 'var(--text-primary)', fontSize: 13, fontWeight: 600,
                      fontFamily: 'var(--font-heading)', outline: 'none', appearance: 'none',
                      backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
                      backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center',
                    }}
                  >
                    <option value="">Any language</option>
                    {availableLanguages.map(lang => <option key={lang} value={lang}>{lang}</option>)}
                  </select>
                </div>
              )}

              {/* Online + Verified toggles */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 }}>
                {[
                  { label: 'Online Now', sub: 'Only show users who are live', val: stagedOnline, set: setStagedOnline, color: '#10b981' },
                  { label: 'Verified Only', sub: 'Gender or identity verified', val: stagedVerified, set: setStagedVerified, color: '#6366f1' },
                ].map(({ label, sub, val, set, color }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)' }}>{label}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>{sub}</div>
                    </div>
                    <button
                      onClick={() => set(v => !v)}
                      aria-pressed={val}
                      style={{
                        width: 40, height: 22, borderRadius: 999, border: 'none', cursor: 'pointer', flexShrink: 0,
                        background: val ? color : 'var(--border-color, rgba(100,116,139,0.3))',
                        position: 'relative', transition: 'background 0.22s', padding: 0,
                      }}
                    >
                      <span style={{
                        position: 'absolute', top: 2,
                        left: val ? 20 : 2,
                        width: 18, height: 18, borderRadius: '50%', background: '#fff',
                        boxShadow: '0 1px 4px rgba(0,0,0,0.22)',
                        transition: 'left 0.22s cubic-bezier(0.34,1.56,0.64,1)',
                      }} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Age range */}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontFamily: 'var(--font-heading)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Age Range</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                  {AGE_RANGES.map(range => (
                    <button
                      key={range}
                      onClick={() => setStagedAge(stagedAge === range ? null : range)}
                      aria-pressed={stagedAge === range}
                      style={{
                        padding: '6px 16px', borderRadius: 999, border: 'none', cursor: 'pointer',
                        background: stagedAge === range
                          ? 'linear-gradient(135deg, rgba(99,102,241,0.14), rgba(139,92,246,0.14))'
                          : 'var(--bg-hover, rgba(100,116,139,0.08))',
                        outline: stagedAge === range ? '1.5px solid rgba(99,102,241,0.4)' : '1px solid rgba(100,116,139,0.15)',
                        color: stagedAge === range ? '#6366f1' : 'var(--text-muted)',
                        fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-heading)', transition: 'all 0.16s',
                      }}
                    >
                      {range}
                    </button>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => {
                    setStagedOnline(false); setStagedVerified(false); setStagedAge(null);
                    setStagedVibe(null); setStagedInterests([]); setStagedLanguage('');
                    setFilterOnline(false); setFilterVerified(false); setFilterAge(null);
                    setFilterVibe(null); setFilterInterests([]); setFilterLanguage('');
                    setShowFilterPanel(false);
                  }}
                  style={{
                    fontSize: 13, fontWeight: 700, fontFamily: 'var(--font-heading)', cursor: 'pointer',
                    flex: 1, padding: '10px 0', borderRadius: 12, border: '1px solid var(--border-color)',
                    background: 'transparent', color: 'var(--text-muted)',
                  }}
                >
                  Reset
                </button>
                <button
                  onClick={() => {
                    setFilterOnline(stagedOnline); setFilterVerified(stagedVerified); setFilterAge(stagedAge);
                    setFilterVibe(stagedVibe); setFilterInterests(stagedInterests); setFilterLanguage(stagedLanguage);
                    setShowFilterPanel(false);
                  }}
                  style={{
                    flex: 2, padding: '10px 0', borderRadius: 12, border: 'none',
                    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                    color: '#fff', fontSize: 13, fontWeight: 700,
                    fontFamily: 'var(--font-heading)', cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(99,102,241,0.35)',
                  }}
                >
                  Apply Filters
                </button>
              </div>
            </div>
          </>
        )}

        {!canEarn && (
          <CategoryChips activeCategory={activeCategory} onSelect={setActiveCategory} />
        )}
      </div>

      {!canEarn && !isGuest && isPremiumMode && (
        <div style={{
          padding: 14, borderRadius: 16, marginBottom: 10,
          background: 'var(--bg-card)', border: '1px solid var(--border-color)',
          boxShadow: '0 1px 3px rgba(0,0,0,.05)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontFamily: 'var(--font-heading)' }}>
              Random Connect
            </span>
            <button
              onClick={toggleCrossLanguage}
              aria-pressed={crossLanguage}
              style={{
                display: 'flex', alignItems: 'center', gap: 5, padding: '3px 9px',
                borderRadius: 99, border: crossLanguage ? '1px solid rgba(99,102,241,0.5)' : '1px solid var(--border-color)',
                background: crossLanguage ? 'rgba(99,102,241,0.08)' : 'transparent',
                color: crossLanguage ? '#6366f1' : 'var(--text-muted)',
                fontSize: 10.5, fontWeight: 700, cursor: 'pointer', transition: 'all 0.18s',
              }}
            >
              {crossLanguage ? 'Any Language' : 'My Language'}
            </button>
          </div>

          {mmState === 'idle' || mmState === 'timeout' || mmState === 'error' ? (
            <>
              <button
                onClick={startMatchmaking}
                style={{
                  width: '100%', padding: '13px 0', borderRadius: 12, border: 'none', cursor: 'pointer',
                  background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                  color: '#fff', fontSize: 14, fontWeight: 800, fontFamily: 'var(--font-heading)',
                  boxShadow: '0 4px 14px rgba(99,102,241,0.35)', transition: 'opacity 0.25s',
                }}
              >
                {mmState === 'timeout' ? 'Try Again' : 'Connect Now'}
              </button>
              {mmState === 'timeout' && (
                <p style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
                  No one available right now
                </p>
              )}
              {mmState === 'error' && mmError && (
                <p style={{ textAlign: 'center', fontSize: 11, color: '#f87171', marginTop: 8 }}>
                  {mmError.message}
                </p>
              )}
            </>
          ) : (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '8px 0' }}>
                <div style={{
                  width: 44, height: 44, borderRadius: '50%',
                  border: '3px solid rgba(99,102,241,0.2)',
                  borderTopColor: '#6366f1',
                  animation: 'spin 1s linear infinite',
                }} />
                <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  {mmState === 'pending_accept' ? 'Connecting...' : 'Looking for someone...'}
                </p>
                <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: 0 }}>
                  {mmState === 'pending_accept' ? 'Waiting for them to answer' : 'Hang tight this usually takes seconds'}
                </p>
              </div>
              <button
                onClick={stopMatchmaking}
                style={{
                  width: '100%', padding: '9px 0', borderRadius: 10, border: '1px solid var(--border-color)',
                  background: 'transparent', color: 'var(--text-muted)', fontSize: 12, fontWeight: 700,
                  cursor: 'pointer', marginTop: 8,
                }}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      )}

      {!canEarn && !isGuest && isPremiumMode && (
        <div style={{
          padding: '11px 13px', borderRadius: 14, marginBottom: 10,
          background: 'var(--bg-card)', border: '1px solid var(--border-color)',
          boxShadow: '0 1px 3px rgba(0,0,0,.05)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.08em', fontFamily: 'var(--font-heading)' }}>
              Recent {mode === 'video' ? 'Video' : 'Voice'} Calls
            </span>
            {!loadingCalls && callHistory.filter(c => (c.callType || c.call_type || 'audio').toLowerCase() === mode).length === 0 && (
              <span style={{ fontSize: 8.5, fontWeight: 700, padding: '1.5px 6px', borderRadius: 5, background: 'rgba(99,102,241,0.1)', color: '#6366f1', letterSpacing: '0.06em', textTransform: 'uppercase', marginLeft: 4 }}>preview</span>
            )}
            <button
              onClick={() => navigate('/recents')}
              style={{ fontSize: 11, color: '#6366f1', fontWeight: 700, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}
            >
              All →
            </button>
          </div>
          {loadingCalls ? (
            [1, 2, 3].map(i => (
              <div key={i} style={{ display: 'flex', gap: 10, padding: '6px 0', alignItems: 'center' }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--border-color)', flexShrink: 0 }} />
                <div style={{ flex: 1, height: 11, borderRadius: 6, background: 'var(--border-color)' }} />
              </div>
            ))
          ) : (() => {
            const modeCalls = callHistory.filter(c => (c.callType || c.call_type || 'audio').toLowerCase() === mode);
            const displayCalls = modeCalls.length > 0 ? modeCalls.slice(0, 4) : (EP_DEMO_CALLS[mode] || EP_DEMO_CALLS.audio);
            const isDemoMode = modeCalls.length === 0;

            return displayCalls.map((c, i) => {
              const dur = c.durationSeconds || c.duration_seconds || 0;
              const name = c.expertName || c.other_user?.name || 'Unknown';
              const isOnline = !!(c.expertIsOnline ?? c.other_user?.is_online);
              const durLabel = dur > 0 ? (epFmtSecs(dur) ?? `${dur}s`) : 'No answer';
              return (
                <div key={c.callId || i} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0',
                  borderBottom: i < displayCalls.length - 1 ? '1px solid var(--border-color, rgba(0,0,0,0.06))' : 'none',
                }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                    background: mode === 'video' ? 'rgba(139,92,246,0.1)' : 'rgba(99,102,241,0.1)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: mode === 'video' ? '#8b5cf6' : '#6366f1',
                  }}>
                    {mode === 'video'
                      ? <svg width="11" height="11" viewBox="0 0 16 16" fill="none"><rect x="1" y="4" width="10" height="8" rx="2" fill="currentColor" /><path d="M11 6.5l4-2v7l-4-2v-3z" fill="currentColor" /></svg>
                      : <svg width="11" height="11" viewBox="0 0 16 16" fill="none"><path d="M3 2h3l1.5 3.5-2 1.28c1.24 2.51 3.3 4.57 5.81 5.81l1.28-2L14 10v3a1 1 0 0 1-1 1C6.37 14 2 9.63 2 3a1 1 0 0 1 1-1z" fill="currentColor" /></svg>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                      {name}
                      <span style={{ width: 5, height: 5, borderRadius: '50%', flexShrink: 0, background: isOnline ? '#22c55e' : 'rgba(128,128,128,0.28)' }} />
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>{durLabel}</div>
                  </div>
                  {isOnline ? (
                    <button
                      onClick={() => {
                        const expertId = c.expertId || c.other_user?.id;
                        if (!expertId || isDemoMode) return;
                        initiateConnect({
                          id: expertId,
                          name,
                          is_online: true,
                          profile_picture: c.expertAvatar || c.other_user?.profile_picture,
                          audio_available: c.expertAudioAvailable ?? true,
                          video_available: c.expertVideoAvailable ?? true,
                        });
                      }}
                      aria-label={`Call ${name}`}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 5,
                        padding: '6px 12px', borderRadius: 9999, flexShrink: 0, border: 'none',
                        background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                        color: '#fff', fontSize: 11, fontWeight: 700,
                        cursor: isDemoMode ? 'default' : 'pointer',
                        fontFamily: 'inherit', whiteSpace: 'nowrap',
                        boxShadow: '0 3px 8px rgba(34,197,94,0.32)',
                        opacity: isDemoMode ? 0.6 : 1,
                      }}
                    >
                      {mode === 'video'
                        ? <svg width={11} height={11} viewBox="0 0 16 16" fill="none"><rect x="1" y="4" width="10" height="8" rx="2" fill="currentColor" /><path d="M11 6.5l4-2v7l-4-2v-3z" fill="currentColor" /></svg>
                        : <svg width={11} height={11} viewBox="0 0 16 16" fill="none"><path d="M3 2h3l1.5 3.5-2 1.28c1.24 2.51 3.3 4.57 5.81 5.81l1.28-2L14 10v3a1 1 0 0 1-1 1C6.37 14 2 9.63 2 3a1 1 0 0 1 1-1z" fill="currentColor" /></svg>}
                      Call
                    </button>
                  ) : (
                    <button
                      onClick={async () => {
                        const id = c.expertId || c.other_user?.id;
                        if (!id || isDemoMode) return;
                        try {
                          await callsAPI.invitePayer(id);
                          setInviteToast(`Invite sent to ${name}!`);
                        } catch {
                          setInviteToast('Could not send invite');
                        }
                        setTimeout(() => setInviteToast(null), 3000);
                      }}
                      aria-label={`Invite ${name} for a call`}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        padding: '4px 9px', borderRadius: 9999, flexShrink: 0,
                        border: `1px solid ${mode === 'video' ? 'rgba(139,92,246,0.28)' : 'rgba(99,102,241,0.28)'}`,
                        background: mode === 'video' ? 'rgba(139,92,246,0.07)' : 'rgba(99,102,241,0.07)',
                        color: mode === 'video'
                          ? (isDemoMode ? 'rgba(139,92,246,0.4)' : '#8b5cf6')
                          : (isDemoMode ? 'rgba(99,102,241,0.4)' : '#6366f1'),
                        fontSize: 10, fontWeight: 700,
                        cursor: isDemoMode ? 'default' : 'pointer',
                        fontFamily: 'inherit', whiteSpace: 'nowrap',
                      }}
                    >
                      <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      </svg>
                      Invite
                    </button>
                  )}
                </div>
              );
            });
          })()}
        </div>
      )}

      {loading && !canEarn && (
        <div className={styles.skeleton} aria-busy="true" aria-label="Loading experts">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className={styles.skeletonRow}>
              <div className={styles.skeletonAvatar} />
              <div className={styles.skeletonText} />
              <div className={styles.skeletonBtn} />
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <div style={{
          padding: '28px 24px', textAlign: 'center', borderRadius: 16,
          background: 'var(--error-bg)', border: '1px solid rgba(239,68,68,0.15)',
        }}>
          <p style={{ color: 'var(--error-text)', fontWeight: 700, fontSize: 14, margin: '0 0 14px' }}>
            {error || 'Failed to load users'}
          </p>
          <button onClick={fetchMatches} className={styles.emptyBtnPrimary}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && canEarn && isPremiumMode && (
        <EarnerPanel
          mode={mode}
          modeOnlineCount={modeOnlineCount}
          earnerIsOnline={earnerIsOnline}
          onToggle={() => toggleAvailability(mode)}
          onRefresh={handleRefresh}
          earnerSuppressed={earnerSuppressed}
          earnerAutoPaused={earnerAutoPaused}
          onGoLiveAgain={() => { setEarnerAutoPaused(false); toggleAvailability(mode); }}
          calls={callHistory}
        />
      )}

      {!loading && !error && (isPremiumMode ? (!canEarn && displayList.length === 0) : (totalFiltered === 0)) && (
        isPremiumMode ? (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            padding: '48px 24px', textAlign: 'center',
          }}>
            <div style={{
              width: 72, height: 72, borderRadius: '50%', marginBottom: 20,
              background: mode === 'video'
                ? 'linear-gradient(135deg, rgba(139,92,246,0.15), rgba(6,182,212,0.15))'
                : 'linear-gradient(135deg, rgba(99,102,241,0.15), rgba(139,92,246,0.15))',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {mode === 'video' ? (
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="23 7 16 12 23 17 23 7" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
              ) : (
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11l-1.91 1.6a16 16 0 0 0 5.7 5.71l1.6-1.91a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 15.18z" />
                </svg>
              )}
            </div>
            <p style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px' }}>
              No one online right now
            </p>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 24px', lineHeight: 1.5 }}>
              {activeCategory !== 'All'
                ? `No ${mode === 'video' ? 'video' : 'voice'} hosts in this category try clearing the filter.`
                : `All ${mode === 'video' ? 'video' : 'voice'} hosts are offline. We'll let you know when someone comes online.`}
            </p>
            {activeCategory !== 'All' ? (
              <button
                onClick={() => setActiveCategory('All')}
                style={{
                  padding: '10px 22px', borderRadius: 20, border: 'none',
                  background: 'linear-gradient(135deg, #667eea, #764ba2)',
                  color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                }}
              >
                Clear Filter
              </button>
            ) : (
              <button
                onClick={() => {
                  setNotifyRequested(true);
                }}
                disabled={notifyRequested}
                style={{
                  padding: '10px 22px', borderRadius: 20, border: 'none',
                  background: notifyRequested ? 'rgba(16,185,129,0.15)' : 'linear-gradient(135deg, #667eea, #764ba2)',
                  color: notifyRequested ? '#10b981' : '#fff',
                  fontSize: 13, fontWeight: 700,
                  cursor: notifyRequested ? 'default' : 'pointer',
                  display: 'flex', alignItems: 'center', gap: 7,
                  transition: 'all 0.25s',
                }}
              >
                {notifyRequested ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    We'll notify you!
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    Notify me when someone's online
                  </>
                )}
              </button>
            )}
          </div>
        ) : (
          <EmptyState
            mode={mode}
            activeCategory={activeCategory}
            onClearCategory={() => setActiveCategory('All')}
          />
        )
      )}

      {!loading && !error && (isPremiumMode ? (!canEarn && displayList.length > 0) : (totalFiltered > 0)) && (
        isPremiumMode ? (
          <div className={styles.scrollBody} aria-busy={loading ? 'true' : 'false'}>
            <div className={styles.cardGroup}>
              {displayList.map(u => (
                <ExpertCard key={u.id} expert={u} mode={mode} onConnect={initiateConnect} isGuest={isGuest} onGuestGate={() => initiateConnect(u)} />
              ))}
            </div>
          </div>
        ) : (
          <div className={styles.scrollBody} aria-busy={loading ? 'true' : 'false'}>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4, padding: '0 4px', marginTop: 0 }}>
              {totalFiltered} {totalFiltered === 1 ? 'expert' : 'experts'}
            </p>
            {filteredRecommended.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', padding: '0 4px', marginBottom: 6 }}>
                  <span className={styles.sectionHeading}>Recommended ({filteredRecommended.length})</span>
                </div>
                <div className={styles.cardGroup}>
                  {renderExpertList(filteredRecommended)}
                </div>
              </div>
            )}
            {filteredRecentlyActive.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', padding: '0 4px', marginBottom: 6 }}>
                  <span className={styles.sectionHeading}>Recently Active ({filteredRecentlyActive.length})</span>
                </div>
                <div className={styles.cardGroup}>
                  {renderExpertList(filteredRecentlyActive)}
                </div>
              </div>
            )}
            {filteredRegular.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', padding: '0 4px', marginBottom: 6 }}>
                  <span className={styles.sectionHeading}>Regular ({filteredRegular.length})</span>
                </div>
                <div className={styles.cardGroup}>
                  {renderExpertList(filteredRegular)}
                </div>
              </div>
            )}
            {filteredNew.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px', marginBottom: 6 }}>
                  <span className={styles.sectionHeading}>Just Joined ({filteredNew.length})</span>
                  <button
                    onClick={fetchMatches}
                    style={{
                      padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(102,126,234,0.2)',
                      background: 'transparent', color: 'var(--color-primary, #667eea)', cursor: 'pointer',
                      fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4,
                    }}
                  >
                    Refresh
                  </button>
                </div>
                <div className={styles.cardGroup}>
                  {renderExpertList(filteredNew)}
                </div>
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
