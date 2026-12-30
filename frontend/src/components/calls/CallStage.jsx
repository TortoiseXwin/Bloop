import React from 'react';
import { motion } from 'framer-motion';
import UserAvatar from '../shared/UserAvatar';
import { getAnonymousAvatar } from '../../utils/avatar';
import { PREF_PURPOSE_OPTS, PREF_MOOD_OPTS } from '../../config/matchPrefs';
import useFunRomanticEnabled from '../../hooks/useFunRomanticEnabled';

export const CALL_SHELL_LAYOUT_ID = 'bloop-call-shell';
const SHELL_SPRING = { type: 'spring', stiffness: 260, damping: 32, mass: 0.9 };
const BRAND = '#f43f5e';
const GREEN = '#10b981';
const AMBER = '#f59e0b';
const DOTS = ['#f43f5e', '#fb7185', '#fbbf24'];
const RING_MASK = 'radial-gradient(farthest side, transparent calc(100% - 1.5px), #000 calc(100% - 1.5px))';

export function shellTokens(darkMode) {
  return darkMode ? {
    ink: '#f5f5f7', sub: 'rgba(255,255,255,0.62)', muted: 'rgba(255,255,255,0.4)', line: 'rgba(255,255,255,0.1)', fill: 'rgba(255,255,255,0.05)',
    fill2: 'rgba(255,255,255,0.09)', base: '#14141f', shadow: '0 8px 28px rgba(0,0,0,0.45)', scrim: 'rgba(5,5,12,0.55)'
  } : {
    ink: '#0f172a', sub: 'rgba(15,23,42,0.62)', muted: 'rgba(15,23,42,0.42)', line: 'rgba(15,23,42,0.1)', fill: 'rgba(15,23,42,0.035)',
    fill2: 'rgba(15,23,42,0.06)', base: '#ffffff', shadow: '0 8px 24px rgba(15,23,42,0.08)', scrim: 'rgba(15,23,42,0.28)'
  };
}

const SURFACE_ICON = {
  audio: s => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>,
  video: s => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>,
};

const MUTED_ICON = <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" aria-hidden><line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2"/></svg>;
const ISSUE_ICON = <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" aria-hidden><line x1="12" y1="5" x2="12" y2="14"/><line x1="12" y1="19" x2="12.01" y2="19"/></svg>;

function Avatar({ user, anonymousId, size, t, ring, muted, online, issue }) {
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {ring === 'search' && (
        <>
          <div aria-hidden style={{ position: 'absolute', inset: -8, borderRadius: '50%', background: 'radial-gradient(circle, rgba(244,63,94,0.28), rgba(251,191,36,0.12) 55%, transparent 72%)', filter: 'blur(4px)', animation: 'csHalo 2.4s ease-in-out infinite' }} />
          <div aria-hidden style={{ position: 'absolute', inset: -4, borderRadius: '50%', background: 'conic-gradient(from 0deg, transparent 50%, rgba(251,191,36,0.6) 78%, #f43f5e 97%, #fff 100%)', WebkitMask: RING_MASK, mask: RING_MASK, animation: 'csSpin 1.2s cubic-bezier(.45,.05,.55,.95) infinite', filter: 'drop-shadow(0 0 4px rgba(244,63,94,0.8))' }} />
          <div aria-hidden style={{ position: 'absolute', inset: -4, borderRadius: '50%', background: 'conic-gradient(from 180deg, transparent 70%, rgba(139,92,246,0.55) 100%)', WebkitMask: RING_MASK, mask: RING_MASK, animation: 'csSpin 2.6s linear infinite reverse' }} />
        </>
      )}
      {ring === 'pulse' && (
        <>
          {[0, 0.6, 1.2].map(d => (
            <span key={d} aria-hidden style={{ position: 'absolute', inset: -2, borderRadius: '50%', background: `radial-gradient(circle, transparent 58%, ${AMBER}55 70%, transparent 72%)`, border: `1.5px solid ${AMBER}aa`, animation: `csSonar 1.8s ${d}s cubic-bezier(.2,.6,.3,1) infinite` }} />
          ))}
          <span aria-hidden style={{ position: 'absolute', inset: 6, borderRadius: '50%', boxShadow: `0 0 18px 2px ${AMBER}55`, animation: 'csHalo 1.8s ease-in-out infinite' }} />
        </>
      )}
      <div style={{
        width: size, height: size, borderRadius: '50%', overflow: 'hidden', position: 'relative',
        boxShadow: ring === 'pulse' ? `0 0 0 2px ${t.base}, 0 0 24px 3px ${AMBER}88` : ring ? `0 0 0 2px ${t.base}, 0 0 16px 2px ${BRAND}55` : `0 0 0 2px ${t.base}, 0 0 0 2px ${t.line}`,
        animation: ring === 'speaking' ? 'csGlowGreen 2.4s ease-in-out infinite' : ring === 'match' ? 'csGlow 3.6s ease-in-out infinite' : ring === 'pulse' ? 'csBob 1.8s ease-in-out infinite' : 'none',
        transition: 'box-shadow .25s ease', background: t.fill2, '--cs-base': t.base,
      }}>
        {anonymousId != null ? getAnonymousAvatar(anonymousId, size) : <UserAvatar user={user} size={size} />}
      </div>
      {issue ? (
        <span role="img" aria-label="Connection problem" style={{ position: 'absolute', bottom: 0, right: 0, width: Math.max(20, size * 0.3), height: Math.max(20, size * 0.3), borderRadius: '50%', background: '#ef4444', border: `2px solid ${t.base}`, display: 'grid', placeItems: 'center', animation: 'csPulse 1.2s ease-in-out infinite' }}>{ISSUE_ICON}</span>
      ) : muted ? (
        <span style={{ position: 'absolute', bottom: 0, right: 0, width: Math.max(18, size * 0.26), height: Math.max(18, size * 0.26), borderRadius: '50%', background: BRAND, border: `2px solid ${t.base}`, display: 'grid', placeItems: 'center' }}>{MUTED_ICON}</span>
      ) : online ? (
        <span style={{ position: 'absolute', bottom: 0, right: 0, width: size * 0.24, height: size * 0.24, borderRadius: '50%', background: GREEN, border: `2px solid ${t.base}` }} />
      ) : null}
    </div>
  );
}

