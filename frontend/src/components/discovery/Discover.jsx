import React, { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { getStoredPrefs } from '../../config/matchPrefs';
import { useNavigate, useLocation } from 'react-router-dom';
import { profileAPI, friendsAPI, messagesAPI, safetyAPI } from '../../api';
import i18n from '../../i18n';
import { usePaymentStatusQuery } from '../../hooks/usePaymentStatusQuery';
import { getAvatarUrl } from '../../utils/avatar';
import UserAvatar from '../shared/UserAvatar';
import { getSocket } from '../../utils/socketManager';
import { useBadges } from '../../context/BadgeContext';
import BloopLogo from '../shared/BloopLogo';
import AdSlot from '../shared/AdSlot';
import { OnlineStatus } from '../shared/VerifiedBadge';
import VoicePlayButton from '../shared/VoicePlayButton';

// Ephemeral stranger chat - no DB, no history. Lives only while session active.
function StrangerChatOverlay({ session, currentUserId, darkMode, onSend, onTyping, onLeave }) {
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const messagesEndRef = useRef(null);
  const typingTimerRef = useRef(null);
  const sock = getSocket();

  useEffect(() => {
    const onPT = ({ isTyping: t }) => setPartnerTyping(t);
    sock?.on('stranger:partner_typing', onPT);
    return () => sock?.off('stranger:partner_typing', onPT);
  }, [sock]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session.messages]);

  const handleInput = (e) => {
    setInput(e.target.value);
    if (!isTyping) {
      setIsTyping(true);
      onTyping(true);
    }
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      setIsTyping(false);
      onTyping(false);
    }, 1500);
  };

  const handleSend = () => {
    const text = input.trim();
    if (!text) return;
    onSend(text);
    setInput('');
    clearTimeout(typingTimerRef.current);
    setIsTyping(false);
    onTyping(false);
  };

  const bg = 'var(--bg-page)';
  const card = 'var(--bg-card)';
  const tc = 'var(--text-primary)';
  const sub = 'var(--text-secondary)';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 8000, background: bg, display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '14px 16px',
          background: card,
          borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}`,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            background: 'linear-gradient(135deg,#667eea,#764ba2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 16,
            fontWeight: 700,
            color: '#fff',
            flexShrink: 0,
          }}
        >
          {session.partnerName?.charAt(0)?.toUpperCase() || '?'}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: tc, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {session.partnerName}
          </div>
          <div style={{ fontSize: 11, color: '#86EB22', fontWeight: 600 }}>
            {partnerTyping ? 'typing…' : '● Live chat · no history saved'}
          </div>
        </div>
        <button
          onClick={onLeave}
          style={{
            padding: '6px 14px',
            borderRadius: 10,
            border: 'none',
            background: 'rgba(239,68,68,0.12)',
            color: '#ef4444',
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          Leave
        </button>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {session.messages.length === 0 && (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              textAlign: 'center',
              padding: '40px 24px',
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                background: darkMode ? 'rgba(139,92,246,0.12)' : 'rgba(139,92,246,0.08)',
                border: `1px solid ${darkMode ? 'rgba(139,92,246,0.25)' : 'rgba(139,92,246,0.18)'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 4,
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#a78bfa"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: tc, letterSpacing: '-0.2px' }}>Say hello</div>
            <div style={{ fontSize: 12, color: sub, lineHeight: 1.6, maxWidth: 180 }}>Chat disappears when either of you leaves.</div>
          </div>
        )}
        {session.messages.map((msg) => {
          const isMine = String(msg.fromId) === String(currentUserId);
          return (
            <div key={msg.id} style={{ display: 'flex', justifyContent: isMine ? 'flex-end' : 'flex-start' }}>
              <div
                style={{
                  maxWidth: '75%',
                  padding: '9px 13px',
                  borderRadius: isMine ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                  background: isMine ? 'linear-gradient(135deg,#667eea,#764ba2)' : card,
                  color: isMine ? '#fff' : tc,
                  border: isMine
                    ? 'none'
                    : `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'}`,
                  fontSize: 14,
                  lineHeight: 1.4,
                  wordBreak: 'break-word',
                }}
              >
                {msg.text}
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          padding: '12px 16px',
          background: card,
          borderTop: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}`,
          flexShrink: 0,
        }}
      >
        <input
          value={input}
          onChange={handleInput}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSend())}
          placeholder="Type a message…"
          style={{
            flex: 1,
            padding: '10px 14px',
            borderRadius: 22,
            border: `1px solid ${darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'}`,
            background: darkMode ? 'rgba(255,255,255,0.05)' : '#f8fafc',
            color: tc,
            fontSize: 14,
            outline: 'none',
            fontFamily: 'inherit',
          }}
        />
        <button
          onClick={handleSend}
          disabled={!input.trim()}
          style={{
            width: 42,
            height: 42,
            borderRadius: '50%',
            border: 'none',
            background: input.trim()
              ? 'linear-gradient(135deg,#667eea,#764ba2)'
              : darkMode
              ? 'rgba(255,255,255,0.08)'
              : '#e2e8f0',
            color: input.trim() ? '#fff' : sub,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: input.trim() ? 'pointer' : 'default',
            flexShrink: 0,
            transition: 'all 0.15s',
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// --- Daily connect limit helpers (free users: 10/day) ---
const FREE_DAILY_LIMIT = 10;
function getDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    return data.date === today ? data.count || 0 : 0;
  } catch {
    return 0;
  }
}
function incrementDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    const count = data.date === today ? (data.count || 0) + 1 : 1;
    localStorage.setItem('bloop_connects', JSON.stringify({ date: today, count }));
    return count;
  } catch {
    return 1;
  }
}

// --- Country flag helper ---
const COUNTRY_FLAGS = {
  'united states': 'us',
  canada: 'ca',
  'united kingdom': 'gb',
  australia: 'au',
  india: 'in',
  germany: 'de',
  france: 'fr',
  italy: 'it',
  spain: 'es',
  netherlands: 'nl',
  sweden: 'se',
  norway: 'no',
  denmark: 'dk',
  finland: 'fi',
  ireland: 'ie',
  'new zealand': 'nz',
  singapore: 'sg',
  japan: 'jp',
  'south korea': 'kr',
  brazil: 'br',
  mexico: 'mx',
  argentina: 'ar',
  chile: 'cl',
  colombia: 'co',
  peru: 'pe',
  'south africa': 'za',
  nigeria: 'ng',
  kenya: 'ke',
  egypt: 'eg',
  uae: 'ae',
  'saudi arabia': 'sa',
  israel: 'il',
  turkey: 'tr',
  greece: 'gr',
  portugal: 'pt',
  poland: 'pl',
  austria: 'at',
  switzerland: 'ch',
  belgium: 'be',
  'czech republic': 'cz',
  thailand: 'th',
  vietnam: 'vn',
  malaysia: 'my',
  indonesia: 'id',
  philippines: 'ph',
  pakistan: 'pk',
  bangladesh: 'bd',
};

// India-only launch: show the city. Flip to true to bring back the country flag (tap flag → city).
const SHOW_COUNTRY_FLAG = false;

function getCountryFlag(location) {
  if (!location) return '🌐';
  // Extract country: try after last comma ("City, Country"), or use full string
  const parts = location.split(',').map((s) => s.trim());
  const country = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  const code = COUNTRY_FLAGS[country.toLowerCase()];
  if (code) {
    return (
      <img
        src={`https://flagcdn.com/20x15/${code}.png`}
        alt={country}
        style={{ width: 18, height: 13, borderRadius: 2, objectFit: 'cover', verticalAlign: 'middle' }}
      />
    );
  }
  return '🌐';
}

function SponsoredAdRow() {
  return <AdSlot style={{ margin: '4px 0', borderRadius: 12 }} />;
}

// --- City extractor: "Mumbai, India" → "Mumbai" ---
function getCityName(location) {
  if (!location) return null;
  const parts = location.split(',').map((s) => s.trim());
  return parts.length > 1 ? parts[0] : null;
}

