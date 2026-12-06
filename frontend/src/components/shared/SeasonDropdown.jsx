import React, { useState, useEffect, useRef } from 'react';
import { TierStar } from './TierStar';
import { MicIcon, VidIcon, MsgIcon, UsersIcon, RATE_COLORS } from './RateIcons';

const GOLD = '#d4a24c';

function fmtINR(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const OUTCOME = {
  promoted: { label: 'Promoted', color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
  retained: { label: 'Retained', color: '#6366f1', bg: 'rgba(99,102,241,0.12)' },
  held: { label: 'Retained', color: '#6366f1', bg: 'rgba(99,102,241,0.12)' },
  demoted: { label: 'Demoted', color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
  demoted_pending: { label: 'Pending', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)' },
};

function fmtDate(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });
}

export function SeasonDropdown({ currentSeason, history = [], selected, onSelect, darkMode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const card = darkMode ? '#212128' : '#ffffff';
  const line = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
  const ink = darkMode ? '#f5f5f7' : '#111114';
  const sub = darkMode ? 'rgba(245, 245, 247, 0.45)' : 'rgba(17,17,20,0.45)';

  const label = selected ? `Season ${selected.season}` : currentSeason?.label || 'Season';
  const hasHistory = history.length > 0;

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => hasHistory && setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          background: 'none',
          border: 'none',
          cursor: hasHistory ? 'pointer' : 'default',
          padding: 0,
        }}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={GOLD} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
        <span style={{ fontSize: 12, fontWeight: 700, color: GOLD }}>{label}</span>
        {hasHistory && (
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke={GOLD}
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', opacity: 0.7 }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            zIndex: 200,
            minWidth: 230,
            borderRadius: 14,
            background: card,
            border: `1px solid ${line}`,
            boxShadow: darkMode ? '0 12px 32px rgba(0,0,0,0.5)' : '0 8px 28px rgba(0,0,0,0.13)',
            overflow: 'hidden',
          }}
        >
          {/* Current season */}
          <button
            onClick={() => {
              onSelect(null);
              setOpen(false);
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '11px 14px',
              border: 'none',
              textAlign: 'left',
              cursor: 'pointer',
              background: !selected ? (darkMode ? 'rgba(212,162,76,0.1)' : 'rgba(212,162,76,0.07)') : 'transparent',
              borderBottom: `1px solid ${line}`,
            }}
          >
            <div>
              <span style={{ fontSize: 12, fontWeight: 700, color: GOLD }}>{currentSeason?.label || 'Season'}</span>
              <span style={{ fontSize: 10, color: sub, marginLeft: 6 }}>Current</span>
            </div>
            {!selected && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={GOLD} strokeWidth="2.5" strokeLinecap="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </button>

          {/* Past seasons */}
          {history.map((h, i) => {
            const isSelected = selected?.season === h.season;
            const oc = OUTCOME[h.outcome] || { label: h.outcome || '-', color: sub, bg: 'transparent' };
            return (
              <button
                key={h.season}
                onClick={() => {
                  onSelect(h);
                  setOpen(false);
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  border: 'none',
                  textAlign: 'left',
                  cursor: 'pointer',
                  background: isSelected ? (darkMode ? 'rgba(99,102,241,0.08)' : 'rgba(99,102,241,0.05)') : 'transparent',
                  borderBottom: i < history.length - 1 ? `1px solid ${line}` : 'none',
                }}
              >
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: ink }}>Season {h.season}</div>
                  <div style={{ fontSize: 10, color: sub, marginTop: 1 }}>
                    {Math.round(h.totalMinutes)} mins · ended {fmtDate(h.periodEnd)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 20, background: oc.bg, color: oc.color }}>
                    {oc.label}
                  </span>
                  {isSelected && (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={GOLD} strokeWidth="2.5" strokeLinecap="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SeasonHistoryCard({ season, nameOf, colorOf, darkMode }) {
  if (!season) return null;
  const card = darkMode ? '#14141b' : '#ffffff';
  const line = darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
  const ink = darkMode ? '#f5f5f7' : '#111114';
  const sub = darkMode ? 'rgba(245, 245, 247, 0.45)' : 'rgba(17,17,20,0.45)';

  const oc = OUTCOME[season.outcome] || { label: season.outcome || '-', color: sub, bg: 'rgba(0,0,0,0.05)' };
  const tierColor = colorOf ? colorOf(season.tierHeld) : GOLD;
  const tierName = nameOf ? nameOf(season.tierHeld) : season.tierHeld;

  return (
    <div style={{ padding: 20, background: card, border: `1px solid ${line}`, borderRadius: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        {/* Tier held */}
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: sub, marginBottom: 6 }}>
            Tier held
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <TierStar color={tierColor} size={18} />
            <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em', color: tierColor }}>{tierName}</span>
          </div>
        </div>

        {/* Outcome pill */}
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: sub, marginBottom: 6 }}>
            Outcome
          </div>
          <span style={{ display: 'inline-block', fontSize: 12, fontWeight: 700, padding: '5px 12px', borderRadius: 20, background: oc.bg, color: oc.color }}>
            {oc.label}
          </span>
        </div>
      </div>

      {/* Stats row */}
      <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
        <div
          style={{
            flex: 1,
            padding: '10px 14px',
            borderRadius: 12,
            background: darkMode ? 'rgba(99,102,241,0.08)' : 'rgba(99,102,241,0.06)',
            border: '1px solid rgba(99,102,241,0.15)',
          }}
        >
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#6366f1' }}>
            Total mins
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.03em', color: ink, fontVariantNumeric: 'tabular-nums', marginTop: 3 }}>
            {Math.round(season.totalMinutes)}
          </div>
        </div>
        <div
          style={{
            flex: 1,
            padding: '10px 14px',
            borderRadius: 12,
            background: darkMode ? 'rgba(212,162,76,0.07)' : 'rgba(212,162,76,0.05)',
            border: '1px solid rgba(212,162,76,0.2)',
          }}
        >
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: GOLD }}>
            Period ended
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: ink, marginTop: 3 }}>{fmtDate(season.periodEnd)}</div>
        </div>
      </div>

      {/* Per-stream breakdown: audio / video minutes, chat and referral earnings */}
      <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {[
          { key: 'audio', label: 'Audio', icon: MicIcon, color: RATE_COLORS.audio, value: `${Math.round(season.audioMinutes || 0)} mins` },
          { key: 'video', label: 'Video', icon: VidIcon, color: RATE_COLORS.video, value: `${Math.round(season.videoMinutes || 0)} mins` },
          { key: 'chat', label: 'Chat earnings', icon: MsgIcon, color: RATE_COLORS.chat, value: fmtINR((season.chatPaise || 0) / 100) },
          { key: 'referral', label: 'Referral earnings', icon: UsersIcon, color: RATE_COLORS.referral, value: fmtINR(season.referralInr || 0) },
        ].map(({ key, label, icon: Icon, color, value }) => (
          <div
            key={key}
            style={{
              padding: '9px 12px',
              borderRadius: 12,
              background: `${color}${darkMode ? '14' : '0d'}`,
              border: `1px solid ${color}33`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color }}>
              <Icon size={10} color={color} />
              {label}
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: '-0.02em', color: ink, fontVariantNumeric: 'tabular-nums', marginTop: 3 }}>
              {value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
