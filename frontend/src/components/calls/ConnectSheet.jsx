import React, { useEffect } from 'react';
import UserAvatar from '../shared/UserAvatar';
import ModeIcon from './ModeIcon';
import CoinRate from './CoinRate';
import { statusColor, MODE_META } from './callConnectUtils';

function Avatar({ src, name, size = 44, gender }) {
  const user = { name, profile_picture: src, gender: gender || 'female' };
  return <UserAvatar user={user} size={size} style={{ flexShrink: 0 }} />;
}

export default function ConnectSheet({ earner, modes, onPick, onClose, darkMode }) {
  const card = darkMode ? '#111120' : '#ffffff';
  const text = darkMode ? '#fefefa' : '#0f172a';
  const sub = darkMode ? '#ededla' : '#64748b';
  const bdr = darkMode ? 'rgba(240,240,250,0.36)' : 'rgba(13,13,26,0.38)';
  const divider = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  const name = (earner.name || earner.expertName || 'this host').split(' ')[0];

  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 400,
        background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(12px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Connect with ${name}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 330,
          background: card,
          borderRadius: 26,
          border: `1px solid ${bdr}`,
          boxShadow: darkMode
            ? '0 48px 96px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.07)'
            : '0 28px 72px rgba(0,0,0,0.13), inset 0 1px 0 rgba(255,255,255,0.9)',
          animation: 'ccModalIn 0.24s cubic-bezier(0.34,1.5,0.64,1)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '18px 18px 16px', borderBottom: `1px solid ${divider}` }}>
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <Avatar src={earner.avatar || earner.profile_picture} name={name} size={44} gender={earner.gender} />
            <span style={{ position: 'absolute', bottom: 1, right: 1, width: 10, height: 10, borderRadius: '50%', background: statusColor(earner.status || 'online'), border: `2px solid ${card}` }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: text, fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>{name}</div>
            <div style={{ fontSize: 10.5, color: sub, marginTop: 2, fontWeight: 500 }}>Choose how to connect</div>
          </div>
          <button onClick={onClose} style={{
            width: 26, height: 26, borderRadius: '50%', border: `1px solid ${bdr}`, background: 'transparent',
            cursor: 'pointer', color: sub, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
          }}>
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div style={{ padding: '6px 8px' }}>
          {modes.map((mode, idx) => {
            const meta = MODE_META[mode];
            return (
              <button
                key={mode}
                onClick={() => onPick(mode)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 14, width: '100%',
                  padding: '13px 18px',
                  border: 'none',
                  borderTop: idx > 0 ? `1px solid ${divider}` : 'none',
                  background: 'transparent',
                  cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  transition: 'background 0.12s',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = darkMode ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.025)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                <span style={{
                  width: 40, height: 40, borderRadius: 12, flexShrink: 0, color: '#fff',
                  background: meta.grad,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: `0 4px 16px ${meta.color}48`,
                }}>
                  <ModeIcon mode={mode} size={18} />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: text, letterSpacing: '-0.015em' }}>{meta.label}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginTop: 2.5, opacity: 0.7 }}>
                    <CoinRate mode={mode} size={12} darkMode={darkMode} />
                  </span>
                </span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={sub} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="9 18 15 12 9 6" /></svg>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