// --- Compact User Row (~44px tall) ---
function UserRow({
  match,
  onConnect,
  onChat,
  onCall,
  onBlock,
  isGuest,
  onGuestGate,
  sendingRequest,
  callingId,
  darkMode = false,
}) {
  const navigate = useNavigate();
  const [showModal, setShowModal] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [showSignInPrompt, setShowSignInPrompt] = useState(false);
  const [tx, setTx] = useState(0);
  const [swiped, setSwiped] = useState(false);
  const longPressTimer = useRef(null);
  const rowRef = useRef(null);
  const startX = useRef(0);
  const startY = useRef(0);
  const isDragging = useRef(false);
  const txRef = useRef(0);
  const THRESHOLD = 72;

  const [showCity, setShowCity] = useState(false);
  const cityName = getCityName(match.location);

  // Touch swipe: right → audio call, left → video call
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const onTouchStart = (e) => {
      const t = e.touches[0];
      startX.current = t.clientX;
      startY.current = t.clientY;
      isDragging.current = false;
      longPressTimer.current = setTimeout(() => setShowActions(true), 500);
    };

    const onTouchMove = (e) => {
      const t = e.touches[0];
      const dx = t.clientX - startX.current;
      const dy = t.clientY - startY.current;
      if (!isDragging.current) {
        if (Math.abs(dx) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) return; // vertical scroll — don't intercept
        isDragging.current = true;
        clearTimeout(longPressTimer.current);
      }
      if (isDragging.current) {
        e.preventDefault();
        const clamped = Math.max(-(THRESHOLD + 24), Math.min(THRESHOLD + 24, dx));
        txRef.current = clamped;
        setTx(clamped);
      }
    };

    const onTouchEnd = (e) => {
      clearTimeout(longPressTimer.current);
      if (isDragging.current) {
        const dx = (e.changedTouches[0]?.clientX ?? startX.current) - startX.current;
        txRef.current = 0;
        setTx(0);
        isDragging.current = false;
        if (dx >= THRESHOLD) {
          setSwiped(true);
          setTimeout(() => {
            setSwiped(false);
            isGuest ? onGuestGate() : onCall(match, 'audio');
          }, 160);
        } else if (dx <= -THRESHOLD) {
          setSwiped(true);
          setTimeout(() => {
            setSwiped(false);
            isGuest ? onGuestGate() : onCall(match, 'video');
          }, 160);
        }
      }
    };

    const onTouchCancel = () => {
      clearTimeout(longPressTimer.current);
      isDragging.current = false;
      txRef.current = 0;
      setTx(0);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [isGuest, match, onCall, onGuestGate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mouse drag (desktop) — same bidirectional logic
  const handlePointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button > 0) return;
    startX.current = e.clientX;
    isDragging.current = false;
    longPressTimer.current = setTimeout(() => setShowActions(true), 500);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };
  const handlePointerMove = (e) => {
    if (e.pointerType !== 'mouse') return;
    const delta = e.clientX - startX.current;
    if (!isDragging.current && Math.abs(delta) > 8) {
      isDragging.current = true;
      clearTimeout(longPressTimer.current);
    }
    if (isDragging.current) {
      const clamped = Math.max(-(THRESHOLD + 24), Math.min(THRESHOLD + 24, delta));
      txRef.current = clamped;
      setTx(clamped);
    }
  };
  const handlePointerUp = (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(longPressTimer.current);
    if (isDragging.current) {
      const delta = e.clientX - startX.current;
      txRef.current = 0;
      setTx(0);
      isDragging.current = false;
      if (delta >= THRESHOLD) {
        setSwiped(true);
        setTimeout(() => {
          setSwiped(false);
          isGuest ? onGuestGate() : onCall(match, 'audio');
        }, 160);
      } else if (delta <= -THRESHOLD) {
        setSwiped(true);
        setTimeout(() => {
          setSwiped(false);
          isGuest ? onGuestGate() : onCall(match, 'video');
        }, 160);
      }
    }
  };
  const handlePointerCancel = (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(longPressTimer.current);
    isDragging.current = false;
    txRef.current = 0;
    setTx(0);
  };

  const audioPct = Math.min(1, Math.max(0, tx / THRESHOLD));
  const videoPct = Math.min(1, Math.max(0, -tx / THRESHOLD));

  return (
    <>
      {/* Outer wrapper clips both reveal panels */}
      <div
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)'}`,
        }}
      >
        {/* Right-swipe hint: Audio call (green) */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            paddingLeft: 16,
            gap: 6,
            background: 'linear-gradient(90deg, rgba(34,197,94,0.22), rgba(34,197,94,0.06))',
            opacity: audioPct,
            pointerEvents: 'none',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.63 3.42 2 2 0 0 1 3.6 1.26h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.89a16 16 0 0 0 6.06 6.06l1.95-.95a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
          </svg>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#f59e0b' }}>Audio Call</span>
        </div>

        {/* Left-swipe hint: Video call (purple) */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            paddingRight: 16,
            gap: 6,
            background: 'linear-gradient(270deg, rgba(139,92,246,0.22), rgba(139,92,246,0.06))',
            opacity: videoPct,
            pointerEvents: 'none',
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 700, color: '#8b5cf6' }}>Video Call</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="23 7 16 12 23 17 23 7" />
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
          </svg>
        </div>

        <div
          role="button"
          tabIndex={0}
          ref={rowRef}
          onClick={() => {
            if (!isDragging.current && !showActions)  onChat(match);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (!showActions)  onChat(match);
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '5px 10px 5px 12px',
            minHeight: '44px',
            position: 'relative',
            cursor: 'pointer',
            touchAction: 'pan-y',
            userSelect: 'none',
            outline: 'none',
            transform: `translateX(${tx}px)`,
            transition:
              tx === 0
                ? 'transform 0.25s cubic-bezier(0.25,1,0.5,1), background 0.15s'
                : 'background 0.15s',
            background: swiped
              ? darkMode
                ? 'rgba(255,255,255,0.06)'
                : 'rgba(0,0,0,0.04)'
              : 'transparent',
          }}
          onMouseEnter={(e) => {
            if (!isDragging.current)
              e.currentTarget.style.background = darkMode
                ? 'rgba(255,255,255,0.03)'
                : 'rgba(0,0,0,0.02)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
          }}
        >
          {/* Avatar 32px */}
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <div
              style={{
                padding: 1.5,
                borderRadius: 10,
                background: darkMode ? 'rgba(255,255,255,0.1)' : '#ececec',
              }}
            >
              <div
                style={{
                  borderRadius: 8.5,
                  overflow: 'hidden',
                  border: `1.5px solid ${darkMode ? '#1c1c1e' : '#fff'}`,
                  lineHeight: 0,
                }}
              >
                <UserAvatar user={match} size={32} />
              </div>
            </div>
            <OnlineStatus
              status={match.chat_status}
              isOnline={match.is_online}
              lastActive={match.last_active}
              size={9}
              style={{ position: 'absolute', bottom: -1, right: -1 }}
            />
          </div>

          {/* Name + Age — fixed columns so ages align across all rows */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4, overflow: 'hidden' }}>
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                fontSize: '12px',
                fontWeight: '600',
                minWidth: 0,
                flexShrink: 1,
                color: match.gender === 'female' ? '#ec4899' : darkMode ? '#f1f5f9' : '#1e293b',
              }}
            >
              {match.name}
            </span>
            {match.age && (
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 600,
                  flexShrink: 0,
                  color: darkMode ? '#fcd34d' : '#d97706',
                  background: darkMode ? 'rgba(252,211,77,0.1)' : 'rgba(217,119,6,0.07)',
                  border: `1px solid ${darkMode ? 'rgba(252,211,77,0.25)' : 'rgba(217,119,6,0.18)'}`,
                  boxShadow: darkMode ? '0 0 6px rgba(252,211,77,0.25)' : 'none',
                  borderRadius: 20,
                  padding: '1px 6px',
                }}
              >
                {match.age}
              </span>
            )}
            {match.account_type === 'earner' && (
              <span
                title="Available for premium calls too"
                style={{
                  fontSize: '9px',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  padding: '1px 5px',
                  borderRadius: 4,
                  flexShrink: 0,
                  background: darkMode ? 'rgba(251,191,36,0.15)' : 'rgba(251,191,36,0.18)',
                  color: '#d97706',
                }}
              >
                EARNER
              </span>
            )}
            {match.chat_status === 'away' || match.chat_status === 'busy' ? (
              <span
                title={match.chat_status === 'busy' ? 'On a call right now' : 'Not replying right now'}
                style={{
                  fontSize: '9px',
                  fontWeight: 700,
                  padding: '2px 5px',
                  borderRadius: 4,
                  flexShrink: 0,
                  ...(match.chat_status === 'busy'
                    ? { border: '1px solid rgba(196,88,10,0.45)', color: '#C4580A' }
                    : {
                        background: darkMode ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.12)',
                        color: darkMode ? '#94a3b8' : '#64748b',
                      }),
                }}
              >
                {match.chat_status === 'busy' ? 'ON A CALL' : 'AWAY'}
              </span>
            ) : match.avg_reply_secs ? (
              <span
                title="Typical reply time"
                style={{ fontSize: '9.5px', fontWeight: 600, flexShrink: 0, color: '#d97706', whiteSpace: 'nowrap' }}
              >
                replies ~{match.avg_reply_secs < 60 ? '<1' : Math.round(match.avg_reply_secs / 60)}m
              </span>
            ) : null}
          </div>

          <VoicePlayButton
            url={match.voice_intro_url}
            duration={match.voice_intro_duration_sec}
            label={`${match.name}'s voice intro`}
            guestLimit={isGuest}
            onGuestLimit={onGuestGate}
          />

          {/* Flag + City (off while SHOW_COUNTRY_FLAG is false) */}
          {SHOW_COUNTRY_FLAG && (match.location || match.country) && (
            <span
              onClick={(e) => e.stopPropagation()}
              title={match.location || match.country}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3, flexShrink: 0, minWidth: 100 }}
            >
              {cityName && showCity && (
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 600,
                    color: darkMode ? '#67e8f9' : '#0891b2',
                    background: darkMode ? 'rgba(103,232,249,0.1)' : 'rgba(8,145,178,0.08)',
                    border: `1px solid ${darkMode ? 'rgba(103,232,249,0.25)' : 'rgba(8,145,178,0.2)'}`,
                    boxShadow: darkMode ? '0 0 6px rgba(103,232,249,0.2)' : 'none',
                    borderRadius: 20,
                    padding: '1px 7px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {cityName}
                </span>
              )}
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  setShowCity((v) => !v);
                }}
                style={{ fontSize: '14px', lineHeight: 1, opacity: 0.9, cursor: 'pointer' }}
              >
                {getCountryFlag(match.location || match.country)}
              </span>
            </span>
          )}

          {/* City (India-focused) */}
          {!SHOW_COUNTRY_FLAG && cityName && (
            <span
              title={match.location || cityName}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                flexShrink: 0,
                maxWidth: 110,
                fontSize: '10px',
                fontWeight: 600,
                color: darkMode ? '#67e8f9' : '#0891b2',
                background: darkMode ? 'rgba(103,232,249,0.1)' : 'rgba(8,145,178,0.08)',
                border: `1px solid ${darkMode ? 'rgba(103,232,249,0.25)' : 'rgba(8,145,178,0.2)'}`,
                borderRadius: 20,
                padding: '2px 7px 2px 5px',
                whiteSpace: 'nowrap',
              }}
            >
              <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{cityName}</span>
            </span>
          )}

          {/* Profile info button */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowModal(true);
            }}
            title="View profile info"
            aria-label="View profile info"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 26,
              height: 26,
              borderRadius: '50%',
              flexShrink: 0,
              border: `1px solid ${darkMode ? 'rgba(139,92,246,0.45)' : 'rgba(99,102,241,0.3)'}`,
              background: darkMode ? 'rgba(139,92,246,0.12)' : 'rgba(99,102,241,0.07)',
              cursor: 'pointer',
              color: darkMode ? '#a78bfa' : '#7c3aed',
              fontFamily: 'inherit',
              transition: 'all 0.15s',
              padding: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = darkMode ? 'rgba(139,92,246,0.22)' : 'rgba(99,102,241,0.14)';
              e.currentTarget.style.transform = 'translateX(-1px)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = darkMode ? 'rgba(139,92,246,0.12)' : 'rgba(99,102,241,0.07)';
              e.currentTarget.style.transform = 'none';
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="8" strokeWidth="3.5" />
              <line x1="12" y1="12" x2="12" y2="16" />
            </svg>
          </button>
        </div>

        <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes userModalCenter{from{opacity:0;transform:scale(0.92)}to{opacity:1;transform:scale(1)}} @keyframes rcGlow{0%,100%{box-shadow:0 0 10px 2px rgba(139,92,246,0.38),0 0 24px 4px rgba(99,102,241,0.18)}50%{box-shadow:0 0 22px 7px rgba(139,92,246,0.68),0 0 48px 12px rgba(99,102,241,0.39)}} @keyframes discoverActionsIn{from{opacity:0;transform:scale(0.92)}to{opacity:1;transform:scale(1)}} @keyframes bellRing{0%,100%{transform:rotate(0deg)}10%{transform:rotate(18deg)}20%{transform:rotate(-16deg)}30%{transform:rotate(14deg)}40%{transform:rotate(-12deg)}50%{transform:rotate(0deg)}} @keyframes phoneTring{0%,100%{transform:rotate(0deg)}8%{transform:rotate(-20deg)}16%{transform:rotate(20deg)}24%{transform:rotate(-18deg)}32%{transform:rotate(18deg)}40%{transform:rotate(-14deg)}48%{transform:rotate(14deg)}56%{transform:rotate(-8deg)}64%{transform:rotate(8deg)}72%{transform:rotate(0deg)}}`}</style>

        {/* Long-press action overlay */}
        {showActions && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setShowActions(false);
            }}
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: 'inherit',
              background: darkMode ? 'rgba(10,10,20,0.88)' : 'rgba(255,255,255,0.92)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              zIndex: 10,
              animation: 'discoverActionsIn 0.15s ease',
            }}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowActions(false);
                isGuest ? onGuestGate() : onConnect(match.id, match.name);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 14px',
                borderRadius: 20,
                border: 'none',
                cursor: 'pointer',
                background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                fontFamily: 'inherit',
                boxShadow: '0 2px 10px rgba(99,102,241,0.4)',
              }}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ animation: 'bellRing 1.4s ease-in-out infinite', transformOrigin: 'top center' }}
              >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="19" y1="8" x2="19" y2="14" />
                <line x1="22" y1="11" x2="16" y2="11" />
              </svg>
              Add Friend
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowActions(false);
                onChat(match);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 14px',
                borderRadius: 20,
                border: 'none',
                cursor: 'pointer',
                background: darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)',
                color: darkMode ? '#fff' : '#1e293b',
                fontSize: 12,
                fontWeight: 700,
                fontFamily: 'inherit',
              }}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ animation: 'phoneTring 1.2s ease-in-out infinite', transformOrigin: 'center' }}
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              Message
            </button>
            {!isGuest && onBlock && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowActions(false);
                  const name = match.name || i18n.t('block.thisUser');
                  if (
                    window.confirm(
                      `${i18n.t('block.confirmTitle', { name })}\n\n${i18n.t('block.confirmBody')}`
                    )
                  ) {
                    onBlock(match.id, match.name);
                  }
                }}
                aria-label={i18n.t('block.blockUser', {
                  name: match.name || i18n.t('block.thisUser'),
                })}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 14px',
                  borderRadius: 20,
                  border: 'none',
                  cursor: 'pointer',
                  background: darkMode ? 'rgba(239,68,68,0.16)' : 'rgba(239,68,68,0.1)',
                  color: '#ef4444',
                  fontSize: 12,
                  fontWeight: 700,
                  fontFamily: 'inherit',
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                </svg>
                {i18n.t('block.block')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Profile details modal — premium futuristic bottom-sheet */}
      {showModal && (
        <div
          onClick={() => setShowModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(18px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '320px',
              background: darkMode ? '#1c1c1e' : '#f5f5f7',
              borderRadius: '18px',
              border: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'}`,
              boxShadow: darkMode ? '0 24px 60px rgba(0,0,0,0.7)' : '0 16px 48px rgba(0,0,0,0.12)',
              overflow: 'hidden',
              animation: 'userModalCenter 0.2s cubic-bezier(0.34,1.2,0.64,1)',
            }}
          >
            {/* Header row */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '18px 18px 16px',
                borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
              }}
            >
              {/* Avatar */}
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <div
                  style={{
                    padding: 2,
                    borderRadius: 16,
                    background: darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                  }}
                >
                  <div
                    style={{
                      borderRadius: 14,
                      overflow: 'hidden',
                      border: `2px solid ${darkMode ? '#1c1c1e' : '#fff'}`,
                      lineHeight: 0,
                    }}
                  >
                    <UserAvatar user={match} size={56} />
                  </div>
                </div>
                {match.is_online && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 1,
                      right: 1,
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: match.chat_status === 'busy' ? '#C4580A' : '#f59e0b',
                      border: `2px solid ${darkMode ? '#1c1c1e' : '#f5f5f7'}`,
                    }}
                  />
                )}
              </div>

              {/* Name + meta */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                  <span
                    style={{
                      fontSize: 17,
                      fontWeight: 700,
                      letterSpacing: '-0.2px',
                      color:
                        match.gender === 'female' ? '#ec4899' : darkMode ? '#f5f5f7' : '#1c1c1e',
                    }}
                  >
                    {match.name}
                  </span>
                  {match.age && (
                    <span style={{ fontSize: 13, color: darkMode ? '#8e8e93' : '#6d6d72', fontWeight: 500 }}>
                      {match.age}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {SHOW_COUNTRY_FLAG && (match.location || match.country) && (
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 12,
                        color: darkMode ? '#8e8e93' : '#6d6d72',
                        fontWeight: 500,
                      }}
                    >
                      <span style={{ lineHeight: 1 }}>{getCountryFlag(match.location || match.country)}</span>
                      {cityName && cityName}
                    </span>
                  )}
                  {!SHOW_COUNTRY_FLAG && cityName && (
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 12,
                        color: darkMode ? '#8e8e93' : '#6d6d72',
                        fontWeight: 500,
                      }}
                    >
                      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                      {cityName}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color:
                        match.chat_status === 'busy'
                          ? '#C4580A'
                          : match.is_online
                          ? '#f59e0b'
                          : darkMode
                          ? '#48484a'
                          : '#aeaeb2',
                      ...(match.chat_status === 'busy'
                        ? { border: '1px solid rgba(196,88,10,0.45)', borderRadius: 4, padding: '2px 6px' }
                        : match.is_online
                        ? { border: '1px solid rgba(245,158,11,0.45)', borderRadius: 4, padding: '2px 6px' }
                        : {}),
                    }}
                  >
                    {match.chat_status === 'busy'
                      ? '• On a call'
                      : match.is_online
                      ? '• Online'
                      : 'o Offline'}
                  </span>
                </div>
              </div>

              {/* Close */}
              <button
                onClick={() => setShowModal(false)}
                aria-label="Close"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  border: 'none',
                  flexShrink: 0,
                  background: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)',
                  color: darkMode ? '#8e8e93' : '#6d6d72',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <IcClose />
              </button>
            </div>

            {/* Voice intro */}
            {match.voice_intro_url && (
              <div style={{ padding: '14px 18px 0' }}>
                <VoicePlayButton
                  url={match.voice_intro_url}
                  duration={match.voice_intro_duration_sec}
                  label={`Hear ${match.name?.split(' ')[0] || 'their'} voice`}
                  guestLimit={isGuest}
                  onGuestLimit={onGuestGate}
                  variant="bar"
                />
              </div>
            )}

            {/* Bio */}
            {match.bio && (
              <div
                style={{
                  padding: '14px 18px',
                  borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontSize: 13,
                    lineHeight: 1.55,
                    color: darkMode ? '#aeaeb2' : '#48484a',
                    display: '-webkit-box',
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {match.bio}
                </p>
              </div>
            )}

            {/* Interests */}
            {match.interests?.length > 0 && (
              <div
                style={{
                  padding: '12px 18px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                  borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
                }}
              >
                {match.interests.slice(0, 5).map((interest) => (
                  <span
                    key={interest}
                    style={{
                      padding: '3px 10px',
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 500,
                      background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
                      color: darkMode ? '#aeaeb2' : '#48484a',
                      border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'}`,
                    }}
                  >
                    {interest}
                  </span>
                ))}
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', gap: 1, padding: '0' }}>
              <button
                onClick={() => {
                  setShowModal(false);
                  onChat(match);
                }}
                style={{
                  flex: 1,
                  padding: '14px 8px',
                  border: 'none',
                  background: 'transparent',
                  color: '#3b82f6',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  borderTop: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
                  transition: 'background 0.12s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                Message
              </button>
              {(() => {
                const matchIsGuest = !!(match.is_guest || (match.name || '').startsWith('guest_') || match.account_type === 'guest');
                const eitherGuest = isGuest || matchIsGuest;
                const addDisabled = eitherGuest || sendingRequest === match.id;
                return (
                  <>
                    <div
                      style={{
                        width: 1,
                        background: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
                        alignSelf: 'stretch',
                        marginTop: 1,
                      }}
                    />
                    <button
                      onClick={() => {
                        if (isGuest) {
                          setShowSignInPrompt(true);
                          return;
                        }
                        if (matchIsGuest) return;
                        setShowModal(false);
                        onConnect(match.id, match.name);
                      }}
                      disabled={addDisabled && !isGuest}
                      style={{
                        flex: 1,
                        padding: '14px 8px',
                        border: 'none',
                        background: 'transparent',
                        color: darkMode ? '#aeaeb2' : '#48484a',
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: eitherGuest ? (isGuest ? 'pointer' : 'not-allowed') : sendingRequest === match.id ? 'not-allowed' : 'pointer',
                        fontFamily: 'inherit',
                        opacity: eitherGuest ? 0.35 : sendingRequest === match.id ? 0.5 : 1,
                        borderTop: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
                        transition: 'background 0.12s',
                      }}
                      onMouseEnter={(e) => {
                        if (!addDisabled || isGuest)
                          e.currentTarget.style.background = darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      {sendingRequest === match.id ? (
                        <span
                          style={{
                            width: 13,
                            height: 13,
                            border: '2px solid rgba(150,150,150,0.3)',
                            borderTopColor: '#8e8e93',
                            borderRadius: '50%',
                            display: 'inline-block',
                            animation: 'spin 0.75s linear infinite',
                          }}
                        />
                      ) : (
                        'Add Friend'
                      )}
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {showSignInPrompt && (
        <div
          onClick={() => setShowSignInPrompt(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: darkMode ? '#1c1c1e' : '#fff',
              borderRadius: 18,
              padding: '28px 24px 20px',
              width: 300,
              textAlign: 'center',
              boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
            }}
          >
            <div style={{ fontSize: 36, marginBottom: 10 }}>👋</div>
            <div style={{ fontSize: 17, fontWeight: 700, color: darkMode ? '#fff' : '#1c1c1e', marginBottom: 8 }}>
              Sign in to add friends
            </div>
            <div style={{ fontSize: 13, color: darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.45)', marginBottom: 22, lineHeight: 1.5 }}>
              Create a free account to connect with people.
            </div>
            <button
              onClick={() => navigate('/signin')}
              style={{
                width: '100%',
                padding: '11px 0',
                borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                color: '#fff',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
                marginBottom: 10,
              }}
            >
              Sign In / Sign Up
            </button>
            <button
              onClick={() => setShowSignInPrompt(false)}
              style={{
                width: '100%',
                padding: '9px 0',
                borderRadius: 12,
                border: 'none',
                background: 'transparent',
                color: darkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.35)',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Maybe later
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// --- Aurora glow wallpaper — canvas appended to body to bypass stacking contexts ---
const DiscoverWallpaper = memo(function DiscoverWallpaper({ darkMode }) {
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:0;pointer-events:none;';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    let raf;
    let t = 0;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const blobs = darkMode
      ? [
          { ox: 0.2, oy: 0.25, r: 0.55, ph: 0, spd: 0.00055, h: 32, s: 90, l: 58, a: 0.2 },
          { ox: 0.75, oy: 0.6, r: 0.6, ph: 2.1, spd: 0.00042, h: 20, s: 85, l: 52, a: 0.17 },
          { ox: 0.1, oy: 0.75, r: 0.5, ph: 4.0, spd: 0.0006, h: 42, s: 82, l: 54, a: 0.15 },
        ]
      : [
          { ox: 0.2, oy: 0.25, r: 0.55, ph: 0, spd: 0.00055, h: 35, s: 80, l: 72, a: 0.15 },
          { ox: 0.75, oy: 0.6, r: 0.6, ph: 2.1, spd: 0.00042, h: 22, s: 75, l: 74, a: 0.13 },
          { ox: 0.1, oy: 0.75, r: 0.5, ph: 4.0, spd: 0.0006, h: 45, s: 72, l: 76, a: 0.11 },
        ];

    const draw = () => {
      t++;
      const W = canvas.width,
        H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (darkMode) {
        ctx.fillStyle = 'rgba(14,9,4,0.92)';
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = 'rgba(255,250,243,0.88)';
        ctx.fillRect(0, 0, W, H);
      }
      blobs.forEach((b) => {
        const x = (b.ox + Math.sin(t * b.spd + b.ph) * 0.13) * W;
        const y = (b.oy + Math.cos(t * b.spd * 1.3 + b.ph) * 0.1) * H;
        const r = b.r * Math.min(W, H);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `hsla(${b.h},${b.s}%,${b.l}%,${b.a})`);
        g.addColorStop(1, `hsla(${b.h},${b.s}%,${b.l}%,0)`);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
      });
      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    };
  }, [darkMode]);

  return null;
});

export default function Discover({
  darkMode = false,
  activeGender: activeGenderProp,
  freeOnly: freeOnlyProp,
  setFreeOnly: setFreeOnlyProp,
  showFilterPanel: showFilterPanelProp,
  setShowFilterPanel: setShowFilterPanelProp,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [matches, setMatches] = useState([]);
  const [roomStats, setRoomStats] = useState(null);
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sendingRequest, setSendingRequest] = useState(null);
  const [callingId, setCallingId] = useState(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [toast, setToast] = useState(null);

  // Client-side filters (no DB calls)
  const [freeOnlyLocal, setFreeOnlyLocal] = useState(false);
  const [activeGenderLocal, setActiveGenderLocal] = useState('all');
  const activeGender = activeGenderProp !== undefined ? activeGenderProp : activeGenderLocal;
  const freeOnly = freeOnlyProp !== undefined ? freeOnlyProp : freeOnlyLocal;
  const setFreeOnly = setFreeOnlyProp || setFreeOnlyLocal;
  const setActiveGender = setActiveGenderLocal;

  const [showFilterPanelLocal, setShowFilterPanelLocal] = useState(false);
  const showFilterPanel = showFilterPanelProp !== undefined ? showFilterPanelProp : showFilterPanelLocal;
  const setShowFilterPanel = setShowFilterPanelProp || setShowFilterPanelLocal;

  const [activeAge, setActiveAge] = useState('all');
  const [sameCountryOnly, setSameCountryOnly] = useState(false);
  const [activeCountry, setActiveCountry] = useState('');
  const [activeCity, setActiveCity] = useState('');
  const [activePurpose, setActivePurpose] = useState('all');
  const [myPurpose, setMyPurposeState] = useState(() => getStoredPrefs().purpose || 'Open');
  const setMyPurpose = (val) => {
    setMyPurposeState(val);
    try {
      const p = JSON.parse(localStorage.getItem('matchPrefs') || '{}');
      localStorage.setItem('matchPrefs', JSON.stringify({ ...p, purpose: val }));
      window.dispatchEvent(new CustomEvent('bloop:my-purpose', { detail: val }));
    } catch {}
  };

  const [activeRelGoal, setActiveRelGoal] = useState('all');
  const [activeCommStyle, setActiveCommStyle] = useState('all');
  const [activePersonalityFilters, setActivePersonalityFilters] = useState([]);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [hasProfilePicOnly, setHasProfilePicOnly] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const filterTimerRef = useRef(null);
  const [quickConnecting, setQuickConnecting] = useState(false);
  const { data: paymentStatus } = usePaymentStatusQuery();
  const isPremium = !!paymentStatus?.isActive;
  const [showPaywall, setShowPaywall] = useState(false);
  const currentUser = useMemo(() => JSON.parse(localStorage.getItem('user') || '{}'), []);
  const isGuest = !!(currentUser?.is_guest || currentUser?.account_type === 'guest');

  // Pending-request IDs from localStorage (expires after 7 days)
  const [pendingRequestIds, setPendingRequestIds] = useState(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('bloop_pending_requests') || '{}');
      const cutoff = Date.now() - 7 * 86400000;
      return new Set(Object.keys(raw).filter((id) => raw[id] > cutoff));
    } catch {
      return new Set();
    }
  });

  // Show stale users (>7 days inactive) when user explicitly asks
  const [showStaleUsers, setShowStaleUsers] = useState(false);

  // — Stranger presence: join/leave/heartbeat via socket ————————
  const [isEnabled, setIsEnabled] = useState(false);
  // Incoming chat request state
  // Pending incoming requests live in BadgeContext (expire after the 3-min reply window)
  const { strangerRequests, resolveStrangerRequest, roomOnline } = useBadges();
  const incomingRequest = strangerRequests[0] || null;
  // Waiting for accept
  const [pendingTarget, setPendingTarget] = useState(null);
  // Active stranger chat session
  const [activeSession, setActiveSession] = useState(null); // { sessionId, partnerName, partnerId, messages }

  const isOnStrangersPage = location.pathname.startsWith('/chat-with-strangers');

  // Clear active stranger session when navigating away from the strangers page
  useEffect(() => {
    if (!isOnStrangersPage && activeSession) {
      getSocket()?.emit('stranger:end_chat');
      setActiveSession(null);
    }
  }, [isOnStrangersPage]); // eslint-disable-line

  // Auto-retract filter panel after 5 s; any filter interaction resets the timer
  useEffect(() => {
    if (!showFilterPanel) {
      clearTimeout(filterTimerRef.current);
      return;
    }
    filterTimerRef.current = setTimeout(() => setShowFilterPanel(false), 5000);
    return () => clearTimeout(filterTimerRef.current);
  }, [showFilterPanel, activeGender, activeAge, activeCountry, activeCity, activePurpose, activeRelGoal, verifiedOnly, hasProfilePicOnly, onlineOnly]); // eslint-disable-line

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !isOnStrangersPage) return;

    // Join stranger availability pool when on the page
    socket.emit('stranger:join');

    const onStatus = ({ available }) => setIsEnabled(available);
    const onChatStarted = ({ sessionId, partnerName, partnerId }) => {
      setPendingTarget(null);
      setActiveSession({ sessionId, partnerName, partnerId, messages: [] });
      setIsEnabled(false);
    };
    const onChatDeclined = () => {
      setPendingTarget(null);
      showToast('Request declined', 'info');
    };
    const onRequestFailed = ({ reason }) => {
      setPendingTarget(null);
      const msgs = {
        you_unavailable: 'You are not visible',
        target_unavailable: 'That person is no longer available',
        request_expired: 'Request expired',
        away: 'She’s away right now — try someone who’s active',
      };
      showToast(msgs[reason] || 'Request failed', 'error');
    };
    const onRequestSent = ({ targetId }) => setPendingTarget(targetId);
    const onChatEnded = () => {
      setActiveSession(null);
      showToast('Stranger left the chat', 'info');
      // Re-join availability
      socket.emit('stranger:join');
    };
    const onReceiveMessage = ({ sessionId, msg }) => {
      setActiveSession((prev) => {
        if (!prev || prev.sessionId !== sessionId) return prev;
        return { ...prev, messages: [...prev.messages, msg] };
      });
    };
    const onMessageSent = ({ sessionId, msg }) => {
      setActiveSession((prev) => {
        if (!prev || prev.sessionId !== sessionId) return prev;
        return { ...prev, messages: [...prev.messages, msg] };
      });
    };

    socket.on('stranger:status', onStatus);
    socket.on('stranger:chat_started', onChatStarted);
    socket.on('stranger:chat_declined', onChatDeclined);
    socket.on('stranger:request_failed', onRequestFailed);
    socket.on('stranger:request_sent', onRequestSent);
    socket.on('stranger:chat_ended', onChatEnded);
    socket.on('stranger:receive_message', onReceiveMessage);
    socket.on('stranger:message_sent', onMessageSent);

    // Accepted from the global request alert on another page
    const acceptFrom = location.state?.acceptChatFrom;
    if (acceptFrom) {
      socket.emit('stranger:chat_accept', { fromId: acceptFrom });
      resolveStrangerRequest(acceptFrom);
      navigate(location.pathname, { replace: true, state: {} });
    }

    return () => {
      socket.emit('stranger:leave');
      socket.off('stranger:status', onStatus);
      socket.off('stranger:chat_started', onChatStarted);
      socket.off('stranger:chat_declined', onChatDeclined);
      socket.off('stranger:request_failed', onRequestFailed);
      socket.off('stranger:request_sent', onRequestSent);
      socket.off('stranger:chat_ended', onChatEnded);
      socket.off('stranger:receive_message', onReceiveMessage);
      socket.off('stranger:message_sent', onMessageSent);
    };
  }, [isOnStrangersPage]); // eslint-disable-line

  const handlePauseToggle = () => {
    const socket = getSocket();
    if (!socket) return;
    if (isEnabled) {
      socket.emit('stranger:pause');
    } else {
      socket.emit('stranger:join');
    }
  };

  // Full country + city lists fetched from the entire DB (not just the 500-user match sample)
  const [allCountries, setAllCountries] = useState([]);
  const [allCitiesByCountry, setAllCitiesByCountry] = useState({});

  useEffect(() => {
    profileAPI
      .getLocations()
      .then((r) => {
        setAllCountries(r.data.countries || []);
        setAllCitiesByCountry(r.data.citiesByCountry || {});
      })
      .catch(() => {
        // Fallback: derive from match sample
        const set = new Set();
        const byCountry = {};
        matches.forEach((m) => {
          if (!m.country) return;
          set.add(m.country);
          const city = (m.location || '').split(',')[0].trim();
          if (city) {
            if (!byCountry[m.country]) byCountry[m.country] = new Set();
            byCountry[m.country].add(city);
          }
        });
        setAllCountries(Array.from(set).sort());
        const map = {};
        Object.entries(byCountry).forEach(([c, s]) => {
          map[c] = Array.from(s).sort();
        });
        setAllCitiesByCountry(map);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const citiesForCountry = activeCountry ? allCitiesByCountry[activeCountry] || [] : [];
  const allCities = useMemo(() => {
    const set = new Set();
    Object.values(allCitiesByCountry).forEach((cities) =>
      (Array.isArray(cities) ? cities : Array.from(cities)).forEach((c) => set.add(c))
    );
    return Array.from(set).sort();
  }, [allCitiesByCountry]);
  const availableCities = activeCountry ? citiesForCountry : allCities;

  // Reset city when country changes
  useEffect(() => {
    setActiveCity('');
  }, [activeCountry]);

  // --- Color palette ---
  const bg = 'var(--bg-page)';
  const cardBg = 'var(--bg-card)';
  const text = 'var(--text-primary)';
  const sub = 'var(--text-secondary)';
  const border = 'var(--border-color)';

  // --- Toast helper ---
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  // --- Fetch all matches once, keep in memory ---
  const loadedOnceRef = useRef(false);
  const refreshFailedRef = useRef(false); // one notice per failure streak, not one every 15s
  const fetchMatches = useCallback(async () => {
    try {
      // Only the first load shows the spinner; refreshes swap the list in place (no flicker).
      if (!loadedOnceRef.current) setLoading(true);
      setError('');
      const response = await profileAPI.getMatches(500, { scope: 'room' });
      setMatches(response.data.matches || []);
      setRoomStats(response.data.stats || null);
      loadedOnceRef.current = true;
      refreshFailedRef.current = false;
    } catch (err) {
      if (!loadedOnceRef.current) {
        setError(err.response?.data?.error || 'Failed to load');
        setMatches([]);
      } else if (!refreshFailedRef.current) {
        // Keep the last list on screen, but say it may be out of date.
        refreshFailedRef.current = true;
        showToast("Couldn't refresh — the list may be out of date", 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchMatches();
    let lastActivity = Date.now();
    const updateActivity = () => {
      lastActivity = Date.now();
    };
    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'click'];
    events.forEach((e) => document.addEventListener(e, updateActivity));

    // Auto-refresh every 15s while the user is active (rooms are capped, so this stays cheap)
    const refreshInterval = setInterval(() => {
      if (Date.now() - lastActivity < 120000 && document.visibilityState === 'visible') fetchMatches();
    }, 15000);

    // Heartbeat
    const heartbeatInterval = setInterval(async () => {
      if (Date.now() - lastActivity < 120000) {
        profileAPI.heartbeat().catch(() => {});
      }
    }, 60000);

    return () => {
      events.forEach((e) => document.removeEventListener(e, updateActivity));
      clearInterval(refreshInterval);
      clearInterval(heartbeatInterval);
    };
  }, [fetchMatches]);

  // --- Client-side filtering (zero extra DB calls) ---
  const { regularUsers, newUsers, recommendedUsers, recentlyActiveUsers, staleUsers } = useMemo(() => {
    const fiveMinAgo = Date.now() - 5 * 60 * 1000;
    const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    const filtered = matches.filter((m) => {
      if (m.id === currentUser.id) return false;
      if (pendingRequestIds.has(String(m.id))) return false;
      if (activeGender !== 'all' && m.gender !== activeGender) return false;
      if (activeAge !== 'all') {
        const [lo, hi] = activeAge === '51+' ? [51, 200] : activeAge.split('-').map(Number);
        if (m.age < lo || m.age > hi) return false;
      }
      if (sameCountryOnly && m.country !== currentUser.country) return false;
      if (activeCountry && m.country !== activeCountry) return false;
      if (activeCity && (m.location || '').split(',')[0].trim() !== activeCity) return false;
      if (activePurpose !== 'all') {
        const purposeMap = {
          friends: ['friends'],
          love: ['love'],
          casual: ['vibing', 'conversations'],
          open: ['all', null, undefined, ''],
        };
        const allowed = purposeMap[activePurpose] || [];
        const rg = m.relationship_goal || '';
        if (!allowed.includes(rg) && !allowed.includes('all')) return false;
      }
      if (activeRelGoal !== 'all' && m.relationship_goal !== activeRelGoal) return false;
      if (activeCommStyle !== 'all' && m.conflict_resolution !== activeCommStyle) return false;
      // is_verified is computed server-side from the real rule (phone OR email verified)
      if (verifiedOnly && !m.is_verified) return false;
      if (hasProfilePicOnly && !m.profile_picture) return false;
      if (onlineOnly && !m.is_online) return false;
      if (freeOnly && m.account_type === 'earner') return false;
      return true;
    });

    const newU = [];
    const regU = [];
    const recActive = [];
    const staleU = [];

    filtered.forEach((m) => {
      const loggedIn = m.last_login || m.created_at;
      const loginTime = loggedIn ? new Date(loggedIn).getTime() : 0;
      if (loginTime > fiveMinAgo) {
        newU.push(m);
      } else if (m.is_online || loginTime > thirtyMinAgo) {
        recActive.push(m);
      } else if (loginTime > sevenDaysAgo) {
        regU.push(m); // active within 7 days — show by default
      } else {
        staleU.push(m); // inactive >7 days — hidden unless user asks
      }
    });

    // Recommended: matching goal or country + has profile content (up to 10)
    const recommended = filtered
      .filter((m) => {
        const goalMatch = currentUser.relationship_goal && m.relationship_goal === currentUser.relationship_goal;
        const countryMatch = currentUser.country && m.country === currentUser.country;
        return (goalMatch || countryMatch) && (m.is_verified || m.profile_picture);
      })
      .slice(0, 10);

    return {
      regularUsers: regU,
      newUsers: newU,
      recommendedUsers: recommended,
      recentlyActiveUsers: recActive,
      staleUsers: staleU,
    };
  }, [matches, activeGender, activeAge, sameCountryOnly, activeCountry, activeCity, activePurpose,
    activeRelGoal, activeCommStyle, verifiedOnly, hasProfilePicOnly, onlineOnly, freeOnly, currentUser, pendingRequestIds]);

  // --- Action handlers ---
  const handleSendFriendRequest = async (receiverId, name) => {
    if (isGuest) {
      setShowUpgradeModal(true);
      return;
    }

    // Daily connect limit: free users get 10/day
    if (!isPremium && getDailyConnectCount() >= FREE_DAILY_LIMIT) {
      setShowPaywall(true);
      return;
    }

    setSendingRequest(receiverId);
    try {
      await friendsAPI.sendRequest(receiverId, `Hi! I'd like to connect with you.`);
      incrementDailyConnectCount();
      showToast(`Friend request sent to ${name}! 🎉`, 'success');
      // Hide from list until they accept (persists 7 days)
      const newIds = new Set([...pendingRequestIds, String(receiverId)]);
      setPendingRequestIds(newIds);
      try {
        const raw = JSON.parse(localStorage.getItem('bloop_pending_requests') || '{}');
        raw[receiverId] = Date.now();
        localStorage.setItem('bloop_pending_requests', JSON.stringify(raw));
      } catch {}
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to send request', 'error');
    } finally {
      setSendingRequest(null);
    }
  };

  const handleStartCall = (callUser, callType = 'audio') => {
    if (isGuest) {
      setShowUpgradeModal(true);
      return;
    }
    if (callingId) return;
    if (!callUser.is_online) {
      showToast(`${callUser.name} is not available right now`, 'info');
      return;
    }
    setCallingId(callUser.id);
    navigate('/call-connect', { state: { targetUser: callUser, callType } });
  };

  const handleStartChat = async (chatUser) => {
    let conversationId;
    try {
      const res = await messagesAPI.getOrCreateConversation(chatUser.id);
      conversationId = res.data.conversationId;
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to start chat. Try again', 'error');
      return;
    }
    navigate('/chat-with-strangers/messages', {
      state: {
        userId: chatUser.id,
        userName: chatUser.name,
        userProfile: {
          id: chatUser.id,
          name: chatUser.name,
          profile_picture: chatUser.profile_picture || chatUser.avatar,
          gender: chatUser.gender,
          age: chatUser.age,
          city: chatUser.city,
          location: chatUser.location,
          country: chatUser.country,
          is_online: chatUser.is_online,
        },
      },
    });
  };

  // Block = mutual invisibility via /safety/block. Never flagUser here — that is a report (ban strike).
  const handleBlockUser = async (userId, name) => {
    try {
      await safetyAPI.block(userId);
      setMatches((prev) => prev.filter((m) => String(m.id) !== String(userId)));
      showToast(i18n.t('block.blocked', { name: name || i18n.t('block.thisUser') }), 'success');
    } catch {
      showToast(i18n.t('block.failed'), 'error');
    }
  };

  // A block either way (this tab, another device, or the other person) ends any live stranger
  // chat with them, drops their pending request and removes them from the room list.
  // Rows unmount with the list entry, which also closes that row's open profile sheet.
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;
  useEffect(() => {
    const me = String(currentUser.id || '');
    const onBlock = ({ userId, blockerId, blockedId, blocked } = {}) => {
      if (!blocked) return;
      const other =
        blockerId != null && blockedId != null ? (String(blockerId) === me ? blockedId : blockerId) : userId;
      if (!other) return;
      const id = String(other);
      setMatches((prev) => prev.filter((m) => String(m.id) !== id));
      setPendingTarget((prev) => (prev != null && String(prev) === id ? null : prev));
      resolveStrangerRequest(id);
      if (activeSessionRef.current && String(activeSessionRef.current.partnerId) === id) {
        const s = getSocket();
        s?.emit('stranger:end_chat');
        setActiveSession(null);
        s?.emit('stranger:join');
      }
    };
    let sock = null;
    const attach = () => {
      sock?.off('block:changed', onBlock);
      sock = getSocket();
      sock?.on('block:changed', onBlock);
    };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => {
      sock?.off('block:changed', onBlock);
      window.removeEventListener('bloop:socket-connected', attach);
    };
  }, [currentUser, resolveStrangerRequest]);

  const handleQuickConnect = () => {
    const socket = getSocket();
    if (!socket) return;
    if (!isEnabled) {
      showToast('Enable your availability first', 'info');
      return;
    }
    const pool = matches.filter((m) => m.id !== currentUser.id && m.is_online);
    if (pool.length === 0) {
      showToast('No one available right now', 'error');
      return;
    }
    const randomUser = pool[Math.floor(Math.random() * pool.length)];
    socket.emit('stranger:chat_request', { targetId: randomUser.id });
    showToast(`Request sent to ${randomUser.name}...`, 'info');
  };

  // --- Filter chip configs ---
  // Active filter count — used by header filters pill and filter bar
  const activeFilterCount = useMemo(
    () =>
      [
        activeAge !== 'all',
        sameCountryOnly,
        !!activeCountry,
        !!activeCity,
        activePurpose !== 'all',
        activeRelGoal !== 'all',
        activeCommStyle !== 'all',
        verifiedOnly,
        hasProfilePicOnly,
        activeGender !== 'all',
        onlineOnly,
      ].filter(Boolean).length,
    [activeGender, activeAge, sameCountryOnly, activeCountry, activeCity, activePurpose, activeRelGoal,
      activeCommStyle, verifiedOnly, hasProfilePicOnly, onlineOnly]
  );

  // Upgraded, consistent, dark-mode friendly emojis
  // Gender icon colors
  const genderColors = { all: '#64748b', male: '#3b82f6', female: '#ec4899' };

  const genderChips = [
    {
      label: 'All',
      value: 'all',
      icon: (active) => (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" style={{ verticalAlign: 'middle' }}>
          {/* Two-people group */}
          <circle cx="7" cy="7" r="2.5" stroke={active ? '#fff' : genderColors.all} strokeWidth="1.5" />
          <path d="M2.5 16c0-2.5 2-4.5 4.5-4.5s4.5 2 4.5 4.5" stroke={active ? '#fff' : genderColors.all} strokeWidth="1.5" strokeLinecap="round" fill="none" />
          <circle cx="13.5" cy="7" r="2" stroke={active ? '#fff' : genderColors.all} strokeWidth="1.3" opacity="0.75" />
          <path d="M11 16c.3-1.5 1.3-2.3 2.5-2.3s2.2.8 2.5 2.3" stroke={active ? '#fff' : genderColors.all} strokeWidth="1.3" strokeLinecap="round" fill="none" opacity="0.75" />
        </svg>
      ),
    },
    {
      label: 'Guys',
      value: 'male',
      icon: (active) => (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" style={{ verticalAlign: 'middle' }}>
          {/* Male ♂ symbol */}
          <circle cx="8.5" cy="11.5" r="4.8" stroke={active ? '#fff' : genderColors.male} strokeWidth="1.6" />
          <path d="M12.5 7.5L17 3" stroke={active ? '#fff' : genderColors.male} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M13 3h4v4" stroke={active ? '#fff' : genderColors.male} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      label: 'Girls',
      value: 'female',
      icon: (active) => (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" style={{ verticalAlign: 'middle' }}>
          {/* Female ♀ symbol */}
          <circle cx="10" cy="8" r="4.8" stroke={active ? '#fff' : genderColors.female} strokeWidth="1.6" />
          <path d="M10 12.8v4.7" stroke={active ? '#fff' : genderColors.female} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M7.5 15.5h5" stroke={active ? '#fff' : genderColors.female} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      ),
    },
  ];

  const ageChips = [
    { label: 'All Ages', value: 'all' },
    { label: '18-25', value: '18-25' },
    { label: '26-35', value: '26-35' },
    { label: '36-50', value: '36-50' },
    { label: '51+', value: '51+' },
  ];

  // NOTE: emoji glyphs in these two arrays were not legible in the screenshots — adjust as needed.
  const relGoalChips = [
    { label: 'Everyone', value: 'all' },
    { label: 'Find Love', value: 'love', emoji: '💗' },
    { label: 'Friendships', value: 'friends', emoji: '🤝' },
    { label: 'Deep Talks', value: 'conversations', emoji: '💬' },
    { label: 'Just Vibing', value: 'vibing', emoji: '🎧' },
  ];

  const commStyleChips = [
    { label: 'Everyone', value: 'all' },
    { label: 'Open Hearts', value: 'calm-discussion', emoji: '🕊️' },
    { label: 'Middle Ground', value: 'compromise', emoji: '🤝' },
    { label: 'Space & Time', value: 'need-space', emoji: '⏳' },
    { label: 'Smooth Vibes', value: 'avoid', emoji: '😌' },
  ];

  // --- Render user list with native ads every 10 rows ---
  const renderUserList = (users) => {
    if (!users || users.length === 0) return null;
    const elements = [];
    users.forEach((u, i) => {
      if (i > 0 && i % 10 === 0) {
        elements.push(
          <div className="desktop-discover-promo" key={`ad-${u.id}-${i}`} style={{ display: 'contents' }}>
            <SponsoredAdRow />
          </div>
        );
      }
      // Guest upgrade banner — shown after 4th user so guests know paid access exists
      if (isGuest && i === 4) {
        elements.push(
          <div
            className="guest-upgrade-banner"
            key="guest-upgrade-banner"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 14px',
              margin: '2px 0',
              background: darkMode
                ? 'linear-gradient(135deg, rgba(99,102,241,0.13) 0%, rgba(139,92,246,0.04) 100%)'
                : 'linear-gradient(135deg, rgba(99,102,241,0.07) 0%, rgba(139,92,246,0.08) 100%)',
              borderTop: `1px solid ${darkMode ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.14)'}`,
              borderBottom: `1px solid ${darkMode ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.14)'}`,
            }}
          >
            <div style={{ fontSize: 26, flexShrink: 0 }}>🔓</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: darkMode ? '#c4b5fd' : '#6366f1', marginBottom: 2 }}>
                unlock audio & video with everyone here
              </div>
              <div style={{ fontSize: 11, color: darkMode ? 'rgba(255,255,255,0.45)' : '#64748b', lineHeight: 1.4 }}>
                chat is free - Sign in and add coins to unlock  audio & video calls
              </div>
            </div>
            <button
              onClick={() => setShowUpgradeModal(true)}
              style={{
                padding: '7px 13px',
                borderRadius: 10,
                border: 'none',
                flexShrink: 0,
                background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(99,102,241,0.3)',
                whiteSpace: 'nowrap',
              }}
            >
              Sign In
            </button>
          </div>
        );
      }
      elements.push(
        <UserRow
          key={u.id}
          match={u}
          onConnect={handleSendFriendRequest}
          onChat={handleStartChat}
          onCall={handleStartCall}
          onBlock={handleBlockUser}
          isGuest={isGuest}
          onGuestGate={() => setShowUpgradeModal(true)}
          sendingRequest={sendingRequest}
          callingId={callingId}
          darkMode={darkMode}
        />
      );
    });
    return elements;
  };

  const catRecommended = recommendedUsers;
  const catRecentlyActive = recentlyActiveUsers;
  const catRegular = regularUsers;
  const catNew = newUsers;
  const catStale = showStaleUsers ? staleUsers : [];

  const totalFiltered = catRegular.length + catNew.length + catRecentlyActive.length + catRecommended.length + catStale.length;

  // Shared by the filter bar's Reset and the no-results "Adjust filters" button.
  const resetAllFilters = () => {
    setActiveGender('all');
    setActiveAge('all');
    setSameCountryOnly(false);
    setActiveCountry('');
    setActiveCity('');
    setActivePurpose('all');
    setActiveRelGoal('all');
    setActiveCommStyle('all');
    setVerifiedOnly(false);
    setHasProfilePicOnly(false);
    setOnlineOnly(false);
    setFreeOnly(false);
  };

  // --- RENDER ---
  return (
    <div style={{ position: 'relative', zIndex: 1 }}>
      {(location.pathname.startsWith('/chat-with-strangers') || location.pathname === '/friends/discover') && <DiscoverWallpaper darkMode={darkMode} />}
      <div
        className="desktop-discover-content"
        style={{
          position: 'relative',
          zIndex: 1,
          maxWidth: '780px',
          margin: '0 auto',
          padding: '4px 8px',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          background: 'transparent',
          minHeight: '100vh',
          color: text,
          transition: 'color 0.2s',
        }}
      >
        {/* Premium paywall modal — shown when free user hits daily connect limit */}
        {showPaywall && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.75)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
            }}
          >
            <div
              style={{
                background: '#1a1a2e',
                border: '1px solid rgba(102,126,234,0.4)',
                borderRadius: 20,
                padding: 32,
                maxWidth: 360,
                width: '90%',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 44, marginBottom: 12 }}>🔒</div>
              <h3 style={{ color: '#fff', margin: '0 0 8px', fontSize: 20 }}>Daily limit reached</h3>
              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 1.6, marginBottom: 6 }}>
                You've connected with <strong style={{ color: '#fff' }}>{FREE_DAILY_LIMIT} people today</strong>.
              </p>
              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
                Add coins to keep connecting with no daily limit.
              </p>
              <button
                onClick={() => {
                  setShowPaywall(false);
                  navigate('/coins');
                }}
                style={{
                  width: '100%',
                  padding: 13,
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #667eea, #764ba2)',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: 'pointer',
                  marginBottom: 10,
                }}
              >
                Get Coins & Keep Connecting
              </button>
              <button
                onClick={() => setShowPaywall(false)}
                style={{
                  width: '100%',
                  padding: 10,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.15)',
                  background: 'transparent',
                  color: 'rgba(255,255,255,0.5)',
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                Maybe tomorrow
              </button>
            </div>
          </div>
        )}

        {/* Toast notification */}
        {toast && (
          <div
            style={{
              position: 'fixed',
              top: '70px',
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '10px 20px',
              borderRadius: '10px',
              zIndex: 10001,
              background: toast.type === 'success' ? '#10b981' : toast.type === 'error' ? '#ef4444' : '#667eea',
              color: '#fff',
              fontSize: '13px',
              fontWeight: '600',
              boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
              animation: 'discoverSlideDown 0.25s ease',
              maxWidth: '90vw',
              textAlign: 'center',
            }}
          >
            {toast.msg}
          </div>
        )}

        {/* Daily connection progress bar — shown when ≥ 6/10 used */}
        {!isPremium &&
          !isGuest &&
          (() => {
            const used = getDailyConnectCount();
            if (used < 6) return null;
            const pct = Math.min((used / FREE_DAILY_LIMIT) * 100, 100);
            const isNearLimit = used >= FREE_DAILY_LIMIT;
            return (
              <div
                style={{
                  background: darkMode ? 'rgba(99,102,241,0.08)' : 'rgba(99,102,241,0.05)',
                  border: `1px solid ${isNearLimit ? 'rgba(239,68,68,0.3)' : 'rgba(99,102,241,0.2)'}`,
                  borderRadius: 10,
                  padding: '8px 14px',
                  marginBottom: 10,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      marginBottom: 4,
                      fontSize: 11,
                      fontWeight: 600,
                      color: isNearLimit ? '#ef4444' : '#6366f1',
                    }}
                  >
                    <span>{isNearLimit ? '⚠ Daily limit reached' : `${used} of ${FREE_DAILY_LIMIT} connections used`}</span>
                    <span>
                      {used}/{FREE_DAILY_LIMIT}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 4,
                      background: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
                      borderRadius: 2,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${pct}%`,
                        background: isNearLimit ? '#ef4444' : '#6366f1',
                        borderRadius: 2,
                        transition: 'width 0.3s',
                      }}
                    />
                  </div>
                </div>
                {isNearLimit && (
                  <button
                    onClick={() => navigate('/coins')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: 'none',
                      background: '#6366f1',
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    Upgrade
                  </button>
                )}
              </div>
            );
          })()}

        {/* — Filter bar ———————————————————————————————————— */}
        {(() => {
          const chipStyle = (active) => ({
            padding: '4px 11px',
            borderRadius: '20px',
            border: 'none',
            background: active
              ? 'linear-gradient(135deg, #6366f1, #8b5cf6)'
              : darkMode
              ? 'rgba(255,255,255,0.06)'
              : 'rgba(0,0,0,0.05)',
            color: active ? '#fff' : darkMode ? '#64748b' : '#647480',
            boxShadow: active ? '0 2px 8px rgba(99,102,241,0.35)' : 'none',
            fontSize: '11px',
            fontWeight: active ? '600' : '500',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            transition: 'all 0.15s',
            flexShrink: 0,
            letterSpacing: '0.01em',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontFamily: 'inherit',
          });
          const labelStyle = {
            fontSize: '9px',
            fontWeight: '700',
            color: darkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            display: 'block',
            marginBottom: '5px',
          };

          return (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: 8,
                flexWrap: 'wrap',
              }}
            >
              {/* Active filter summary — compact chips */}
              {!showFilterPanel && activeFilterCount > 0 && (
                <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', scrollbarWidth: 'none', flex: 1 }}>
                  {activeAge !== 'all' && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '500', whiteSpace: 'nowrap' }}>
                      {activeAge}
                    </span>
                  )}
                  {activePurpose !== 'all' && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                      {activePurpose.charAt(0).toUpperCase() + activePurpose.slice(1)}
                    </span>
                  )}
                  {sameCountryOnly && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '500', whiteSpace: 'nowrap' }}>
                      My Country
                    </span>
                  )}
                  {activeRelGoal !== 'all' &&
                    (() => {
                      const c = relGoalChips.find((x) => x.value === activeRelGoal);
                      return c ? (
                        <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                          {c.emoji ? `${c.emoji} ` : ''}
                          {c.label}
                        </span>
                      ) : null;
                    })()}
                  {activeCommStyle !== 'all' &&
                    (() => {
                      const c = commStyleChips.find((x) => x.value === activeCommStyle);
                      return c ? (
                        <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                          {c.emoji ? `${c.emoji} ` : ''}
                          {c.label}
                        </span>
                      ) : null;
                    })()}
                  {activeCountry && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                      🌍 {activeCountry}
                    </span>
                  )}
                  {activeCity && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                      📍 {activeCity}
                    </span>
                  )}
                  {onlineOnly && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(245,158,11,0.10)', color: '#d97706', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                      🟡 Online Now
                    </span>
                  )}
                  {verifiedOnly && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                      ✓ Verified
                    </span>
                  )}
                  {hasProfilePicOnly && (
                    <span style={{ padding: '3px 8px', borderRadius: '12px', background: 'rgba(99,102,241,0.08)', color: '#6366f1', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>
                      📷 Has Photo
                    </span>
                  )}
                </div>
              )}

              {/* Reset */}
              {activeFilterCount > 0 && (
                <button
                  onClick={resetAllFilters}
                  style={{ padding: '4px 8px', borderRadius: '10px', border: 'none', background: 'transparent', color: '#94a3b8', fontSize: '11px', cursor: 'pointer', flexShrink: 0 }}
                >
                  Reset
                </button>
              )}

              {/* Collapsible filter panel */}
              {showFilterPanel && (
                <div
                  style={{
                    background: darkMode ? 'rgba(14,14,26,0.90)' : 'rgba(255,255,255,0.88)',
                    backdropFilter: 'blur(24px)',
                    border: `1px solid ${darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'}`,
                    borderRadius: '16px',
                    padding: '12px 14px',
                    marginBottom: '8px',
                    boxShadow: darkMode ? '0 8px 32px rgba(0,0,0,0.45)' : '0 4px 20px rgba(0,0,0,0.08)',
                    animation: 'discoverSlideDown 0.15s ease',
                    width: '100%',
                  }}
                >
                  {/* Filter dropdowns — consistent 2-column grid */}
                  {(() => {
                    const sel = (active) => ({
                      width: '100%',
                      padding: '7px 11px',
                      borderRadius: 10,
                      border: `1px solid ${active ? (darkMode ? 'rgba(99,102,241,0.45)' : 'rgba(99,102,241,0.30)') : darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'}`,
                      background: active ? (darkMode ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.05)') : darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)',
                      color: active ? (darkMode ? '#c4b5fd' : '#4f46e5') : darkMode ? '#e2e8f0' : '#1e293b',
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      outline: 'none',
                      appearance: 'none',
                      fontFamily: 'inherit',
                      backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
                      backgroundRepeat: 'no-repeat',
                      backgroundPosition: 'right 10px center',
                      paddingRight: '28px',
                      transition: 'all 0.15s',
                    });
                    const cell = { display: 'flex', flexDirection: 'column', gap: 4 };
                    return (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 10px' }}>
                        <div style={cell}>
                          <span style={labelStyle}>My Purpose</span>
                          <select
                            value={myPurpose}
                            onChange={(e) => setMyPurpose(e.target.value)}
                            style={sel(myPurpose !== 'Open')}
                          >
                            <option value="Open">Open to anything</option>
                            <option value="Friends">Friends</option>
                            <option value="Love">Love</option>
                            <option value="Casual">Casual</option>
                          </select>
                        </div>
                        <div style={cell}>
                          <span style={labelStyle}>Looking For</span>
                          <select
                            value={activePurpose}
                            onChange={(e) => setActivePurpose(e.target.value)}
                            style={sel(activePurpose !== 'all')}
                          >
                            <option value="all">Explore</option>
                            <option value="friends">Friends</option>
                            <option value="love">Love</option>
                            <option value="casual">Casual</option>
                            <option value="open">Open</option>
                          </select>
                        </div>
                        <div style={cell}>
                          <span style={labelStyle}>Age</span>
                          <select
                            value={activeAge}
                            onChange={(e) => setActiveAge(e.target.value)}
                            style={sel(activeAge !== 'all')}
                          >
                            {ageChips.map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        {allCountries.length > 0 && (
                          <div style={cell}>
                            <span style={labelStyle}>Country</span>
                            <select
                              value={activeCountry}
                              onChange={(e) => {
                                setActiveCountry(e.target.value);
                                if (!e.target.value) setActiveCity('');
                              }}
                              style={sel(!!activeCountry)}
                            >
                              <option value="">All countries</option>
                              {allCountries.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {availableCities.length > 0 && (
                          <div style={cell}>
                            <span style={{ ...labelStyle, opacity: !!activeCountry ? 0.4 : 1 }}>City</span>
                            <select
                              value={activeCity}
                              onChange={(e) => setActiveCity(e.target.value)}
                              disabled={!!activeCountry}
                              style={{ ...sel(!!activeCity), opacity: !!activeCountry ? 0.4 : 1, cursor: !!activeCountry ? 'not-allowed' : 'pointer' }}
                            >
                              <option value="">{activeCountry ? 'All cities' : 'Select country first'}</option>
                              {availableCities.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })()}

        {/* Loading skeleton — shimmer rows */}
        {loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px', height: 44, borderRadius: 8, background: 'transparent' }}
              >
                <div className="shimmer" style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div className="shimmer" style={{ width: `${30 + ((i * 13) % 40)}%`, height: 11, borderRadius: 4 }} />
                </div>
                <div className="shimmer" style={{ width: 22, height: 22, borderRadius: 6 }} />
              </div>
            ))}
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <div
            style={{
              padding: '28px 24px',
              textAlign: 'center',
              borderRadius: 16,
              background: darkMode ? 'rgba(239,68,68,0.07)' : 'rgba(239,68,68,0.05)',
              border: '1px solid rgba(239,68,68,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px',
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: 'rgba(239,68,68,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 14px',
              }}
            >
              <IcError />
            </div>
            <p style={{ color: darkMode ? '#fca5a5' : '#dc2626', fontWeight: 700, fontSize: 14, margin: '0 0 14px' }}>
              {error || 'Failed to load users'}
            </p>
            <button
              onClick={fetchMatches}
              style={{
                padding: '9px 22px',
                borderRadius: 10,
                border: 'none',
                background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                color: '#fff',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(99,102,241,0.3)',
              }}
            >
              Try Again
            </button>
          </div>
        )}

        {/* No filter results */}
        {!loading && !error && matches.length > 0 && totalFiltered === 0 && (
          <div
            style={{
              padding: '60px 24px 48px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 0,
            }}
          >
            <div style={{ fontSize: 50, lineHeight: 1, marginBottom: 16 }}>🔍</div>
            <p style={{ fontSize: 17, fontWeight: 800, margin: '0 0 8px', color: 'var(--text-primary, #17172e)' }}>
              No matches with these filters
            </p>
            <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 24px', color: 'var(--text-secondary, #64748b)', maxWidth: 260, lineHeight: 1.5 }}>
              Try widening your search — remove a filter or two and see who shows up.
            </p>
            <button
              onClick={resetAllFilters}
              style={{
                padding: '10px 22px',
                borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 16px rgba(99,102,241,0.3)',
              }}
            >
              Adjust filters
            </button>
          </div>
        )}

        {/* Empty room — nobody else is online here right now */}
        {!loading && !error && matches.length === 0 && (
          <div
            style={{
              padding: '60px 24px 48px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 0,
            }}
          >
            <div style={{ fontSize: 56, lineHeight: 1, marginBottom: 16 }}>🌙</div>
            <div style={{ fontSize: 17, fontWeight: 800, margin: '0 0 8px', color: 'var(--text-primary, #17172e)' }}>
              It's quiet in here right now
            </div>
            <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 24px', color: 'var(--text-secondary, #64748b)', maxWidth: 260, lineHeight: 1.5 }}>
              No one else is online in your room yet. People drop in all the time — this list refreshes on its own.
            </p>
            <button
              onClick={fetchMatches}
              style={{
                padding: '10px 22px',
                borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 16px rgba(99,102,241,0.3)',
              }}
            >
              Refresh
            </button>
          </div>
        )}

        {/* Room header — honest availability so "online" never overpromises */}
        {!loading && !error && roomStats && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 4px 8px', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #647480)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#f59e0b', boxShadow: '0 0 6px rgba(245,158,11,0.5)' }} />
            {roomOnline || roomStats.online} online here
            {roomStats.earnersOnline > 0 && (
              <span style={{ color: 'var(--text-muted, #94a3b8)', fontWeight: 500 }}>
                · {roomStats.earnersReplying} of {roomStats.earnersOnline} women available to chat
              </span>
            )}
          </div>
        )}

        {/* Main user list */}
        {!loading &&
          !error &&
          totalFiltered > 0 &&
          (() => {
            const seen = new Set();
            const ordered = [...catRecommended, ...catRecentlyActive, ...catRegular, ...catNew, ...catStale].filter(
              (u) => !seen.has(u.id) && seen.add(u.id)
            );
            return (
              <>
                <div
                  className="desktop-discover-grid"
                  style={{
                    background: cardBg,
                    borderRadius: '12px',
                    overflow: 'hidden',
                    border: '1px solid rgba(0,0,0,0.06)',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
                  }}
                >
                  {renderUserList(ordered.slice(0, visibleLimit))}
                </div>
                {ordered.length > visibleLimit && (
                  <button
                    onClick={() => setVisibleLimit((n) => n + 30)}
                    style={{
                      display: 'block',
                      margin: '12px auto 0',
                      padding: '9px 20px',
                      borderRadius: 12,
                      border: '1px solid rgba(99,102,241,0.3)',
                      background: 'rgba(99,102,241,0.08)',
                      color: '#6366f1',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    Show more ({ordered.length - visibleLimit})
                  </button>
                )}
              </>
            );
          })()}

        {/* Upgrade Modal for Guest Users */}
        {showUpgradeModal && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(0,0,0,0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10000,
              backdropFilter: 'blur(4px)',
            }}
          >
            <div
              style={{
                background: 'white',
                borderRadius: '20px',
                padding: '32px',
                maxWidth: '400px',
                width: '90%',
                boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
                position: 'relative',
              }}
            >
              <button
                onClick={() => setShowUpgradeModal(false)}
                style={{ position: 'absolute', top: '12px', right: '14px', background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#9ca3af' }}
              >
                ×
              </button>
              <div style={{ textAlign: 'center', marginBottom: '20px' }}>
                <div style={{ fontSize: '48px', marginBottom: '12px' }}>🔓</div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: '800', color: '#1f2937' }}>Unlock Chat & Calls</h2>
                <p style={{ margin: '8px 0 0', fontSize: '14px', color: '#6b7280', lineHeight: 1.5 }}>
                  Sign in and add coins to start chatting, calling, and connecting with people.
                </p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 16, margin: '14px 0 8px', fontSize: 12, color: '#6b7280' }}>
                <span>💬 Chats</span>
                <span>📞 Audio calls</span>
                <span>📹 Video calls</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <button
                  onClick={() => {
                    localStorage.removeItem('token');
                    localStorage.removeItem('user');
                    navigate('/');
                  }}
                  style={{
                    padding: '12px',
                    background: 'linear-gradient(135deg, #667eea, #764ba2)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '12px',
                    fontSize: '15px',
                    fontWeight: '700',
                    cursor: 'pointer',
                  }}
                >
                  🚀 Sign In & Get Started
                </button>
                <button
                  onClick={() => setShowUpgradeModal(false)}
                  style={{
                    padding: '12px',
                    background: cardBg,
                    color: '#6b7280',
                    border: '2px solid #e5e7eb',
                    borderRadius: '12px',
                    fontSize: '15px',
                    fontWeight: '600',
                    cursor: 'pointer',
                  }}
                >
                  Continue Browsing
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Incoming chat request banner */}
        {incomingRequest && (
          <div
            style={{
              position: 'fixed',
              bottom: 80,
              left: '50%',
              transform: 'translateX(-50%)',
              background: darkMode ? '#1e1e36' : '#fff',
              border: '1.5px solid #6366f1',
              borderRadius: 14,
              padding: '14px 18px',
              zIndex: 9000,
              maxWidth: 340,
              width: '92%',
              boxShadow: '0 8px 32px rgba(99,102,241,0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: darkMode ? '#f1f5f9' : '#0f172a' }}>
              <strong>{incomingRequest.fromName}</strong> wants to chat
              {strangerRequests.length > 1 && (
                <span style={{ fontWeight: 600, color: '#6366f1' }}> · +{strangerRequests.length - 1} more</span>
              )}
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => {
                  getSocket()?.emit('stranger:chat_accept', { fromId: incomingRequest.fromId });
                  resolveStrangerRequest(incomingRequest.fromId);
                }}
                style={{ flex: 1, padding: '8px 0', borderRadius: 10, border: 'none', background: '#6366f1', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                Accept
              </button>
              <button
                onClick={() => {
                  getSocket()?.emit('stranger:chat_decline', { fromId: incomingRequest.fromId });
                  resolveStrangerRequest(incomingRequest.fromId);
                }}
                style={{
                  flex: 1,
                  padding: '8px 0',
                  borderRadius: 10,
                  border: '1.5px solid rgba(99,102,241,0.3)',
                  background: 'transparent',
                  color: darkMode ? '#94a3b8' : '#64748b',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Decline
              </button>
            </div>
          </div>
        )}

        {/* Active stranger chat overlay */}
        {activeSession && (
          <StrangerChatOverlay
            session={activeSession}
            currentUserId={currentUser.id}
            darkMode={darkMode}
            onSend={(text) => getSocket()?.emit('stranger:message', { sessionId: activeSession.sessionId, text })}
            onTyping={(isTyping) => getSocket()?.emit('stranger:typing', { sessionId: activeSession.sessionId, isTyping })}
            onLeave={() => {
              getSocket()?.emit('stranger:end_chat');
              setActiveSession(null);
              getSocket()?.emit('stranger:join');
            }}
          />
        )}

        <style>{`
          @keyframes discoverPulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.5; }
          }
          @keyframes discoverSlideDown {
            from { opacity: 0; transform: translateY(-6px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes pulse {
            0%, 100% { transform: scale(1); box-shadow: 0 2px 8px rgba(239,68,68,0.5); }
            50% { transform: scale(1.15); box-shadow: 0 4px 14px rgba(239,68,68,0.75); }
          }
        `}</style>
      </div>
    </div>
  );
}
