import React from 'react';
import { FILTER_LANGUAGES, FILTER_CITIES } from './callConnectUtils';

export function Toggle({ on, onChange, label, darkMode }) {
  return (
    <button
      onClick={onChange}
      role="switch"
      aria-checked={on}
      aria-label={label}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none',
        cursor: 'pointer', padding: 0,
      }}
    >
      <div style={{
        width: 40, height: 22, borderRadius: 11, position: 'relative', flexShrink: 0,
        background: on ? '#6366f1' : (darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)'),
        transition: 'background 0.2s',
      }}>
        <div style={{
          position: 'absolute', top: 3, left: on ? 21 : 3, width: 16, height: 16, borderRadius: '50%',
          background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.25)', transition: 'left 0.2s',
        }} />
      </div>
      <span style={{ fontSize: 12, fontWeight: 600, color: on ? '#6366f1' : (darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.4)') }}>
        {label}
      </span>
    </button>
  );
}

export default function FiltersPopup({ open, onClose, filterLangs, filterCities, onToggleLang, onToggleCity, onClear, darkMode }) {
  const wrapRef = React.useRef(null);

  React.useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, onClose]);

  if (!open) return null;

  const card = darkMode ? '#1a1a2e' : '#ffffff';
  const text = darkMode ? '#edeeff' : '#0f0f1e';
  const sub = darkMode ? 'rgba(237,238,255,0.5)' : 'rgba(15,15,30,0.5)';
  const dim = darkMode ? 'rgba(237,238,255,0.25)' : 'rgba(15,15,30,0.3)';
  const bdr = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,15,30,0.09)';
  const hover = darkMode ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.06)';
  const accent = '#6366f1';
  const hasActive = filterLangs.length > 0 || filterCities.length > 0;

  const CheckRow = ({ label, checked, onToggle }) => (
    <button
      onClick={onToggle}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%',
        padding: '8px 12px', borderRadius: 8, border: 'none', cursor: 'pointer',
        background: checked ? (darkMode ? 'rgba(99,102,241,0.15)' : 'rgba(99,102,241,0.07)') : 'transparent',
        textAlign: 'left', fontFamily: 'inherit',
        transition: 'background 0.13s',
      }}
      onMouseEnter={e => { if (!checked) e.currentTarget.style.background = hover; }}
      onMouseLeave={e => { if (!checked) e.currentTarget.style.background = 'transparent'; }}
    >
      <div style={{
        width: 17, height: 17, borderRadius: 5, flexShrink: 0,
        border: `1.5px solid ${checked ? accent : bdr}`,
        background: checked ? accent : 'transparent',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 0.15s',
      }}>
        {checked && (
          <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="2 6 5 9 10 3" />
          </svg>
        )}
      </div>
      <span style={{ fontSize: 13, fontWeight: checked ? 700 : 500, color: checked ? text : sub, flex: 1 }}>
        {label}
      </span>
      {checked && (
        <div style={{ width: 6, height: 6, borderRadius: '50%', background: accent, flexShrink: 0 }} />
      )}
    </button>
  );

  const SecHead = ({ svgPath, label, count, onClearSection }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '10px 12px 4px' }}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {svgPath}
      </svg>
      <span style={{ fontSize: 10.5, fontWeight: 800, color: dim, textTransform: 'uppercase', letterSpacing: '0.08em', flex: 1 }}>
        {label}
      </span>
      {count > 0 && (
        <button onClick={onClearSection} style={{
          fontSize: 10.5, fontWeight: 700, color: accent, background: 'none', border: 'none',
          cursor: 'pointer', padding: '0 2px', fontFamily: 'inherit',
        }}>
          {count} selected · clear
        </button>
      )}
    </div>
  );

  return (
    <div
      ref={wrapRef}
      style={{
        position: 'absolute', top: 'calc(100% + 6px)', right: 0,
        width: 280, zIndex: 400,
        background: card,
        borderRadius: 16,
        border: `1px solid ${bdr}`,
        boxShadow: darkMode
          ? '0 16px 48px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.04)'
          : '0 8px 32px rgba(15,15,30,0.14), 0 2px 8px rgba(15,15,30,0.06)',
        overflow: 'hidden',
        animation: 'ccFilterIn 0.18s cubic-bezier(0.34,1.56,0.64,1) both',
      }}
    >
      <div style={{ height: 2, background: 'linear-gradient(90deg, #6366f1, #8b5cf6, #06b6d4)' }} />

      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '10px 12px 6px',
        borderBottom: `1px solid ${bdr}`,
      }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: text }}>Preferences</span>
        {hasActive && (
          <button onClick={onClear} style={{
            fontSize: 11, fontWeight: 700, color: '#ef4444', background: 'none',
            border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0,
          }}>Clear all</button>
        )}
      </div>

      <SecHead
        label="Language"
        count={filterLangs.length}
        onClearSection={() => filterLangs.forEach(l => onToggleLang(l))}
        svgPath={<><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>}
      />
      <div style={{ maxHeight: 168, overflowY: 'auto', padding: '2px 4px' }}>
        {FILTER_LANGUAGES.map(l => (
          <CheckRow key={l} label={l} checked={filterLangs.includes(l)} onToggle={() => onToggleLang(l)} />
        ))}
      </div>

      <div style={{ borderTop: `1px solid ${bdr}` }}>
        <SecHead
          label="City"
          count={filterCities.length}
          onClearSection={() => filterCities.forEach(c => onToggleCity(c))}
          svgPath={<><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></>}
        />
        <div style={{ maxHeight: 168, overflowY: 'auto', padding: '2px 4px 8px' }}>
          {FILTER_CITIES.map(c => (
            <CheckRow key={c} label={c} checked={filterCities.includes(c)} onToggle={() => onToggleCity(c)} />
          ))}
        </div>
      </div>
    </div>
  );
}
