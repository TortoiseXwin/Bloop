import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCall } from '../../../context/CallContext';
import { useCoins } from '../../../context/CoinsContext';
import { profileAPI, callsAPI } from '../../../api';
import { getSocket } from '../../../utils/socketManager';
import { useProfileQuery } from '../../../hooks/useProfileQuery';
import EarnerDashboard from '../EarnerDashboard';
import BoostChip from '../BoostChip';
import { CALL_PRICING, PAYER_RATES } from '../../../config/callConfig';
import { useEarnerRateLabel } from '../../../utils/rateCard';
import CallEarningsCard from '../CallEarningsCard';
import useDemandBoost from '../../../hooks/useDemandBoost';
import EarnerBottomNav from '../EarnerBottomNav';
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

let RVC_STYLE_INJECTED = false;
function injectStyles() {
  if (RVC_STYLE_INJECTED || typeof document === 'undefined') return;
  RVC_STYLE_INJECTED = true;
  const el = document.createElement('style');
  el.textContent = `
    @keyframes rvc-fade { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes rvc-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.035); } }
    @keyframes rvc-ring1 { 0% { transform: scale(1); opacity: 0.44; } 100% { transform: scale(2.5); opacity: 0; } }
    @keyframes rvc-ring2 { 0% { transform: scale(1); opacity: 0.24; } 100% { transform: scale(1.85); opacity: 0; } }
    @keyframes rvc-dot { 0%, 80%, 100% { transform: scale(.35); opacity: .22; } 40% { transform: scale(1); opacity: 1; } }
    @keyframes rvc-live { 0%, 100% { opacity: 1; } 55% { opacity: 0.38; } }
    @keyframes rvc-scan { 0% { top: 0; } 100% { top: 100%; } }
    @keyframes rvc-blink { 0%, 88%, 100% { opacity: 1; } 94% { opacity: 0.1; } }
    @keyframes rvc-radar { 0% { transform: scale(1); opacity: 0.55; } 100% { transform: scale(3); opacity: 0; } }
    @keyframes rvc-arrow { 0%, 80%, 100% { opacity: 0.2; transform: translateX(0); } 40% { opacity: 1; transform: translateX(3px); } }

    .rvc-connect { transition: transform 0.22s cubic-bezier(0.34,1.56,0.64,1), box-shadow 0.22s ease !important; }
    .rvc-connect:hover { transform: scale(1.06) !important; box-shadow: 0 20px 56px rgba(99,102,241,0.58) !important; }
    .rvc-connect:active { transform: scale(0.96) !important; }
    .rvc-connect:focus-visible { outline: 3px solid rgba(99,102,241,0.9) !important; outline-offset: 5px !important; }
    .rvc-cancel:hover { background: rgba(239,68,68,0.06) !important; }
    .rvc-cancel:focus-visible, .rvc-outline:focus-visible, .rvc-retry:focus-visible { outline: 2px solid rgba(99,102,241,0.7) !important; outline-offset: 2px !important; }
    .rvc-outline:hover { border-color: rgba(129, 140, 248, 0.45) !important; background: rgba(129,140,248,0.04) !important; }
    .rvc-retry:hover { opacity: 0.88 !important; transform: translateY(-1px) !important; }
  `;
  document.head.appendChild(el);
}

const FONT = '"Inter", "SF Pro Text", -apple-system, sans-serif';
const FONT_H = '"Poppins", "SF Pro Display", -apple-system, sans-serif';

const RECENT_CALLS_KEY = 'vc_recent_calls';
const RECENT_CALLS_SIZE = 5;

function scoreCandidate(u, recentIds) {
  return (
    ((u.is_verified || u.gender_verified) ? 3 : 0) +
    (u.profile_picture ? 2 : 0) +
    (recentIds.has(String(u.id)) ? 0 : 2) +
    1
  );
}

function weightedPick(scored) {
  const total = scored.reduce((s, u) => s + u.score, 0);
  let r = Math.random() * total;
  for (const u of scored) {
    r -= u.score;
    if (r < 0) return u;
  }
  return scored[scored.length - 1];
}

