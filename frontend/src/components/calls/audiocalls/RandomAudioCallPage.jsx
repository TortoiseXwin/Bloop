import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCall } from '../../../context/CallContext';
import { useCoins } from '../../../context/CoinsContext';
import { profileAPI, callsAPI } from '../../../api';
import { getSocket } from '../../../utils/socketManager';
import { useProfileQuery } from '../../../hooks/useProfileQuery';
import { CALL_PRICING, PAYER_RATES } from '../../../config/callConfig';
import { useEarnerRateLabel } from '../../../utils/rateCard';
import EarnerDashboard from '../EarnerDashboard';
import CallEarningsCard from '../CallEarningsCard';
import useDemandBoost from '../../../hooks/useDemandBoost';
import usePayerPricing from '../../../hooks/usePayerPricing';
import EarnerBottomNav from '../EarnerBottomNav';
import BoostChip from '../BoostChip';
import UserAvatar from '../../shared/UserAvatar';
import { SignalBars } from '../CallStage';
import { useSignalStrength } from '../../../hooks/useSignalStrength';
import usePublicConfig from '../../../hooks/usePublicConfig';

function getDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    return data.date === today ? (data.count || 0) : 0;
  } catch { return 0; }
}

function incrementDailyConnectCount() {
  const today = new Date().toDateString();
  try {
    const data = JSON.parse(localStorage.getItem('bloop_connects') || '{}');
    const count = data.date === today ? (data.count || 0) + 1 : 1;
    localStorage.setItem('bloop_connects', JSON.stringify({ date: today, count }));
    return count;
  } catch { return 1; }
}

let RAC_STYLE_INJECTED = false;
function injectStyles() {
  if (RAC_STYLE_INJECTED || typeof document === 'undefined') return;
  RAC_STYLE_INJECTED = true;
  const el = document.createElement('style');
  el.textContent = `
    @keyframes rac-fade { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes rac-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.035); } }
    @keyframes rac-ring1 { 0% { transform: scale(1); opacity: 0.44; } 100% { transform: scale(2.5); opacity: 0; } }
    @keyframes rac-ring2 { 0% { transform: scale(1); opacity: 0.24; } 100% { transform: scale(1.85); opacity: 0; } }
    @keyframes rac-wave1 { 0%, 100% { height: 7px; } 50% { height: 22px; } }
    @keyframes rac-wave2 { 0%, 100% { height: 13px; } 50% { height: 38px; } }
    @keyframes rac-wave3 { 0%, 100% { height: 18px; } 50% { height: 54px; } }
    @keyframes rac-dot { 0%, 80%, 100% { transform: scale(.35); opacity: .22; } 40% { transform: scale(1); opacity: 1; } }
    @keyframes rac-live { 0%, 100% { opacity: 1; } 55% { opacity: 0.38; } }
    @keyframes rac-radar { 0% { transform: scale(1); opacity: 0.55; } 100% { transform: scale(3); opacity: 0; } }
    @keyframes rac-arrow { 0%, 80%, 100% { opacity: 0.2; transform: translateX(0); } 40% { opacity: 1; transform: translateX(3px); } }

    .rac-connect { transition: transform 0.22s cubic-bezier(0.34,1.56,0.64,1), box-shadow 0.22s ease !important; }
    .rac-connect:hover { transform: scale(1.06) !important; box-shadow: 0 20px 56px rgba(13,148,136,0.50) !important; }
    .rac-connect:active { transform: scale(0.96) !important; }
    .rac-connect:focus-visible { outline: 3px solid rgba(13,148,136,0.9) !important; outline-offset: 5px !important; }
    .rac-cancel:hover { background: rgba(249,115,22,0.06) !important; }
    .rac-cancel:focus-visible, .rac-outline:focus-visible, .rac-retry:focus-visible { outline: 2px solid rgba(13,148,136,0.7) !important; outline-offset: 2px !important; }
    .rac-outline:hover { border-color: rgba(13,148,136,0.45) !important; background: rgba(13,148,136,0.04) !important; }
    .rac-retry:hover { opacity: 0.88 !important; transform: translateY(-1px) !important; }
  `;
  document.head.appendChild(el);
}

const FONT = '"Inter", "SF Pro Text", -apple-system, sans-serif';
const FONT_H = '"Poppins", "SF Pro Display", -apple-system, sans-serif';

