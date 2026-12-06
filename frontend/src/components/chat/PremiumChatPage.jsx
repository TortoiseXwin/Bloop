import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCall } from '../../context/CallContext';
import { premiumChatAPI, randomUUID } from '../../api';
import { useFollow } from '../../context/FollowContext';
import VoiceIntroPlayer from '../shared/VoiceIntroPlayer';
import { useTranslation } from 'react-i18next';
import { getSocket } from '../../utils/socketManager';
import { useBadges } from '../../context/BadgeContext';
import { useE2EE } from '../social/messages/useE2EE';
import { formatDistanceToNow, parseISO } from 'date-fns';
import CoinIcon from '../shared/CoinIcon';
import E2EEKeyNotice from '../shared/E2EEKeyNotice';
import usePublicConfig from '../../hooks/usePublicConfig';
import UserAvatar from '../shared/UserAvatar';
import { useWindowWidth, MOBILE_BREAKPOINT } from '../../hooks/useWindowWidth';
import { isEarnerGender } from '../../utils/genderAccent';
import { safetyAPI } from '../../api';
import { refreshUser } from '../../utils/user';

/* ── useLongPress ────────────────────────────────────────────────────────── */
function useLongPress(onLongPress, ms = 450) {
  const timerRef = useRef(null);
  const didFire = useRef(false);
  const start = useCallback((e) => {
    didFire.current = false;
    timerRef.current = setTimeout(() => {
      didFire.current = true;
      onLongPress(e);
    }, ms);
  }, [onLongPress, ms]);
  const cancel = useCallback(() => { clearTimeout(timerRef.current); }, []);
  const click = useCallback((e) => { if (didFire.current) { e.preventDefault(); e.stopPropagation(); } }, []);
  return { onMouseDown: start, onMouseUp: cancel, onMouseLeave: cancel, onTouchStart: start, onTouchEnd: cancel, onTouchCancel: cancel, onClick: click };
}

/* ── chatUtils ───────────────────────────────────────────────────────────── */
const GRADIENTS = [
  'linear-gradient(135deg, #1e293b, #475569)',
  'linear-gradient(135deg, #1c1917, #57534e)',
  'linear-gradient(135deg, #14532d, #15803d)',
  'linear-gradient(135deg, #1e1b4b, #4338ca)',
  'linear-gradient(135deg, #7f1d1d, #b91c1c)',
  'linear-gradient(135deg, #0c4a6e, #0369a1)',
  'linear-gradient(135deg, #4a044e, #86198f)',
];

function gradientFor(str) {
  let h = 0;
  for (let i = 0; i < (str || '').length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

function isOnlyEmoji(str) {
  if (!str?.trim()) return false;
  const s = str.trim();
  if (s.length > 20) return false;
  try {
    const segs = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)];
    if (segs.length > 3) return false;
    return segs.every(seg => /\p{Extended_Pictographic}/u.test(seg.segment));
  } catch {
    return /^[\p{Extended_Pictographic}\s]+$/u.test(s) && s.length <= 12;
  }
}

const FREE_PAIR_QUOTA = 0; // must match backend premiumChatService FREE_PAIR_QUOTA
const GROUP_THRESHOLD_MS = 5 * 60 * 1000; // 5 min gap breaks a group

function getCurrentUser() {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
}

/* ── ChatStyles ──────────────────────────────────────────────────────────── */
const CSS = `
  .pc-wrap { box-sizing: border-box; }
  @keyframes pcSpin { to { transform: rotate(360deg); } }
  @keyframes pcPulse { 0%,100%{opacity:.4} 50%{opacity:.8} }
  @keyframes pcFadeIn { from{opacity:0;transform:translateX(-50%) translateY(8px)} to{opacity:1;transform:translateX(-50%) translateY(0)} }
  @keyframes pcIn { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
  @keyframes pcInRight { from{opacity:0;transform:translateX(10px)} to{opacity:1;transform:translateX(0)} }
  @keyframes pcInLeft { from{opacity:0;transform:translateX(-10px)} to{opacity:1;transform:translateX(0)} }
  @keyframes pcTdot { 0%,60%,100%{transform:translateY(0);opacity:.4} 30%{transform:translateY(-4px);opacity:1} }
  @keyframes pcGlow { 0%,100%{box-shadow:0 4px 16px var(--accent-g)} 50%{box-shadow:0 7px 28px var(--accent-g)} }
  @keyframes pcCtxIn { from{opacity:0;transform:scale(.9) translateY(4px)} to{opacity:1;transform:scale(1) translateY(0)} }
  @keyframes pcSwipeHint { 0%{transform:translateX(0)} 60%{transform:translateX(28px)} 100%{transform:translateX(0)} }
  @keyframes pcConnBar { from{opacity:0;transform:translateY(-100%)} to{opacity:1;transform:translateY(0)} }
  @keyframes pcUnread { from{opacity:0} to{opacity:1} }
  @keyframes pcOnlinePing { 0%{box-shadow:0 0 0 0 var(--green-g)} 70%{box-shadow:0 0 0 6px rgba(101,183,125,0)} 100%{box-shadow:0 0 0 0 rgba(101,183,125,0)} }
  .pc-wrap {
    --bg-page: #0a0a0a; --bg-panel: #111; --bg-card: #181818;
    --bg-card-h: #202020; --bg-card-act: #252535; --bg-chat: #111;
    --bd: #2a2a2a; --t1: #f0f0f0; --t2: #888; --t3: rgba(240,240,240,0.55);
    --green: #65b77d; --green-g: rgba(101,183,125,0.4);
    --amber: #ffd166; --amber-bd: #86671d; --amber-bg: #30250d;
    --accent: #7c6ef7; --accent-s: rgba(124,110,247,0.12); --accent-g: rgba(124,110,247,0.35);
    --b-in: #1e1e1e; --b-in-text: #f0f0f0; --b-in-bd: #2e2e2e;
    --b-out: #ffffff; --b-out-text: #111111; --b-out-bd: rgba(255,255,255,0.15);
    --focus: rgba(255,255,255,0.07);
    --conn-bar: #1e293b;
  }
  .pc-wrap.pc-light {
    --bg-page: #dcdcdc; --bg-panel: #f7f7f7; --bg-card: #fff;
    --bg-card-h: #eee; --bg-card-act: #e8e8ff; --bg-chat: #fefefe;
    --bd: #e5e5e5; --t1: #111; --t2: #777; --t3: rgba(0,0,0,0.52);
    --green: #4e9b68; --green-g: rgba(78,155,104,0.3);
    --amber: #a96f00; --amber-bd: #e2a928; --amber-bg: #fff7df;
    --accent: #6366f1; --accent-s: rgba(99,102,241,0.08); --accent-g: rgba(99,102,241,0.25);
    --b-in: #ffffff; --b-in-text: #111111; --b-in-bd: #e5e5e5;
    --b-out: #111111; --b-out-text: #ffffff; --b-out-bd: rgba(0,0,0,0.12);
    --focus: rgba(0,0,0,0.05);
    --conn-bar: #1e3a5f;
  }
  .pc-row { transition: background .12s; }
  .pc-row:hover { background: var(--bg-card-h) !important; }
  .pc-row:active { background: var(--bg-card-act) !important; }
  .pc-ibtn { transition: background .12s, color .12s; }
  .pc-ibtn:hover { background: var(--focus) !important; }
  .pc-ta {
    background: transparent; border: none; color: var(--t1); outline: none;
    resize: none; font-family: inherit; font-size: 13px; line-height: 1.45;
    flex: 1; height: 38px; max-height: 100px; overflow-y: hidden; padding: 8px 0;
    display: block; box-sizing: border-box; vertical-align: middle;
  }
  .pc-ta.expanded { overflow-y: auto; }
  .pc-ta::placeholder { color: var(--t3); }
  .pc-srch {
    width: 100%; padding: 8px 12px; border: 1px solid var(--bd); border-radius: 10px;
    background: var(--bg-chat); color: var(--t1); font-size: 13px; outline: none; font-family: inherit;
  }
  .pc-srch:focus { border-color: var(--accent); }
  .pc-srch::placeholder { color: var(--t3); }
  .pc-msgs::-webkit-scrollbar { width: 4px; }
  .pc-msgs::-webkit-scrollbar-thumb { background: var(--bd); border-radius: 4px; }
  @keyframes pcPickerIn { from{opacity:0;transform:scale(.85) translateY(4px)} to{opacity:1;transform:scale(1) translateY(0)} }
  .pc-react-pill { font-family: inherit; transition: transform .12s, background .12s; }
  .pc-react-pill:hover { transform: scale(1.14); }
  .pc-input-wrap { transition: border-color .15s, box-shadow .15s; }
  .pc-input-wrap:focus-within { border-color: var(--accent) !important; box-shadow: 0 0 0 3px var(--accent-s); }
  .pc-online-dot { animation: pcOnlinePing 2.2s ease-in-out infinite; }
  .pc-bubble { transition: transform .12s; user-select: text; -webkit-user-select: text; }
  .pc-bubble.pc-highlighted { transform: scale(.97); filter: brightness(.85); }
  .pc-ctx-item:hover { background: var(--focus) !important; }
  .pc-ctx-item { transition: background .1s; }
  .pc-swipe-wrap { touch-action: pan-y; }
  .pc-composer-pill { transition: border-color .15s, box-shadow .15s; }
  .pc-composer-pill:focus-within { border-color: var(--accent) !important; box-shadow: 0 0 0 3px var(--accent-s) !important; }
`;

let _pcStylesInjected = false;

function InjectStyles() {
  useEffect(() => {
    if (_pcStylesInjected) return;
    _pcStylesInjected = true;
    const el = document.createElement('style');
    el.id = 'pc-styles-v4';
    el.textContent = CSS;
    document.head.appendChild(el);
  }, []);
  return null;
}

/* ── ChatAtoms ───────────────────────────────────────────────────────────── */
function Avatar({ src, name, size = 40, radius = '50%' }) {
  if (src) return <UserAvatar user={{ profile_picture: src, name }} size={size} style={{ borderRadius: radius }} />;
  const init = (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div style={{
      width: size, height: size, borderRadius: radius, flexShrink: 0, background: gradientFor(name), display: 'flex',
      alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: size * 0.36, fontWeight: 700
    }}>
      {init}
    </div>
  );
}

function ThemeToggle({ theme, onToggle }) {
  const dark = theme === 'dark';
  return (
    <button className="pc-ibtn" onClick={onToggle} title={dark ? 'Light mode' : 'Dark mode'}
      style={{
        width: 30, height: 30, borderRadius: '50%', border: '1px solid var(--bd)', background: 'var(--bg-chat)', color: 'var(--t2)',
        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
      }}>
      {dark
        ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>
        : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>
      }
    </button>
  );
}

function CoinChip({ balance }) {
  if (balance == null) return null;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 999, border: '1px solid var(--amber-bd)', background: 'var(--amber-bg)', color: 'var(--amber)',
      fontSize: 11, fontWeight: 800, flexShrink: 0
    }}>
      <CoinIcon size={16} />
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{Number(balance).toLocaleString()}</span>
    </div>
  );
}

const TIER_STYLES = {
  starter: { background: '#d1fae5', color: '#065f46' },
  rising: { background: '#dbeafe', color: '#1e3a8a' },
  pro: { background: '#ede9fe', color: '#5b21b6' },
  elite: { background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff' },
};

function TierBadge({ tier }) {
  const t = (tier || 'starter').toLowerCase();
  const s = TIER_STYLES[t] || TIER_STYLES.starter;
  return <span style={{ ...s, fontSize: 9.5, fontWeight: 700, padding: '2px 7px', borderRadius: 20, textTransform: 'capitalize', flexShrink: 0, whiteSpace: 'nowrap' }}>{t}</span>;
}

function SkeletonCard() {
  const p = { animation: 'pcPulse 1.6s ease-in-out infinite', background: 'var(--bd)', borderRadius: 6 };
  return (
    <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--bd)', display: 'flex', gap: 12, alignItems: 'center', background: 'var(--bg-card)' }}>
      <div style={{ ...p, width: 46, height: 46, borderRadius: '50%', flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        <div style={{ ...p, height: 12, width: '50%', marginBottom: 7 }} />
        <div style={{ ...p, height: 11, width: '75%' }} />
      </div>
      <div style={{ ...p, width: 32, height: 10 }} />
    </div>
  );
}

function DateSeparator({ date }) {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const label = date === today ? 'Today' : date === yesterday ? 'Yesterday'
    : new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <div style={{ textAlign: 'center', margin: '12px 0 8px' }}>
      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--t3)', background: 'var(--bg-chat)', border: '1px solid var(--bd)', borderRadius: 999, padding: '3px 14px' }}>{label}</span>
    </div>
  );
}