function getRecentIds() {
  try { return new Set(JSON.parse(localStorage.getItem(RECENT_CALLS_KEY) || '[]')); }
  catch { return new Set(); }
}

function saveRecentId(id) {
  try {
    const prev = JSON.parse(localStorage.getItem(RECENT_CALLS_KEY) || '[]');
    localStorage.setItem(RECENT_CALLS_KEY, JSON.stringify(
      [String(id), ...prev.filter(x => x !== String(id))].slice(0, RECENT_CALLS_SIZE)
    ));
  } catch {}
}

function getTheme(darkMode) {
  return darkMode ? {
    bg: '#06060f', card: 'rgba(255,255,255,0.044)', card2: 'rgba(255,255,255,0.024)',
    text: '#edeeff', sub: 'rgba(237,238,255,0.46)', muted: 'rgba(237,238,255,0.22)',
    accent: '#818cf8', border: 'rgba(255,255,255,0.07)', green: '#34d399',
    btnGrad: 'linear-gradient(145deg, #4338ca, #6366f1)',
    camBg: 'rgba(8,8,20,0.9)', iconGrad: 'linear-gradient(145deg, #4338ca, #6366f1)',
    iconGlow: 'rgba(99,102,241,0.44)', light: false,
  } : {
    bg: '#f2f2f7', card: '#ffffff', card2: '#fafafd',
    text: '#09090f', sub: '#6b7280', muted: 'rgba(107,114,128,0.5)',
    accent: '#4f46e5', border: 'rgba(9,9,15,0.08)', green: '#059669',
    btnGrad: 'linear-gradient(145deg, #3730a3, #4f46e5)',
    camBg: 'rgba(236,236,248,0.95)', iconGrad: 'linear-gradient(145deg, #3730a3, #4f46e5)',
    iconGlow: 'rgba(79,70,229,0.28)', light: true,
  };
}

function PulseRings({ color }) {
  return (
    <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', pointerEvents: 'none' }} aria-hidden>
      <div style={{ position: 'absolute', inset: -24, borderRadius: '50%', border: `1.5px solid ${color}`, animation: 'rvc-ring1 2.6s ease-out infinite' }} />
      <div style={{ position: 'absolute', inset: -13, borderRadius: '50%', border: `1px solid ${color}`, animation: 'rvc-ring2 2.6s ease-out infinite', animationDelay: '0.75s' }} />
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
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#34d399', animation: 'rvc-live 2.2s ease infinite', flexShrink: 0 }} />
      <span style={{ fontSize: 11, fontWeight: 600, color: '#34d399', letterSpacing: '0.02em', fontFamily: FONT }}>{count}</span>
    </div>
  );
}

