import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import useDemandBoost from '../../hooks/useDemandBoost';
import BoostChip from './BoostChip';
import { useSafeMode } from '../../context/SafeModeContext';

const FONT = 'var(--font-body)';
const FONT_HDG = 'var(--font-heading)';

function getDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function CallEarningsCard({ callType = 'audio', c, calls = [], onRefresh }) {
  const navigate = useNavigate();
  const { safeMode, toggleSafeMode } = useSafeMode();
  const [refreshing, setRefreshing] = useState(false);

  const isAudio = callType === 'audio';
  const accentDk = isAudio ? '#6366f1' : '#f59e0b';
  const bdrClr = isAudio ? 'rgba(99,102,241,0.22)' : 'rgba(245,158,11,0.22)';
  const inrColor = '#34d399';

  const { boost, bonusMinutes, paidMinutes, refresh: refreshBoost } = useDemandBoost();

  async function handleRefresh() {
    if (!onRefresh) return;
    setRefreshing(true);
    try { await Promise.all([onRefresh(), refreshBoost()]); } catch (err) { console.error('[earnings] refresh failed;', err?.message || err); }
    setRefreshing(false);
  }

  const todayStr = getDateStr();
  const cutoff7 = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() - 6); d.setHours(0, 0, 0, 0); return d;
  }, []);

  const todayMins = useMemo(() =>
    calls.filter(x => x.endedAt?.startsWith(todayStr) && x.callType === callType)
      .reduce((s, x) => s + Math.floor((x.durationSeconds || 0) / 60), 0),
    [calls, todayStr, callType]);

  const weekMins = useMemo(() =>
    calls.filter(x => x.callType === callType && x.endedAt && new Date(x.endedAt) >= cutoff7)
      .reduce((s, x) => s + Math.floor((x.durationSeconds || 0) / 60), 0),
    [calls, callType, cutoff7]);

  const todayCalls = useMemo(() =>
    calls.filter(x => x.endedAt?.startsWith(todayStr) && x.callType === callType),
    [calls, todayStr, callType]);

  const longestToday = useMemo(() =>
    todayCalls.reduce((mx, x) => Math.max(mx, x.durationSeconds || 0), 0),
    [todayCalls]);

  const bonusLabel = longestToday >= 1200 ? '+30% long-call bonus' : longestToday >= 600 ? '+15% long-call bonus' : null;

  return (
    <div style={{ display: 'grid', gap: 8, marginBottom: 14, fontFamily: FONT }}>
      {/* Today's earnings card left accent border */}
      <div style={{
        padding: '12px 14px',
        background: c.card,
        border: `1px solid ${c.border}`,
        borderLeft: `4px solid ${accentDk}`,
        boxShadow: c.light ? '0 1px 8px rgba(0,0,0,0.05)' : 'none',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
      }}>
        <div style={{ display: 'grid', gap: 3 }}>
          <p style={{
            margin: 0, fontSize: 8, fontWeight: 800, letterSpacing: '0.12em',
            textTransform: 'uppercase', color: c.muted, lineHeight: 1,
          }}>
            {isAudio ? 'Voice Calls' : 'Video Calls'}
          </p>
          <h2 style={{ margin: 0, fontSize: 13, fontWeight: 800, color: c.text, fontFamily: FONT_HDG, lineHeight: 1.1 }}>
            Today's Minutes
          </h2>
          <p style={{
            margin: 0, fontSize: 23, fontWeight: 900, lineHeight: 1.05,
            color: todayMins > 0 ? inrColor : c.sub, fontFamily: FONT_HDG,
            transition: 'color 0.35s',
          }}>
            {todayMins} min
          </p>
          <p style={{ margin: 0, fontSize: 10, fontWeight: 700, color: c.muted }}>
            {todayMins > 0 ? `${todayCalls.length} call${todayCalls.length !== 1 ? 's' : ''} today` : 'No calls yet today'}
          </p>

          {boost > 1 && <BoostChip boost={boost} style={{ marginTop: 2, alignSelf: 'flex-start' }} />}
          {bonusMinutes > 0 && (
            <p title="Bonus minutes from boosts, out of paid minutes talked today (promo minutes excluded)" style={{ margin: 0, fontSize: 10, fontWeight: 800, color: '#ea580c' }}>
              +{Math.round(bonusMinutes)} bonus of {Math.max(Math.round(bonusMinutes), Math.round(paidMinutes))} min
            </p>
          )}
          {bonusLabel && (
            <span style={{
              marginTop: 2, fontSize: 9.5, fontWeight: 800, color: '#16a34a',
              background: 'rgba(22,163,74,0.1)', border: '1px solid rgba(22,163,74,0.2)',
              padding: '2px 7px', borderRadius: 99, alignSelf: 'flex-start',
            }}>{bonusLabel}</span>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 7 }}>
          <button
            onClick={handleRefresh}
            style={{
              width: 28, height: 28, borderRadius: 8, border: 'none', cursor: 'pointer',
              background: c.light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.07)',
              color: c.muted, display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 16, opacity: refreshing ? 0.35 : 1,
              transform: refreshing ? 'rotate(180deg)' : 'none',
              transition: 'opacity 0.2s, transform 0.45s',
            }}
            aria-label="Refresh earnings"
          >↻</button>
          {weekMins > 0 && (
            <div style={{
              padding: '4px 9px', borderRadius: 999,
              background: `${accentDk}12`, border: `1px solid ${bdrClr}`,
              fontSize: 10, fontWeight: 700, color: accentDk, whiteSpace: 'nowrap',
            }}>
              {weekMins} min this week
            </div>
          )}
        </div>
      </div>

      {/* Safe Mode toggle */}
      <button
        onClick={toggleSafeMode}
        aria-pressed={safeMode}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          width: '100%', padding: '11px 14px', borderRadius: 12, cursor: 'pointer',
          textAlign: 'left',
          border: safeMode ? '1px solid rgba(16,185,129,0.32)' : `1px solid ${c.border}`,
          background: safeMode
            ? 'linear-gradient(135deg, rgba(16,185,129,0.07) 0%, rgba(5,150,105,0.03) 100%)'
            : c.card,
          boxShadow: safeMode ? '0 0 3px rgba(16,185,129,0.1)' : (c.light ? '0 1px 8px rgba(0,0,0,0.05)' : 'none'),
          transition: 'all 0.2s', fontFamily: FONT,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 32, height: 32, borderRadius: 9, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: safeMode ? 'rgba(16,185,129,0.12)' : (c.light ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.07)'),
            border: safeMode ? '1px solid rgba(16,185,129,0.28)' : `1px solid ${c.border}`,
            color: safeMode ? '#10b981' : c.muted,
            transition: 'all 0.2s',
          }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
              <polyline points="9 12 11 14 15 10"/>
            </svg>
          </div>
          <div>
            <p style={{
              margin: 0, fontSize: 12, fontWeight: 800,
              color: safeMode ? '#10b981' : c.text,
              lineHeight: 1.15, transition: 'color 0.2s', fontFamily: FONT_HDG,
            }}>
              Romantic Mode
            </p>
            <p style={{ margin: '2px 0 0', fontSize: 10, fontWeight: 600, color: c.muted }}>
              {safeMode ? 'On — sweet conversations' : 'Turn on Romantic Mode'}
            </p>
          </div>
        </div>
        <div style={{
          width: 38, height: 22, borderRadius: 99, flexShrink: 0, position: 'relative',
          background: safeMode ? '#10b981' : (c.light ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.15)'),
          boxShadow: safeMode ? '0 1px 6px rgba(16,185,129,0.4)' : 'none',
          transition: 'background 0.25s, box-shadow 0.25s',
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

      {/* Weekly tap-through */}
      <button
        onClick={() => navigate('/coins')}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '9px 13px', borderRadius: 10, cursor: 'pointer',
          background: c.light ? 'rgba(52,211,153,0.06)' : 'rgba(52,211,153,0.05)',
          border: '1px solid rgba(52,211,153,0.18)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 7 }}>
          <span style={{ fontSize: 14, fontWeight: 900, color: inrColor, fontFamily: FONT_HDG }}>
            {weekMins} min
          </span>
          <span style={{ fontSize: 10, color: 'rgba(52,211,153,0.65)', fontFamily: FONT, fontWeight: 600 }}>this week</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: 'rgba(52,211,153,0.65)', fontFamily: FONT }}>Full report</span>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="rgba(52,211,153,0.65)" strokeWidth="3" strokeLinecap="round">
            <polyline points="9 18 15 12 9 6"/>
          </svg>
        </div>
      </button>
    </div>
  );
}