function ConnectionBar({ status }) {
  if (status === 'connected') return null;
  const label = status === 'connecting' ? 'Connecting...' : 'Waiting for network...';
  const color = '#fbbf24';
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      padding: '5px 14px', background: 'var(--conn-bar)',
      color, fontSize: 11, fontWeight: 600, flexShrink: 0,
      animation: 'pcConnBar .25s ease',
    }}>
      <div style={{ width: 7, height: 7, borderRadius: '50%', border: `1.5px solid ${color}`, borderTopColor: 'transparent', animation: 'pcSpin .8s linear infinite' }} />
      {label}
    </div>
  );
}

function UnreadSeparator({ count }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '10px 0 8px', animation: 'pcUnread .3s ease' }}>
      <span style={{ flex: 1, height: 1, background: 'var(--accent)' }} />
      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--accent)', whiteSpace: 'nowrap', padding: '2px 10px', borderRadius: 999, border: '1px solid var(--accent)', background: 'var(--accent-s)' }}>
        {count} new message{count !== 1 ? 's' : ''}
      </span>
      <span style={{ flex: 1, height: 1, background: 'var(--accent)' }} />
    </div>
  );
}

/* ── ChatMenus ───────────────────────────────────────────────────────────── */
const QUICK_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];
const COMPOSER_EMOJIS = ['😀', '😂', '🥰', '😍', '😘', '😊', '😉', '😎', '🤩', '🥳', '😭', '😅', '🙏', '❤️', '🔥', '✨', '👍', '👏', '🎉', '💯', '🌹', '💋', '🥂', '💫'];