function getTheme(darkMode) {
  return darkMode ? {
    bg: '#06060f', card: 'rgba(255,255,255,0.044)', card2: 'rgba(255,255,255,0.024)',
    text: '#edeeff', sub: 'rgba(237,238,255,0.46)', muted: 'rgba(237,238,255,0.22)',
    accent: '#818cf8', border: 'rgba(255,255,255,0.07)', green: '#34d399',
    btnGrad: 'linear-gradient(145deg, #4338ca, #6366f1)',
    iconGrad: 'linear-gradient(145deg, #4338ca, #6366f1)', iconGlow: 'rgba(99,102,241,0.44)',
    light: false,
  } : {
    bg: '#f8fafc', card: '#ffffff', card2: '#fafafd',
    text: '#0f172a', sub: '#64748b', muted: 'rgba(100,116,139,0.55)',
    accent: '#0d9488', border: 'rgba(15,23,42,0.08)', green: '#0d9488',
    btnGrad: 'linear-gradient(145deg, #0d9488, #14b8a6)',
    iconGrad: 'linear-gradient(145deg, #0d9488, #14b8a6)', iconGlow: 'rgba(13,148,136,0.32)',
    light: true,
  };
}

const RECENT_AC_KEY = 'ac_recent_calls';
const RECENT_AC_SIZE = 5;

function getRecentIds() {
  try { return new Set(JSON.parse(localStorage.getItem(RECENT_AC_KEY) || '[]')); } catch { return new Set(); }
}

function saveRecentId(id) {
  try {
    const ids = JSON.parse(localStorage.getItem(RECENT_AC_KEY) || '[]');
    localStorage.setItem(RECENT_AC_KEY, JSON.stringify(
      [String(id), ...ids.filter(x => x !== String(id))].slice(0, RECENT_AC_SIZE)
    ));
  } catch {}
}

function scoreEarner(u, recentIds) {
  const likeScore = Math.min(Math.floor((u.like_count || 0) / 10), 3);
  return (
    1 +
    ((u.is_verified || u.gender_verified) ? 2 : 0) +
    (u.profile_picture ? 1 : 0) +
    ((u.flag_count === 0 || u.flag_count === null) && !u.is_flagged ? 1 : 0) +
    likeScore +
    (recentIds.has(String(u.id)) ? 0 : 2)
  );
}

function weightedPickEarner(scored) {
  const total = scored.reduce((s, u) => s + u._score, 0);
  let r = Math.random() * total;
  for (const u of scored) { r -= u._score; if (r < 0) return u; }
  return scored[scored.length - 1];
}

// Bell-curve height profile — taller in the centre, gives a natural audio-visualiser silhouette
const WAVE_PROFILE = [2, 3, 5, 6, 7, 8, 9, 8, 9, 8, 7, 6, 5, 3, 2];
function Waveform({ active, color }) {
  const max = Math.max(...WAVE_PROFILE);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: 62 }} aria-hidden>
      {WAVE_PROFILE.map((tier, i) => {
        const baseH = (tier / max) * 44 + 4;
        const animTier = Math.min(Math.ceil(tier / 3), 3);
        return (
          <div key={i} style={{
            width: 3, borderRadius: 99, background: color,
            opacity: active ? 0.52 + (tier / max) * 0.48 : 0.1 + (tier / max) * 0.16,
            height: active ? undefined : `${baseH}px`,
            minHeight: 3,
            animation: active ? `rac-wave${animTier} ${0.52 + (i % 6) * 0.07}s ease-in-out infinite` : 'none',
            animationDelay: active ? `${i * 0.06}s` : '0s',
            transition: 'opacity 0.4s',
          }} />
        );
      })}
    </div>
  );
}

function PulseRings({ color }) {
  return (
    <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', pointerEvents: 'none' }} aria-hidden>
      <div style={{ position: 'absolute', inset: -24, borderRadius: '50%', border: `1.5px solid ${color}`, animation: 'rac-ring1 2.6s ease-out infinite' }} />
      <div style={{ position: 'absolute', inset: -13, borderRadius: '50%', border: `1px solid ${color}`, animation: 'rac-ring2 2.6s ease-out infinite', animationDelay: '0.75s' }} />
    </div>
  );
}

function OnlineDot({ count }) {
  if (!count) return null;
  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '4px 11px', borderRadius: 999,
      border: '1px solid rgba(52,211,153,0.2)', background: 'rgba(52,211,153,0.07)',
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#34d399', animation: 'rac-live 2.2s ease infinite', flexShrink: 0 }} />
      <span style={{ fontSize: 11, fontWeight: 600, color: '#34d399', letterSpacing: '0.02em', fontFamily: FONT }}>{count}</span>
    </div>
  );
}