function CameraPreview({ c, active }) {
  const bk = active ? `${c.accent}99` : 'rgba(255,255,255,0.16)';
  const corners = [
    { top: 11, left: 11, rot: 0 }, { top: 11, right: 11, rot: 90 },
    { bottom: 11, left: 11, rot: -90 }, { bottom: 11, right: 11, rot: 180 },
  ];
  return (
    <div style={{
      width: '100%', aspectRatio: '5/2', borderRadius: 12, overflow: 'hidden',
      background: c.camBg, border: `1px solid ${c.border}`,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      position: 'relative', marginBottom: 16,
    }}>
      {corners.map((b, i) => (
        <svg key={i} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden style={{
          position: 'absolute', top: b.top, left: b.left, bottom: b.bottom, right: b.right,
          transform: `rotate(${b.rot}deg)`,
        }}>
          <path d="M1 9 L1 1 L9 1" stroke={bk} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      ))}
      {active ? (
        <>
          <div style={{
            position: 'absolute', left: 0, right: 0, height: 1, top: 0,
            background: `linear-gradient(90deg, transparent, ${c.accent}77, transparent)`,
            animation: 'rvc-scan 2.4s linear infinite',
          }} />
          <div style={{
            position: 'absolute', top: 11, left: 11,
            display: 'flex', alignItems: 'center', gap: 5,
            padding: '3px 9px', borderRadius: 999, background: 'rgba(220,38,38,0.9)',
          }}>
            <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#fff', animation: 'rvc-blink 2s ease infinite' }} />
            <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', letterSpacing: '0.08em', fontFamily: FONT }}>LIVE</span>
          </div>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
          </svg>
        </>
      ) : (
        <>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={c.muted} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
          </svg>
          <p style={{ fontSize: 11, color: c.muted, marginTop: 9, fontFamily: FONT }}>Camera activates on connect</p>
        </>
      )}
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
      animation: 'rvc-fade 0.3s ease both',
    }}>
      {/* Signal row */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <SignalBars level={signalLevel} ms={signalMs} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        {/* Left payer avatar */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ position: 'relative', width: 72, height: 72 }}>
            {[0, 1, 2].map(i => (
              <div key={i} style={{
                position: 'absolute', inset: 0, borderRadius: '50%',
                border: `1px solid ${c.accent}44`,
                animation: `rvc-radar 2.8s ${i * 0.93}s cubic-bezier(.2,.6,.4,1) infinite`,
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

        {/* Center animated chevron arrows */}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
          {[0, 1, 2].map(i => (
            <svg key={i} width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke={c.accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              style={{ animation: `rvc-arrow 1.4s ${i * 0.22}s ease-in-out infinite` }}
              aria-hidden>
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          ))}
        </div>

        {/* Right ghost placeholder */}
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
                  animation: `rvc-dot 1.4s ${i * 0.2}s ease-in-out infinite`,
                }} />
              ))}
            </span>
          </span>
        </div>
      </div>

      {/* Cancel */}
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <button className="rvc-cancel" onClick={onCancel} style={{
          padding: '6px 20px', borderRadius: 20, cursor: 'pointer',
          border: '1px solid rgba(249,115,22,0.35)', background: 'transparent',
          color: '#f97316', fontSize: 12, fontWeight: 600, fontFamily: FONT,
          transition: 'background 0.15s',
        }}>Cancel</button>
      </div>
    </div>
  );
}