function MessageContextMenu({ x, y, isMine, onReply, onCopy, onReact, onDelete, onEdit, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    function outside(e) { if (!ref.current?.contains(e.target)) onClose(); }
    setTimeout(() => document.addEventListener('mousedown', outside), 0);
    return () => document.removeEventListener('mousedown', outside);
  }, [onClose]);

  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setPos({
      x: Math.min(x, vw - rect.width - 8),
      y: Math.min(y, vh - rect.height - 8),
    });
  }, [x, y]);

  return (
    <div ref={ref} style={{ position: 'fixed', left: pos.x, top: pos.y, zIndex: 9999, animation: 'pcCtxIn .15s ease' }}>
      <div style={{
        display: 'flex', gap: 2, padding: '5px 8px', background: 'var(--bg-card)', border: '1px solid var(--bd)', borderRadius: 24, marginBottom: 6,
        boxShadow: '0 4px 20px rgba(0,0,0,0.28)', whiteSpace: 'nowrap'
      }}>
        {QUICK_EMOJIS.map(e => (
          <button key={e} className="pc-ibtn" onClick={() => { onReact(e); onClose(); }}
            style={{ fontSize: 20, background: 'none', border: 'none', cursor: 'pointer', padding: '3px 4px', borderRadius: 8, lineHeight: 1 }}>
            {e}
          </button>
        ))}
      </div>
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--bd)', borderRadius: 14, overflow: 'hidden', boxShadow: '0 6px 24px rgba(0,0,0,0.28)', minWidth: 150 }}>
        <button className="pc-ctx-item" onClick={() => { onReply(); onClose(); }}
          style={{
            width: '100%', padding: '11px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13,
            fontWeight: 500, color: 'var(--t1)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 10
          }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" /></svg>
          Reply
        </button>
        <div style={{ height: 1, background: 'var(--bd)', margin: '0 12px' }} />
        <button className="pc-ctx-item" onClick={() => { onCopy(); onClose(); }}
          style={{
            width: '100%', padding: '11px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13,
            fontWeight: 500, color: 'var(--t1)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 10
          }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
          Copy text
        </button>
        {isMine && onEdit && (
          <>
            <div style={{ height: 1, background: 'var(--bd)', margin: '0 12px' }} />
            <button className="pc-ctx-item" onClick={() => { onEdit(); onClose(); }}
              style={{
                width: '100%', padding: '11px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13,
                fontWeight: 500, color: 'var(--t1)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 10
              }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
              Edit
            </button>
          </>
        )}
        {isMine && onDelete && (
          <>
            <div style={{ height: 1, background: 'var(--bd)', margin: '0 12px' }} />
            <button className="pc-ctx-item" onClick={() => { onDelete(); onClose(); }}
              style={{
                width: '100%', padding: '11px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, fontWeight: 500,
                color: '#ef4444', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 10
              }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4h6v2" /></svg>
              Delete message
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ReactionPicker({ onPick, isMine }) {
  return (
    <div style={{
      position: 'absolute', [isMine ? 'right' : 'left']: 0, bottom: 'calc(100% + 6px)', zIndex: 10,
      background: 'var(--bg-card)', border: '1px solid var(--bd)', borderRadius: 24,
      padding: '5px 8px', display: 'flex', gap: 2, boxShadow: '0 4px 16px rgba(0,0,0,0.22)',
      animation: 'pcPickerIn .15s ease both', whiteSpace: 'nowrap',
    }}>
      {QUICK_EMOJIS.map(e => (
        <button key={e} className="pc-ibtn" onClick={() => onPick(e)}
          style={{ fontSize: 20, background: 'none', border: 'none', cursor: 'pointer', padding: '2px 3px', borderRadius: 8, lineHeight: 1 }}>
          {e}
        </button>
      ))}
    </div>
  );
}

function ComposerEmojiPicker({ onPick }) {
  return (
    <div style={{
      position: 'absolute', bottom: 'calc(100% + 8px)', left: 0, zIndex: 20,
      background: 'var(--bg-card)', border: '1px solid var(--bd)', borderRadius: 16,
      padding: 10, boxShadow: '0 4px 20px rgba(0,0,0,0.25)',
      animation: 'pcPickerIn .15s ease both',
      display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 2, width: 256,
    }}>
      {COMPOSER_EMOJIS.map(e => (
        <button key={e} className="pc-ibtn" onClick={() => onPick(e)}
          style={{ fontSize: 20, background: 'none', border: 'none', cursor: 'pointer', padding: 4, borderRadius: 8, textAlign: 'center', lineHeight: 1 }}>
          {e}
        </button>
      ))}
    </div>
  );
}

/* ── MessageBubble ───────────────────────────────────────────────────────── */
function MessageBubble({
  msg, isMine, groupPos, showAvatar,
  partnerName, partnerAvatar, otherLastReadAt,
  msgReactions, onReact, onReply, onContextMenu, deliveredIds, decrypt,
}) {
  const [showPicker, setShowPicker] = useState(false);
  const [showTime, setShowTime] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [highlighted, setHighlighted] = useState(false);
  const touchStartX = useRef(null);
  const touchStartY = useRef(null);
  const swipedRef = useRef(false);
  const SWIPE_THRESHOLD = 54;

  const time = msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const isRead = isMine && otherLastReadAt && new Date(msg.created_at) <= new Date(otherLastReadAt);
  const isDelivered = isMine && !isRead && deliveredIds?.has(String(msg.id));
  const isPending = String(msg.id).startsWith('local-');
  const isDeleted = Boolean(msg.is_deleted);
  const isEdited = Boolean(msg.edited_at);

  const [retainLabel, setRetainLabel] = useState('');
  useEffect(() => {
    if (!msg.retain_until) return;
    const update = () => {
      const diffMs = new Date(msg.retain_until) - Date.now();
      if (diffMs <= 0) { setRetainLabel(''); return; }
      const days = Math.floor(diffMs / 86400000);
      const h = Math.floor((diffMs % 86400000) / 3600000);
      setRetainLabel(days > 0 ? `kept ${days}d` : `kept ${h}h`);
    };
    update();
    const t = setInterval(update, 60000);
    return () => clearInterval(t);
  }, [msg.retain_until]);

  const displayBody = isDeleted ? null : (decrypt ? decrypt(msg) : msg.body);
  const emojiOnly = !isDeleted && isOnlyEmoji(displayBody);
  const reactionEntries = Object.entries(msgReactions || {}).filter(([, v]) => v.count > 0);

  const FULL = 18;
  const SMALL = 4;
  let borderRadius;
  if (isMine) {
    borderRadius = groupPos === 'first' ? `${FULL}px ${FULL}px ${SMALL}px ${FULL}px`
      : groupPos === 'mid' ? `${FULL}px ${SMALL}px ${SMALL}px ${FULL}px`
        : groupPos === 'last' ? `${FULL}px ${SMALL}px ${FULL}px ${FULL}px`
          : `${FULL}px ${FULL}px ${SMALL}px ${FULL}px`;
  } else {
    borderRadius = groupPos === 'first' ? `${FULL}px ${FULL}px ${FULL}px ${SMALL}px`
      : groupPos === 'mid' ? `${SMALL}px ${FULL}px ${FULL}px ${SMALL}px`
        : groupPos === 'last' ? `${SMALL}px ${FULL}px ${FULL}px ${FULL}px`
          : `${FULL}px ${FULL}px ${FULL}px ${SMALL}px`;
  }

  const lpHandlers = useLongPress(useCallback((e) => {
    setHighlighted(true);
    const ex = e.touches ? e.touches[0].clientX : e.clientX;
    const ey = e.touches ? e.touches[0].clientY : e.clientY;
    onContextMenu?.(msg, ex, ey);
    setTimeout(() => setHighlighted(false), 500);
  }, [msg, onContextMenu]));

  const onTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    swipedRef.current = false;
  };
  const onTouchMove = (e) => {
    if (touchStartX.current === null) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = Math.abs(e.touches[0].clientY - touchStartY.current);
    if (dy > 12 && Math.abs(dx) < dy) return;
    if (dx > 0 && !isMine) {
      const clamped = Math.min(dx, SWIPE_THRESHOLD + 10);
      setSwipeX(clamped);
    } else if (dx < 0 && isMine) {
      const clamped = Math.max(dx, -(SWIPE_THRESHOLD + 10));
      setSwipeX(clamped);
    }
  };
  const onTouchEnd = () => {
    if (Math.abs(swipeX) >= SWIPE_THRESHOLD && !swipedRef.current) {
      swipedRef.current = true;
      onReply?.(msg);
      try { navigator.vibrate?.(30); } catch {}
    }
    setSwipeX(0);
    touchStartX.current = null;
  };

  const onContextMenuNative = (e) => {
    e.preventDefault();
    onContextMenu?.(msg, e.clientX, e.clientY);
  };

  const bubbleBg = isMine ? 'linear-gradient(135deg, var(--accent), #9b8ff7)' : 'var(--b-in)';
  const bubbleShadow = isMine ? '0 2px 12px var(--accent-g)' : '0 1px 4px rgba(0,0,0,0.06)';
  const textColor = isMine ? '#fff' : 'var(--b-in-text)';

  return (
    <div
      className="pc-swipe-wrap"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onContextMenu={onContextMenuNative}
      style={{
        display: 'flex', flexDirection: isMine ? 'row-reverse' : 'row', gap: 6, alignItems: 'flex-end',
        animation: isMine ? 'pcInRight .18s ease both' : 'pcInLeft .18s ease both', position: 'relative'
      }}
    >
      {!isMine && (
        <div style={{
          position: 'absolute', left: -28, bottom: 8, opacity: Math.min(Math.abs(swipeX) / SWIPE_THRESHOLD, 1),
          color: 'var(--accent)', transition: swipeX ? 'opacity .2s' : 'none', pointerEvents: 'none',
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" /></svg>
        </div>
      )}
      {isMine && (
        <div style={{
          position: 'absolute', right: -28, bottom: 8, opacity: Math.min(Math.abs(swipeX) / SWIPE_THRESHOLD, 1),
          color: 'var(--accent)', transition: swipeX ? 'opacity .2s' : 'none', pointerEvents: 'none',
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 17 20 12 15 7" /><path d="M4 18v-2a4 4 0 0 1 4-4h12" /></svg>
        </div>
      )}

      {!isMine && (
        <div style={{ width: 22, flexShrink: 0, alignSelf: 'flex-end' }}>
          {showAvatar && (
            <div style={{
              width: 22, height: 22, borderRadius: '50%', overflow: 'hidden', border: '1px solid var(--bd)',
              background: 'var(--bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <Avatar src={partnerAvatar} name={partnerName} size={20} radius="50%" />
            </div>
          )}
        </div>
      )}

      <div
        style={{
          display: 'flex', flexDirection: 'column', gap: 3,
          maxWidth: emojiOnly ? 'none' : '82%',
          alignItems: isMine ? 'flex-end' : 'flex-start',
          position: 'relative',
          transform: `translateX(${swipeX}px)`,
          transition: swipeX === 0 ? 'transform .2s cubic-bezier(.34,1.56,.64,1)' : 'none',
        }}
      >
        {showPicker && onReact && <ReactionPicker onPick={e => { onReact(msg.id, e); setShowPicker(false); }} isMine={isMine} />}
        {isDeleted ? (
          <div style={{
            padding: '7px 11px', borderRadius: FULL, border: '1px solid var(--bd)', color: 'var(--t3)', fontSize: 12,
            fontStyle: 'italic', display: 'flex', alignItems: 'center', gap: 6
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /></svg>
            Message deleted
          </div>
        ) : emojiOnly ? (
          <div
            {...lpHandlers}
            className={`pc-bubble${highlighted ? ' pc-highlighted' : ''}`}
            onClick={() => setShowTime(v => !v)}
            style={{ fontSize: 40, lineHeight: 1.15, userSelect: 'none', cursor: 'pointer', padding: '2px 4px' }}
          >
            {displayBody}
          </div>
        ) : (
          <div
            {...lpHandlers}
            className={`pc-bubble${highlighted ? ' pc-highlighted' : ''}`}
            onClick={() => setShowTime(v => !v)}
            style={{
              padding: '8px 11px 6px',
              borderRadius,
              background: bubbleBg,
              border: isMine ? 'none' : '1px solid var(--b-in-bd)',
              color: textColor,
              fontSize: 13.5, lineHeight: 1.42,
              boxShadow: bubbleShadow,
              wordBreak: 'break-word', overflowWrap: 'anywhere',
              opacity: isPending ? 0.6 : 1,
              cursor: 'pointer',
            }}
          >
            {msg.reply_to_body && (
              <div style={{
                fontSize: 11, color: isMine ? 'rgba(255,255,255,0.65)' : 'var(--t3)',
                background: isMine ? 'rgba(0,0,0,0.15)' : 'var(--focus)',
                borderRadius: 6, padding: '4px 8px', marginBottom: 5,
                borderLeft: '2px solid currentColor', opacity: .9,
              }}>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>{msg.reply_to_body}</div>
              </div>
            )}
            <span>{displayBody}</span>
            <span style={{
              marginTop: showTime ? 4 : 0,
              marginLeft: showTime ? 0 : 6,
              display: showTime ? 'block' : 'inline-block',
              color: isMine ? 'rgba(255,255,255,0.55)' : 'var(--t2)',
              fontSize: 9, lineHeight: '10px',
              textAlign: isMine ? 'right' : 'left',
              verticalAlign: 'bottom',
            }}>
              {time}
              {isEdited && <span style={{ marginLeft: 4, opacity: 0.6, fontSize: 8 }}>edited</span>}
              {retainLabel && <span style={{ marginLeft: 4, opacity: 0.55, fontSize: 8 }}>· {retainLabel}</span>}
              {isMine && isPending && (
                <svg style={{ marginLeft: 3, verticalAlign: 'bottom', display: 'inline-block' }} width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 15" /></svg>
              )}
              {isMine && !isPending && isRead && (
                <svg style={{ marginLeft: 3, verticalAlign: 'bottom', display: 'inline-block' }} width="14" height="9" viewBox="0 0 22 9" fill="none">
                  <polyline points="1 5 5 8 10 1" stroke="rgba(255,255,255,0.95)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <polyline points="7 5 11 8 16 1" stroke="rgba(255,255,255,0.95)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              {isMine && !isPending && !isRead && isDelivered && (
                <svg style={{ marginLeft: 3, verticalAlign: 'bottom', display: 'inline-block' }} width="14" height="9" viewBox="0 0 22 9" fill="none">
                  <polyline points="1 5 5 8 10 1" stroke="rgba(255,255,255,0.55)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <polyline points="7 5 11 8 16 1" stroke="rgba(255,255,255,0.55)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              {isMine && !isPending && !isRead && !isDelivered && (
                <svg style={{ marginLeft: 3, verticalAlign: 'bottom', display: 'inline-block' }} width="10" height="9" viewBox="0 0 10 9" fill="none">
                  <polyline points="1 5 4 8 9 1" stroke="rgba(255,255,255,0.55)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </span>
          </div>
        )}

        {reactionEntries.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, justifyContent: isMine ? 'flex-end' : 'flex-start' }}>
            {reactionEntries.map(([emoji, { count, mine }]) => (
              <button key={emoji} className="pc-react-pill" onClick={() => onReact?.(msg.id, emoji)}
                style={{
                  padding: '2px 7px', borderRadius: 999,
                  border: `1px solid ${mine ? 'var(--accent)' : 'var(--bd)'}`,
                  background: mine ? 'var(--accent-s)' : 'var(--bg-card)',
                  fontSize: 12, cursor: 'pointer', color: 'var(--t1)',
                  display: 'flex', alignItems: 'center', gap: 3,
                }}>
                {emoji}{count > 1 && <span style={{ fontSize: 9, fontWeight: 700 }}>{count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TypingBubble({ partnerAvatar, partnerName }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, padding: '4px 0 8px', animation: 'pcInLeft .2s ease' }}>
      <div style={{
        width: 22, height: 22, borderRadius: '50%', overflow: 'hidden', border: '1px solid var(--bd)',
        flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-card)'
      }}>
        <Avatar src={partnerAvatar} name={partnerName} size={20} radius="50%" />
      </div>
      <div style={{
        background: 'var(--b-in)', border: '1px solid var(--b-in-bd)', borderRadius: '16px 16px 16px 4px',
        padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 5, boxShadow: '0 2px 8px rgba(0,0,0,0.06)'
      }}>
        {[0, 1, 2].map(i => (
          <span key={i} style={{
            width: 6, height: 6, borderRadius: '50%', background: 'var(--t2)', display: 'inline-block',
            animation: `pcTdot 1.3s infinite ease-in-out ${i * 0.18}s`
          }} />
        ))}
      </div>
    </div>
  );
}

/* ── ConversationView ────────────────────────────────────────────────────── */
function ConversationView({ thread, currentUser, onBack, onThreadDeleted, onThreadCleared, isEarner, autoMessage,
  freeQuota = FREE_PAIR_QUOTA, theme, onThemeToggle, onBalanceUpdate, retentionConfig }) {
  useEffect(() => {
    // App hides the search pill while a thread is open (inbox keeps it).
    document.documentElement.dataset.chatThread = '1';
    return () => { delete document.documentElement.dataset.chatThread; };
  }, []);

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [coinError, setCoinError] = useState('');
  const [toast, setToast] = useState('');
  const [threadId, setThreadId] = useState(thread.id);
  const { config: pubConfig } = usePublicConfig();
  const bundleCostCoins = pubConfig?.chat_bundle?.BUNDLE_COST_COINS ?? 10;
  const { setActivePremiumThread } = useBadges();

  useEffect(() => {
    if (!threadId) return undefined;
    setActivePremiumThread(threadId);
    return () => setActivePremiumThread(null);
  }, [threadId, setActivePremiumThread]);

  const [serverFreeRemaining, setServerFreeRemaining] = useState(() => thread.free_remaining ?? null);
  const [payerBalance, setPayerBalance] = useState(null);
  const [bundleUsed, setBundleUsed] = useState(() => thread.bundle_messages_used ?? null);
  const [isOnline, setIsOnline] = useState(thread.other_online ?? null);
  const [partnerLastSeen, setPartnerLastSeen] = useState(thread.other_last_seen ?? null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [otherLastReadAt, setOtherLastReadAt] = useState(
    isEarner ? (thread.payer_last_read_at || null) : (thread.earner_last_read_at || null)
  );
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [newMsgBanner, setNewMsgBanner] = useState(false);
  const [reactions, setReactions] = useState({});
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reported, setReported] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [connStatus, setConnStatus] = useState('connected');
  const [unreadStartId, setUnreadStartId] = useState(null);
  const [contextMenu, setContextMenu] = useState(null); // { msg, x, y }
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [retained, setRetained] = useState(false);
  const [retaining, setRetaining] = useState(false);
  const [showDeleteChat, setShowDeleteChat] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);
  const [muted, setMuted] = useState(() => {
    const muteCol = isEarner ? thread.earner_muted_at : thread.payer_muted_at;
    return !!muteCol;
  });
  const [hideReceipts, setHideReceipts] = useState(false);
  const [editingMsg, setEditingMsg] = useState(null); // { id, body }
  const [editText, setEditText] = useState('');
  const [editingOpener, setEditingOpener] = useState(false);
  const [openerDraft, setOpenerDraft] = useState('');
  const [expiresAt, setExpiresAt] = useState(() => thread.expires_at ?? null);

  const deliveredIds = useRef(new Set());
  const [, forceDeliveredRender] = useState(0);
  const [cautionDismissed, setCautionDismissed] = useState(() => {
    try { return !!localStorage.getItem(`pc_caution_${thread.earner_id || thread.id}`); } catch { return false; }
  });

  const bottomRef = useRef(null);
  const topSentinel = useRef(null);
  const msgsRef = useRef(null);
  const toastRef = useRef(null);
  const autoSentRef = useRef(false);
  const atBottomRef = useRef(true);
  const retryKeyRef = useRef(null); // { text, id } of a send whose outcome is unknown (timeout / 5xx)
  const typingTimer = useRef(null);
  const markReadTimer = useRef(null);
  const isTypingRef = useRef(false);
  const unreadSetRef = useRef(false);
  const navigate = useNavigate();
  const { initiateCall } = useCall();

  const otherUserId = thread.other_id || thread.earner_id;

  const { sharedKey, encrypt, decrypt } = useE2EE(otherUserId);
  const freeMessagesRemaining = serverFreeRemaining ?? 0;

  /* ── Mobile keyboard: visual viewport fix ──────────────────────────────── */
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const handler = () => {
      const available = vv.height;
      document.documentElement.style.setProperty('--pc-vh', available + 'px');
    };
    handler();
    vv.addEventListener('resize', handler);
    vv.addEventListener('scroll', handler);
    return () => { vv.removeEventListener('resize', handler); vv.removeEventListener('scroll', handler); };
  }, []);

  /* ── Connection status ─────────────────────────────────────────────────── */
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;
    const onDisconnect = () => setConnStatus('connecting');
    const onConnect = () => setConnStatus('connected');
    sock.on('disconnect', onDisconnect);
    sock.on('connect', onConnect);
    return () => { sock.off('disconnect', onDisconnect); sock.off('connect', onConnect); };
  }, []);

  useEffect(() => {
    const onOnline = () => setConnStatus('connected');
    const onOffline = () => setConnStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => { window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, []);

  const fetchMessages = useCallback(async () => {
    if (!threadId) return;
    try {
      setLoading(true);
      const res = await premiumChatAPI.getMessages(threadId);
      const msgs = res.data?.messages || [];
      setMessages(msgs);
      setHasMore(msgs.length >= 50);
      premiumChatAPI.markAsRead(threadId).catch(() => {});
    } catch (err) {
      if (err.response?.status === 403 || err.response?.status === 404) {
        setMessages([]);
        setText('');
        onThreadDeleted?.(threadId);
      } else setError('Could not load messages');
    } finally { setLoading(false); }
  }, [threadId]);

  useEffect(() => { fetchMessages(); }, [fetchMessages]);

  /* ── Mark first unread ─────────────────────────────────────────────────── */
  useEffect(() => {
    if (unreadSetRef.current || messages.length === 0) return;
    const myId = currentUser.id;
    // first message not sent by me that I haven't seen
    const firstUnread = messages.find(m => m.sender_id !== myId && !m.read);
    if (firstUnread) {
      setUnreadStartId(firstUnread.id);
      // Scroll to first unread, not bottom
      setTimeout(() => {
        const el = document.getElementById(`msg-${firstUnread.id}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
    unreadSetRef.current = true;
  }, [messages, currentUser.id]);

  /* ── Load more (scroll to top) ─────────────────────────────────────────── */
  const loadMore = useCallback(async () => {
    if (!threadId || loadingMore || !hasMore || messages.length === 0) return;
    setLoadingMore(true);
    try {
      // API is (threadId, limit, offset); offset = server-backed messages already loaded.
      const loaded = messages.filter(m => !String(m.id).startsWith('local-')).length;
      const res = await premiumChatAPI.getMessages(threadId, 30, loaded);
      const page = res.data?.messages || [];
      const have = new Set(messages.map(m => String(m.id)));
      const older = page.filter(m => !have.has(String(m.id)));
      if (page.length === 0) { setHasMore(false); return; }
      // Preserve scroll position after prepend
      const el = msgsRef.current;
      const prevScrollH = el?.scrollHeight;
      setMessages(prev => [...older, ...prev]);
      setHasMore(page.length >= 30);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevScrollH;
      });
    } catch {} finally { setLoadingMore(false); }
  }, [threadId, loadingMore, hasMore, messages]);

  /* ── Expiry countdown ──────────────────────────────────────────────────── */
  const [expiryLabel, setExpiryLabel] = useState('');
  useEffect(() => {
    if (!expiresAt) return;
    const update = () => {
      const diffMs = new Date(expiresAt) - Date.now();
      if (diffMs <= 0) { setExpiryLabel('Expired'); return; }
      const h = Math.floor(diffMs / 3600000);
      const m = Math.floor((diffMs % 3600000) / 60000);
      setExpiryLabel(h > 0 ? `${h}h ${m}m` : `${m}m`);
    };
    update();
    const t = setInterval(update, 60000);
    return () => clearInterval(t);
  }, [expiresAt]);

  /* ── Pricing ───────────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!threadId || isEarner) return;
    premiumChatAPI.getPricing(threadId)
      .then(res => {
        const fl = res.data?.free_messages_remaining;
        if (fl != null) setServerFreeRemaining(fl);
        const bal = res.data?.payer_balance_coins;
        if (bal != null) { setPayerBalance(bal); onBalanceUpdate?.(bal); }
        const bu = res.data?.bundle_messages_used;
        if (bu != null) setBundleUsed(bu);
      }).catch(() => {});
  }, [threadId, isEarner, onBalanceUpdate]);

  /* ── Socket: partner status ────────────────────────────────────────────── */
  useEffect(() => {
    const sock = getSocket(); if (!sock) return;
    const otherId = thread.other_id || thread.earner_id;
    const h = ({ userId, status, lastSeen }) => {
      if (userId !== otherId) return;
      const online = status === 'online' || status === 'busy';
      setIsOnline(online);
      if (!online && lastSeen) setPartnerLastSeen(lastSeen);
    };
    sock.on('user_status_change', h);
    return () => sock.off('user_status_change', h);
  }, [thread.other_id, thread.earner_id]);

  /* ── Socket: read receipts ─────────────────────────────────────────────── */
  useEffect(() => {
    const sock = getSocket(); if (!sock) return;
    const handler = ({ threadId: tid, readAt }) => {
      if (String(tid) !== String(threadId)) return;
      setOtherLastReadAt(readAt);
    };
    sock.on('premium_chat:read_receipt', handler);
    return () => sock.off('premium_chat:read_receipt', handler);
  }, [threadId]);

  useEffect(() => {
    try {
      Object.keys(localStorage).filter(key => key.startsWith('bloop_draft_'))
        .forEach(key => localStorage.removeItem(key));
    } catch (err) {
      console.warn('[chat] Could not remove legacy drafts:', err?.message);
    }
  }, []);

  /* ── Typing emit ───────────────────────────────────────────────────────── */
  const emitTyping = useCallback((isTyping) => {
    const sock = getSocket(); if (!sock) return;
    if (isTyping === isTypingRef.current) return;
    isTypingRef.current = isTyping;
    sock.emit('premium_chat:typing', { threadId, isTyping });
  }, [threadId]);

  const handleTextChange = useCallback((e) => {
    setText(e.target.value);
    if (!isTypingRef.current) emitTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => emitTyping(false), 3000);
  }, [emitTyping]);

  /* ── Auto scroll to bottom on new messages ─────────────────────────────── */
  useEffect(() => {
    if (atBottomRef.current) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, partnerTyping]);

  /* ── Socket: messages, typing, reactions ───────────────────────────────── */
  useEffect(() => {
    const sock = getSocket(); if (!sock) return;
    const onMsg = payload => {
      if (String(payload.threadId) !== String(threadId)) return;
      const canonical = {
        id: payload.messageId, sender_id: payload.senderId,
        sender_name: payload.senderName, body: payload.body,
        coins_charged: payload.coinsCharged, created_at: payload.createdAt,
        ciphertext: payload.ciphertext || null,
        nonce: payload.nonce || null,
        is_encrypted: payload.is_encrypted || false,
      };
      setMessages(prev => {
        if (prev.some(m => String(m.id) === String(payload.messageId))) return prev;
        const withoutOptimistic = payload.senderId === currentUser.id && payload.clientMessageId
          ? prev.filter(m => !(String(m.id).startsWith('local-') && m.clientMessageId === payload.clientMessageId))
          : prev;
        return [...withoutOptimistic, canonical];
      });
      if (payload.senderId !== currentUser.id) {
        sock.emit('premium_chat:delivered', { threadId, messageId: payload.messageId });
        clearTimeout(markReadTimer.current);
        markReadTimer.current = setTimeout(() => premiumChatAPI.markAsRead(threadId).catch(() => {}), 500);
        if (!atBottomRef.current) setNewMsgBanner(true);
      }
    };
    const onTyping = ({ threadId: tid, isTyping }) => { if (String(tid) === String(threadId)) setPartnerTyping(isTyping); };
    const onMsgDeleted = ({ messageId: mid, threadId: tid }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages(prev => prev.map(m => String(m.id) === String(mid)
        ? { ...m, is_deleted: true, body: null, ciphertext: null, nonce: null, is_encrypted: false, reply_to_body: null }
        : m));
      setContextMenu(null);
      setReplyTo(null);
      setEditingMsg(null);
      setEditText('');
    };
    const onMsgEdited = ({ messageId: mid, threadId: tid, body: newBody, ciphertext, nonce, is_encrypted, editedAt }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages(prev => prev.map(m => String(m.id) === String(mid) && !m.is_deleted
        ? { ...m, body: newBody, ciphertext, nonce, is_encrypted, edited_at: editedAt } : m));
    };
    const onThreadClearedEvent = ({ threadId: tid }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages(prev => prev.map(m => ({
        ...m, is_deleted: true, body: null, ciphertext: null, nonce: null, is_encrypted: false, reply_to_body: null,
      })));
      setText('');
      setEditText('');
      setEditingMsg(null);
      setReplyTo(null);
      setContextMenu(null);
      retryKeyRef.current = null;
    };
    const onDelivered = ({ messageId: mid, threadId: tid }) => {
      if (String(tid) !== String(threadId)) return;
      if (deliveredIds.current.has(String(mid))) return;
      deliveredIds.current.add(String(mid));
      forceDeliveredRender(n => n + 1);
    };
    const onReaction = ({ messageId, emoji, senderId }) => {
      if (senderId === currentUser.id) return;
      setReactions(prev => {
        const cur = { ...(prev[messageId] || {}) };
        const ex = cur[emoji] || { count: 0, mine: false };
        cur[emoji] = { ...ex, count: ex.count + 1 };
        return { ...prev, [messageId]: cur };
      });
    };
    const onReconnect = async () => {
      try {
        const res = await premiumChatAPI.getMessages(threadId);
        const fresh = res.data?.messages || [];
        setMessages(fresh);
        setHasMore(fresh.length >= 50);
        // Delivery ack on reconnect: only for partner messages not already acknowledged
        fresh.slice(-20).forEach(m => {
          if (m.sender_id !== currentUser.id && !deliveredIds.current.has(String(m.id))) {
            sock.emit('premium_chat:delivered', { threadId, messageId: m.id });
            deliveredIds.current.add(String(m.id));
          }
        });
      } catch (err) {
        setMessages([]);
        if (err.response?.status === 403 || err.response?.status === 404) onThreadDeleted?.(threadId);
        else setError(err.response?.data?.error || 'Could not refresh chat history');
      }
    };
    sock.on('premium_chat:message', onMsg);
    sock.on('premium_chat:partner_typing', onTyping);
    sock.on('premium_chat:reaction', onReaction);
    sock.on('premium_chat:message_deleted', onMsgDeleted);
    sock.on('premium_chat:message_edited', onMsgEdited);
    sock.on('premium_chat:thread_cleared', onThreadClearedEvent);
    sock.on('premium_chat:delivered', onDelivered);
    sock.on('connect', onReconnect);
    return () => {
      sock.off('premium_chat:message', onMsg);
      sock.off('premium_chat:partner_typing', onTyping);
      sock.off('premium_chat:reaction', onReaction);
      sock.off('premium_chat:message_deleted', onMsgDeleted);
      sock.off('premium_chat:message_edited', onMsgEdited);
      sock.off('premium_chat:thread_cleared', onThreadClearedEvent);
      sock.off('premium_chat:delivered', onDelivered);
      sock.off('connect', onReconnect);
    };
  }, [threadId, currentUser.id, fetchMessages]);

  const showToast = useCallback(msg => {
    setToast(msg);
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(''), 2000);
  }, []);

  const handleReact = useCallback((msgId, emoji) => {
    setReactions(prev => {
      const cur = { ...(prev[msgId] || {}) };
      const wasMine = cur[emoji]?.mine;
      Object.keys(cur).forEach(e => { if (cur[e]?.mine) cur[e] = { ...cur[e], mine: false, count: Math.max(0, cur[e].count - 1) }; });
      if (!wasMine) cur[emoji] = { count: (cur[emoji]?.count || 0) + 1, mine: true };
      return { ...prev, [msgId]: cur };
    });
    getSocket()?.emit('premium_chat:reaction', { threadId, messageId: msgId, emoji });
  }, [threadId]);

  const handleDeleteMessage = useCallback(async (msgId) => {
    try {
      await premiumChatAPI.deleteMessage(msgId);
      setMessages(prev => prev.map(m => String(m.id) === String(msgId)
        ? { ...m, is_deleted: true, body: null, ciphertext: null, nonce: null, is_encrypted: false, reply_to_body: null }
        : m));
      setReplyTo(null);
      setEditingMsg(null);
      setEditText('');
    } catch {
      showToast('Failed to delete message');
    }
  }, [showToast]);

  const handleDeleteThread = useCallback(async () => {
    if (deletingChat) return;
    setDeletingChat(true);
    try {
      await premiumChatAPI.deleteThread(threadId);
      setDeletingChat(false);
      if (onThreadDeleted) onThreadDeleted(threadId); else onBack();
    } catch {
      showToast('Failed to delete chat');
      setDeletingChat(false);
    }
  }, [threadId, deletingChat, onBack, onThreadDeleted, showToast]);

  const handleClearChat = useCallback(async () => {
    try {
      await premiumChatAPI.clearThread(threadId);
      await fetchMessages();
      setText('');
      setReplyTo(null);
      setEditingMsg(null);
      setEditText('');
      onThreadCleared?.(threadId);
      showToast('Chat cleared for everyone');
    } catch { showToast('Failed to clear chat'); }
  }, [threadId, onThreadCleared, showToast, fetchMessages]);

  const handleMuteToggle = useCallback(async () => {
    try {
      const res = await premiumChatAPI.muteThread(threadId);
      setMuted(res.data?.muted ?? false);
      showToast(res.data?.muted ? 'Notifications muted' : 'Notifications unmuted');
    } catch { showToast('Failed to update mute'); }
  }, [threadId, showToast]);

  const handleToggleReadReceipts = useCallback(async () => {
    try {
      const res = await premiumChatAPI.toggleReadReceipts();
      setHideReceipts(res.data?.hide_read_receipts ?? false);
      showToast(res.data?.hide_read_receipts ? 'Read receipts off' : 'Read receipts on');
    } catch { showToast('Failed to update preference'); }
  }, [showToast]);

  const handleEditSubmit = useCallback(async () => {
    if (!editingMsg || !editText.trim()) return;
    const { id } = editingMsg;
    try {
      const { messageText, ciphertext, nonce } = encrypt(editText.trim());
      await premiumChatAPI.editMessage(id, messageText, ciphertext, nonce);
      setMessages(prev => prev.map(m => String(m.id) === String(id) && !m.is_deleted
        ? { ...m, body: messageText, ciphertext, nonce, is_encrypted: true, edited_at: new Date().toISOString() } : m));
      setEditingMsg(null);
      setEditText('');
    } catch (err) {
      showToast(err.code === 'ENCRYPTION_NOT_READY' ? err.message : 'Failed to edit message');
    }
  }, [editingMsg, editText, showToast, encrypt]);

  const handleRetain = useCallback(async () => {
    if (!threadId || retaining || retained) return;
    setRetaining(true);
    try {
      const res = await premiumChatAPI.retainMessages(threadId);
      setRetained(true);
      const newBal = res.data?.payer_balance_after_coins;
      if (newBal != null) { setPayerBalance(newBal); onBalanceUpdate?.(newBal); }
      showToast('Messages kept for 1 year');
    } catch (err) {
      const d = err.response?.data;
      if (err.response?.status === 402) setCoinError(`Need ${d?.required_coins ?? 1} coins you have ${d?.payer_balance_coins ?? 0}`);
      else showToast('Failed to keep messages');
    } finally { setRetaining(false); }
  }, [threadId, retaining, retained, onBalanceUpdate, showToast]);

  const handleSend = useCallback(async overrideText => {
    const trimmed = (typeof overrideText === 'string' ? overrideText : text).trim();
    if (!trimmed || sending) return;
    let encryptedMessage;
    try { encryptedMessage = encrypt(trimmed); }
    catch (err) { setError(err.message); return; }
    clearTimeout(typingTimer.current);
    emitTyping(false);
    setSending(true); setCoinError(''); setError('');
    // The server requires client_message_id to be a UUID v4; it also echoes it back as clientMessageId.
    // Resending text whose previous attempt had an unknown outcome reuses its key so the server dedups (no double charge).
    const clientMessageId = retryKeyRef.current?.text === trimmed ? retryKeyRef.current.id : randomUUID();
    const localId = `local-${clientMessageId}`;
    const replyBody = replyTo?.body;
    setMessages(prev => [...prev, {
      id: localId, clientMessageId, sender_id: currentUser.id, body: trimmed,
      reply_to_body: replyBody, coins_charged: 0, created_at: new Date().toISOString(),
    }]);
    setText(''); setReplyTo(null);
    const idempotencyKey = clientMessageId; // same key on retry, server deduplicates
    const { ciphertext, nonce, messageText: encBody } = encryptedMessage;

    // Confirm from the REST response so a missed socket echo can't leave the bubble pending.
    const confirmLocal = serverMsg => {
      const realId = serverMsg?.messageId;
      if (!realId) return;
      setMessages(prev => prev.some(m => String(m.id) === String(realId))
        ? prev.filter(m => m.id !== localId)
        : prev.map(m => m.id === localId
          ? { ...m, id: realId, created_at: serverMsg.createdAt || m.created_at, coins_charged: serverMsg.coinsCharged ?? m.coins_charged }
          : m));
    };

    const doSend = async () => {
      if (isEarner) {
        const res = await premiumChatAPI.sendReply(thread.id, encBody, idempotencyKey, ciphertext, nonce);
        confirmLocal(res.data?.message);
      } else {
        const earnerTarget = thread.earner_id || thread.earner_uuid;
        if (!earnerTarget) throw { response: { data: { error: 'Could not find this chat. Go back and reopen it.' } } };
        const res = await premiumChatAPI.sendMessage(earnerTarget, encBody, thread.origin, idempotencyKey, ciphertext, nonce);
        confirmLocal(res.data?.message);
        const retId = res.data?.message?.threadId;
        if (!threadId && retId) setThreadId(retId);
        const coinsCharged = res.data?.billing?.charged_coins || 0;
        const fl = res.data?.billing?.free_messages_remaining;
        if (fl != null) setServerFreeRemaining(fl);
        const bu2 = res.data?.billing?.bundle_messages_used;
        if (bu2 != null) setBundleUsed(bu2);
        const balAfter = res.data?.billing?.payer_balance_after_coins;
        if (balAfter != null) { setPayerBalance(balAfter); onBalanceUpdate?.(balAfter); }
        else if (coinsCharged > 0) {
          const newBal = payerBalance != null ? Math.max(0, payerBalance - coinsCharged) : null;
          setPayerBalance(newBal);
          onBalanceUpdate?.(newBal);
        }
        if (res.data?.billing?.pricing_mode === 'free') showToast('Free message sent');
      }
    };

    try {
      // Retry network failures with backoff; the idempotency key makes repeats safe.
      for (const delay of [0, 1500, 4000]) {
        if (delay) await new Promise(r => setTimeout(r, delay));
        try { await doSend(); break; } catch (e) {
          if (e.response || delay === 4000) throw e;
        }
      }
      retryKeyRef.current = null;
    } catch (err) {
      setMessages(prev => prev.filter(m => m.id !== localId));
      setText(trimmed);
      retryKeyRef.current = (!err.response || err.response.status >= 500) ? { text: trimmed, id: clientMessageId } : null;
      const d = err.response?.data;
      if (err.response?.status === 402) setCoinError(`Need ${d?.required_coins ?? 1} coins you have ${d?.payer_balance_coins ?? 0}`);
      else setError(d?.error || 'Failed to send');
    } finally { setSending(false); }
  }, [text, sending, isEarner, thread, currentUser, showToast, threadId, payerBalance, onBalanceUpdate, encrypt, emitTyping]);

  useEffect(() => {
    if (autoMessage && !isEarner && !thread.id && !autoSentRef.current && sharedKey) {
      autoSentRef.current = true;
      handleSend(autoMessage);
    }
  }, [autoMessage, isEarner, thread.id, sharedKey, handleSend]);

  /* ── Context menu handlers ─────────────────────────────────────────────── */
  const handleContextMenu = useCallback((msg, x, y) => {
    setContextMenu({ msg: { ...msg, body: decrypt(msg) }, x, y });
  }, [decrypt]);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  /* ── Message grouping ──────────────────────────────────────────────────── */
  const groupedMessages = useMemo(() => {
    return messages.map((msg, idx) => {
      const prev = messages[idx - 1];
      const next = messages[idx + 1];
      const samePrev = prev && prev.sender_id === msg.sender_id &&
        new Date(msg.created_at) - new Date(prev.created_at) < GROUP_THRESHOLD_MS &&
        prev.created_at?.slice(0, 10) === msg.created_at?.slice(0, 10);
      const sameNext = next && next.sender_id === msg.sender_id &&
        new Date(next.created_at) - new Date(msg.created_at) < GROUP_THRESHOLD_MS &&
        next.created_at?.slice(0, 10) === msg.created_at?.slice(0, 10);
      let groupPos = 'solo';
      if (samePrev && sameNext) groupPos = 'mid';
      else if (!samePrev && sameNext) groupPos = 'first';
      else if (samePrev && !sameNext) groupPos = 'last';
      return { msg, groupPos, showAvatar: !samePrev };
    });
  }, [messages]);

  const otherName = thread.other_name;
  const otherAvatar = thread.other_avatar;
  const online = isOnline ?? thread.other_online;
  const unreadCount = useMemo(() => {
    if (!unreadStartId) return 0;
    const idx = messages.findIndex(m => String(m.id) === String(unreadStartId));
    return idx > 0 ? messages.length - idx : 0;
  }, [messages, unreadStartId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-chat)', position: 'relative' }}>
      {/* Context menu overlay */}
      {contextMenu && (
        <>
          <div onClick={closeContextMenu} style={{ position: 'fixed', inset: 0, zIndex: 9998, background: 'rgba(0,0,0,0.35)', backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)' }} />
          <MessageContextMenu
            x={contextMenu.x} y={contextMenu.y}
            isMine={contextMenu.msg.sender_id === currentUser.id}
            onReply={() => setReplyTo(contextMenu.msg)}
            onCopy={() => { navigator.clipboard?.writeText(contextMenu.msg.body).catch(() => {}); showToast('Copied'); }}
            onReact={e => handleReact(contextMenu.msg.id, e)}
            onDelete={contextMenu.msg.sender_id === currentUser.id && !contextMenu.msg.is_deleted ? () => handleDeleteMessage(contextMenu.msg.id) : null}
            onEdit={contextMenu.msg.sender_id === currentUser.id && !contextMenu.msg.is_deleted ? () => { setEditingMsg(contextMenu.msg); setEditText(contextMenu.msg.body || ''); } : null}
            onClose={closeContextMenu}
          />
        </>
      )}

      {/* Connection bar */}
      <ConnectionBar status={connStatus} />

      {/* Header */}
      <div style={{
        display: 'grid', gridTemplateColumns: '22px 44px minmax(0,1fr) auto auto auto', alignItems: 'center', columnGap: 8, padding: '10px 12px 12px', background: 'var(--bg-card)',
        borderBottom: '1px solid var(--bd)', flexShrink: 0
      }}>
        <button className="pc-ibtn" onClick={onBack} aria-label="Go back"
          style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--t1)', padding: '8px 2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
        </button>

        {/* Avatar with online ring */}
        <div style={{ position: 'relative', width: 40, height: 40, flexShrink: 0 }}>
          <div style={{
            width: 38, height: 38, borderRadius: '50%',
            border: `2px solid ${online ? 'var(--green)' : 'var(--bd)'}`,
            overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'var(--bg-card)', transition: 'border-color .3s',
            boxShadow: online ? '0 0 0 3px var(--green-g)' : 'none',
          }}>
            <UserAvatar user={{ profile_picture: otherAvatar, name: otherName }} size={34} />
          </div>
          {online && <span className="pc-online-dot" style={{
            position: 'absolute', bottom: 0, right: 0, width: 10, height: 10, borderRadius: '50%', background: 'var(--green)',
            border: '2px solid var(--bg-card)'
          }} />}
        </div>

        {/* Name + status */}
        <div style={{ minWidth: 0, padding: '1px 3px 0' }}>
          <div style={{
            display: 'flex', alignItems: 'baseline', gap: 4, overflow: 'hidden', fontWeight: 800, fontSize: 14, lineHeight: '16px', whiteSpace: 'nowrap',
            color: 'var(--t1)'
          }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{otherName}</span>
            {thread.other_age && <span style={{ color: 'var(--t2)', fontSize: 12, fontWeight: 600, flexShrink: 0 }}>{thread.other_age}</span>}
          </div>
          <div style={{ marginTop: 2, fontSize: 10, lineHeight: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {online
              ? <span style={{ color: 'var(--green)', fontWeight: 600 }}>Online</span>
              : partnerLastSeen
                ? <span style={{ color: 'var(--t2)' }}>Last seen {new Date(partnerLastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                : <span style={{ color: 'var(--t2)' }}>{thread.other_location || thread.other_country || ''}</span>
            }
          </div>
        </div>

        {!isEarner ? <CoinChip balance={payerBalance} /> : <span />}
        <ThemeToggle theme={theme} onToggle={onThemeToggle} />

        {/* More menu */}
        <div style={{ position: 'relative' }}>
          <button className="pc-ibtn" onClick={() => setShowReport(v => !v)} title="More options"
            style={{
              width: 28, height: 28, borderRadius: '50%', border: '1px solid var(--bd)', background: 'var(--bg-chat)', color: 'var(--t2)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="19" r="1.5" /></svg>
          </button>
          {showReport && (
            <div onClick={() => setShowReport(false)} style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
              <div onClick={e => e.stopPropagation()} style={{
                position: 'absolute', top: 32, right: 0, background: 'var(--bg-card)', border: '1px solid var(--bd)',
                borderRadius: 12, overflow: 'hidden', boxShadow: '0 8px 24px rgba(0,0,0,0.25)', minWidth: 180
              }}>
                {!reported && (
                  <button
                    disabled={reporting}
                    onClick={async () => {
                      const reportedUserId = thread.other_id || thread.earner_uuid || thread.earner_id;
                      if (!reportedUserId || reporting) return;
                      setReporting(true);
                      try {
                        await safetyAPI.report({
                          reportedUserId,
                          reason: 'inappropriate_behaviour',
                          category: 'premium_chat',
                          description: `Reported from premium chat thread ${threadId}`,
                        });
                        setReported(true);
                        showToast("Report submitted we'll review this");
                      } catch {
                        showToast('Failed to submit report. Try again.');
                      } finally {
                        setReporting(false);
                        setShowReport(false);
                      }
                    }}
                    style={{
                      width: '100%', padding: '12px 16px', border: 'none', background: 'none', cursor: reporting ? 'default' : 'pointer',
                      textAlign: 'left', fontSize: 13, fontWeight: 600, color: '#ef4444', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8, opacity: reporting ? 0.6 : 1
                    }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>
                    {reporting ? 'Submitting...' : `Report ${otherName}`}
                  </button>
                )}
                {reported && (
                  <div style={{ padding: '12px 16px', fontSize: 12, color: '#ef4444', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                    Reported
                  </div>
                )}
                {!reported && <div style={{ height: 1, background: 'var(--bd)' }} />}
                <button disabled={!threadId} onClick={() => { setShowReport(false); if (window.confirm('Clear all messages for everyone? This cannot be undone.')) handleClearChat(); }}
                  style={{
                    width: '100%', padding: '12px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, fontWeight: 600,
                    color: 'var(--t1)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8
                  }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" /><line x1="5.6" y1="5.6" x2="18.4" y2="18.4" /></svg>
                  Clear chat
                </button>
                <button onClick={() => { setShowReport(false); setShowDeleteChat(true); }}
                  style={{
                    width: '100%', padding: '12px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, fontWeight: 600,
                    color: '#ef4444', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8
                  }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4h6v2" /></svg>
                  Delete chat
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Free notice */}
      {!isEarner && freeMessagesRemaining > 0 && (
        <div style={{
          display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 5, padding: '5px 12px', background: 'var(--bg-card)',
          borderBottom: '1px solid var(--bd)', color: 'var(--t2)', fontSize: 9.5, flexShrink: 0
        }}>
          <CoinIcon size={13} />
          <span>
            <strong style={{ color: 'var(--t1)', fontWeight: 700 }}>{freeMessagesRemaining} free message{freeMessagesRemaining === 1 ? '' : 's'} included</strong>
            {' Coins apply after that'}
          </span>
        </div>
      )}

      {/* Expiry countdown */}
      {expiryLabel && expiryLabel !== 'Expired' && (
        <div style={{
          display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 5, padding: '4px 12px', background: 'var(--bg-card)',
          borderBottom: '1px solid var(--bd)', color: 'var(--t3)', fontSize: 9.5, flexShrink: 0
        }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
          Thread expires in {expiryLabel}
        </div>
      )}

      {/* Retention banner */}
      {retentionConfig && !retained && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '5px 12px', background: 'rgba(124,110,247,0.08)',
          borderBottom: '1px solid var(--accent-g)', flexShrink: 0
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
            <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Messages auto-delete after {retentionConfig.days === 1 ? '24 hours' : `${retentionConfig.days} days`} privacy feature
            </span>
          </div>
          {!isEarner && threadId && (
            <button
              onClick={handleRetain}
              disabled={retaining}
              style={{
                flexShrink: 0, padding: '3px 10px', borderRadius: 8, border: '1px solid var(--accent)', background: 'var(--accent-s)', color: 'var(--accent)',
                fontSize: 10, fontWeight: 700, cursor: retaining ? 'default' : 'pointer', opacity: retaining ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap'
              }}>
              <CoinIcon size={11} />
              Keep {retentionConfig.coins} coins
            </button>
          )}
        </div>
      )}
      {retentionConfig && retained && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '5px 12px', background: 'rgba(101,183,125,0.08)',
          borderBottom: '1px solid rgba(101,183,125,0.3)', flexShrink: 0
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--green)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="20 6 9 17 4 12" /></svg>
          <span style={{ fontSize: 10, color: 'var(--green)', fontWeight: 600 }}>Messages kept for 1 year</span>
        </div>
      )}

      <E2EEKeyNotice />

      {/* Caution notice */}
      {!cautionDismissed && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px 7px 10px',
          background: 'linear-gradient(90deg, rgba(251,191,36,0.13) 0%, rgba(251,191,36,0.06) 100%)',
          borderBottom: '1px solid rgba(251,191,36,0.2)',
          borderLeft: '3px solid #fbbf24',
          flexShrink: 0,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden>
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span style={{ fontSize: 10.5, color: 'rgba(251,191,36,0.9)', flex: 1, lineHeight: 1.45 }}>
            <strong style={{ color: '#fbbf24' }}>Keep personal info private</strong>
            {' no phone numbers, addresses or financial details.'}
          </span>
          <button onClick={() => {
            setCautionDismissed(true);
            try { localStorage.setItem(`pc_caution_${thread.earner_id || thread.id}`, '1'); } catch {}
          }} aria-label="Dismiss" style={{
            background: 'rgba(251,191,36,0.1)', border: '1px solid rgba(251,191,36,0.25)', borderRadius: 6, cursor: 'pointer', color: '#fbbf24', padding: '3px 5px',
            flexShrink: 0, display: 'flex', alignItems: 'center'
          }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
      )}

      {/* Delete chat confirmation modal */}
      {showDeleteChat && (
        <div onClick={() => setShowDeleteChat(false)} style={{
          position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', padding: 20
        }}>
          <div onClick={e => e.stopPropagation()} style={{
            background: 'var(--bg-card)', border: '1px solid var(--bd)', borderRadius: 16, padding: '24px 20px', maxWidth: 320, width: '100%',
            display: 'flex', flexDirection: 'column', gap: 14
          }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--t1)' }}>Delete this chat?</div>
            <div style={{ fontSize: 13, color: 'var(--t2)', lineHeight: 1.55 }}>
              This will delete the chat and its messages for everyone. This cannot be undone.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setShowDeleteChat(false)}
                style={{
                  flex: 1, padding: 10, borderRadius: 10, border: '1px solid var(--bd)', background: 'none', cursor: 'pointer', fontSize: 13,
                  fontWeight: 600, color: 'var(--t1)', fontFamily: 'inherit'
                }}>
                Cancel
              </button>
              <button onClick={() => { setShowDeleteChat(false); handleDeleteThread(); }} disabled={deletingChat}
                style={{
                  flex: 1, padding: 10, borderRadius: 10, border: 'none', background: '#ef4444', cursor: deletingChat ? 'default' : 'pointer', fontSize: 13,
                  fontWeight: 700, color: '#fff', fontFamily: 'inherit', opacity: deletingChat ? 0.6 : 1
                }}>
                {deletingChat ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        ref={msgsRef}
        className="pc-msgs"
        role="log"
        aria-live="polite"
        aria-label="Messages"
        onScroll={e => {
          const el = e.currentTarget;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          atBottomRef.current = atBottom;
          setShowScrollBtn(!atBottom);
          if (atBottom) setNewMsgBanner(false);
          // Load more when near top
          if (el.scrollTop < 120 && hasMore && !loadingMore) loadMore();
        }}
        style={{
          flex: 1, overflowY: 'auto', padding: '12px 16px 8px',
          display: 'flex', flexDirection: 'column', gap: 0, position: 'relative'
        }}
      >
        {/* Load more spinner */}
        {loadingMore && (
          <div style={{ textAlign: 'center', padding: '8px 0', color: 'var(--t2)' }}>
            <div style={{ display: 'inline-block', width: 16, height: 16, borderRadius: '50%', border: '2px solid var(--bd)', borderTopColor: 'var(--accent)', animation: 'pcSpin .7s linear infinite' }} />
          </div>
        )}

        {loading ? (
          <div style={{ textAlign: 'center', color: 'var(--t2)', fontSize: 13, paddingTop: 40 }}>Loading...</div>
        ) : error ? (
          <div style={{ textAlign: 'center', color: '#ef4444', fontSize: 13, paddingTop: 40 }}>{error}</div>
        ) : messages.length === 0 ? (
          isEarner ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--t3)', paddingTop: 20 }}>
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: .2 }}>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
              <div style={{ fontSize: 13, fontWeight: 500 }}>No messages yet</div>
            </div>
          ) : (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: '32px 24px' }}>
              <div style={{ position: 'relative' }}>
                <Avatar src={otherAvatar} name={otherName} size={72} radius="50%" />
                {online && <span className="pc-online-dot" style={{
                  position: 'absolute', bottom: 4, right: 4, width: 14, height: 14, borderRadius: '50%', background: 'var(--green)',
                  border: '2.5px solid var(--bg-chat)', boxShadow: '0 0 6px var(--green-g)'
                }} />}
              </div>
              <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--t1)', letterSpacing: '-0.3px' }}>{otherName}</div>
                {(thread.other_age || thread.other_location || thread.other_country) && (
                  <div style={{ fontSize: 12, color: 'var(--t2)' }}>
                    {[thread.other_age, thread.other_location || thread.other_country].filter(Boolean).join(' · ')}
                  </div>
                )}
                {freeMessagesRemaining > 0 && (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 999, background: 'var(--amber-bg)', border: '1px solid var(--amber-bd)',
                    color: 'var(--amber)', fontSize: 12, fontWeight: 700
                  }}>
                    <CoinIcon size={14} />
                    First {freeMessagesRemaining} message{freeMessagesRemaining === 1 ? '' : 's'} free
                  </div>
                )}
                <div style={{ fontSize: 11.5, color: 'var(--t3)', textAlign: 'center', maxWidth: 200, lineHeight: 1.5 }}>
                  Say hi earners typically reply within an hour
                </div>
              </div>
            </div>
          )
        ) : (
          <>
            {groupedMessages[0]?.msg?.created_at && <DateSeparator date={groupedMessages[0].msg.created_at.slice(0, 10)} />}
            {groupedMessages.map(({ msg, groupPos, showAvatar }, idx) => {
              const isMine = msg.sender_id === currentUser.id;
              const msgDate = msg.created_at?.slice(0, 10);
              const prevDate = idx > 0 ? groupedMessages[idx - 1].msg.created_at?.slice(0, 10) : null;
              const showDate = msgDate && msgDate !== prevDate && idx > 0;
              const isUnreadStart = String(msg.id) === String(unreadStartId);
              const nextSame = idx < groupedMessages.length - 1 && groupedMessages[idx + 1].msg.sender_id === msg.sender_id;
              return (
                <React.Fragment key={msg.id || idx}>
                  {showDate && <DateSeparator date={msgDate} />}
                  {isUnreadStart && <UnreadSeparator count={unreadCount} />}
                  <div id={`msg-${msg.id}`} style={{ marginBottom: nextSame ? 1 : 5 }}>
                    <MessageBubble
                      msg={msg} isMine={isMine} groupPos={groupPos} showAvatar={showAvatar}
                      partnerName={otherName} partnerAvatar={otherAvatar}
                      otherLastReadAt={otherLastReadAt}
                      msgReactions={reactions[msg.id]}
                      onReact={handleReact}
                      onReply={setReplyTo}
                      onContextMenu={handleContextMenu}
                      deliveredIds={deliveredIds.current}
                      decrypt={decrypt}
                    />
                  </div>
                </React.Fragment>
              );
            })}
          </>
        )}
        {partnerTyping && <TypingBubble partnerAvatar={otherAvatar} partnerName={otherName} />}
        <div ref={bottomRef} />

        {showScrollBtn && (
          <button onClick={() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); setNewMsgBanner(false); }}
            style={{
              position: 'sticky', bottom: 8, alignSelf: 'flex-end', width: 32, height: 32, borderRadius: '50%', border: '1px solid var(--bd)',
              background: 'var(--bg-card)', color: 'var(--t2)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.18)', zIndex: 1
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
        )}

        {toast && (
          <div style={{
            position: 'sticky', bottom: 8, left: '50%', transform: 'translateX(-50%)', width: 'fit-content', margin: '0 auto',
            background: 'var(--accent)', color: '#fff', borderRadius: 20, padding: '6px 16px', fontSize: 11, fontWeight: 700, boxShadow: '0 4px 14px var(--accent-g)', animation: 'pcFadeIn .2s ease'
          }}>
            {toast}
          </div>
        )}
      </div>

      {/* New message banner */}
      {newMsgBanner && (
        <button onClick={() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); setNewMsgBanner(false); }}
          style={{
            position: 'absolute', bottom: 80, left: '50%', transform: 'translateX(-50%)', zIndex: 10, padding: '7px 16px', borderRadius: 999,
            border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 16px var(--accent-g)',
            display: 'flex', alignItems: 'center', gap: 5, animation: 'pcFadeIn .2s ease', whiteSpace: 'nowrap'
          }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" /></svg>
          New message
        </button>
      )}

      {/* Reply bar */}
      {replyTo && (
        <div style={{ padding: '6px 14px', background: 'var(--bg-card)', borderTop: '1px solid var(--bd)', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <div className="pc-reply-bar" style={{ flex: 1, padding: '5px 10px', minWidth: 0 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--accent)', marginBottom: 1 }}>Replying</div>
            <div style={{ fontSize: 12, color: 'var(--t2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{replyTo.body}</div>
          </div>
          <button className="pc-ibtn" onClick={() => setReplyTo(null)} aria-label="Cancel reply"
            style={{
              width: 24, height: 24, borderRadius: '50%', border: 'none', background: 'var(--focus)', color: 'var(--t2)', cursor: 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', flexShrink: 0
            }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
      )}

      {/* Edit bar */}
      {editingMsg && (
        <div style={{ padding: '6px 14px', background: 'var(--bg-card)', borderTop: '1px solid var(--bd)', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, background: 'var(--bg-chat)', border: '1px solid var(--accent)', borderRadius: 10, padding: '4px 10px' }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
            <input
              value={editText}
              onChange={e => setEditText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleEditSubmit(); } if (e.key === 'Escape') setEditingMsg(null); }}
              autoFocus
              style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, color: 'var(--t1)', fontFamily: 'inherit' }}
            />
          </div>
          <button onClick={handleEditSubmit} style={{
            padding: '2px 10px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: '#fff',
            fontSize: 11, fontWeight: 700, cursor: 'pointer'
          }}>Save</button>
          <button onClick={() => setEditingMsg(null)} style={{
            width: 24, height: 24, borderRadius: '50%', border: 'none', background: 'var(--focus)', color: 'var(--t2)',
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
      )}

      {/* Call action row payer only, sits just above the composer */}
      {!isEarner && (
        <div style={{ display: 'flex', gap: 8, padding: '6px 10px 0', background: 'var(--bg-card)', flexShrink: 0 }}>
          <button
            onClick={() => initiateCall({ id: thread.other_id || thread.earner_uuid, name: otherName, profile_picture: otherAvatar }, 'audio')}
            style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34, borderRadius: 10, border: '1px solid var(--bd)',
              background: 'var(--bg-chat)', color: 'var(--t2)', cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit'
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.55 2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 6.29 6.29l.96-.87a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
            Audio Call
          </button>
          <button
            onClick={() => initiateCall({ id: thread.other_id || thread.earner_uuid, name: otherName, profile_picture: otherAvatar }, 'video')}
            style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34, borderRadius: 10, border: '1px solid var(--bd)',
              background: 'var(--bg-chat)', color: 'var(--t2)', cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit'
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" />
            </svg>
            Video Call
          </button>
        </div>
      )}

      {/* Composer */}
      <div style={{ borderTop: '1px solid var(--bd)', background: 'var(--bg-card)', flexShrink: 0, position: 'relative' }}>
        {/* Bundle meter payer only, shown when we know bundle state and no free messages remain */}
        {!isEarner && freeMessagesRemaining === 0 && bundleUsed != null && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 14px 0', fontSize: 11, color: 'var(--t2)' }}>
            <span style={{ color: 'var(--t3)', fontSize: 10, fontWeight: 600 }}>Bundle</span>
            <div style={{ display: 'flex', gap: 3 }}>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} style={{
                  width: 18, height: 5, borderRadius: 3,
                  background: i < bundleUsed ? 'var(--accent)' : 'var(--bd)',
                  transition: 'background .2s',
                }} />
              ))}
            </div>
            <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 10, color: 'var(--t3)' }}>
              {bundleUsed}/{4}
              {bundleUsed === 0 && <span style={{ color: 'var(--amber)', fontWeight: 700, marginLeft: 4 }}>{bundleCostCoins} coins charged</span>}
              {bundleUsed === 3 && <span style={{ color: 'var(--t3)', marginLeft: 4 }}>next msg starts new bundle</span>}
            </span>
          </div>
        )}

        {/* Coin error stripe */}
        {coinError && (
          <div style={{ fontSize: 11, color: '#ef4444', fontWeight: 600, padding: '7px 14px 0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <span>{coinError}</span>
            <button onClick={() => { setText(''); navigate('/buy-coins'); }}
              style={{ padding: '3px 10px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
              Top up
            </button>
          </div>
        )}

        {/* Emoji picker popup */}
        {showEmojiPicker && (
          <div style={{ position: 'absolute', bottom: 'calc(100% + 4px)', left: 12, zIndex: 20 }}>
            <ComposerEmojiPicker onPick={e => { setText(t => t + e); }} />
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, padding: '8px 10px 9px' }}>
          {/* Input pill */}
          <div className="pc-composer-pill" style={{
            flex: 1, display: 'flex', alignItems: 'flex-end', background: 'var(--b-in)',
            border: '1px solid var(--bd)', borderRadius: 20, padding: '0 12px', minWidth: 0
          }}>
            <textarea
              className="pc-ta"
              rows={1}
              value={text}
              onChange={e => {
                setText(e.target.value);
                handleTextChange(e);
                const el = e.target;
                el.style.height = '38px';
                const next = Math.min(el.scrollHeight, 100);
                el.style.height = next + 'px';
                el.classList.toggle('expanded', next >= 100);
              }}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
              placeholder="Type a message..."
              style={{}}
            />
          </div>

          {/* Send button */}
          <button
            onClick={handleSend}
            disabled={!text.trim() || sending}
            aria-label="Send message"
            style={{
              width: 34, height: 34, borderRadius: '50%', flexShrink: 0, background: text.trim() ?
                'linear-gradient(135deg, var(--accent), #9b8ff7)' : 'var(--b-in)', color: text.trim() ? '#fff' : 'var(--t2)',
              cursor: text.trim() ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: text.trim() ? '0 3px 12px var(--accent-g)' : 'none', border: text.trim() ? 'none' : '1px solid var(--bd)',
              transition: 'background .2s, box-shadow .2s, color .2s'
            }}
          >
            {sending
              ? <div style={{
                width: 11, height: 11, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.3)',
                borderTopColor: '#fff', animation: 'pcSpin .7s linear infinite'
              }} />
              : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                {text.trim() && <defs>
                  <linearGradient id="sg1" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#fff" stopOpacity="1" />
                    <stop offset="100%" stopColor="rgba(255,255,255,0.75)" />
                  </linearGradient>
                </defs>}
                <path d="M3.4 2.1L21.6 10.8C22.5 11.2 22.5 12.8 21.6 13.2L3.4 21.9C2.4 22.4 1.3 21.4 1.7 20.4L4.5 13.5C4.7 13 5.2 12.7 5.7 12.7H12C12.6 12.7 13 12.3 13 11.7V11.7C13 11.1 12.6 10.7 12 10.7H5.7C5.2 10.7 4.7 10.4 4.5 9.9L1.7 3C1.3 2 2.4 1 3.4 2.1Z"
                  fill={text.trim() ? 'url(#sg1)' : 'currentColor'} />
              </svg>
            }
          </button>
        </div>
      </div>

      {/* Opener edit hint shown on new threads for payers */}
      {!isEarner && messages.length === 0 && !editingOpener && (
        <div style={{ textAlign: 'center', padding: '4px 8px', fontSize: 11, color: 'var(--t2)' }}>
          This is your opener message.{' '}
          <button onClick={() => { setOpenerDraft(text); setEditingOpener(true); }} style={{
            background: 'none', border: 'none', color: 'var(--accent)',
            fontWeight: 700, cursor: 'pointer', fontSize: 11, padding: 0
          }}>Edit opener</button>
        </div>
      )}

      {/* Opener edit sheet */}
      {editingOpener && (
        <div style={{ padding: '10px 14px 12px', borderTop: '1px solid var(--bd)', background: 'var(--bg-card)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t1)' }}>Edit your opener</div>
          <textarea
            value={openerDraft}
            onChange={e => setOpenerDraft(e.target.value)}
            maxLength={500}
            rows={3}
            style={{
              resize: 'none', border: '1px solid var(--bd)', borderRadius: 10, padding: '8px 10px', fontSize: 13, background: 'var(--b-in)',
              color: 'var(--t1)', fontFamily: 'inherit', outline: 'none'
            }}
          />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => setEditingOpener(false)} style={{
              padding: '6px 14px', borderRadius: 8, border: '1px solid var(--bd)', background: 'none',
              cursor: 'pointer', fontSize: 12, color: 'var(--t2)', fontFamily: 'inherit'
            }}>Cancel</button>
            <button onClick={async () => {
              const trimmed = openerDraft.trim();
              if (!trimmed) return;
              try {
                await import('../../api').then(m => m.profileAPI.updateProfile({ opener_message: trimmed }));
                setText(trimmed);
                setEditingOpener(false);
                await refreshUser();
              } catch { showToast('Failed to save opener'); }
            }} style={{
              padding: '6px 14px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: '#fff', cursor: 'pointer',
              fontSize: 12, fontWeight: 700, fontFamily: 'inherit'
            }}>Save</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── ThreadCard ──────────────────────────────────────────────────────────── */
function ThreadCard({ thread, active, onSelect, isEarner }) {
  const { isFollowing, toggleFollow } = useFollow();
  const { t: tr } = useTranslation();
  const online = thread.other_online;
  const earnerId = thread.earner_id || thread.earner_uuid;
  const timeAgo = thread.last_message_at ? (() => { try { return formatDistanceToNow(parseISO(thread.last_message_at), { addSuffix: false }); } catch { return ''; } })() : '';
  const isFav = !isEarner && !!earnerId && isFollowing(earnerId);
  const { decrypt } = useE2EE(thread.last_is_encrypted ? thread.other_id : null);
  const preview = thread.last_is_encrypted
    ? decrypt({ is_encrypted: true, ciphertext: thread.last_ciphertext, nonce: thread.last_nonce, body: thread.last_body })
    : thread.last_body;
  const lastIsMine = thread.last_sender_id != null && String(thread.last_sender_id) === String(getCurrentUser()?.id);

  return (
    <button className="pc-row" onClick={() => onSelect(thread)}
      style={{
        width: '100%', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer', display: 'grid', gridTemplateColumns: '50px 1fr auto', alignItems: 'center',
        columnGap: 10, padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--bd)', borderLeft: active ? '3px solid var(--accent)' : '3px solid transparent',
        background: active ? 'var(--bg-card-act)' : 'var(--bg-card)', animation: 'pcIn .28s ease both'
      }}>
      <div style={{ position: 'relative', width: 46, height: 46, flexShrink: 0 }}>
        <Avatar src={thread.other_avatar} name={thread.other_name} size={46} radius="50%" />
        <span className={online ? 'pc-online-dot' : ''} style={{
          position: 'absolute', bottom: 1, right: 1, width: 11, height: 11, borderRadius: '50%',
          background: online ? 'var(--green)' : 'var(--bd)', border: '2px solid var(--bg-card)'
        }} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--t1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{thread.other_name || 'Unknown'}</span>
        </div>
        <div style={{
          fontSize: 12, color: thread.unread_count > 0 ? 'var(--t1)' : 'var(--t2)', overflow: 'hidden', textOverflow: 'ellipsis',
          whiteSpace: 'nowrap', fontWeight: thread.unread_count > 0 ? 600 : 400
        }}>
          {preview ? `${lastIsMine ? 'You: ' : ''}${preview}` : 'Say hi'}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
        <span style={{ fontSize: 10, color: 'var(--t2)', whiteSpace: 'nowrap' }}>{timeAgo ? `${timeAgo} ago` : ''}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {thread.unread_count > 0 && (
            <span style={{
              minWidth: 19, height: 19, padding: '0 5px', borderRadius: 999, background: 'linear-gradient(135deg, var(--accent), #a78bfa)',
              color: '#fff', fontSize: 9, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 10px var(--accent-g)', letterSpacing: '-0.2px'
            }}>
              {thread.unread_count}
            </span>
          )}
          {!isEarner && thread.voice_intro_url && (
            <VoiceIntroPlayer src={thread.voice_intro_url} durationSec={thread.voice_intro_duration_sec} compact />
          )}
          {!isEarner && earnerId && (
            <button
              onClick={e => { e.stopPropagation(); toggleFollow(earnerId); }}
              aria-label={isFav ? tr('follow.following') : tr('follow.follow')}
              aria-pressed={isFav}
              title={isFav ? tr('follow.following') : tr('follow.follow')}
              style={{
                width: 28, height: 28, borderRadius: '50%', border: 'none', flexShrink: 0, background: isFav ? 'rgba(239,68,68,0.12)' : 'transparent',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: isFav ? '#ef4444' : 'var(--t2)', transition: 'background .15s, color .15s'
              }}>
              <svg width={13} height={13} viewBox="0 0 24 24" fill={isFav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </button>
  );
}

function Tabs({ active, onChange, allCount, unreadCount }) {
  return (
    <div style={{ display: 'flex', gap: 4, padding: '10px 14px 0', flexShrink: 0 }}>
      {[{ key: 'all', label: 'All', count: allCount }, { key: 'unread', label: 'Unread', count: unreadCount }].map(t => (
        <button key={t.key} onClick={() => onChange(t.key)}
          style={{
            flex: 1, padding: '6px 4px', borderRadius: 8, fontSize: 11, fontWeight: 600, cursor: 'pointer', border: active === t.key ?
              '1px solid var(--accent)' : '1px solid var(--bd)', color: active === t.key ? 'var(--accent)' : 'var(--t2)', background: active === t.key ?
              'var(--accent-s)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, transition: 'all .15s'
          }}>
          {t.label}
          <span style={{
            minWidth: 16, height: 15, padding: '0 4px', borderRadius: 999, fontSize: 9, fontWeight: 800, display: 'flex', alignItems: 'center',
            justifyContent: 'center', background: active === t.key ? 'var(--accent)' : 'var(--bd)', color: active === t.key ? '#fff' : 'var(--t3)'
          }}>{t.count}</span>
        </button>
      ))}
    </div>
  );
}

function Divider({ label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '8px 14px 5px' }}>
      <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.9px', textTransform: 'uppercase', color: 'var(--t3)', whiteSpace: 'nowrap' }}>{label}</span>
      <span style={{ flex: 1, height: 1, background: 'var(--bd)' }} />
    </div>
  );
}

/* ── Root ────────────────────────────────────────────────────────────────── */
export default function PremiumChatPage({ embedded = false }) {
  const navigate = useNavigate();
  const currentUser = useMemo(() => getCurrentUser(), []);
  const isEarner = useMemo(() => isEarnerGender(currentUser?.gender), [currentUser]);

  const [threads, setThreads] = useState([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [selected, setSelected] = useState(null);
  const windowWidth = useWindowWidth(150);
  const [serverQuota, setServerQuota] = useState(FREE_PAIR_QUOTA);
  const [activeTab, setActiveTab] = useState('all');
  const [theme, setTheme] = useState(() => localStorage.getItem('pc_theme') || 'dark');
  const [globalBalance, setGlobalBalance] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const threadsRef = useRef(threads);
  threadsRef.current = threads;

  const toggleTheme = useCallback(() => {
    setTheme(t => { const n = t === 'dark' ? 'light' : 'dark'; localStorage.setItem('pc_theme', n); return n; });
  }, []);

  const location = useLocation();
  useEffect(() => {
    const e = location.state?.openEarner;
    if (e?.id) setSelected({
      id: null, earner_id: e.id, other_name: e.name, other_avatar: e.profile_picture || e.avatar || null,
      other_tier: e.tier || null, other_age: e.age || null, other_location: e.location || null, other_country: e.country || null
    });
    const t = location.state?.openThread;
    if (t) setSelected(t);
  }, [location.state]);

  const [refreshing, setRefreshing] = useState(false);
  const [pullY, setPullY] = useState(0); // px pulled down (capped)
  const pullStartY = useRef(null);
  const listRef = useRef(null);

  const fetchThreads = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try { const r = await premiumChatAPI.getThreads(); setThreads(r.data?.threads || []); } catch {}
    finally { setLoadingThreads(false); setRefreshing(false); }
  }, [isEarner]);
  useEffect(() => { fetchThreads(); }, [fetchThreads]);

  // Pull-to-refresh handlers
  const onTouchStart = (e) => {
    if (listRef.current?.scrollTop === 0) pullStartY.current = e.touches[0].clientY;
  };
  const onTouchMove = (e) => {
    if (pullStartY.current === null) return;
    const delta = e.touches[0].clientY - pullStartY.current;
    if (delta > 0) setPullY(Math.min(delta * 0.45, 64));
  };
  const onTouchEnd = () => {
    if (pullY > 54 && !refreshing) fetchThreads(true);
    setPullY(0);
    pullStartY.current = null;
  };

  useEffect(() => {
    // Blocking (from a thread here or another tab) removes that user's threads and closes the open one.
    const involves = (th, id) => th && [th.other_id, th.earner_id, th.payer_uuid, th.earner_uuid]
      .some(v => v != null && String(v) === id);
    const onBlock = ({ userId, blocked } = {}) => {
      if (!blocked || !userId) return;
      const id = String(userId);
      setThreads(prev => prev.filter(th => !involves(th, id)));
      setSelected(prev => (involves(prev, id) ? null : prev));
    };
    let sock = null;
    const attach = () => { sock?.off('block:changed', onBlock); sock = getSocket(); sock?.on('block:changed', onBlock); };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => { sock?.off('block:changed', onBlock); window.removeEventListener('bloop:socket-connected', attach); };
  }, []);

  const [retentionConfig, setRetentionConfig] = useState(null);
  useEffect(() => {
    premiumChatAPI.getConfig().then(r => {
      if (r.data?.free_message_quota > 0) setServerQuota(r.data.free_message_quota);
      if (r.data?.retention_enabled) setRetentionConfig({ days: r.data.retention_days, coins: r.data.retention_coins });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const sock = getSocket(); if (!sock) return;
    const h = payload => {
      const mine = String(payload.senderId) === String(currentUser?.id);
      // A thread we don't have yet (new, or un-hidden after delete) reload the list.
      if (!threadsRef.current.some(t => t.id === payload.threadId)) { fetchThreads(); return; }
      setThreads(prev => {
        const u = prev.map(t => t.id === payload.threadId ? {
          ...t,
          last_body: payload.body, last_ciphertext: payload.ciphertext, last_nonce: payload.nonce,
          last_is_encrypted: payload.is_encrypted, last_sender_id: payload.senderId,
          last_message_at: payload.createdAt,
          unread_count: (mine || selected?.id === payload.threadId) ? 0 : (t.unread_count || 0) + 1,
        } : t);
        return u.sort((a, b) => { if (!a.last_message_at) return 1; if (!b.last_message_at) return -1; return new Date(b.last_message_at) - new Date(a.last_message_at); });
      });
    };
    sock.on('premium_chat:message', h);
    const onDeleted = ({ threadId }) => {
      setThreads(prev => prev.filter(t => String(t.id) !== String(threadId)));
      setSelected(prev => String(prev?.id) === String(threadId) ? null : prev);
    };
    const onCleared = ({ threadId }) => {
      setThreads(prev => prev.map(t => String(t.id) === String(threadId)
        ? { ...t, last_body: null, last_ciphertext: null, last_nonce: null, last_is_encrypted: false, unread_count: 0 }
        : t));
    };
    sock.on('premium_chat:thread_deleted', onDeleted);
    sock.on('premium_chat:thread_cleared', onCleared);
    sock.on('connect', fetchThreads);
    sock.on('premium_chat:message_deleted', fetchThreads);
    sock.on('premium_chat:message_edited', fetchThreads);
    return () => {
      sock.off('premium_chat:message', h);
      sock.off('premium_chat:thread_deleted', onDeleted);
      sock.off('premium_chat:thread_cleared', onCleared);
      sock.off('premium_chat:message_deleted', fetchThreads);
      sock.off('premium_chat:message_edited', fetchThreads);
      sock.off('connect', fetchThreads);
    };
  }, [selected, currentUser, fetchThreads]);

  const handleSelect = useCallback(thread => {
    setSelected(thread);
    setSearchQuery('');
    setThreads(prev => prev.map(t => t.id === thread.id ? { ...t, unread_count: 0 } : t));
  }, []);

  const isDesktop = windowWidth > MOBILE_BREAKPOINT;
  const filtered = useMemo(() => {
    const base = activeTab === 'unread' ? threads.filter(t => t.unread_count > 0) : threads;
    if (!searchQuery.trim()) return base;
    const q = searchQuery.toLowerCase();
    return base.filter(t => (t.other_name || '').toLowerCase().includes(q));
  }, [threads, activeTab, searchQuery]);

  const onlineT = filtered.filter(t => t.other_online);
  const offlineT = filtered.filter(t => !t.other_online);
  const unread = threads.filter(t => t.unread_count > 0).length;

  const onThreadDeleted = useCallback(id => {
    setThreads(prev => prev.filter(t => t.id !== id));
    setSelected(null);
  }, []);

  const onThreadCleared = useCallback(id => {
    setThreads(prev => prev.map(t => t.id === id
      ? { ...t, last_body: null, last_ciphertext: null, last_nonce: null, last_is_encrypted: false, unread_count: 0 }
      : t));
  }, []);

  const sharedProps = {
    currentUser, isEarner, freeQuota: serverQuota, theme, onThemeToggle: toggleTheme, onBalanceUpdate:
      setGlobalBalance, onBack: () => setSelected(null), onThreadDeleted, onThreadCleared, retentionConfig
  };

  const ListPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-panel)' }}>
      {/* Header */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'auto 1fr auto auto auto auto', alignItems: 'center', gap: 8,
        padding: '10px 14px', background: 'var(--bg-card)', borderBottom: '1px solid var(--bd)', flexShrink: 0
      }}>
        <button onClick={() => navigate(-1)} aria-label="Go back"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t1)', padding: '4px 6px 4px 0' }}>
          <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--t1)', letterSpacing: '-0.3px' }}>Premium Chat</span>
        <CoinChip balance={globalBalance} />
        <button className="pc-ibtn" onClick={() => fetchThreads(true)} disabled={refreshing} aria-label="Refresh"
          style={{
            width: 28, height: 28, borderRadius: '50%', border: '1px solid var(--bd)', background: 'var(--bg-chat)',
            color: 'var(--t2)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, opacity: refreshing ? 0.5 : 1
          }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
            strokeLinejoin="round" style={{ animation: refreshing ? 'pcSpin .7s linear infinite' : 'none' }}>
            <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
        </button>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>

      {/* Search */}
      <div style={{ padding: '10px 14px 12px', background: 'var(--bg-card)', borderBottom: '1px solid var(--bd)', flexShrink: 0 }}>
        <input className="pc-srch" type="search" placeholder="Search conversations.." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} aria-label="Search conversations" />
      </div>

      {/* Tabs */}
      <Tabs active={activeTab} onChange={setActiveTab} allCount={threads.length} unreadCount={unread} />

      {/* List */}
      <div
        ref={listRef}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={{ flex: 1, overflowY: 'auto', position: 'relative' }}
        role="list" aria-label="Conversations"
      >
        {/* Pull-to-refresh indicator */}
        {pullY > 0 && (
          <div style={{
            position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            height: pullY, overflow: 'hidden', pointerEvents: 'none',
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--t3)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
              style={{ opacity: pullY / 64, transform: `rotate(${(pullY / 64) * 360}deg)` }}>
              <path d="M23 4v6h-6" /><path d="M1 20v-6h6" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
          </div>
        )}
        {refreshing && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--t3)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
              style={{ animation: 'pcSpin .7s linear infinite' }}>
              <path d="M23 4v6h-6" /><path d="M1 20v-6h6" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
          </div>
        )}

        {loadingThreads ? (
          <>{[1, 2, 3].map(i => <SkeletonCard key={i} />)}</>
        ) : filtered.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '48px 24px', gap: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--t2)' }}>
              {activeTab === 'unread' ? 'All caught up' : searchQuery ? `No results for "${searchQuery}"` : isEarner ? 'No messages yet' : 'No conversations yet'}
            </div>
            {!isEarner && !searchQuery && activeTab !== 'unread' && (
              <button onClick={() => navigate('/payer-chat-search')} style={{
                marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 5, height: 30,
                padding: '0 12px', borderRadius: 14, border: '1px solid rgba(139,92,246,0.35)', background: 'rgba(139,92,246,0.12)', color: '#a78bfa',
                cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit'
              }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                New Chat
              </button>
            )}
          </div>
        ) : (
          <>
            {onlineT.length > 0 && <><Divider label={`Active Now ${onlineT.length}`} />{onlineT.map(t => <ThreadCard key={t.id} thread={t}
              active={selected?.id === t.id} onSelect={handleSelect} isEarner={isEarner} />)}</>}
            {offlineT.length > 0 && <>{onlineT.length > 0 && <Divider label="Recent" />}{offlineT.map(t => <ThreadCard key={t.id} thread={t}
              active={selected?.id === t.id} onSelect={handleSelect} isEarner={isEarner} />)}</>}
          </>
        )}
      </div>

      {/* Footer */}
      <div style={{ padding: '10px 14px', borderTop: '1px solid var(--bd)', background: 'var(--bg-card)', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <Avatar name={currentUser?.name || currentUser?.username || 'You'} size={32} radius="50%" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: 12.5, fontWeight: 600, color: 'var(--t1)', overflow: 'hidden',
            textOverflow: 'ellipsis', whiteSpace: 'nowrap'
          }}>{currentUser?.name || currentUser?.username || 'You'}</div>
          <div style={{ fontSize: 10, color: 'var(--green)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <span className="pc-online-dot" style={{ width: 5, height: 5, background: 'var(--green)', borderRadius: '50%' }} />
            Active now
          </div>
        </div>
      </div>
    </div>
  );

  const EmptyChat = (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, background: 'var(--bg-chat)', textAlign: 'center' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--t3)' }}>Select a conversation</div>
      {!isEarner && (
        <button onClick={() => navigate('/payer-chat-search')} style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, height: 30, padding: '0 12px', borderRadius: 14,
          border: '1px solid rgba(139,92,246,0.35)', background: 'rgba(139,92,246,0.12)', color: '#a78bfa', cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit'
        }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
          New Chat
        </button>
      )}
    </div>
  );

  /* ── Desktop ───────────────────────────────────────────────────────────── */
  if (isDesktop) {
    return (
      <>
        <InjectStyles />
        <div className={`pc-wrap${theme === 'light' ? ' pc-light' : ''}`} style={{
          display: 'flex', height: embedded ? 'calc(100vh - 128px)' : '100dvh',
          background: 'var(--bg-page)', overflow: 'hidden'
        }}>
          <div style={{ width: 300, flexShrink: 0, borderRight: '1px solid var(--bd)', overflow: 'hidden' }}>{ListPanel}</div>
          <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
            {selected ? <ConversationView key={`${selected.earner_id}-${selected.id}`} thread={selected} {...sharedProps} /> : EmptyChat}
          </div>
        </div>
      </>
    );
  }

  /* ── Mobile ────────────────────────────────────────────────────────────── */
  const mobileWrapStyle = embedded
    ? { position: 'relative', height: 'calc(100vh - 128px)', overflow: 'hidden', background: 'var(--bg-page)' }
    : { position: 'fixed', inset: 0, overflow: 'hidden', background: 'var(--bg-page)' };

  return (
    <>
      <InjectStyles />
      <div className={`pc-wrap${theme === 'light' ? ' pc-light' : ''}`} style={mobileWrapStyle}>
        <div style={{
          position: 'absolute', inset: 0, transform: selected ? 'translateX(-30%)' : 'translateX(0)',
          transition: 'transform .32s cubic-bezier(.4,0,.2,1)', willChange: 'transform'
        }}>
          {ListPanel}
        </div>
        <div style={{
          position: 'absolute', inset: 0, transform: selected ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform .32s cubic-bezier(.4,0,.2,1)', willChange: 'transform', boxShadow: '-6px 0 24px rgba(0,0,0,0.5)'
        }}>
          {selected && <ConversationView key={`${selected.earner_id}-${selected.id}`} thread={selected} {...sharedProps} />}
        </div>
      </div>
    </>
  );
}