function SearchingState({ c, onCancel, currentUser, signalLevel = 3, signalMs = null }) {
  const [ghostIdx, setGhostIdx] = useState(0);
  const [ghostVisible, setGhostVisible] = useState(true);

  useEffect(() => {
    const fade = setInterval(() => {
      setGhostVisible(false);
      setTimeout(() => {
        setGhostIdx(i => (i + 1) % 4);
        setGhostVisible(true);
      }, 600);
    }, 3200);
    return () => clearInterval(fade);
  }, []);

  const ghostOpacities = [0.18, 0.12, 0.22, 0.15];
  const ghostScales = [1, 0.96, 1.02, 0.98];

  return (
    <div style={{
      background: c.card, borderRadius: 16, padding: '20px 16px 16px',
      border: `1px solid ${c.border}`, marginBottom: 10,
      backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
      animation: 'rac-fade 0.3s ease both',
    }}>
      {/* Signal row */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <SignalBars level={signalLevel} ms={signalMs} />
      </div>

      {/* Avatar row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        {/* Left payer avatar */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ position: 'relative', width: 72, height: 72 }}>
            {[0, 1, 2].map(i => (
              <div key={i} style={{
                position: 'absolute', inset: 0, borderRadius: '50%',
                border: `1px solid ${c.accent}44`,
                animation: `rac-radar 2.8s ${i * 0.93}s cubic-bezier(.2,.6,.4,1) infinite`,
                pointerEvents: 'none',
              }} />
            ))}
            <div style={{
              width: 72, height: 72, borderRadius: '50%', overflow: 'hidden',
              boxShadow: `0 4px 16px ${c.iconGlow}`,
              border: `2.5px solid ${c.accent}`,
            }}>
              <UserAvatar user={currentUser} size={72} />
            </div>
            <div style={{
              position: 'absolute', bottom: 2, right: 2,
              width: 11, height: 11, borderRadius: '50%',
              background: '#10b981', border: `2px solid ${c.card}`,
            }} />
          </div>
          <span style={{ fontSize: 11, fontWeight: 600, color: c.sub, fontFamily: FONT }}>
            {currentUser?.name || currentUser?.username || 'You'}
          </span>
        </div>

        {/* Center — animated chevron arrows */}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
          {[0, 1, 2].map(i => (
            <svg key={i} width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke={c.accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              style={{ animation: `rac-arrow 1.4s ${i * 0.22}s ease-in-out infinite` }}
              aria-hidden>
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          ))}
        </div>

        {/* Right — ghost placeholder (earner standby style) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ position: 'relative', width: 72, height: 72 }}>
            {[0, 1, 2, 3].map(i => (
              <div key={i} style={{
                position: 'absolute', inset: 0, borderRadius: '50%',
                background: c.light
                  ? `rgba(0,0,0,${ghostOpacities[i] * 0.6})`
                  : `rgba(255,255,255,${ghostOpacities[i]})`,
                border: `2px dashed ${c.light ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.18)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transform: `scale(${ghostScales[i]})`,
                opacity: ghostIdx === i ? (ghostVisible ? 1 : 0) : 0,
                transition: 'opacity 0.6s ease',
              }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none"
                  stroke={c.light ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.3)'}
                  strokeWidth="1.5" strokeLinecap="round">
                  <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
                </svg>
              </div>
            ))}
          </div>
          <span style={{ fontSize: 11, fontWeight: 600, color: c.sub, fontFamily: FONT }}>
            Searching
            <span style={{ display: 'inline-flex', gap: 2, marginLeft: 3, verticalAlign: 'middle' }}>
              {[0, 1, 2].map(i => (
                <span key={i} style={{
                  width: 3, height: 3, borderRadius: '50%', background: c.sub,
                  display: 'inline-block',
                  animation: `rac-dot 1.4s ${i * 0.2}s ease-in-out infinite`,
                }} />
              ))}
            </span>
          </span>
        </div>
      </div>

      {/* Cancel */}
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <button className="rac-cancel" onClick={onCancel} style={{
          padding: '6px 20px', borderRadius: 20, cursor: 'pointer',
          border: '1px solid rgba(249,115,22,0.35)', background: 'transparent',
          color: '#f97316', fontSize: 12, fontWeight: 600, fontFamily: FONT,
          transition: 'background 0.15s',
        }}>Cancel</button>
      </div>
    </div>
  );
}

// Live audio price (coins/min), including any scheduled peak pricing; the static value is only the fallback until it loads.
function AudioRate() { return <>{usePayerPricing()?.audio?.coinsPerMin ?? PAYER_RATES.AUDIO_PER_MIN}</>; }

function HowItWorks({ c, isFemale, freeCallSecs }) {
  const earnLabel = useEarnerRateLabel('audio');
  const audioRate = usePayerPricing()?.audio?.coinsPerMin ?? PAYER_RATES.AUDIO_PER_MIN;
  const steps = isFemale
    ? [
        { icon: '🎙️', title: 'Go Online', desc: 'Toggle your availability' },
        { icon: '🤝', title: 'Accept', desc: 'Connect when a match is available' },
        { icon: '💰', title: 'Earn', desc: earnLabel },
      ]
    : [
        { icon: '📞', title: 'Connect', desc: 'One tap to find someone' },
        { icon: '⚡', title: 'Matched', desc: 'Availability and waiting times vary' },
        { icon: '🎁', title: 'Free Start', desc: `${Math.round((freeCallSecs ?? 120) / 60)} min free · ${audioRate} coins/min` },
      ];

  return (
    <div style={{ fontFamily: FONT }}>
      <p style={{ fontSize: 9.5, fontWeight: 700, color: c.muted, textTransform: 'uppercase', letterSpacing: '0.12em', margin: '0 0 14px', textAlign: 'center' }}>
        How it works
      </p>
      <div style={{ display: 'flex', alignItems: 'flex-start' }}>
        {steps.map((s, i) => (
          <React.Fragment key={s.title}>
            <div style={{ flex: 1, textAlign: 'center', padding: '0 4px' }}>
              <div style={{
                width: 38, height: 38, borderRadius: 12, margin: '0 auto 9px',
                background: i === 0
                  ? `linear-gradient(135deg, ${c.accent}30, ${c.accent}55)`
                  : (c.light ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)'),
                border: `1.5px solid ${i === 0 ? c.accent + '55' : c.border}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 17,
              }}>
                {s.icon}
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: c.text, marginBottom: 3 }}>{s.title}</div>
              <div style={{ fontSize: 10, color: c.sub, lineHeight: 1.5 }}>{s.desc}</div>
            </div>
            {i < steps.length - 1 && (
              <div style={{ height: 1, width: 14, background: c.border, flexShrink: 0, marginTop: 19 }} />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function FilterPanel({ c, filters, onChange }) {
  const items = [
    { key: 'verifiedOnly', label: 'Verified only', desc: 'Match with verified profiles' },
    { key: 'withPhoto', label: 'Has photo', desc: 'Skip profiles without a picture' },
  ];
  return (
    <div style={{
      background: c.card, borderRadius: 16, padding: '14px 16px',
      border: `1px solid ${c.border}`, marginBottom: 12,
      backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
      boxShadow: c.light ? '0 2px 16px rgba(0,0,0,0.06)' : 'none',
      animation: 'rac-fade 0.2s ease both',
    }}>
      <p style={{ fontSize: 10, fontWeight: 700, color: c.muted, textTransform: 'uppercase', letterSpacing: '0.1em', margin: '0 0 12px', fontFamily: FONT }}>
        Filter matches
      </p>
      {items.map((item, i) => (
        <div key={item.key} style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: `${i > 0 ? 10 : 0}px 0 ${i < items.length - 1 ? 10 : 0}px`,
          borderBottom: i < items.length - 1 ? `1px solid ${c.border}` : 'none',
        }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: c.text, fontFamily: FONT }}>{item.label}</div>
            <div style={{ fontSize: 11, color: c.sub, marginTop: 2, fontFamily: FONT }}>{item.desc}</div>
          </div>
          <button
            onClick={() => onChange(item.key, !filters[item.key])}
            role="switch" aria-checked={filters[item.key]} aria-label={item.label}
            style={{
              width: 42, height: 24, borderRadius: 999, border: 'none', cursor: 'pointer',
              background: filters[item.key] ? c.accent : (c.light ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)'),
              position: 'relative', flexShrink: 0, padding: 0,
              transition: 'background 0.2s',
            }}>
            <span style={{
              position: 'absolute', top: 3,
              left: filters[item.key] ? 21 : 3,
              width: 18, height: 18, borderRadius: '50%', background: '#fff',
              boxShadow: '0 1px 4px rgba(0,0,0,0.22)',
              transition: 'left 0.22s cubic-bezier(0.34,1.56,0.64,1)',
            }} />
          </button>
        </div>
      ))}
    </div>
  );
}

function MaleView({ c, status, onlineCount, onConnect, onCancel, onRetry, errorMsg, balance, navigate, filtersActive, currentUser, signalLevel, signalMs, freeCallSecs }) {
  if (status === 'searching') return <SearchingState c={c} onCancel={onCancel} currentUser={currentUser} signalLevel={signalLevel} signalMs={signalMs} />;
  if (status === 'no_users') {
    return (
      <div style={{
        background: c.card, borderRadius: 16, padding: 16,
        display: 'flex', alignItems: 'center', gap: 14,
        border: `1px solid ${c.border}`, marginBottom: 10,
        backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
        animation: 'rac-fade 0.3s ease both',
      }}>
        <div style={{
          width: 48, height: 48, borderRadius: 12, flexShrink: 0,
          border: `1.5px solid ${c.border}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: c.light ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.04)',
        }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={c.muted} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        </div>
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: 15, fontWeight: 800, color: c.text, margin: '0 0 3px', fontFamily: FONT_H }}>No one online yet</h2>
          <p style={{ fontSize: 12, color: c.sub, margin: '0 0 10px', fontFamily: FONT }}>
            {filtersActive ? 'Try relaxing your filters.' : 'Check back soon or try random text chat.'}
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="rac-retry" onClick={onRetry} style={{
              padding: '7px 14px', borderRadius: 10, border: 'none', cursor: 'pointer',
              background: c.btnGrad, color: '#fff', fontSize: 12, fontWeight: 700,
              boxShadow: `0 3px 12px ${c.iconGlow}`,
              fontFamily: FONT_H, transition: 'opacity 0.15s, transform 0.15s',
            }}>Try Again</button>
            <button onClick={() => navigate('/chat-with-strangers')} style={{
              padding: '7px 14px', borderRadius: 10, cursor: 'pointer',
              border: `1px solid ${c.border}`, background: 'transparent',
              color: c.accent, fontSize: 12, fontWeight: 600, fontFamily: FONT,
              display: 'flex', alignItems: 'center', gap: 5,
              transition: 'border-color 0.15s, background 0.15s',
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
              Chat instead
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div style={{
        background: c.card, borderRadius: 16, padding: 16,
        display: 'flex', alignItems: 'center', gap: 14,
        border: '1px solid rgba(239,68,68,0.22)', marginBottom: 10,
        backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
        animation: 'rac-fade 0.3s ease both',
      }}>
        <div style={{
          width: 44, height: 44, borderRadius: 12, flexShrink: 0,
          border: '1.5px solid rgba(239,68,68,0.28)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(239,68,68,0.06)',
        }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
        </div>
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: '#ef4444', margin: '0 0 8px', fontFamily: FONT_H }}>
            {errorMsg || 'Something went wrong'}
          </h2>
          <button onClick={onRetry} style={{
            padding: '7px 14px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: c.btnGrad, color: '#fff', fontSize: 12, fontWeight: 700, fontFamily: FONT_H,
          }}>Try Again</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ animation: 'rac-fade 0.3s ease both', fontFamily: FONT }}>
      <div style={{
        background: c.card, borderRadius: 20, overflow: 'hidden',
        border: `1px solid ${c.border}`, marginBottom: 10,
        backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
        boxShadow: c.light
          ? '0 4px 28px rgba(99,102,241,0.10), 0 1px 4px rgba(0,0,0,0.04)'
          : '0 4px 28px rgba(99,102,241,0.08)',
      }}>
        {/* Gradient accent bar */}
        <div style={{ height: 3, background: c.btnGrad }} />

        <div style={{ padding: '16px 18px 14px' }}>
          {/* Main row: info left button right */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ flex: 1 }}>
              <h1 style={{ fontSize: 19, fontWeight: 900, color: c.text, margin: '0 0 4px', letterSpacing: -0.4, fontFamily: FONT_H, lineHeight: 1.15 }}>
                Find a conversation
              </h1>
              <p style={{ fontSize: 12, color: c.sub, margin: '0 0 10px', fontFamily: FONT }}>
                Real voice · live people online now
              </p>
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px',
                borderRadius: 999, background: 'rgba(5,150,105,0.09)', border: '1px solid rgba(5,150,105,0.22)',
              }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#059669', flexShrink: 0 }} />
                <span style={{ fontSize: 11, fontWeight: 800, color: '#059669', fontFamily: FONT }}>{Math.round((freeCallSecs ?? 120) / 60)} min FREE</span>
                <span style={{ width: 2, height: 2, borderRadius: '50%', background: 'rgba(5,150,105,0.4)' }} />
                <span style={{ fontSize: 10.5, color: 'rgba(5,150,105,0.7)', fontWeight: 500, fontFamily: FONT }}>
                  <AudioRate /> coins/min after
                </span>
              </div>
            </div>

            <div style={{ position: 'relative', flexShrink: 0 }}>
              {onlineCount > 0 && <PulseRings color={`${c.accent}55`} />}
              <button
                className="rac-connect"
                onClick={onConnect}
                aria-label="Connect to a random online user for an audio call"
                style={{
                  width: 76, height: 76, borderRadius: '50%', border: 'none', cursor: 'pointer',
                  background: c.btnGrad, boxShadow: `0 8px 28px ${c.iconGlow}`,
                  animation: onlineCount > 0 ? 'rac-pulse 3s ease-in-out infinite' : 'none',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5,
                }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 5.7 5.7l.97-1.37a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 15.18l.02.26-.02-.52z"/>
                </svg>
                <span style={{ fontSize: 8, fontWeight: 800, color: 'rgba(255,255,255,0.85)', letterSpacing: '0.1em', fontFamily: FONT }}>CALL</span>
              </button>
            </div>
          </div>

          {/* Stats row */}
          <div style={{ display: 'flex', alignItems: 'center', borderTop: `1px solid ${c.border}`, marginTop: 14, paddingTop: 12 }}>
            {[
              { label: 'online now', value: onlineCount || '—', icon: '' },
              { label: 'avg wait', value: '<10s', icon: '' },
              { label: balance < 15 ? null : 'coins', value: balance, icon: '', action: balance < 15 ? () => navigate('/coins') : null },
            ].map((stat, i) => (
              <React.Fragment key={i}>
                {i > 0 && <div style={{ width: 1, height: 26, background: c.border, flexShrink: 0 }} />}
                <div style={{ flex: 1, textAlign: 'center' }}>
                  <div style={{ fontSize: 16, fontWeight: 900, color: c.text, fontFamily: FONT_H, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                    {stat.value}
                  </div>
                  <div style={{ fontSize: 10, color: c.sub, marginTop: 3, fontFamily: FONT }}>
                    {stat.action
                      ? <button onClick={stat.action} style={{ fontSize: 10, color: c.accent, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, fontFamily: FONT, padding: 0 }}>top up →</button>
                      : stat.label
                    }
                  </div>
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RandomAudioCallPage({ darkMode }) {
  const earnLabel = useEarnerRateLabel('audio');
  const { boost } = useDemandBoost();
  const audioRate = usePayerPricing()?.audio?.coinsPerMin ?? PAYER_RATES.AUDIO_PER_MIN;
  injectStyles();
  const navigate = useNavigate();
  const { initiateCall, activeCall } = useCall();
  const { balance } = useCoins();
  const { data: profileData } = useProfileQuery();

  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, []);

  const isFemale = useMemo(() => {
    const g = (currentUser?.gender || '').toLowerCase();
    return g === 'female' || g === 'woman';
  }, [currentUser]);

  const c = getTheme(darkMode);
  const { level: signalLevel, ms: signalMs } = useSignalStrength();
  const { config: pubConfig } = usePublicConfig();
  const freeCallSecs = pubConfig?.call_billing?.QUALIFYING_CALL_SECS ?? 120;

  const [status, setStatus] = useState('idle');
  const [onlineCount, setOnlineCount] = useState(0);
  const [isAvailable, setIsAvailable] = useState(true);
  const [toggleLoading, setToggleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({ verifiedOnly: false, withPhoto: false });
  const [histCalls, setHistCalls] = useState([]);
  const searchAborted = useRef(false);
  const availSynced = useRef(false);

  const filtersActive = filters.verifiedOnly || filters.withPhoto;
  const handleFilterChange = useCallback((key, val) => setFilters(prev => ({ ...prev, [key]: val })), []);

  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    if (activeCall && status === 'searching') setStatus('idle');
  }, [activeCall, status]);

  useEffect(() => {
    const onUnavailable = () => {
      setStatus('idle');
      showToast('That user is unavailable — try again', 'error');
    };
    window.addEventListener('call:unavailable', onUnavailable);
    return () => window.removeEventListener('call:unavailable', onUnavailable);
  }, [showToast]);

  useEffect(() => {
    const fetch = () => profileAPI.getStats().then(r => setOnlineCount(r.data?.activeNow || 0)).catch(() => {});
    fetch();
    const id = setInterval(() => { if (document.visibilityState === 'visible') fetch(); }, 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isFemale || !profileData) return;
    if (availSynced.current) return;
    const avail = isFemale ? profileData.audio_available : profileData.audio_calls_enabled;
    if (avail !== undefined) { setIsAvailable(avail); availSynced.current = true; }
  }, [isFemale, profileData]);

  useEffect(() => {
    if (!isFemale) return;
    callsAPI.getHistory(50).then(r => setHistCalls(r.data?.calls || [])).catch(() => {});
  }, [isFemale]);

  const handleRefreshCalls = useCallback(async () => {
    await callsAPI.getHistory(50).then(r => setHistCalls(r.data?.calls || [])).catch(() => {});
  }, []);

  const handleConnect = useCallback(async () => {
    if (status === 'searching') return;
    if (balance < audioRate) {
      showToast(`You need at least ${audioRate} coins to start a call`, 'error');
      setTimeout(() => navigate('/coins'), 1200);
      return;
    }
    searchAborted.current = false;
    setStatus('searching');
    setErrorMsg('');
    try {
      const response = await profileAPI.getMatches(200);
      if (searchAborted.current) return;
      const allMatches = response.data.matches || [];
      const recentIds = getRecentIds();
      const available = allMatches.filter(u =>
        u.id !== currentUser.id &&
        u.is_online &&
        u.audio_calls_enabled !== false &&
        (!filters.verifiedOnly || u.is_verified || u.gender_verified) &&
        (!filters.withPhoto || u.profile_picture)
      );
      if (available.length === 0) { setStatus('no_users'); return; }
      const scored = available.map(u => ({ ...u, _score: scoreEarner(u, recentIds) }));
      const pick = weightedPickEarner(scored);
      saveRecentId(pick.id);
      incrementDailyConnectCount();
      await initiateCall(pick, 'audio', 'random');
      setStatus('idle');
    } catch {
      if (!searchAborted.current) { setStatus('error'); setErrorMsg('Could not connect — please try again'); }
    }
  }, [status, balance, audioRate, currentUser, filters, initiateCall, navigate, showToast]);

  const handleCancel = useCallback(() => { searchAborted.current = true; setStatus('idle'); }, []);

  const handleToggleAvailable = useCallback(async () => {
    if (toggleLoading) return;
    const next = !isAvailable;
    setToggleLoading(true);
    try {
      await profileAPI.updateProfile({ audio_calls_enabled: next });
      setIsAvailable(next);
      const sock = getSocket();
      if (sock) {
        if (next) sock.emit('stranger:join', { surface: 'audio' });
        else sock.emit('stranger:leave', { surface: 'audio' });
      }
      showToast(next ? "You're live — callers can find you now!" : "You're offline", next ? 'success' : 'info');
    } catch {
      showToast('Failed to update status', 'error');
    } finally {
      setToggleLoading(false);
    }
  }, [isAvailable, toggleLoading, showToast]);

  // Keep Redis session alive while earner is available
  useEffect(() => {
    if (!isAvailable) return;
    const sock = getSocket();
    if (!sock) return;
    const iv = setInterval(() => sock.emit('stranger:heartbeat'), 60_000);
    return () => clearInterval(iv);
  }, [isAvailable]);

  const pageBackground = darkMode
    ? `radial-gradient(circle at 50% 38%, rgba(13,148,136,0.10) 0%, transparent 55%), ${c.bg}`
    : c.bg;

  return (
    <div style={{
      minHeight: '100dvh', background: pageBackground, fontFamily: FONT,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: isFemale ? '16px 14px 88px' : '16px 14px 32px', boxSizing: 'border-box',
      animation: 'rac-fade 0.28s ease both',
    }}>
      {toast && (
        <div role="alert" aria-live="assertive" style={{
          position: 'fixed', top: 80, left: '50%', transform: 'translateX(-50%)',
          zIndex: 2200, animation: 'rac-fade 0.25s cubic-bezier(0.34,1.56,0.64,1)',
          maxWidth: '88vw',
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '11px 16px 11px 12px', borderRadius: 14,
            background: toast.type === 'error'
              ? 'linear-gradient(135deg, #f43f5e, #dc2626)'
              : toast.type === 'success'
              ? 'linear-gradient(135deg, #10b981, #059669)'
              : `linear-gradient(135deg, ${c.accent}, ${c.accent}cc)`,
            boxShadow: toast.type === 'error' ? '0 8px 28px rgba(244,63,94,0.4)' : '0 8px 28px rgba(0,0,0,0.25)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: '#fff', fontSize: 13, fontWeight: 600, fontFamily: FONT,
          }}>
            <span style={{
              width: 26, height: 26, borderRadius: '50%', background: 'rgba(0,0,0,0.2)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0,
            }}>
              {toast.type === 'success' ? '✓' : toast.type === 'error' ? '✕' : 'ℹ'}
            </span>
            {toast.msg}
          </div>
        </div>
      )}

      <div style={{ width: '100%', maxWidth: 480 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
            <button
              onClick={() => navigate(-1)}
              aria-label="Go back"
              style={{
                width: 36, height: 36, borderRadius: 10, border: `1px solid ${c.border}`,
                background: c.light ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', flexShrink: 0, color: c.sub,
              }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </button>
            <div style={{
              width: 40, height: 40, borderRadius: 12, flexShrink: 0,
              background: c.iconGrad, display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: `0 4px 14px ${c.iconGlow}`,
            }}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 5.7 5.7l.97-1.37a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 15.18l.02.26-.02-.52z"/>
              </svg>
            </div>
            <div>
              <div style={{ fontSize: 17, fontWeight: 900, color: c.text, fontFamily: FONT_H, letterSpacing: -0.3, lineHeight: 1.2 }}>Voice Calls</div>
              <div style={{ fontSize: 11, color: c.sub, fontWeight: 500, fontFamily: FONT, marginTop: 1 }}>Live voice connections</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!isFemale && (
              <button
                onClick={() => setShowFilters(v => !v)}
                aria-label={showFilters ? 'Close filters' : 'Open filters'}
                aria-expanded={showFilters}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '5px 11px', borderRadius: 9, cursor: 'pointer',
                  border: `1px solid ${filtersActive ? c.accent : c.border}`,
                  background: filtersActive ? `${c.accent}14` : (c.light ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)'),
                  color: filtersActive ? c.accent : c.sub,
                  fontSize: 12, fontWeight: 600, fontFamily: FONT,
                  transition: 'all 0.18s',
                }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/>
                  <line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/>
                  <line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/>
                  <line x1="1" y1="14" x2="7" y2="14"/>
                  <line x1="9" y1="8" x2="15" y2="8"/>
                  <line x1="17" y1="16" x2="23" y2="16"/>
                </svg>
                Filters
                {filtersActive && (
                  <span style={{
                    fontSize: 9.5, fontWeight: 800, background: c.accent, color: '#fff',
                    borderRadius: 999, padding: '1px 6px', fontFamily: FONT,
                  }}>
                    {[filters.verifiedOnly, filters.withPhoto].filter(Boolean).length}
                  </span>
                )}
              </button>
            )}
            <OnlineDot count={onlineCount} />
          </div>
        </div>

        {showFilters && (
          <FilterPanel c={c} filters={filters} onChange={handleFilterChange} />
        )}

        {isFemale ? (
          !isAvailable ? (
            /* Earner offline card inline, no page remount */
            <div style={{
              width: '100%', maxWidth: 340, margin: '0 auto',
              background: c.card, borderRadius: 24, overflow: 'hidden',
              border: `1px solid ${c.border}`,
              backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
              boxShadow: c.light ? '0 8px 40px rgba(0,0,0,0.08)' : '0 8px 40px rgba(0,0,0,0.3)',
              animation: 'rac-fade 0.22s ease both',
            }}>
              <div style={{ height: 3, background: c.btnGrad }} />
              <div style={{ padding: '28px 24px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
                <div style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '5px 13px', borderRadius: 999,
                  background: c.light ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.06)',
                  border: `1px solid ${c.border}`,
                }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: c.muted, flexShrink: 0 }} />
                  <span style={{ fontSize: 10, fontWeight: 800, color: c.muted, letterSpacing: '0.08em', fontFamily: FONT }}>OFFLINE</span>
                </div>
                <div style={{ position: 'relative' }}>
                  <PulseRings color={`${c.accent}40`} />
                  <button
                    onClick={handleToggleAvailable}
                    disabled={toggleLoading}
                    aria-label={`Go live — earn ${earnLabel}`}
                    style={{
                      width: 100, height: 100, borderRadius: '50%', border: 'none',
                      cursor: toggleLoading ? 'default' : 'pointer',
                      background: c.btnGrad,
                      boxShadow: `0 8px 32px ${c.iconGlow}`,
                      opacity: toggleLoading ? 0.6 : 1,
                      transition: 'all 0.32s cubic-bezier(0.34,1.56,0.64,1)',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
                    }}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                      <line x1="12" y1="19" x2="12" y2="23"/>
                      <line x1="8" y1="23" x2="16" y2="23"/>
                    </svg>
                    <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.85)', fontFamily: FONT }}>
                      {toggleLoading ? '...' : 'GO LIVE'}
                    </span>
                  </button>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <p style={{ fontSize: 14, fontWeight: 800, color: c.text, fontFamily: FONT_H, margin: '0 0 6px', lineHeight: 1.2 }}>Ready to earn?</p>
                  <p style={{ fontSize: 12, color: c.sub, fontFamily: FONT, margin: 0, lineHeight: 1.5 }}>Go live to receive voice calls from callers</p>
                </div>
                <div style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  padding: '9px 18px', borderRadius: 999,
                  background: `${c.accent}12`, border: `1px solid ${c.accent}30`,
                }}>
                  <span style={{ fontSize: 13, fontWeight: 900, color: c.accent, fontFamily: FONT_H }}>{earnLabel}</span>
                  <BoostChip boost={boost} />
                </div>
              </div>
            </div>
          ) : (
            <>
              <CallEarningsCard callType="audio" c={c} calls={histCalls} onRefresh={handleRefreshCalls} />
              <EarnerDashboard
                c={c}
                mode="audio"
                isAvailable={isAvailable}
                onToggle={handleToggleAvailable}
                toggleLoading={toggleLoading}
                onlineCount={onlineCount}
                animPrefix="rac"
                calls={histCalls}
                signalLevel={signalLevel}
                signalMs={signalMs}
              />
            </>
          )
        ) : (
          <MaleView
            c={c}
            status={status}
            onlineCount={onlineCount}
            onConnect={handleConnect}
            onCancel={handleCancel}
            onRetry={() => { setStatus('idle'); setErrorMsg(''); }}
            errorMsg={errorMsg}
            balance={balance}
            navigate={navigate}
            filtersActive={filtersActive}
            currentUser={currentUser}
            signalLevel={signalLevel}
            signalMs={signalMs}
            freeCallSecs={freeCallSecs}
          />
        )}

        <div style={{
          background: c.card, borderRadius: 14, padding: '12px 14px',
          border: `1px solid ${c.border}`, marginBottom: 10,
          backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
          boxShadow: c.light ? '0 1px 12px rgba(0,0,0,0.05)' : 'none',
        }}>
          <HowItWorks c={c} isFemale={isFemale} freeCallSecs={freeCallSecs} />
        </div>

        {!isFemale && (
          <div style={{ textAlign: 'center', paddingBottom: 8 }}>
            <button className="rac-outline" onClick={() => navigate('/browse')} style={{
              padding: '9px 22px', borderRadius: 50, cursor: 'pointer',
              border: `1px solid ${c.border}`, background: 'transparent',
              color: c.sub, fontSize: 13, fontWeight: 600, fontFamily: FONT,
              transition: 'border-color 0.15s, background 0.15s',
            }}>Browse all users</button>
          </div>
        )}
      </div>

      {isFemale && isAvailable && <EarnerBottomNav />}
    </div>
  );
}
