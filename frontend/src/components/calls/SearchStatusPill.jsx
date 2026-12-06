import React, { useEffect, useState } from 'react';
import { useTheme } from '../../context/ThemeContext';
import UserAvatar from '../shared/UserAvatar';

const ROSE = '#f43f5e';
const GREEN = '#10b981';
const AMBER = '#f59e0b';
const GRAD = 'linear-gradient(135deg, #f43f5e 0%, #fb7185 50%, #fbbf24 100%)';
const DOTS = ['#f43f5e', '#fb7185', '#fbbf24'];
const RING_MASK = 'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 1.5px))';

export function useSearchPillSlot(visible) {
  useEffect(() => {
    document.documentElement.dataset.searchPill = visible ? '1' : '0';
    window.dispatchEvent(new CustomEvent('bloop:search-pill', { detail: visible }));
  }, [visible]);
  useEffect(() => () => {
    document.documentElement.dataset.searchPill = '0';
    window.dispatchEvent(new CustomEvent('bloop:search-pill', { detail: false }));
  }, []);
}

export default function SearchStatusPill({
  left, right = 0, placement = 'above-nav',
  tone = 'searching', user, icon, title, sub, onClick, ariaLabel, action,
}) {
  const { darkMode } = useTheme();
  const [navHidden, setNavHidden] = useState(false);
  useEffect(() => {
    const h = e => setNavHidden(!!e.detail);
    window.addEventListener('bloop:nav-hidden', h);
    return () => window.removeEventListener('bloop:nav-hidden', h);
  }, []);

  const bottomBar = placement !== 'top';
  const searching = tone === 'searching';
  const accent = tone === 'matched' ? AMBER : tone === 'paused' ? AMBER : ROSE;
  const t = darkMode
    ? { base: 'rgba(23,19,28,0.94)', ink: '#f5f5f7', sub: 'rgba(255,255,255,0.66)', line: 'rgba(244,63,94,0.28)', fill: 'rgba(244,63,94,0.16)' }
    : { base: 'rgba(255,255,255,0.96)', ink: '#1f1720', sub: 'rgba(31,23,32,0.66)', line: 'rgba(244,63,94,0.22)', fill: 'rgba(244,63,94,0.09)' };
  const border = tone === 'matched' ? 'rgba(245,158,11,0.45)' : tone === 'paused' ? 'rgba(245,158,11,0.45)' : t.line;
  const iconFill = tone === 'matched' ? 'rgba(245,158,11,0.16)' : tone === 'paused' ? 'rgba(245,158,11,0.16)' : t.fill;

  const hasPhoto = !!user?.profile_picture;
  const initial = (user?.name || user?.username || 'Y').trim().charAt(0).toUpperCase();
  const runAction = e => { e.stopPropagation(); action.onClick(e); };

  return (
    <div style={{
      position: 'fixed', left, right, zIndex: 950, display: 'flex', justifyContent: 'center', padding: '0 16px', pointerEvents: 'none',
      ...(bottomBar
        ? { bottom: `calc(env(safe-area-inset-bottom, 0px) + ${placement === 'above-composer' ? 84 : placement === 'above-nav' && !navHidden ? 74 : placement === 'bottom' ? 20 : 14}px)`, transition: 'bottom 0.28s cubic-bezier(0.4,0,0.2,1)' }
        : { top: 'calc(var(--nav-top-offset, 0px) + env(safe-area-inset-top, 0px) + 8px)' }),
    }}>
      <style>{`
        @keyframes pspIn { from { opacity: 0; transform: translateY(${bottomBar ? 10 : -10}px) scale(.97) } to { opacity: 1; transform: none } }
        @keyframes pspSpin { to { transform: rotate(360deg) } }
        @keyframes pspShim { 0% { transform: translateX(-100%) } 100% { transform: translateX(250%) } }
        @keyframes pspDot { 0%, 80%, 100% { opacity: 0.25; transform: scale(0.8) } 40% { opacity: 1; transform: scale(1.15) } }
      `}</style>
      <div onClick={onClick} role={onClick ? 'button' : undefined} aria-label={ariaLabel}
        style={{
          pointerEvents: 'auto', position: 'relative', overflow: 'hidden',
          width: '100%', maxWidth: 400, display: 'flex', alignItems: 'center', gap: 10,
          padding: '6px 6px 6px 8px', borderRadius: 999, cursor: onClick ? 'pointer' : 'default',
          background: t.base, border: `1px solid ${border}`, boxShadow: darkMode ? '0 6px 20px rgba(0,0,0,0.4)' : '0 4px 16px rgba(31,23,32,0.08)',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          animation: 'pspIn .3s cubic-bezier(.2,.8,.3,1) both', WebkitTapHighlightColor: 'transparent',
        }}>
        <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }} aria-hidden>
          <div style={{ width: 30, height: 30, borderRadius: '50%', overflow: 'hidden', boxShadow: `0 0 0 2px ${t.base}, 0 0 0 3px ${t.line}` }}>
            {hasPhoto ? <UserAvatar user={user} size={30} /> : (
              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: GRAD, color: '#fff', fontSize: 12, fontWeight: 800 }}>{initial}</div>
            )}
          </div>
          <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '0 5px' }}>
            {DOTS.map((c, i) => (
              <span key={c} style={{ width: 4, height: 4, borderRadius: '50%', background: tone === 'searching' || tone === 'idle' ? c : accent, animation: searching ? `pspDot 1.25s ${i * 0.18}s ease-in-out infinite` : 'none' }} />
            ))}
          </div>
          <div style={{
            position: 'relative', width: 30, height: 30, borderRadius: '50%',
            background: iconFill, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: tone === 'matched' ? '#fff' : accent,
          }}>
            {searching && (
              <div style={{ position: 'absolute', inset: -2, borderRadius: '50%', background: 'conic-gradient(from 0deg, transparent 0 60%, #fbbf24 80%, #f43f5e 100%)', WebkitMask: RING_MASK, mask: RING_MASK, animation: 'pspSpin 1.6s linear infinite', opacity: 0.85 }} />
            )}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {tone === 'matched' ? <polyline points="20 6 9 17 4 12" /> : icon}
            </svg>
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: tone === 'matched' ? AMBER : t.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', letterSpacing: '-0.01em' }}>{title}</div>
          <div style={{ fontSize: 11, fontWeight: 500, color: t.sub, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>
        </div>

        {action && (action.variant === 'primary' ? (
          <button onClick={runAction} aria-label={action.ariaLabel} style={{
            flexShrink: 0, height: 32, padding: '0 16px', borderRadius: 999, border: 'none',
            background: tone === 'paused' ? AMBER : GRAD, color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
            boxShadow: `0 4px 12px ${tone === 'paused' ? AMBER : ROSE}40`,
          }}>{action.label}</button>
        ) : (
          <button onClick={runAction} aria-label={action.ariaLabel} style={{
            flexShrink: 0, height: 30, padding: '0 14px', borderRadius: 999, border: `1px solid ${t.line}`, background: 'transparent', color: ROSE, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
          }}>{action.label}</button>
        ))}

        {searching && (
          <div style={{ position: 'absolute', left: 24, right: 24, bottom: 0, height: 2, overflow: 'hidden', borderRadius: 2 }}>
            <div style={{ width: '40%', height: '100%', background: 'linear-gradient(90deg, transparent, #f43f5e, #fbbf24, transparent)', animation: 'pspShim 1.8s ease-in-out infinite' }} />
          </div>
        )}
      </div>
    </div>
  );
}