function HowItWorks({ c, isFemale, freeCallSecs }) {
  const earnLabel = useEarnerRateLabel('video');
  const steps = isFemale
    ? [
        { icon: '📹', title: 'Go Live', desc: 'Toggle your availability' },
        { icon: '🤝', title: 'Accept', desc: 'Connect when a match is available' },
        { icon: '💰', title: 'Earn', desc: earnLabel },
      ]
    : [
        { icon: '🎥', title: 'Connect', desc: 'Camera activates on tap' },
        { icon: '⚡', title: 'Matched', desc: 'Availability and waiting times vary' },
        { icon: '🎁', title: 'Free Start', desc: `${Math.round((freeCallSecs ?? 120) / 60)} min free · ${PAYER_RATES.VIDEO_PER_MIN} coins/min` },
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
      animation: 'rvc-fade 0.2s ease both',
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
        animation: 'rvc-fade 0.3s ease both',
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
            {filtersActive ? 'Try relaxing your filters.' : 'Check back soon.'}
          </p>
          <button className="rvc-retry" onClick={onRetry} style={{
            padding: '7px 14px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: c.btnGrad, color: '#fff', fontSize: 12, fontWeight: 700,
            boxShadow: `0 3px 12px ${c.iconGlow}`,
            fontFamily: FONT_H, transition: 'opacity 0.15s, transform 0.15s',
          }}>Try Again</button>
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
        animation: 'rvc-fade 0.3s ease both',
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
    <div style={{ animation: 'rvc-fade 0.3s ease both', fontFamily: FONT }}>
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
                Connect Face-to-Face
              </h1>
              <p style={{ fontSize: 12, color: c.sub, margin: '0 0 10px', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 5 }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                </svg>
                Camera activates on connect
              </p>
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px',
                borderRadius: 999, background: 'rgba(5,150,105,0.09)', border: '1px solid rgba(5,150,105,0.22)',
              }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#059669', flexShrink: 0 }} />
                <span style={{ fontSize: 11, fontWeight: 800, color: '#059669', fontFamily: FONT }}>{Math.round((freeCallSecs ?? 120) / 60)} min FREE</span>
                <span style={{ width: 2, height: 2, borderRadius: '50%', background: 'rgba(5,150,105,0.4)' }} />
                <span style={{ fontSize: 10.5, color: 'rgba(5,150,105,0.7)', fontWeight: 500, fontFamily: FONT }}>
                  {PAYER_RATES.VIDEO_PER_MIN} coins/min after
                </span>
              </div>
            </div>

            <div style={{ position: 'relative', flexShrink: 0 }}>
              {onlineCount > 0 && <PulseRings color={`${c.accent}55`} />}
              <button
                className="rvc-connect"
                onClick={onConnect}
                aria-label="Connect to a random online user for a video call"
                style={{
                  width: 76, height: 76, borderRadius: '50%', border: 'none', cursor: 'pointer',
                  background: c.btnGrad, boxShadow: `0 8px 28px ${c.iconGlow}`,
                  animation: onlineCount > 0 ? 'rvc-pulse 3s ease-in-out infinite' : 'none',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5,
                }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                </svg>
                <span style={{ fontSize: 8, fontWeight: 800, color: 'rgba(255,255,255,0.85)', letterSpacing: '0.1em', fontFamily: FONT }}>CALL</span>
              </button>
            </div>
          </div>

          {/* Stats row */}
          <div style={{ display: 'flex', alignItems: 'center', borderTop: `1px solid ${c.border}`, marginTop: 14, paddingTop: 12 }}>
            {[
              { label: 'online now', value: onlineCount || '—' },
              { label: 'avg wait', value: '<15s' },
              { label: balance < 15 ? null : 'coins', value: balance, action: balance < 15 ? () => navigate('/coins') : null },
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

export default function RandomVideoCallPage({ darkMode }) {
  const earnLabel = useEarnerRateLabel('video');
  const { boost } = useDemandBoost();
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
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({ verifiedOnly: false, withPhoto: false });
  const [histCalls, setHistCalls] = useState([]);
  const [toggleLoading, setToggleLoading] = useState(false);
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
    const doFetch = () => profileAPI.getStats().then(r => setOnlineCount(r.data?.activeNow || 0)).catch(() => {});
    doFetch();
    const id = setInterval(() => { if (document.visibilityState === 'visible') doFetch(); }, 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isFemale || !profileData) return;
    if (availSynced.current) return;
    const avail = isFemale ? profileData.video_available : profileData.video_calls_enabled;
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
    if (balance < PAYER_RATES.VIDEO_PER_MIN) {
      showToast(`You need at least ${PAYER_RATES.VIDEO_PER_MIN} coins to start a call`, 'error');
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
      const candidates = allMatches.filter(u =>
        u.id !== currentUser.id &&
        u.is_online &&
        u.video_calls_enabled !== false &&
        (!filters.verifiedOnly || u.is_verified || u.gender_verified) &&
        (!filters.withPhoto || u.profile_picture)
      );
      if (candidates.length === 0) { setStatus('no_users'); return; }
      const scored = candidates.map(u => ({ ...u, score: scoreCandidate(u, recentIds) }));
      const pick = weightedPick(scored);
      saveRecentId(pick.id);
      incrementDailyConnectCount();
      await initiateCall(pick, 'video', 'random');
      setStatus('idle');
    } catch {
      if (!searchAborted.current) { setStatus('error'); setErrorMsg('Could not connect — please try again'); }
    }
  }, [status, balance, currentUser, filters, initiateCall, navigate, showToast]);

  const handleCancel = useCallback(() => { searchAborted.current = true; setStatus('idle'); }, []);

  const handleToggleAvailable = useCallback(async () => {
    if (toggleLoading) return;
    const next = !isAvailable;
    setToggleLoading(true);
    try {
      await profileAPI.updateProfile({ video_calls_enabled: next });
      setIsAvailable(next);
      const sock = getSocket();
      if (sock) {
        if (next) sock.emit('stranger:join', { surface: 'video' });
        else sock.emit('stranger:leave', { surface: 'video' });
      }
      showToast(next ? "You're live on video — callers can see you!" : "You're offline", next ? 'success' : 'info');
    } catch {
      showToast('Failed to update status', 'error');
    } finally {
      setToggleLoading(false);
    }
  }, [isAvailable, toggleLoading, showToast]);

  useEffect(() => {
    if (!isAvailable) return;
    const sock = getSocket();
    if (!sock) return;
    const iv = setInterval(() => sock.emit('stranger:heartbeat'), 60_000);
    return () => clearInterval(iv);
  }, [isAvailable]);

  const pageBackground = darkMode
    ? `radial-gradient(circle at 50% 38%, rgba(99,102,241,0.1) 0%, transparent 55%), ${c.bg}`
    : c.bg;

  const offlineCard = (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '10px 0',
    }}>
      <div style={{
        width: '100%', maxWidth: 340,
        background: c.card, borderRadius: 24, overflow: 'hidden',
        border: `1px solid ${c.border}`,
        backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
        boxShadow: c.light ? '0 8px 40px rgba(0,0,0,0.08)' : '0 8px 40px rgba(0,0,0,0.3)',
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
              onClick={toggleLoading ? undefined : handleToggleAvailable}
              disabled={toggleLoading}
              aria-label={`Go live — earn ${earnLabel}`}
              style={{
                width: 100, height: 100, borderRadius: '50%', border: 'none', cursor: 'pointer',
                background: c.btnGrad,
                boxShadow: `0 8px 32px ${c.iconGlow}`,
                transition: 'all 0.32s cubic-bezier(0.34,1.56,0.64,1)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}>
              {toggleLoading ? (
                <span style={{ fontSize: 22, color: '#fff' }}>⏳</span>
              ) : (
                <>
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polygon points="23 7 16 12 23 17 23 7"/>
                    <rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                  </svg>
                  <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.85)', fontFamily: FONT }}>
                    GO LIVE
                  </span>
                </>
              )}
            </button>
          </div>
          <div style={{ textAlign: 'center' }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: c.text, fontFamily: FONT_H, margin: '0 0 6px', lineHeight: 1.2 }}>
              Ready to earn?
            </p>
            <p style={{ fontSize: 12, color: c.sub, fontFamily: FONT, margin: 0, lineHeight: 1.5 }}>
              Go live to receive face-to-face video calls
            </p>
          </div>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '9px 18px', borderRadius: 999,
            background: `${c.accent}12`, border: `1px solid ${c.accent}30`,
          }}>
            <span style={{ fontSize: 13, fontWeight: 900, color: c.accent, fontFamily: FONT_H }}>
              {earnLabel}
            </span>
            <BoostChip boost={boost} />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{
      minHeight: '100dvh', background: pageBackground, fontFamily: FONT,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: isFemale ? '16px 14px 88px' : '16px 14px 32px', boxSizing: 'border-box',
      animation: 'rvc-fade 0.28s ease both',
    }}>
      {toast && (
        <div role="alert" aria-live="assertive" style={{
          position: 'fixed', top: 80, left: '50%', transform: 'translateX(-50%)',
          zIndex: 2200, animation: 'rvc-fade 0.25s cubic-bezier(0.34,1.56,0.64,1)',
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
            boxShadow: toast.type === 'error' ? '0 8px 28px rgba(244,63,94,0.4)' : '0 8px 28px rgba(0,0,0,0.2)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: '#fff', fontSize: 13, fontWeight: 600, fontFamily: FONT,
          }}>
            <span style={{
              width: 26, height: 26, borderRadius: '50%', background: 'rgba(0,0,0,0.25)',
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
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
              </svg>
            </div>
            <div>
              <div style={{ fontSize: 17, fontWeight: 900, color: c.text, fontFamily: FONT_H, letterSpacing: -0.3, lineHeight: 1.2 }}>Video Calls</div>
              <div style={{ fontSize: 11, color: c.sub, fontWeight: 500, fontFamily: FONT, marginTop: 1 }}>Live face-to-face</div>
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
          !isAvailable ? offlineCard : (
            <>
              <CallEarningsCard callType="video" c={c} calls={histCalls} onRefresh={handleRefreshCalls} />
              <EarnerDashboard
                c={c}
                mode="video"
                isAvailable={isAvailable}
                onToggle={handleToggleAvailable}
                toggleLoading={toggleLoading}
                onlineCount={onlineCount}
                animPrefix="rvc"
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
            <button className="rvc-outline" onClick={() => navigate('/browse')} style={{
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