function Connector({ state, t }) {
  const line = state === 'live' ? 'linear-gradient(90deg, rgba(244,63,94,0.45), rgba(251,191,36,0.45))'
    : state === 'warn' ? `repeating-linear-gradient(90deg, ${AMBER} 0 5px, transparent 5px 10px)`
    : `repeating-linear-gradient(90deg, ${t.line} 0 5px, transparent 5px 10px)`;
  return (
    <div style={{ flex: 1, position: 'relative', height: 6, marginBottom: 22 }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 2, height: 2, borderRadius: 2, background: line, transition: 'background .4s' }} />
      {state === 'waiting' && [0, 0.6, 1.2].map((d ,i) => (
        <span key={d} style={{ position: 'absolute', top: 8, width: 6, height: 6, borderRadius: '50%', background: DOTS[i % 3], opacity: 0, animation: `csTravel 1.8s ${d}s ease-in-out infinite` }} />
      ))}
    </div>
  );
}

const NOTICE_ACCENT = { brand: BRAND, warn: AMBER, danger: '#ef4444', success: GREEN };

export function Notice({ darkMode, tone = 'brand', icon, avatar, title, text, onClose, actions = [] }) {
  const t = shellTokens(darkMode);
  const accent = NOTICE_ACCENT[tone] || t.line;
  return (
    <div role="status" style={{ background: t.fill, border: `1px solid ${t.line}`, borderLeft: `2px solid ${accent}`, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 14, animation: 'csMsgIn .3s ease-out both' }}>
      {avatar || (icon && <span style={{ flexShrink: 0, width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center', background: `${accent}1f`, color: accent }}>{icon}</span>)}
      <div style={{ flex: 1, minWidth: 0 }}>
        {title && <div style={{ fontSize: 12, fontWeight: 700, color: t.ink, lineHeight: 1.35 }}>{title}</div>}
        {text && <div style={{ fontSize: 11.5, fontWeight: 500, color: t.sub, lineHeight: 1.4, marginTop: title ? 1 : 0 }}>{text}</div>}
      </div>
      {actions.map(a => (
        <button key={a.label} className="cs-act" onClick={a.onClick} disabled={a.disabled} style={{ flexShrink: 0, height: 28, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700, ...(a.primary ? { border: 'none', background: accent, color: '#fff' } : { border: `1px solid ${t.line}`, background: t.base, color: t.sub }) }}>
          {a.label}
        </button>
      ))}
      {onClose && (
        <button className="cs-act" onClick={onClose} aria-label="Dismiss" style={{ flexShrink: 0, width: 24, height: 24, borderRadius: '50%', border: 'none', background: 'transparent', color: t.muted, cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      )}
    </div>
  );
}

const PURPOSE_LABEL = { Friends: 'Friendship', Casual: 'Casual chat', Love: 'Romance', Exploring: 'Open to anything' };
const VIBE_LABEL = { Exploring: 'Chill', Playful: 'Playful', Hyped: 'Hyped', Lonely: 'Wants company' };
const SAFE_BLUE = '#3b82f6';

export function PeerIntro({ darkMode, name, purpose, vibe, safeMode, funMode: peerFunMode }) {
  const t = shellTokens(darkMode);
  const funMode = useFunRomanticEnabled() && peerFunMode;
  const p = PREF_PURPOSE_OPTS.find(o => o.value === purpose);
  const v = PREF_MOOD_OPTS.find(o => o.value === vibe);
  const modes = [
    safeMode && { key: 'safe', color: SAFE_BLUE, title: 'Safe Mode', text: 'Keeps it respectful and genuine', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg> },
    funMode && { key: 'fun', color: BRAND, title: 'Fun & Romantic', text: 'Up for playful, flirty talk', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg> },
  ].filter(Boolean);
  if (!p && !v && !modes.length) return null;

  const tile = (k, label, opt) => (
    <div key={k} style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 12, background: t.base, border: `1px solid ${t.line}` }}>
      <span style={{ flexShrink: 0, width: 28, height: 28, borderRadius: 9, display: 'grid', placeItems: 'center', background: `${BRAND}14`, color: BRAND }}>{opt.icon(15, BRAND)}</span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 10, fontWeight: 700, color: t.muted, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{k}</div>
        <div style={{ fontSize: 10.5, color: t.sub, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{opt.desc}</div>
      </div>
    </div>
  );

  return (
    <div style={{ padding: '10px 12px 12px', borderRadius: 14, background: t.fill, border: `1px solid ${t.line}`, borderLeft: `2px solid ${BRAND}`, animation: 'csMsgIn .3s ease-out both' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <span style={{ fontSize: 10, fontWeight: 800, color: BRAND, letterSpacing: '0.08em', textTransform: 'uppercase' }}>About {name || 'them'}</span>
      </div>
      {modes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: p || v ? 8 : 0 }}>
          {modes.map(m => (
            <div key={m.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 12, background: `${m.color}12`, border: `1px solid ${m.color}38` }}>
              <span style={{ flexShrink: 0, width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center', background: `${m.color}1f`, color: m.color }}>{m.icon}</span>
              <span style={{ fontSize: 12.5, fontWeight: 800, color: m.color, whiteSpace: 'nowrap' }}>{m.title}</span>
              <span style={{ fontSize: 12, color: t.sub, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>— {m.text}</span>
            </div>
          ))}
        </div>
      )}
      {(p || v) && (
        <div style={{ display: 'grid', gridTemplateColumns: p && v ? '1fr 1fr' : '1fr', gap: 8 }}>
          {p && tile('Here for', PURPOSE_LABEL[p.value] || p.value, p)}
          {v && tile('Vibe', VIBE_LABEL[v.value] || v.value, v)}
        </div>
      )}
    </div>
  );
}

const SIG_COLORS = ['#667280', '#ef4444', '#f59e0b', '#10b981', '#10b981'];
const SIG_LABELS = ['No signal', 'Poor', 'Fair', 'Good', 'Excellent'];

export function SignalBars({ level = 3, ms = null, darkMode }) {
  const lv = Math.max(0, Math.min(4, level));
  const color = SIG_COLORS[lv];
  const heights = [5, 8, 12, 16];
  const msColor = lv < 1 ? SIG_COLORS[lv] : lv === 2 ? '#f59e0b' : color;
  const borderColor = lv < 1 ? SIG_COLORS[lv] : lv === 2 ? 'rgba(245,158,11,0.35)' : 'rgba(16,185,129,0.35)';
  const bg = darkMode ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.55)';
  const labelColor = darkMode ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.4)';
  return (
    <div aria-label={`Signal: ${SIG_LABELS[lv]}${ms != null ? `, ${ms}ms` : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 7px', borderRadius: 6, border: `1px solid ${borderColor}`, background: bg, backdropFilter: 'blur(4px)' }}>
      <span style={{ fontSize: 9, fontWeight: 600, color: labelColor, letterSpacing: '0.04em', textTransform: 'uppercase', lineHeight: 1 }}>Ping</span>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 14 }}>
        {heights.map((h, i) => (
          <div key={i} style={{ width: 3, height: h, borderRadius: 1, background: i < lv ? color : 'rgba(140,140,140,0.3)', transition: 'background 0.4s' }} />
        ))}
      </div>
      {ms != null && (
        <span style={{ fontSize: 10, fontWeight: 700, color: msColor, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em', lineHeight: 1 }}>{ms}ms</span>
      )}
    </div>
  );
}

export function ShellPill({ darkMode, tone = 'neutral', icon, label, onClick, disabled, ariaLabel }) {
  const t = shellTokens(darkMode);
  const PILL = {
    brand: { color: BRAND, bg: 'rgba(244,63,94,0.1)', line: 'rgba(244,63,94,0.28)' },
    indigo: { color: darkMode ? '#a5b4fc' : '#4f46e5', bg: darkMode ? 'rgba(129,140,248,0.16)' : 'rgba(99,102,241,0.1)', line: darkMode ? 'rgba(129,140,248,0.35)' : 'rgba(99,102,241,0.28)' },
    success: { color: darkMode ? '#34d399' : '#059669', bg: 'rgba(16,185,129,0.12)', line: 'rgba(16,185,129,0.3)' },
    danger: { color: darkMode ? '#f87171' : '#dc2626', bg: darkMode ? 'rgba(239,68,68,0.16)' : 'rgba(239,68,68,0.08)', line: darkMode ? 'rgba(248,113,113,0.35)' : 'rgba(239,68,68,0.25)' },
  }[tone];
  const color = PILL ? PILL.color : t.ink;
  return (
    <button className="cs-act" onClick={onClick} disabled={disabled} aria-label={ariaLabel || label} title={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 30, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0, border: `1px solid ${PILL ? PILL.line : t.line}`, background: PILL ? PILL.bg : t.base, color }}>
      {icon}
      <span className="cs-pill-label">{label}</span>
    </button>
  );
}

const CS_STYLES = `
  @keyframes csSpin { to { transform: rotate(360deg); } }
  @keyframes csTravel { 0% { left: 0; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { left: calc(100% - 6px); opacity: 0; } }
  @keyframes csPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .55; transform: scale(1.35); } }
  @keyframes csRipple { 0% { transform: scale(1); opacity: .7; } 100% { transform: scale(1.35); opacity: 0; } }
  @keyframes csSonar { 0% { transform: scale(1); opacity: .8; } 100% { transform: scale(1.7); opacity: 0; } }
  @keyframes csHalo { 0%, 100% { opacity: .55; transform: scale(.96); } 50% { opacity: 1; transform: scale(1.04); } }
  @keyframes csBob { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.035); } }
  @media (prefers-reduced-motion: reduce) { [aria-hidden][style*="animation"] { animation: none !important; } }
  @keyframes csSpeak { 0%, 100% { box-shadow: 0 0 0 2px var(--cs-base, #fff), 0 0 0 3px #f43f5e, 0 0 10px #f43f5e44; } 50% { box-shadow: 0 0 0 2px var(--cs-base, #fff), 0 0 0 5px #f43f5e, 0 0 22px #f43f5e88; } }
  @keyframes csBreath { 0%, 100% { box-shadow: 0 0 0 2px var(--cs-base, #fff), 0 0 0 3px rgba(244,63,94,0.3); } 50% { box-shadow: 0 0 0 2px var(--cs-base, #fff), 0 0 0 4px rgba(244,63,94,0.55), 0 0 12px rgba(244,63,94,0.2); } }
  @keyframes csMsgIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  @keyframes csFade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes csRedPulse { 0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(239,68,68,0); } 50% { transform: scale(1.04); box-shadow: 0 0 0 9px rgba(239,68,68,0), 0 10px 30px 4px rgba(239,68,68,1); } }
  @keyframes csUrgent { 0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,.3); } 50% { box-shadow: 0 0 0 6px rgba(239,68,68,0), 0 8px 20px 8px rgba(239,68,68,.8); } }
  @keyframes csAmberPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(245,158,11,.5), 0 8px 20px 8px rgba(239,68,68,.6); } 50% { box-shadow: 0 0 0 7px rgba(245,158,11,0), 0 8px 28px 4px rgba(245,158,11,.9); } }
  @keyframes csGlow { 0%, 100% { box-shadow: 0 0 2px var(--cs-base, #fff), 0 0 0 3px rgba(244,63,94,0.18), 0 0 10px rgba(244,63,94,0.08); } 50% { box-shadow: 0 0 0 2px var(--cs-base, #fff), 0 0 0 4px rgba(244,63,94,0.32), 0 0 20px rgba(244,63,94,0.14); } }
  @keyframes csGlowGreen { 0%, 100% { box-shadow: 0 0 2px var(--cs-base, #fff), 0 0 0 3px rgba(16,185,129,0.22), 0 0 10px rgba(16,185,129,0.1); } 50% { box-shadow: 0 0 0 2px var(--cs-base, #fff), 0 0 0 5px rgba(16,185,129,0.4), 0 0 22px rgba(16,185,129,0.18); } }
  @keyframes cswave { from { transform: scaleY(.3); } to { transform: scaleY(1); } }
  .cs-act { transition: transform .12s ease, background .25s ease, box-shadow .2s ease; -webkit-tap-highlight-color: transparent; }
  .cs-act:active { transform: scale(.95); }
  .cs-act:focus-visible { outline: 2px solid #f43f5e; outline-offset: 2px; }
  .cs-act:disabled { opacity: .55; cursor: default; }
  @media (max-width: 380px) { .cs-pill-label { display: none; } }
  @media (prefers-reduced-motion: reduce) { .cs-root * { animation: none !important; } }
`;

const CHIP_TONES = {
  neutral: t => ({ color: t.sub, background: t.fill, border: `1px solid ${t.line}` }),
  brand: () => ({ color: BRAND, background: 'rgba(244,63,94,0.1)', border: '1px solid rgba(244,63,94,0.28)' }),
  success: () => ({ color: GREEN, background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }),
  warn: () => ({ color: AMBER, background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.32)' }),
  danger: () => ({ color: '#ef4444', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)', animation: 'csUrgent 1.8s ease-in-out infinite' }),
};

export default function CallStage({
  mode, darkMode, surface = 'audio', networkIssue = false,
  me, peer, peerAnonymousId,
  title, arialabel, stage, stageTone, clock,
  meMuted, peerMuted, peerSpeaking, meSpeaking = false, peerIssue = false,
  meName = 'You', peerLabel,
  mePing,
  chips = [], topLeft, topCenter, topRight,
  progress,
  extraTopPad = 0,
  extraBottomPad = 0,
  video,
  localPreviewRef,
  children,
  controls = [], primary, secondary, peerAction,
}) {
  const t = shellTokens(darkMode);
  const full = mode === 'active' || mode === 'reconnecting' || mode === 'outgoing' || mode === 'incoming';
  const notices = React.Children.toArray(children);
  const live = mode === 'active';
  const showVideo = full && surface === 'video' && video;
  const avatarSize = full ? 84 : 54;
  const accent = mode === 'reconnecting' ? AMBER : BRAND;
  const accentSoft = mode === 'reconnecting' ? 'rgba(245,158,11,0.14)' : (darkMode ? 'rgba(244,63,94,0.16)' : 'rgba(244,63,94,0.09)');
  const connectorState = (mode === 'reconnecting' || networkIssue) ? 'warn' : live ? 'live' : 'waiting';
  const stageColor = stageTone === 'success' ? GREEN : stageTone === 'warn' ? AMBER : stageTone === 'danger' ? '#ef4444' : t.sub;

  const meNode = localPreviewRef ? (
    <div style={{ width: avatarSize, height: avatarSize, borderRadius: '50%', overflow: 'hidden', boxShadow: `0 0 0 2px ${t.base}, 0 0 3px ${t.line}`, background: '#000', flexShrink: 0 }}>
      <video ref={localPreviewRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
    </div>
  ) : (
    <Avatar user={me} size={avatarSize} t={t} muted={meMuted} online={!meMuted} issue={mode === 'reconnecting'} ring={live && meSpeaking ? 'speaking' : undefined} />
  );

  const peerRing = mode === 'incoming' ? 'pulse' : mode === 'outgoing' ? 'search' : live ? (peerSpeaking ? 'speaking' : 'match') : undefined;

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: full ? 'stretch' : 'flex-end', alignItems: 'center', fontFamily: 'inherit' }}>
      <style>{CS_STYLES}</style>
      <motion.div aria-hidden initial={{ opacity: 0 }} animate={{ opacity: full ? 0 : 1 }} transition={{ duration: 0.25 }} style={{ position: 'absolute', inset: 0, background: t.scrim, backdropFilter: 'blur(3px)', WebkitBackdropFilter: 'blur(3px)', pointerEvents: full ? 'none' : 'auto' }} />
      <motion.div layout layoutId={CALL_SHELL_LAYOUT_ID} transition={SHELL_SPRING} className="cs-root" role={mode === 'incoming' ? 'alertdialog' : 'dialog'} aria-modal="true" aria-label={arialabel || title} style={{
        position: 'relative', boxSizing: 'border-box', color: t.ink, background: showVideo ? '#000' : t.base, border: full ? 'none' : `1px solid ${t.line}`, boxShadow: full ? 'none' : t.shadow, borderRadius: full ? 0 : 22,
        ...(full ? { width: '100%', height: '100%', padding: showVideo ? 0 : `calc(max(14px, env(safe-area-inset-top, 0px)) + ${extraTopPad}px) 16px calc(env(safe-area-inset-bottom, 0px) + ${14 + extraBottomPad}px)` } : { width: 'calc(100% - 24px)', maxWidth: 440, margin: '0 12px calc(env(safe-area-inset-bottom, 0px) + 12px)', padding: '16px 16px 14px' }),
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {showVideo ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
            <video ref={video.remoteRef} autoPlay playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: video.faceVisible ? 'none' : 'blur(22px)', transition: 'filter .4s ease', background: '#000' }} />
            {!video.faceVisible && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#fff', fontSize: 13, fontWeight: 600, textAlign: 'center', padding: 20, background: 'rgba(0,0,0,0.3)' }}>
                {video.faceAwayText}
              </div>
            )}
            <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 120, background: 'linear-gradient(to bottom, rgba(0,0,0,0.6) 0%, transparent 100%)', pointerEvents: 'none' }} />
            <div aria-hidden style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 200, background: 'linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 100%)', pointerEvents: 'none' }} />
            <div style={{ position: 'relative', zIndex: 2, padding: `calc(max(14px, env(safe-area-inset-top, 0px)) + ${extraTopPad}px) 16px 0`, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(topLeft || topCenter || topRight) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', gap: 6 }}>
                  <div style={{ justifySelf: 'start' }}>{topLeft}</div>
                  <div>{topCenter}</div>
                  <div style={{ justifySelf: 'end' }}>{topRight}</div>
                </div>
              )}
              {(title || stage || clock) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div key={title} style={{ fontSize: 15, fontWeight: 700, color: '#fff', letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: '0 1px 4px rgba(0,0,0,0.5)' }}>{title}</div>
                    {stage && (
                      <div key={stage} aria-live="polite" style={{ fontSize: 12, fontWeight: 500, color: stageColor === t.sub ? 'rgba(255,255,255,0.7)' : stageColor, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{stage}</div>
                    )}
                  </div>
                  {clock && (
                    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 700, color: '#fff', fontVariantNumeric: 'tabular-nums', textShadow: '0 1px 4px rgba(0,0,0,0.5)' }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: BRAND, animation: 'csPulse 1.4s ease-in-out infinite' }} />
                      {clock}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div style={{ position: 'absolute', top: `calc(max(14px, env(safe-area-inset-top, 0px)) + ${extraTopPad + 72}px)`, right: 14, zIndex: 3, width: 88, height: 120, borderRadius: 16, overflow: 'hidden', background: '#111', border: `2px solid ${video.faceDetected ? AMBER : 'rgba(255,255,255,0.3)'}`, boxShadow: '0 8px 24px rgba(0,0,0,0.5)' }}>
              <video ref={video.localRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
              {video.faceGate}
              {video.overlay}
            </div>
            <div style={{ position: 'relative', zIndex: 2, marginTop: 'auto', padding: `0 16px calc(env(safe-area-inset-bottom, 0px) + ${14 + extraBottomPad}px)`, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {chips.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
                  {chips.map(ch => (
                    <span key={ch.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 11px', borderRadius: 999, fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.15)', color: ch.tone === 'success' ? GREEN : ch.tone === 'warn' ? AMBER : ch.tone === 'danger' ? '#f87171' : '#fff' }}>
                      {ch.text}
                    </span>
                  ))}
                </div>
              )}
              {notices.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{notices}</div>}
              {controls.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: 18 }}>
                  {controls.map(c => (
                    <div key={c.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                      <button className="cs-act" onClick={c.onClick} aria-label={c.ariaLabel || c.label} aria-pressed={c.pressed} disabled={c.disabled} title={c.label} style={{ width: 56, height: 56, borderRadius: '50%', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${c.on ? 'transparent' : 'rgba(255,255,255,0.2)'}`, background: c.on ? t.ink : 'rgba(255,255,255,0.15)', color: c.on ? t.base : '#fff', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}>
                        {c.icon}
                      </button>
                      <span style={{ fontSize: 10.5, fontWeight: 600, color: 'rgba(255,255,255,0.75)', whiteSpace: 'nowrap' }}>{c.label}</span>
                    </div>
                  ))}
                </div>
              )}
              {(primary || secondary) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {primary && (
                    <button className="cs-act" onClick={primary.onClick} disabled={primary.disabled} aria-label={primary.ariaLabel || primary.label} style={{ flex: secondary ? 1.4 : 1, height: 48, padding: '0 16px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, ...(primary.tone === 'success' ? { border: 'none', background: GREEN, color: '#fff', boxShadow: '0 8px 20px 8px rgba(16,185,129,0.7)' } : primary.tone === 'danger' ? { border: 'none', background: BRAND, color: '#fff', boxShadow: '0 8px 20px 8px rgba(244,63,94,0.7)' } : primary.tone === 'urgent' ? { border: 'none', background: 'linear-gradient(135deg, #f59e0b, #ef4444)', color: '#fff', fontWeight: 800, animation: 'csRedPulse .9s ease-in-out infinite' } : primary.tone === 'warn' ? { border: 'none', background: AMBER, color: '#fff', animation: 'csAmberPulse 1.6s ease-in-out infinite' } : { border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.15)', color: '#fff', backdropFilter: 'blur(8px)' }) }}>
                      {primary.icon}{primary.label}
                    </button>
                  )}
                  {secondary && (
                    <button className="cs-act" onClick={secondary.onClick} disabled={secondary.disabled} aria-label={secondary.ariaLabel || secondary.label} style={{ flex: 1, height: 48, padding: '0 16px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, border: '1px solid rgba(244,63,94,0.5)', background: 'rgba(244,63,94,0.3)', color: '#fff', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                      {secondary.icon}{secondary.label}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <motion.div layout="position" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, width: '100%', maxWidth: full ? 480 : undefined, margin: full ? '0 auto' : undefined }}>
            {full && (topLeft || topCenter || topRight) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', gap: 6, marginBottom: 12, animation: 'csFade .3s ease both' }}>
                <div style={{ justifySelf: 'start' }}>{topLeft}</div>
                <div>{topCenter}</div>
                <div style={{ justifySelf: 'end' }}>{topRight}</div>
              </div>
            )}
            {(title || stage || clock) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: accentSoft, color: accent, display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background .4s, color .4s' }}>
                  {(SURFACE_ICON[surface] || SURFACE_ICON.audio)(14)}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div key={title} style={{ fontSize: full ? 15 : 14, fontWeight: 700, color: t.ink, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', animation: 'csMsgIn .4s ease-out both' }}>{title}</div>
                  {stage && (
                    <div key={stage} aria-live="polite" style={{ fontSize: 11.5, fontWeight: 500, color: stageColor, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', animation: 'csMsgIn .4s ease-out both' }}>{stage}</div>
                  )}
                </div>
                {clock && (
                  <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, fontSize: full ? 13 : 11.5, fontWeight: 700, color: accent, fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: accent, animation: 'csPulse 1.4s ease-in-out infinite' }} />
                    {clock}
                  </div>
                )}
              </div>
            )}
            <motion.div layout="position" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: full ? '18px 8px 6px' : '0 8px', marginBottom: (full ? 10 : 16) + (peerAction ? 26 : 0) }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                {meNode}
                <span style={{ fontSize: 11, fontWeight: 700, color: t.ink }}>{meName}</span>
                {mePing && <div style={{ marginTop: 2 }}>{mePing}</div>}
              </div>
              <Connector state={connectorState} t={t} />
              <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <Avatar user={peer} anonymousId={peerAnonymousId} size={avatarSize} t={t} ring={peerRing} muted={live && peerMuted} online={live && !peerMuted} issue={mode === 'reconnecting' || networkIssue || (live && peerIssue)} />
                <span style={{ fontSize: 11, fontWeight: 700, color: live ? (networkIssue ? AMBER : (peerSpeaking ? AMBER : t.sub)) : mode === 'reconnecting' ? AMBER : t.ink, maxWidth: full ? 120 : 72, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', transition: 'color .25s' }}>
                  {peerLabel}
                </span>
                {peerAction && (
                  <div style={{ position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}>
                    {peerAction}
                  </div>
                )}
              </div>
            </motion.div>
            {live && (
              <div aria-hidden style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, height: 22, marginBottom: 10 }}>
                {[6, 13, 20, 15, 22, 17, 11, 19].map((h, i) => (
                  <span key={i} style={{ width: 3, height: peerSpeaking ? h : 4, borderRadius: 3, background: peerSpeaking ? DOTS[i % 3] : t.line, opacity: peerSpeaking ? 0.85 : 1, transition: 'height .25s ease, background .25s', animation: peerSpeaking ? `cswave 1s ${i * 0.07}s ease-in-out infinite alternate` : 'none', transformOrigin: 'center' }} />
                ))}
              </div>
            )}
            {chips.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginBottom: 12 }}>
                {chips.map(ch => (
                  <span key={ch.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 11px', borderRadius: 999, fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', ...(CHIP_TONES[ch.tone] || CHIP_TONES.neutral)(t) }}>
                    {ch.text}
                  </span>
                ))}
              </div>
            )}
            {notices.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>{notices}</div>}
            {full && <div style={{ flex: 1, minHeight: 8 }} />}
            {controls.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: full ? 14 : 10, marginBottom: 12 }}>
                {controls.map(c => (
                  <div key={c.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 48 }}>
                    <button className="cs-act" onClick={c.onClick} aria-label={c.ariaLabel || c.label} aria-pressed={c.pressed} disabled={c.disabled} title={c.label} style={{ width: full ? 52 : 44, height: full ? 52 : 44, borderRadius: '50%', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${c.on ? 'transparent' : t.line}`, background: c.on ? t.ink : t.fill2, color: c.on ? t.base : (c.color || t.ink) }}>
                      {c.icon}
                    </button>
                    {full && <span style={{ fontSize: 10.5, fontWeight: 600, color: t.sub, whiteSpace: 'nowrap' }}>{c.label}</span>}
                  </div>
                ))}
              </div>
            )}
            {(primary || secondary) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {primary && (
                  <button className="cs-act" onClick={primary.onClick} disabled={primary.disabled} aria-label={primary.ariaLabel || primary.label} style={{ flex: secondary ? 1.4 : 1, height: full ? 46 : 40, padding: '0 16px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, ...(primary.tone === 'success' ? { border: 'none', background: GREEN, color: '#fff', boxShadow: '0 8px 20px 8px rgba(16,185,129,0.7)' } : primary.tone === 'danger' ? { border: 'none', background: BRAND, color: '#fff', boxShadow: '0 8px 20px 8px rgba(244,63,94,0.7)' } : primary.tone === 'urgent' ? { border: 'none', background: 'linear-gradient(135deg, #f59e0b, #ef4444)', color: '#fff', fontWeight: 800, animation: 'csRedPulse .9s ease-in-out infinite' } : primary.tone === 'warn' ? { border: 'none', background: AMBER, color: '#fff', animation: 'csAmberPulse 1.6s ease-in-out infinite' } : { border: `1px solid ${t.line}`, background: t.fill2, color: t.ink }) }}>
                    {primary.icon}{primary.label}
                  </button>
                )}
                {secondary && (
                  <button className="cs-act" onClick={secondary.onClick} disabled={secondary.disabled} aria-label={secondary.ariaLabel || secondary.label} style={{ flex: 1, height: full ? 46 : 40, padding: '0 16px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, border: '1px solid rgba(244,63,94,0.3)', background: darkMode ? 'rgba(244,63,94,0.16)' : 'rgba(244,63,94,0.09)', color: BRAND, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    {secondary.icon}{secondary.label}
                  </button>
                )}
              </div>
            )}
            {progress && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <div style={{ position: 'relative', flex: 1, height: 52, borderRadius: 999, overflow: 'hidden', background: t.fill2 }}>
                  <div aria-hidden style={{ position: 'absolute', inset: 0, width: `${Math.max(0, Math.min(100, progress.value))}%`, background: `linear-gradient(90deg, ${BRAND}, ${AMBER})`, transition: 'width 1.2s linear' }} />
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 14px' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...(progress.value >= 50 ? { color: '#fff', textShadow: '0 1px 3px rgba(0,0,0,0.35)' } : { color: t.ink }) }}>
                      {progress.label}
                    </span>
                  </div>
                </div>
                {progress.onCancel && (
                  <button type="button" className="cs-act" onClick={progress.onCancel} aria-label={progress.cancelLabel || 'Cancel'} style={{ flexShrink: 0, width: 52, height: 52, borderRadius: '50%', border: 'none', background: t.fill2, color: t.ink, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                )}
              </div>
            )}
          </motion.div>
        )}
      </motion.div>
    </div>
  );
}
