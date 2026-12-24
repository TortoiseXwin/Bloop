import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { callsAPI, earnerAPI, referralAPI, walletAPI } from '../../api';
import { useWallet } from '../../context/WalletContext';
import { MessageCircle, Zap, Star, Flame, Crown, Gem, Sparkles, Phone, Video } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import useTierCatalog from '../../hooks/useTierCatalog';
import WithdrawBlockedModal from './WithdrawBlockedModal';
import GoOnlineCard from '../earner/GoOnlineCard';
import { TierStar } from '../shared/TierStar';

// earnerUtils

const FONT = '"Inter", "Open Sans", sans-serif';
const FONT_HDG = '"Poppins", "SF Pro Display", -apple-system, sans-serif';
const RADIUS = 18;

const SERIES = [
  { key: 'audio', label: 'Audio', color: '#f59e0b' },
  { key: 'video', label: 'Video', color: '#8b5cf6' },
  { key: 'chat', label: 'Chat', color: '#14b8a6' },
  { key: 'referral', label: 'Referral', color: '#94a3b8' },
];

const GOLD = '#d4a24c';
const r1 = n => Math.round((Number(n) || 0) * 10) / 10;

function fmtINR(v) { return `₹${Math.round(v || 0).toLocaleString('en-IN')}`; }
function fmtPaise(v) { return `₹${(v / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function fmtK(v) {
  if (v >= 100_000) return `₹${(v / 100_000).toFixed(1)}L`;
  if (v >= 1_000) return `₹${(v / 1_000).toFixed(1)}k`;
  return fmtINR(v);
}
function fmtMins(secs) {
  const m = Math.floor((secs || 0) / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}mins` : `${m} mins`;
}
function fmtDur(secs) {
  if (!secs) return '-';
  const m = Math.floor(secs / 60), s = secs % 60;
  return m > 0 ? `${m}mins ${s}s` : `${s}s`;
}
function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
const istKey = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
function getLast7Days() {
  const out = [];
  for (let i = 6; i >= 0; i--) out.push(new Date(Date.now() - i * 86400000));
  return out;
}

// earnerDashboardTheme

function makeTheme(dark) {
  const ink = a => dark ? `rgba(250,250,249,${a})` : `rgba(28,25,23,${a})`;
  return dark ? {
    dark, ink,
    bg: '#0c0a09', card: '#1c1917', border: '1px solid rgba(255,255,255,.08)', shadow: 'none',
    head: '#fafaf9', val: '#ffffff', sub: ink(.55), mute: ink(.38),
    inner: 'rgba(255,255,255,.04)', innerBorder: '1px solid rgba(255,255,255,.07)',
    accent: '#fbbf24', onAccent: '#1c1917', accentSoft: 'rgba(251,191,36,.12)',
    hero: 'linear-gradient(135deg, #1c1917, #292524)', heroBorder: '1px solid rgba(202,138,4,0.55)',
    heroShadow: '0 10px 30px rgba(202,138,4,.15)', heroText: '#fbbf24', heroSub: 'rgba(251,191,36,.7)',
    headerBg: 'rgba(12,10,9,0.92)',
  } : {
    dark, ink,
    bg: '#fdfaf3', card: '#ffffff', border: '1px solid rgba(161,98,7,0.14)', shadow: '0 2px 12px rgba(120,53,15,0.06)',
    head: '#1c1917', val: '#1c1917', sub: '#78716c', mute: '#a8a29e',
    inner: 'rgba(161,98,7,0.05)', innerBorder: '1px solid rgba(161,98,7,0.12)',
    accent: '#b45309', onAccent: '#ffffff', accentSoft: 'rgba(161,98,7,.10)',
    hero: 'linear-gradient(135deg, #fffbeb, #fef3c7)', heroBorder: '1px solid rgba(161,98,7,0.3)',
    heroShadow: 'inset 0 1px 0 rgba(255,255,255,.8), 0 4px 18px rgba(180,83,9,.10)',
    heroText: '#92400e', heroSub: '#b45309',
    headerBg: 'rgba(253,250,243,0.95)',
  };
}

// EarnerSharedComponents

function Chevron({ open }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      style={{ display: 'block', transition: 'transform .18s', transform: open ? 'rotate(180deg)' : 'none' }}>
      <path d="M3 6L8 11L13 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Card({ T, children, style }) {
  return <div style={{ background: T.card, border: T.border, boxShadow: T.shadow, borderRadius: RADIUS, ...style }}>{children}</div>;
}

function Label({ T, children, style }) {
  return <p style={{ margin: 0, fontSize: 10, fontWeight: 800, letterSpacing: '1.1em', textTransform: 'uppercase', color: T.sub, ...style }}>{children}</p>;
}

function StatTile({ T, label, value, color, icon, size = 15, pad = '12px 8px' }) {
  return (
    <div style={{
      flex: 1, minWidth: 0, padding: pad, textAlign: 'center', position: 'relative', overflow: 'hidden', borderRadius: 14,
      background: `linear-gradient(180deg, ${color}${T.dark ? '24' : '1a'}, ${color}08)`,
      border: `1px solid ${color}${T.dark ? '40' : '33'}`,
    }}>
      <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: color }} />
      <div style={{ fontSize: size, fontWeight: 900, color, letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {icon ? `${icon} ` : ''}{value}
      </div>
      <div style={{ fontSize: 9.5, fontWeight: 800, color: T.sub, textTransform: 'uppercase', letterSpacing: '.07em', marginTop: 4 }}>{label}</div>
    </div>
  );
}

function ProgressBar({ T, pct, met }) {
  return (
    <div style={{ height: 7, borderRadius: 999, background: T.ink(.08), overflow: 'hidden' }}>
      <div style={{ height: '100%', borderRadius: 999, width: `${Math.min(pct, 100)}%`, background: met ? '#10b981' : T.accent, transition: 'width .6s ease-out' }} />
    </div>
  );
}

// WeeklyChart

function WeeklyChart({ T, days, data }) {
  const SLOT = 46;
  const H = 170;
  const AXIS_W = 36;
  const PAD = { top: 10, right: 8, bottom: 28 };
  const CH = H - PAD.top - PAD.bottom;
  const totals = data.map(d => SERIES.reduce((s, x) => s + d[x.key], 0));
  const maxVal = Math.max(...totals, 1);
  const barW = SLOT * 0.56, boff = (SLOT - barW) / 2;
  const scaleH = v => (v / maxVal) * CH;
  const todayKey = istKey(new Date());
  const lastIsToday = days.length > 0 && istKey(days[days.length - 1]) === todayKey;
  const innerW = Math.max(days.length, 1) * SLOT + PAD.right;
  const scrollRef = useRef(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = lastIsToday ? el.scrollWidth : 0;
  }, [days.length, lastIsToday]);

  const fmtAxis = v => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v));
  const label = d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  return (
    <div style={{ display: 'flex', alignItems: 'stretch' }} role="img" aria-label="Earnings by date">
      <svg width={AXIS_W} height={H} style={{ flexShrink: 0, display: 'block' }} aria-hidden>
        {[0.25, 0.5, 0.75, 1].map(f => (
          <text key={f} x={AXIS_W - 4} y={PAD.top + CH * (1 - f) + 3} textAnchor="end" fontSize="9" fill={T.mute} fontWeight="600">
            {fmtAxis(maxVal * f)}
          </text>
        ))}
      </svg>
      <div ref={scrollRef} style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'thin' }}>
        <svg width={innerW} height={H} style={{ display: 'block' }}>
          {[0.25, 0.5, 0.75, 1].map(f => {
            const y = PAD.top + CH * (1 - f);
            return <line key={f} x1={0} y1={y} x2={innerW} y2={y} stroke={T.ink(.07)} strokeWidth="1" />;
          })}
          {data.map((d, i) => {
            const x = i * SLOT + boff;
            const isToday = lastIsToday && i === days.length - 1;
            let y = PAD.top + CH;
            return (
              <g key={i}>
                <title>{`${label(days[i])}: ${fmtINR(totals[i])}`}</title>
                {SERIES.map(s => {
                  const h = scaleH(d[s.key]);
                  if (h <= 0) return null;
                  y -= h;
                  return <rect key={s.key} x={x} y={y} width={barW} height={h} fill={s.color} opacity={isToday ? 1 : 0.85} rx="2.5" />;
                })}
              </g>
            );
          })}
          {days.map((d, i) => {
            const isToday = lastIsToday && i === days.length - 1;
            return (
              <text key={i} x={i * SLOT + SLOT / 2} y={H - 9} textAnchor="middle" fontSize="9.5"
                fill={isToday ? T.accent : T.sub} fontWeight={isToday ? 800 : 700}>
                {label(d)}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// DemandSlides

function BoostScheduleTable({ T, slots }) {
  if (!slots?.length) return null;
  const toMins = hhmm => { const [h, m] = (hhmm || '00:00').split(':').map(Number); return h * 60 + m; };
  const fmt = hhmm => {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const ist = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const now = ist.getHours() * 60 + ist.getMinutes();
  const line = T.dark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)';
  const cols = '1.6fr 0.8fr 1fr';
  const rows = [...slots].sort((a, b) => toMins(a.from) - toMins(b.from));
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '1em', textTransform: 'uppercase', color: T.sub, marginBottom: 8 }}>
        Daily boost schedule (IST)
      </div>
      <div style={{ borderRadius: 12, overflow: 'hidden', border: T.dark ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.08)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, background: T.dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.025)', borderBottom: line }}>
          {['Time window', 'Boost', 'Status'].map(h => (
            <div key={h} style={{ padding: '7px 10px', fontSize: 8.5, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: T.mute }}>{h}</div>
          ))}
        </div>
        {rows.map((s, i) => {
          const from = toMins(s.from), to = toMins(s.to);
          const live = now >= from && now < to;
          const upcoming = now < from;
          const status = live ? 'Live now' : upcoming ? 'Upcoming' : 'Ended';
          const sc = live ? '#f97316' : upcoming ? (T.dark ? '#34d399' : '#059669') : T.mute;
          return (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'center', borderBottom: i < rows.length - 1 ? line : 'none', background: live ? 'rgba(249,115,22,0.08)' : 'transparent' }}>
              <div style={{ padding: '10px', fontSize: 12.5, fontWeight: 700, color: T.head, fontVariantNumeric: 'tabular-nums' }}>{fmt(s.from)} – {fmt(s.to)}</div>
              <div style={{ padding: '10px', fontSize: 14, fontWeight: 900, color: '#f97316', fontFamily: FONT_HDG }}>{s.multiplier}x</div>
              <div style={{ padding: '10px' }}>
                <span style={{ fontSize: 10, fontWeight: 800, padding: '3px 8px', borderRadius: 99, background: `${sc}1f`, color: sc, border: `1px solid ${sc}44`, whiteSpace: 'nowrap' }}>{status}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DemandSlides({ T, active, rateColor, rateGlow, cardBg, cardBorder, dm, slots, hasSchedule, fmtTime, isSlotActive, tierData }) {
  const [slide, setSlide] = useState(0);
  const paused = useRef(false);

  const SLIDES = ['rate'];
  if (tierData?.season) SLIDES.push('season');
  if (tierData?.progress) SLIDES.push('tier');
  if (hasSchedule) SLIDES.push('schedule');
  const total = SLIDES.length;

  useEffect(() => {
    if (total < 2) return;
    const id = setInterval(() => { if (!paused.current) setSlide(s => (s + 1) % total); }, 4000);
    return () => clearInterval(id);
  }, [total]);

  const goto = (i) => { setSlide(i); paused.current = true; setTimeout(() => { paused.current = false; }, 8000); };

  const season = tierData?.season;
  const progress = tierData?.progress;
  const q = tierData?.qualification;
  const daysLeft = season ? Math.max(0, Math.ceil((new Date(season.endAt) - Date.now()) / 86400000)) : 0;
  const cycleDays = season?.cycleDays || 14;
  const daysElapsed = cycleDays - daysLeft;
  const seasonPct = Math.min(100, Math.round((daysElapsed / cycleDays) * 100));

  const slideBg = (key) => key === 'rate' ? cardBg
    : key === 'season' ? (T.dark ? 'linear-gradient(135deg, #0f172a, #1e1b4b)' : 'linear-gradient(135deg, #f0f9ff, #e0f2fe)')
    : key === 'tier' ? (T.dark ? 'linear-gradient(135deg, #0d1f0d, #1a3a1a)' : 'linear-gradient(135deg, #f0fdf4, #dcfce7)')
    : (T.dark ? '#1a1a2e' : '#f8f7ff');

  const slideBorder = (key) => key === 'rate' ? cardBorder
    : key === 'season' ? (T.dark ? '1px solid rgba(56,189,248,0.2)' : '1px solid rgba(14,165,233,0.2)')
    : key === 'tier' ? (T.dark ? '1px solid rgba(74,222,128,0.2)' : '1px solid rgba(22,163,74,0.2)')
    : (T.dark ? '1px solid rgba(129,140,248,0.2)' : '1px solid rgba(79,70,229,0.15)');

  const currentKey = SLIDES[slide];

  return (
    <div style={{ marginBottom: 16 }}>
      <style>{`@keyframes demandPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.75;transform:scale(1.22)}}@keyframes demandShimmer{0%{left:-60%}100%{left:130%}}`}</style>
      <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 18, background: slideBg(currentKey), border: slideBorder(currentKey), padding: '16px 18px', minHeight: 90 }}>
        {currentKey === 'rate' && active && (
          <div style={{ position: 'absolute', top: 0, bottom: 0, width: '40%', left: '-60%', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.06), transparent)', animation: 'demandShimmer 2.4s ease-in-out infinite', pointerEvents: 'none' }} />
        )}
        {currentKey === 'rate' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ flexShrink: 0, width: 48, height: 48, borderRadius: 14, background: `${rateColor}22`, border: `1px solid ${rateColor}44`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Zap size={22} style={{ color: rateColor, animation: active ? 'demandPulse 1.8s ease-in-out infinite' : 'none' }} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: active ? rateColor : T.sub, marginBottom: 3 }}>
                {active ? 'Demand Boost Active' : 'Current Demand Rate'}
              </div>
              <div style={{ fontSize: 11, color: T.sub, lineHeight: 1.4 }}>
                {active ? `Every minute earns ${dm}x right now — stay online` : 'No boost active right now.'}
              </div>
            </div>
            <div style={{ flexShrink: 0, textAlign: 'center' }}>
              <div style={{ fontSize: 44, fontWeight: 900, lineHeight: 1, fontFamily: FONT_HDG, letterSpacing: '-0.03em', color: rateColor, textShadow: rateGlow }}>{dm}x</div>
              <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: rateColor, opacity: 0.6, marginTop: 2 }}>boost</div>
            </div>
          </div>
        )}

        {currentKey === 'season' && season && (
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.dark ? '#38bdf8' : '#0284c7', marginBottom: 10 }}>Season Progress</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: T.head, marginBottom: 2 }}>{season.label}</div>
                <div style={{ fontSize: 11, color: T.sub, marginBottom: 10 }}>
                  {new Date(season.startAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – {new Date(season.endAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                </div>
                <div style={{ height: 6, borderRadius: 99, background: T.dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', borderRadius: 99, width: `${seasonPct}%`, background: T.dark ? '#38bdf8' : '#0284c7', transition: 'width .6s ease' }} />
                </div>
                <div style={{ fontSize: 10, color: T.sub, marginTop: 5 }}>{daysElapsed} of {cycleDays} days elapsed</div>
              </div>
              <div style={{ flexShrink: 0, textAlign: 'center' }}>
                <div style={{ fontSize: 38, fontWeight: 900, lineHeight: 1, fontFamily: FONT_HDG, color: T.dark ? '#38bdf8' : '#0284c7' }}>{daysLeft}</div>
                <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.dark ? '#38bdf8' : '#0284c7', opacity: 0.7, marginTop: 2 }}>days left</div>
              </div>
            </div>
          </div>
        )}

        {currentKey === 'tier' && progress && (
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.dark ? '#4ade80' : '#16a34a', marginBottom: 10 }}>Tier Progress</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 11, color: T.sub, marginBottom: 6 }}>
                  {progress.met
                    ? `You've hit the ${progress.nextTier ? 'next tier' : 'top tier'} threshold!`
                    : `${Math.round(progress.minutesNeeded || 0)} more mins to ${progress.nextTier || 'next tier'}`}
                </div>
                <div style={{ height: 6, borderRadius: 99, background: T.dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', borderRadius: 99, width: `${Math.min(progress.pct || 0, 100)}%`, background: progress.met ? '#10b981' : (T.dark ? '#4ade80' : '#16a34a'), transition: 'width .6s ease' }} />
                </div>
                <div style={{ fontSize: 10, color: T.sub, marginTop: 5 }}>{Math.round(progress.pct || 0)}% complete · {Math.round(q?.qualifyingMinutes || 0)} qualifying mins</div>
              </div>
              <div style={{ flexShrink: 0, textAlign: 'center' }}>
                <div style={{ fontSize: 38, fontWeight: 900, lineHeight: 1, fontFamily: FONT_HDG, color: progress.met ? '#10b981' : (T.dark ? '#4ade80' : '#16a34a') }}>
                  {Math.round(progress.pct || 0)}<span style={{ fontSize: 20 }}>%</span>
                </div>
                <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.dark ? '#4ade80' : '#16a34a', opacity: 0.7, marginTop: 2 }}>to next tier</div>
              </div>
            </div>
          </div>
        )}

        {currentKey === 'schedule' && (
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.sub, marginBottom: 10 }}>Today's Boost Schedule</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
              {slots.map((s, i) => {
                const on = isSlotActive(s);
                const mx = s.multiplier || 1;
                const sc = mx >= 2.0 ? (T.dark ? '#f87171' : '#dc2626') : mx >= 1.5 ? (T.dark ? '#fb923c' : '#ea580c') : (T.dark ? '#fbbf24' : '#d97706');
                const isLast = i === slots.length - 1;
                return (
                  <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 20, flexShrink: 0 }}>
                      <div style={{ width: 10, height: 10, borderRadius: '50%', background: on ? sc : T.dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)', border: on ? `2px solid ${sc}` : 'none', boxShadow: on ? `0 0 8px ${sc}88` : 'none', marginTop: 2, flexShrink: 0 }} />
                      {!isLast && <div style={{ width: 2, flex: 1, background: T.dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)', margin: '3px 0' }} />}
                    </div>
                    <div style={{ flex: 1, paddingBottom: isLast ? 0 : 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: on ? sc : T.head }}>{fmtTime(s.from)} – {fmtTime(s.to)}</span>
                        <span style={{ fontSize: 12, fontWeight: 900, color: sc, fontFamily: FONT_HDG, letterSpacing: '-0.02em' }}>{mx}x</span>
                        {on && <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '2px 7px', borderRadius: 99, background: `${sc}22`, color: sc, border: `1px solid ${sc}44` }}>Live</span>}
                        {s.label && <span style={{ fontSize: 10, color: T.mute }}>{s.label}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {total > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 14 }}>
            {SLIDES.map((_, i) => (
              <button key={i} onClick={() => goto(i)}
                style={{ width: slide === i ? 18 : 6, height: 6, borderRadius: 99, border: 'none', cursor: 'pointer', padding: 0, background: slide === i ? rateColor : (T.dark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)'), transition: 'width .2s ease, background .25s ease' }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// MinutesCard

function MinutesCard({ T, tierData, tierName, tierColorOf, chatWeekINR, chatWeekMsgs, nextPayoutDate, payoutPref, onConverted }) {
  const u = tierData?.unpaid;
  const q = tierData?.qualification;
  const [converting, setConverting] = useState(false);
  const [convertMsg, setConvertMsg] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);

  if (!u && !q) return null;
  const tier = u?.currentTierKey || tierData?.tier;
  const value = (Number(u?.estimatedValuePaise) || 0) / 100;
  const rates = tierData?.rates;
  const demandSlots = tierData?.demandSlots || [];

  const hasMinutes = r1(u?.audioMinutes) > 0 || r1(u?.videoMinutes) > 0;
  const canConvert = hasMinutes && value > 1;
  const pc = tierData?.pendingConversion;

  const hasConversionPreview = Number.isFinite(pc?.grossPaise) && Number.isFinite(pc?.netPaise) && Number.isFinite(pc?.penaltyPct);
  const deductionPaise = hasConversionPreview ? pc.grossPaise - pc.netPaise : null;
  const canConvertNow = canConvert && hasConversionPreview && pc.conversionsRemaining > 0;

  async function handleConvert() {
    setShowConfirm(false);
    setConverting(true);
    setConvertMsg(null);
    try {
      const r = await earnerAPI.convertMinutes();
      setConvertMsg({ ok: true, text: `Converted! ₹${r.data.convertedInr} added to your wallet (${r.data.conversionsRemaining} conversions left this season).` });
      if (onConverted) onConverted();
    } catch (err) {
      const msg = err.response?.data?.error || 'Conversion failed. Try again.';
      setConvertMsg({ ok: false, text: msg });
    } finally {
      setConverting(false);
    }
  }

  const row = (label, val, strong) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '7px 0' }}>
      <span style={{ fontSize: 13, color: T.sub }}>{label}</span>
      <span style={{ fontSize: 14, fontWeight: strong ? 800 : 600, color: T.head, fontVariantNumeric: 'tabular-nums' }}>{val}</span>
    </div>
  );

  return (
    <Card T={T} style={{ marginBottom: 12, overflow: 'hidden' }}>
      <div style={{ padding: '18px 20px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label T={T}>Estimated season {tierData?.season?.number != null ? `${tierData.season.number} ` : ''}earnings</Label>
          {tier && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: tierColorOf(tier) }}>
              <TierStar color={tierColorOf(tier)} size={11} />{tierName(tier)} rate
            </span>
          )}
        </div>
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ minWidth: 0, overflowWrap: 'anywhere', fontSize: 38, fontWeight: 800, color: GOLD, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
            ₹{value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          {hasMinutes && (
            <button onClick={() => canConvertNow && setShowConfirm(true)} disabled={converting || !canConvertNow}
              style={{
                padding: '10px 16px', borderRadius: 50, border: 'none', cursor: canConvertNow ? 'pointer' : 'not-allowed',
                background: canConvertNow ? (T.dark ? '#059669' : '#10b981') : T.ink(.08),
                color: canConvertNow ? '#fff' : T.mute,
                fontSize: 13, fontWeight: 800, fontFamily: FONT, flexShrink: 0,
                opacity: converting ? 0.7 : 1,
              }}>
              {converting ? 'Transferring...' : 'Add to Wallet'}
            </button>
          )}
        </div>
        {convertMsg && (
          <div role={convertMsg.ok ? 'status' : 'alert'} style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: convertMsg.ok ? (T.dark ? '#34d399' : '#047857') : '#ef4444' }}>
            {convertMsg.text}
          </div>
        )}
        {hasMinutes && (
          <>
            {pc && pc.conversionsRemaining <= 0 && (
              <div style={{ marginTop: 6, fontSize: 12, color: '#ef4444', fontWeight: 600 }}>Conversion limit reached for this season</div>
            )}
            {!hasConversionPreview && (
              <div role="alert" style={{ marginTop: 6, fontSize: 12, color: '#ef4444', fontWeight: 600 }}>Couldn't load the wallet transfer breakdown. Refresh the page to try again.</div>
            )}
            {showConfirm && hasConversionPreview && createPortal(
              <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, boxSizing: 'border-box', background: 'rgba(0,0,0,0.45)' }}
                onKeyDown={e => { if (e.key === 'Escape') setShowConfirm(false); }}
                onClick={() => setShowConfirm(false)}>
                <div role="dialog" aria-modal="true" aria-labelledby="wallet-transfer-title" aria-describedby="wallet-transfer-description" onClick={e => e.stopPropagation()}
                  style={{ width: '100%', maxWidth: 440, maxHeight: 'calc(100dvh - 40px)', overflowY: 'auto', boxSizing: 'border-box', borderRadius: 20, background: T.card, padding: '24px 20px', boxShadow: '0 12px 40px rgba(0,0,0,0.25)' }}>
                  <div id="wallet-transfer-title" style={{ fontSize: 18, fontWeight: 800, color: T.head, marginBottom: 8 }}>Add to Wallet</div>
                  <div id="wallet-transfer-description" style={{ fontSize: 13, color: T.sub, lineHeight: 1.6, marginBottom: 20 }}>
                    {deductionPaise > 0
                      ? `${fmtPaise(deductionPaise)} will be deducted as a mid-season withdrawal fee (${pc.penaltyPct}%). The remaining ${fmtPaise(pc.netPaise)} will be added to your earnings wallet.`
                      : `No mid-season withdrawal fee applies. ${fmtPaise(pc.netPaise)} will be added to your earnings wallet.`}
                  </div>
                  <div style={{ borderRadius: 14, padding: '12px 14px', background: T.inner, border: T.innerBorder, marginBottom: 14 }}>
                    {row('Earnings before deduction', fmtPaise(pc.grossPaise))}
                    {row(`Mid-season withdrawal fee (${pc.penaltyPct}%)`, deductionPaise > 0 ? `- ${fmtPaise(deductionPaise)}` : fmtPaise(0))}
                    <div style={{ borderTop: T.innerBorder, marginTop: 6, paddingTop: 6 }}>
                      {row('Amount added to wallet', fmtPaise(pc.netPaise), true)}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: T.sub, lineHeight: 1.5, marginBottom: 20 }}>This adds money to your earnings wallet, not your bank account.</div>
                  <button onClick={handleConvert} disabled={converting}
                    style={{ width: '100%', padding: '14px', borderRadius: 50, border: 'none', cursor: 'pointer', background: T.dark ? '#059669' : '#10b981', color: '#fff', fontSize: 15, fontWeight: 800, fontFamily: FONT, opacity: converting ? 0.7 : 1 }}>
                    {converting ? 'Transferring...' : `Add ${fmtPaise(pc.netPaise)} to Wallet`}
                  </button>
                  <button autoFocus onClick={() => setShowConfirm(false)}
                    style={{ width: '100%', marginTop: 10, padding: '12px', borderRadius: 50, border: 'none', cursor: 'pointer', background: T.ink(.07), color: T.sub, fontSize: 14, fontWeight: 700, fontFamily: FONT }}>
                    Cancel
                  </button>
                </div>
              </div>,
              document.body
            )}
          </>
        )}
        <div style={{ marginTop: 8, fontSize: 11.5, color: T.mute }}>
          {nextPayoutDate
            ? `Auto-converts to your wallet on ${new Date(nextPayoutDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}`
            : payoutPref === 'daily' ? 'Auto-converts daily or convert now for instant access' : 'Auto-converts every Monday or convert now'}
        </div>
        {rates && (
          <div style={{ marginTop: 16 }}>
            <div style={{ borderRadius: 12, overflow: 'hidden', border: T.dark ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.08)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '0.8fr 1fr 0.8fr 1.1fr', background: T.dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.025)', borderBottom: T.dark ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.08)' }}>
                {['Call Type', 'Earned Mins', 'Your Rate', 'Current Value'].map((h, i) => (
                  <div key={h} style={{ padding: '7px 8px', fontSize: 8.5, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: T.mute, borderRight: i < 3 ? (T.dark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)') : 'none' }}>{h}</div>
                ))}
              </div>
              {[
                { kind: 'Audio', accent: '#f59e0b', usage: r1(u?.audioMinutes) > 0 ? `${r1(u?.audioMinutes)} mins` : '-', rate: rates.audio?.display, earned: r1(u?.audioMinutes) > 0 ? fmtINR(((Number(u?.audioMinutes) || 0) * (rates.audio?.paise || 0)) / 100) : '-' },
                { kind: 'Video', accent: '#8b5cf6', usage: r1(u?.videoMinutes) > 0 ? `${r1(u?.videoMinutes)} mins` : '-', rate: rates.video?.display, earned: r1(u?.videoMinutes) > 0 ? fmtINR(((Number(u?.videoMinutes) || 0) * (rates.video?.paise || 0)) / 100) : '-' },
                { kind: 'Chat', accent: '#14b8a6', usage: null, rate: rates.message?.display, earned: chatWeekINR > 0 ? fmtINR(chatWeekINR) : '₹0.00' },
              ].filter(row => row.rate).map(({ kind, accent, usage, rate, earned }, i, arr) => (
                <div key={kind} style={{ display: 'grid', gridTemplateColumns: '0.8fr 1fr 0.8fr 1.1fr', borderBottom: i < arr.length - 1 ? (T.dark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)') : 'none' }}>
                  <div style={{ padding: '10px 8px', display: 'flex', alignItems: 'center', gap: 5, borderRight: T.dark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)' }}>
                    <div style={{ width: 3, height: 18, borderRadius: 2, background: accent, flexShrink: 0 }} />
                    <span style={{ fontSize: 12, fontWeight: 700, color: T.head }}>{kind}</span>
                  </div>
                  <div style={{ padding: '10px 8px', borderRight: T.dark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)', fontSize: 12, fontWeight: 700, color: usage && usage !== '-' ? T.head : T.mute, fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>{usage || '-'}</div>
                  <div style={{ padding: '10px 8px', borderRight: T.dark ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)', fontSize: 13, fontWeight: 900, color: accent, fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'center' }}>{rate}</div>
                  <div style={{ padding: '10px 8px', fontSize: 12, fontWeight: 700, color: earned !== '-' ? '#22c55e' : T.mute, fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'center' }}>{earned}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        <BoostScheduleTable T={T} slots={demandSlots} />
      </div>

      {q && Number(q.promoMinutesEligible) > 0 && (
        <div style={{ padding: '12px 20px 14px', background: T.inner, borderTop: T.innerBorder }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Label T={T}>Promo minutes (this season)</Label>
            <span style={{ fontSize: 11, color: T.mute }}>Count toward tier only — no cash value</span>
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 16 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 800, color: T.head }}>{r1(q.promoMinutesEligible)} <span style={{ fontSize: 12, fontWeight: 500, color: T.mute }}>mins counted</span></div>
            </div>
            {Number(q.promoMinutesExcluded) > 0 && (
              <div style={{ fontSize: 12, color: T.mute, alignSelf: 'center' }}>{r1(q.promoMinutesExcluded)} over cap</div>
            )}
          </div>
        </div>
      )}

      {q && (() => {
        const bonus = Number(q.boostBonusMinutes) || 0;
        const total = Math.max(Number(q.totalMinutes) || 0, bonus);
        const share = total > 0 ? Math.min(100, Math.round((bonus / total) * 100)) : 0;
        const ORANGE = '#f97316';
        return (
          <div style={{ padding: '14px 20px 16px', borderTop: T.innerBorder, background: T.dark ? 'linear-gradient(135deg, rgba(249,115,22,.14), rgba(239,68,68,.06))' : 'linear-gradient(135deg, rgba(249,115,22,.10), rgba(239,68,68,.04))' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div aria-hidden style={{ width: 42, height: 42, borderRadius: 14, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, background: 'linear-gradient(135deg, #f97316, #ef4444)', boxShadow: '0 4px 14px rgba(239,68,68,.3)' }}>🔥</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Label T={T} style={{ color: ORANGE }}>Boost bonus minutes this season</Label>
                <div style={{ marginTop: 3, display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontSize: 26, fontWeight: 900, color: ORANGE, letterSpacing: '-0.03em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{r1(bonus)}</span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: T.sub }}>of {r1(total)} mins</span>
                </div>
              </div>
              <div style={{ flexShrink: 0, textAlign: 'right' }}>
                <div style={{ fontSize: 18, fontWeight: 900, color: ORANGE }}>{share}%</div>
                <div style={{ fontSize: 9.5, fontWeight: 700, color: T.mute, textTransform: 'uppercase', letterSpacing: '.06em' }}>from boosts</div>
              </div>
            </div>
            <div style={{ marginTop: 10, height: 6, borderRadius: 99, background: T.ink(.08), overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${share}%`, borderRadius: 99, background: 'linear-gradient(90deg, #f97316, #ef4444)', transition: 'width .5s ease' }} />
            </div>
            <div style={{ marginTop: 8, fontSize: 11.5, color: T.sub }}>
              {bonus > 0 ? 'Extra minutes credited while a boost was active. They count toward your tier.' : 'Take calls during a boost window to earn bonus minutes.'}
            </div>
          </div>
        );
      })()}
    </Card>
  );
}

// EarnerTierCard

function TierCard({ T, tierData }) {
  const [open, setOpen] = useState(false);
  const { byKey, nameOf, colorOf } = useTierCatalog();
  if (!tierData || tierData.tierVisible === false) return null;
  const p = tierData.progress;
  const q = tierData.qualification;
  const nextCfg = p ? byKey[p.nextTier] : null;
  const need = nextCfg?.thresholdMinutes ?? (q && p ? Math.round((Number(q.totalMinutes) || 0) + (Number(p.minutesRemaining) || 0)) : null);
  const curMins = Math.round(Number(q?.totalMinutes) || 0);
  const pct = need > 0 ? Math.min(100, (curMins / need) * 100) : 100;
  const color = colorOf(tierData.tier);
  const ret = tierData.retention;
  const reviewDate = ret?.nextReviewAt
    ? new Date(ret.nextReviewAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  return (
    <Card T={T} style={{ marginBottom: 12, overflow: 'hidden' }}>
      <button onClick={() => setOpen(o => !o)} style={{ width: '100%', padding: '14px 16px 10px', display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: T.head }}>
        <TierStar color={color} size={20} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: T.sub }}>Your tier & progress</div>
          <div style={{ fontSize: 16, fontWeight: 800, color, fontFamily: FONT_HDG, marginTop: 1 }}>{nameOf(tierData.tier)}</div>
        </div>
        {reviewDate && <span style={{ fontSize: 11, color: T.mute, whiteSpace: 'nowrap', marginRight: 6 }}>Review {reviewDate}</span>}
        <span style={{ color: T.sub }}><Chevron open={open} /></span>
      </button>
      <div style={{ padding: '0 16px 14px', borderBottom: open ? T.innerBorder : 'none' }}>
        {p && need != null ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 12, fontWeight: 700 }}>
              <span style={{ color: T.sub }}>Minutes this period</span>
              <span style={{ color: T.head }}>{curMins} <span style={{ fontWeight: 500, color: T.mute }}>/ {need} needed</span></span>
            </div>
            <ProgressBar T={T} pct={pct} met={pct >= 100} />
            <div style={{ marginTop: 5, fontSize: 11.5, color: T.sub }}>
              {pct >= 100 ? 'Target hit — promotion at next review.' : `${need - curMins} more mins to reach ${nameOf(p.nextTier)}.`}
            </div>
          </>
        ) : (
          <div style={{ fontSize: 12, color: T.sub }}>You're at the top tier. Keep it up!</div>
        )}
      </div>
      {open && (
        <div style={{ padding: '12px 16px 14px' }}>
          {p?.nextTierDisplay && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, color: colorOf(p.nextTier), background: `${colorOf(p.nextTier)}1f` }}>
                Next: <TierStar color={colorOf(p.nextTier)} size={11} />{nameOf(p.nextTier)}
              </span>
            </div>
          )}
          <div style={{ padding: '10px 12px', borderRadius: 10, background: T.inner, fontSize: 11.5, color: T.sub, lineHeight: 1.55 }}>
            <strong style={{ color: T.head, display: 'block', marginBottom: 3 }}>How minutes are counted</strong>
            Audio and video call minutes count toward your tier. Chat calls and free promo minutes (up to a cap) also count but don't earn cash.
          </div>
        </div>
      )}
    </Card>
  );
}

// EarnerNetworkCards

const TIER_STYLE = [
  { color: '#94A3B8' }, { color: '#CD7F32' }, { color: '#94A3B8' },
  { color: '#eab308' }, { color: '#8b5cf6' }, { color: '#f59e0b' },
];
const TIER_ICONS = [Star, Flame, Zap, Crown, Gem, Sparkles];

function RecentCalls({ T, calls }) {
  if (!calls.length) return null;
  return (
    <Card T={T} style={{ padding: 16, marginBottom: 12 }}>
      <Label T={T} style={{ marginBottom: 10 }}>Recent calls</Label>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {calls.map((c, i) => {
          const Icon = c.callType === 'video' ? Video : Phone;
          const earned = (Number(c.earningPaise) || 0) / 100;
          return (
            <div key={c.callId} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: i ? T.innerBorder : 'none' }}>
              <div style={{ width: 34, height: 34, borderRadius: 10, background: T.accentSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon size={15} color={T.accent} strokeWidth={2.2} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.head, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.expertName || 'User'}</div>
                <div style={{ fontSize: 11, color: T.sub }}>{fmtDur(c.durationSeconds)} · {timeAgo(c.endedAt)}</div>
              </div>
              <div style={{ fontSize: 14, fontWeight: 800, color: earned > 0 ? T.accent : T.mute }}>
                {earned > 0 ? `+${fmtINR(earned)}` : ''}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ReferralNetworkCard({ T, network }) {
  const [open, setOpen] = useState(false);

  const currentTier = network?.currentTier ?? { tier: 0, name: 'Starter', rate: 5 };
  const nextTier = network?.nextTier ?? null;
  const progress = network?.progress ?? null;
  const commissionINR = network?.commissionBalanceINR ?? 0;
  const totalINR = network?.totalGrossINR ?? 0;
  const totalCount = network?.totalReferredCount ?? 0;
  const tiers = Array.isArray(network?.tiers) ? network.tiers : [];
  const emptyGroup = { count: 0, grossINR: 0, commissionINR: 0 };
  const earners = { ...emptyGroup, ...(network?.earners ?? {}) };
  const payers = { ...emptyGroup, ...(network?.payers ?? {}) };
  const TI = TIER_ICONS[currentTier.tier] ?? TIER_ICONS[0];
  const refMet = progress ? progress.referrals.pct >= 100 : false;
  const moneyMet = progress ? progress.money.pct >= 100 : false;

  return (
    <Card T={T} style={{ overflow: 'hidden', marginBottom: 12, border: T.dark ? '1px solid rgba(99,102,241,0.3)' : '1px solid rgba(99,102,241,0.2)' }}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ width: '100%', padding: 16, display: 'flex', alignItems: 'center', gap: 12, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: T.head }}>
        <span style={{ width: 38, height: 38, borderRadius: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(99,102,241,0.15)', flexShrink: 0 }}>
          <TI size={17} color="#6366f1" strokeWidth={2} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: '#6366f1' }}>Referral Commission</span>
            <span style={{ fontSize: 10, fontWeight: 900, padding: '1px 7px', borderRadius: 99, background: 'rgba(99,102,241,0.18)', color: '#818cf8' }}>{currentTier.rate}%</span>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: commissionINR > 0 ? '#6366f1' : T.head, marginTop: 2 }}>{fmtINR(commissionINR)}</div>
          <div style={{ fontSize: 11.5, color: T.sub, marginTop: 1 }}>
            {totalCount > 0 ? `${fmtINR(totalINR)} generated · ${totalCount} referred` : 'Invite friends to start earning commission'}
          </div>
        </div>
        <span style={{ color: '#6366f1' }}><Chevron open={open} /></span>
      </button>

      {open && (
        <div style={{ borderTop: T.innerBorder, padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {commissionINR > 0 && (
            <div style={{ padding: '10px 12px', borderRadius: 18, background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.18)', fontSize: 12, color: '#818cf8', fontWeight: 600 }}>
              ₹{commissionINR.toLocaleString('en-IN', { minimumFractionDigits: 2 })} commission is included in your earnings wallet and will be paid out with your next withdrawal.
            </div>
          )}
          {nextTier && progress && (
            <div>
              <Label T={T} style={{ marginBottom: 10 }}>Progress to {nextTier.name} ({nextTier.rate}%)</Label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  { label: 'Referrals', met: refMet, text: `${progress.referrals.current}/${progress.referrals.needed}`, pct: progress.referrals.pct },
                  { label: 'Network earnings', met: moneyMet, text: `${fmtK(progress.money.current)}/${fmtK(progress.money.needed)}`, pct: progress.money.pct },
                ].map(r => (
                  <div key={r.label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5, fontSize: 11, fontWeight: 700 }}>
                      <span style={{ color: T.sub }}>{r.met ? '✓ ' : ''}{r.label}</span>
                      <span style={{ color: T.head }}>{r.text}</span>
                    </div>
                    <ProgressBar T={T} pct={r.pct} met={r.met} />
                  </div>
                ))}
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 10.5, color: T.mute }}>Both must be met to unlock {nextTier.name}.</p>
            </div>
          )}
          {tiers.length > 0 && (
            <div>
              <Label T={T} style={{ marginBottom: 8 }}>Commission tiers</Label>
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
                {tiers.map(t => {
                  const c = (TIER_STYLE[t.tier] ?? TIER_STYLE[0]).color;
                  const isCur = t.tier === currentTier.tier;
                  const TL = TIER_ICONS[t.tier] ?? TIER_ICONS[0];
                  return (
                    <div key={t.tier} style={{ flexShrink: 0, padding: '8px 10px', borderRadius: 12, textAlign: 'center', minWidth: 56, background: isCur ? `${c}1f` : T.inner, border: isCur ? `1px solid ${c}66` : T.innerBorder, opacity: t.tier <= currentTier.tier ? 1 : 0.5 }}>
                      <TL size={13} color={isCur ? c : T.sub} strokeWidth={2} />
                      <div style={{ fontSize: 8.5, fontWeight: 800, color: isCur ? c : T.sub, textTransform: 'uppercase', marginTop: 3 }}>{t.name}</div>
                      <div style={{ fontSize: 11, fontWeight: 900, color: T.head }}>{t.rate}%</div>
                      <div style={{ fontSize: 8, color: T.mute }}>{t.minReferrals > 0 ? `${t.minReferrals} users` : 'Default'}</div>
                      <div style={{ fontSize: 8, color: T.mute }}>{t.minINR > 0 ? fmtK(t.minINR) : '-'}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {totalCount === 0 ? (
            <p style={{ margin: 0, fontSize: 12.5, color: T.sub, textAlign: 'center' }}>No referred users yet. Share your code to grow your network.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[{ label: 'Earners', verb: 'earned', data: earners }, { label: 'Payers', verb: 'spent', data: payers }].map(({ label, verb, data }) => (
                <div key={label} style={{ padding: 12, borderRadius: 12, background: T.inner, border: T.innerBorder }}>
                  <div style={{ fontSize: 10, fontWeight: 800, color: T.sub, textTransform: 'uppercase', letterSpacing: '.06em' }}>{label} ({data.count})</div>
                  <div style={{ fontSize: 11, color: T.mute, marginTop: 6 }}>Total {verb}</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: T.head }}>{fmtINR(data.grossINR)}</div>
                  <div style={{ fontSize: 11, color: T.mute, marginTop: 4 }}>Your {currentTier.rate}% cut</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: T.accent }}>{fmtINR(data.commissionINR)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// TransactionsPanel

const TXN_REASON_META = {
  'call:audio': { label: 'Audio call', color: '#f59e0b' },
  'call:video': { label: 'Video call', color: '#8b5cf6' },
  'premium_message': { label: 'Premium message', color: '#14b8a6' },
  'premium_message_earned': { label: 'Premium message', color: '#14b8a6' },
  'referral_commission': { label: 'Referral bonus', color: '#6366f1' },
  'withdrawal': { label: 'Withdrawal', color: '#ef4444' },
  'adjustment': { label: 'Adjustment', color: '#94a3b8' },
};

function txnMeta(reason) {
  if (!reason) return { label: reason || 'Transaction', color: '#94a3b8' };
  const key = Object.keys(TXN_REASON_META).find(k => reason === k || reason.startsWith(k + ':'));
  return TXN_REASON_META[key] || { label: reason.replace(/_/g, ' '), color: '#94a3b8' };
}

const TXN_ICONS = {
  'call:audio': '📞',
  'call:video': '📹',
  'premium_message': '💬',
  'premium_message_earned': '💬',
  'referral_commission': '🎁',
  'withdrawal': '🏦',
  'adjustment': '⚙️',
};

function txnIcon(reason) {
  if (!reason) return '💰';
  const key = Object.keys(TXN_ICONS).find(k => reason === k || reason.startsWith(k + ':'));
  return TXN_ICONS[key] || '💰';
}

function TransactionsPanel({ T, open, onClose }) {
  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open || loaded) return;
    setLoading(true);
    walletAPI.getHistory(50, 0)
      .then(r => { setTxns(r.data?.history || []); setLoaded(true); })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [open, loaded]);

  const fmtDate = iso => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' · ' +
      d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  return createPortal(
    <>
      {open && <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 9998, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(3px)' }} />}
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 9999,
        width: Math.min(400, window.innerWidth),
        display: 'flex', flexDirection: 'column',
        transform: open ? 'translateX(0)' : 'translateX(110%)',
        visibility: open ? 'visible' : 'hidden',
        pointerEvents: open ? 'auto' : 'none',
        transition: `transform 0.32s cubic-bezier(0.22,1,0.36,1), visibility 0s linear ${open ? '0s' : '0.32s'}`,
        fontFamily: FONT,
        background: T.dark ? 'linear-gradient(180deg, #1a1612 0%, #111009 100%)' : 'linear-gradient(180deg, #fffdf7 0%, #fdf8ee 100%)',
        boxShadow: '-12px 0 48px rgba(0,0,0,0.22)',
      }}>
        <button onClick={onClose} aria-label="Close transactions"
          style={{
            position: 'absolute', left: -36, top: '50%', transform: 'translateY(-50%)',
            width: 36, height: 80, borderRadius: '12px 0 0 12px',
            background: T.dark ? '#fbbf24' : '#b45309',
            border: 'none', borderRight: 'none',
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '-4px 0 16px rgba(0,0,0,0.25)',
          }}>
          <svg width="14" height="22" viewBox="0 0 14 22" fill="none" stroke={T.dark ? '#1c1917' : '#ffffff'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="3 3 11 11 3 19" />
          </svg>
        </button>

        <div style={{
          padding: '28px 24px 20px',
          background: T.dark ? 'linear-gradient(135deg, #2a1f0a, #1a1300)' : 'linear-gradient(135deg, #fffbeb, #fef3c7)',
          borderBottom: T.border,
          flexShrink: 0,
        }}>
          <div onClick={onClose} style={{ width: 36, height: 4, borderRadius: 2, background: T.dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)', margin: '0 auto 20px', cursor: 'pointer' }} />
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: T.heroSub, marginBottom: 4 }}>Wallet</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: T.heroText, fontFamily: FONT_HDG, letterSpacing: '-0.03em' }}>Transactions</div>
          <div style={{ fontSize: 12, color: T.heroSub, marginTop: 3 }}>Your complete earning history</div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0 48px' }}>
          {loading && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              {[1, 2, 3, 4, 5, 6].map(i => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 24px' }}>
                  <div style={{ width: 42, height: 42, borderRadius: 14, background: T.inner, flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ height: 13, width: '55%', borderRadius: 6, background: T.inner, marginBottom: 7 }} />
                    <div style={{ height: 10, width: '35%', borderRadius: 6, background: T.inner }} />
                  </div>
                  <div style={{ width: 60, height: 16, borderRadius: 6, background: T.inner }} />
                </div>
              ))}
            </div>
          )}
          {error && !loading && (
            <div style={{ textAlign: 'center', padding: '64px 24px', color: T.sub }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>⚠️</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: T.head }}>Couldn't load transactions</div>
              <div style={{ fontSize: 12, marginTop: 4 }}>Try closing and reopening.</div>
            </div>
          )}
          {!loading && !error && txns.length === 0 && (
            <div style={{ textAlign: 'center', padding: '64px 24px' }}>
              <div style={{ fontSize: 36, marginBottom: 12 }}>📭</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: T.head }}>No transactions yet</div>
              <div style={{ fontSize: 12, color: T.sub, marginTop: 4 }}>Earnings from calls will appear here.</div>
            </div>
          )}
          {!loading && !error && txns.length > 0 && txns.map((t, i) => {
            const meta = txnMeta(t.reason);
            const icon = txnIcon(t.reason);
            const positive = (t.change || 0) > 0;
            const amt = Math.abs(t.change_inr != null ? Number(t.change_inr) : (t.change || 0) / 100);
            return (
              <div key={t.id || i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 24px', borderBottom: i < txns.length - 1 ? T.innerBorder : 'none' }}>
                <div style={{ width: 42, height: 42, borderRadius: 14, flexShrink: 0, background: `${meta.color}18`, border: `1px solid ${meta.color}28`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
                  {icon}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: T.head, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta.label}</div>
                  <div style={{ fontSize: 11, color: T.sub, marginTop: 2 }}>{fmtDate(t.created_at)}</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 900, color: positive ? (T.dark ? '#34d399' : '#059669') : '#ef4444', letterSpacing: '-0.02em' }}>
                    {positive ? '+' : '-'}{amt.toFixed(2)}
                  </div>
                  {t.balance_after_inr != null && (
                    <div style={{ fontSize: 10, color: T.mute, marginTop: 1 }}>bal ₹{Number(t.balance_after_inr).toFixed(2)}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>,
    document.body
  );
}

// WeeklyEarningsDashboard

const MIN_COMMISSION_PAYOUT_INR = 100;
const MIN_WITHDRAW_INR = { daily: 300, weekly: 50 };

export default function WeeklyEarningsDashboard() {
  const { darkMode } = useTheme();
  const T = useMemo(() => makeTheme(darkMode), [darkMode]);
  const navigate = useNavigate();

  const { balance: balancePaise, totalWithdrawnPaise, refreshBalance } = useWallet();
  const [recentCalls, setRecentCalls] = useState([]);
  const [network, setNetwork] = useState(null);
  const [commissionEvents, setCommissionEvents] = useState([]);
  const [summary, setSummary] = useState(null);
  const [tierData, setTierData] = useState(null);
  const [payoutStatus, setPayoutStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [seasons, setSeasons] = useState([]);
  const [selectedSeason, setSelectedSeason] = useState(null);
  const [withdrawMsg, setWithdrawMsg] = useState(null);
  const [seasonData, setSeasonData] = useState(null);
  const [seasonDataLoading, setSeasonDataLoading] = useState(false);
  const [txnOpen, setTxnOpen] = useState(false);

  useEffect(() => {
    earnerAPI.getSeasons().then(r => setSeasons(r.data?.seasons || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedSeason == null) { setSeasonData(null); return; }
    const sel = seasons.find(s => s.number === selectedSeason);
    if (!sel) return;
    setSeasonDataLoading(true);
    earnerAPI.getSeasonData(sel.id)
      .then(r => setSeasonData(r.data))
      .catch(() => setSeasonData(null))
      .finally(() => setSeasonDataLoading(false));
  }, [selectedSeason, seasons]);

  const loadDashboard = useCallback(() => {
    setLoading(true);
    setFetchError(false);
    refreshBalance();
    const cycleDays = tierData?.season?.cycleDays || 14;
    Promise.all([
      walletAPI.getSummary(cycleDays - 1),
      callsAPI.getHistory(10).catch(() => ({ data: null })),
      referralAPI.getNetworkEarnings().catch(() => ({ data: null })),
      referralAPI.getCommissionHistory(1, 100).catch(() => ({ data: null })),
      walletAPI.getPayoutStatus().catch(() => ({ data: null })),
      earnerAPI.getDashboard().catch(() => ({ data: null })),
    ])
      .then(([sumRes, callRes, netRes, commRes, payoutRes, tierRes]) => {
        const td = tierRes.data || null;
        const days2 = td?.season?.cycleDays;
        if (days2 && days2 !== cycleDays) {
          walletAPI.getSummary(days2 - 1).then(r => setSummary(r.data || null)).catch(() => {});
        } else {
          setSummary(sumRes.data || null);
        }
        setRecentCalls((callRes.data?.calls || []).filter(c => c.endedAt && Number(c.earningPaise) >= 0).slice(0, 10));
        setNetwork(netRes.data || null);
        setCommissionEvents(commRes.data?.events || []);
        setPayoutStatus(payoutRes.data || null);
        setTierData(td);
      })
      .catch(() => setFetchError(true))
      .finally(() => setLoading(false));
  }, [refreshBalance]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadDashboard(); }, [loadDashboard]);

  const isPastSeason = selectedSeason != null;

  const currentDays = useMemo(() => {
    const season = tierData?.season;
    if (season?.startAt) {
      const start = new Date(season.startAt);
      start.setHours(0, 0, 0, 0);
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const diffDays = Math.floor((today - start) / 86400000);
      const count = Math.min(Math.max(diffDays + 1, 1), season.cycleDays || 14);
      return Array.from({ length: count }, (_, i) => new Date(start.getTime() + i * 86400000));
    }
    return getLast7Days();
  }, [tierData]);

  const currentDailyData = useMemo(() => {
    const byDay = new Map((summary?.daily || []).map(d => [d.day, d]));
    return currentDays.map(day => {
      const key = istKey(day);
      const d = byDay.get(key);
      const referral = commissionEvents
        .filter(e => e.creditedAt && istKey(e.creditedAt) === key)
        .reduce((s, e) => s + (e.commissionINR || 0), 0);
      return {
        audio: (d?.audio_paise || 0) / 100,
        video: (d?.video_paise || 0) / 100,
        chat: (d?.messages_paise || 0) / 100,
        chatMsgs: d?.messages_count || 0,
        referral,
      };
    });
  }, [summary, commissionEvents, currentDays]);

  const pastDays = useMemo(() => {
    if (!seasonData) return [];
    const start = new Date(seasonData.season.startAt);
    start.setHours(0, 0, 0, 0);
    const end = new Date(seasonData.season.endAt);
    end.setHours(0, 0, 0, 0);
    const count = Math.round((end - start) / 86400000);
    return Array.from({ length: Math.max(count, 1) }, (_, i) => new Date(start.getTime() + i * 86400000));
  }, [seasonData]);

  const pastDailyData = useMemo(() => {
    if (!seasonData) return [];
    const byDay = new Map((seasonData.daily || []).map(d => [d.day, d]));
    return pastDays.map(day => {
      const key = istKey(day);
      const d = byDay.get(key);
      return {
        audio: (d?.audio_paise || 0) / 100,
        video: (d?.video_paise || 0) / 100,
        chat: 0,
        referral: 0,
      };
    });
  }, [seasonData, pastDays]);

  const days = isPastSeason ? pastDays : currentDays;
  const dailyData = isPastSeason ? pastDailyData : currentDailyData;

  const totalsPerDay = dailyData.map(d => d.audio + d.video + d.chat + d.referral);
  const weekINR = totalsPerDay.reduce((s, v) => s + v, 0);
  const todayINR = totalsPerDay[totalsPerDay.length - 1] || 0;
  const weekBreakdown = SERIES.map(s => ({ ...s, value: dailyData.reduce((a, d) => a + d[s.key], 0) }));

  const bestIdx = totalsPerDay.indexOf(Math.max(...totalsPerDay));
  const bestDayVal = totalsPerDay[bestIdx] || 0;

  const callStats = summary?.calls || {};

  const walletINR = (balancePaise || 0) / 100;
  const pref = payoutStatus?.payout_preference || 'weekly';
  const minINR = MIN_WITHDRAW_INR[pref] ?? MIN_WITHDRAW_INR.weekly;
  const kyc = payoutStatus?.kyc_status;
  const activePayout = payoutStatus?.active_payout;
  const withdrawBlock =
    !payoutStatus ? "Couldn't load payout details"
    : kyc !== 'verified' ? 'Complete KYC to withdraw'
    : activePayout ? 'A payout is already in progress'
    : walletINR < minINR ? `Minimum ₹${minINR} for ${pref} payouts`
    : null;
  const canWithdraw = !!payoutStatus && !withdrawBlock;

  const { nameOf: tierName, colorOf: tierColorOf } = useTierCatalog();

  const periodCard = (title, calls, secs, inr, extra) => (
    <Card T={T} style={{ flex: 1, minWidth: 0, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
        <Label T={T}>{title}</Label>
        {extra}
      </div>
      <div style={{ fontSize: 22, fontWeight: 900, color: GOLD, letterSpacing: '-0.03em', lineHeight: 1, marginBottom: 4, fontVariantNumeric: 'tabular-nums' }}>{fmtINR(inr)}</div>
      <div style={{ fontSize: 12, color: T.sub, marginBottom: 2 }}>{fmtMins(secs)} on calls</div>
      <div style={{ fontSize: 11, color: T.mute }}>{calls} call{calls === 1 ? '' : 's'}</div>
    </Card>
  );

  return (
    <div style={{ background: T.bg, minHeight: '100vh', fontFamily: FONT }}>
      <button onClick={() => setTxnOpen(true)} aria-label="Open transactions"
        style={{
          position: 'fixed', right: 0, top: '50%', transform: 'translateY(-50%)',
          zIndex: 200, writingMode: 'vertical-rl', textOrientation: 'mixed',
          padding: '14px 8px', borderRadius: '10px 0 0 10px',
          background: '#f97316', color: '#fff',
          border: 'none', cursor: 'pointer',
          fontSize: 11, fontWeight: 800, fontFamily: FONT_HDG, letterSpacing: '0.08em',
          boxShadow: '-2px 0 12px rgba(0,0,0,0.15)',
        }}>
        Transactions
      </button>

      <TransactionsPanel T={T} open={txnOpen} onClose={() => setTxnOpen(false)} />

      <div style={{ padding: '16px 16px 100px', maxWidth: 700, margin: '0 auto' }}>
        {(() => {
          const activeSeason = seasons.find(s => s.isActive) || (tierData?.season ? { ...tierData.season, isActive: true, id: 'current', number: tierData.season.number } : null);
          const displaySeason = isPastSeason ? seasons.find(s => s.number === selectedSeason) : activeSeason;
          const fmtD = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
          const daysLeft = displaySeason?.isActive ? Math.max(0, Math.ceil((new Date(displaySeason.endAt) - Date.now()) / 86400000)) : 0;
          return (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: T.sub, marginBottom: 6 }}>Viewing earnings for</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ position: 'relative' }}>
                  <select
                    value={selectedSeason ?? ''}
                    onChange={e => setSelectedSeason(e.target.value === '' ? null : Number(e.target.value))}
                    style={{
                      appearance: 'none', WebkitAppearance: 'none',
                      padding: '10px 36px 10px 14px', borderRadius: 12,
                      border: isPastSeason
                        ? (T.dark ? '1px solid rgba(139,92,246,0.5)' : '1px solid rgba(109,40,217,0.35)')
                        : (T.dark ? '1px solid rgba(251,191,36,0.35)' : '1px solid rgba(180,83,9,0.28)'),
                      background: T.card, color: T.head,
                      fontSize: 15, fontWeight: 800, fontFamily: FONT_HDG,
                      cursor: 'pointer', outline: 'none', boxShadow: T.shadow,
                    }}>
                    {seasons.filter(s => s.isActive).map(s => <option key={s.id} value="">{s.label}</option>)}
                    {!seasons.some(s => s.isActive) && <option value="">{tierData?.season?.label || 'Current Season'}</option>}
                    {seasons.filter(s => !s.isActive && !s.isFuture).map(s => <option key={s.id} value={s.number}>{s.label}</option>)}
                  </select>
                  <svg width="11" height="11" viewBox="0 0 10 10" fill="none" aria-hidden
                    style={{ position: 'absolute', right: 13, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: isPastSeason ? '#8b5cf6' : (T.dark ? '#fbbf24' : '#b45309') }}>
                    <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                {displaySeason && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{
                      fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 8,
                      background: isPastSeason ? 'rgba(139,92,246,0.12)' : T.accentSoft,
                      color: isPastSeason ? '#8b5cf6' : T.accent,
                      whiteSpace: 'nowrap',
                    }}>
                      {fmtD(displaySeason.startAt)} – {fmtD(displaySeason.endAt)}
                    </span>
                    {displaySeason.isActive && daysLeft > 0 && (
                      <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99, background: T.accentSoft, color: T.accent }}>
                        {daysLeft}d left
                      </span>
                    )}
                    {isPastSeason && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 99, background: 'rgba(100,116,139,0.12)', color: '#64748b' }}>Ended</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-busy="true" aria-label="Loading earnings">
            {[150, 110, 220].map((h, i) => <div key={i} style={{ height: h, borderRadius: RADIUS, background: T.ink(.05) }} />)}
          </div>
        ) : fetchError ? (
          <Card T={T} style={{ textAlign: 'center', padding: '56px 20px', marginTop: 24 }}>
            <p style={{ color: T.head, fontWeight: 700, fontSize: 15, margin: '0 0 6px' }}>Couldn't load your earnings</p>
            <p style={{ color: T.sub, fontSize: 13, margin: '0 0 20px' }}>Check your connection and try again.</p>
            <button onClick={loadDashboard}
              style={{ padding: '10px 24px', borderRadius: 12, border: 'none', cursor: 'pointer', background: T.accent, color: T.onAccent, fontSize: 14, fontWeight: 700 }}>
              Try again
            </button>
          </Card>
        ) : (
          <>
            {tierData != null && (() => {
              const dm = tierData.currentDemandMultiplier || 1.0;
              const slots = tierData.demandSlots || [];
              const active = dm > 1.0;
              const hasSchedule = slots.length > 0;
              const rateColor = dm >= 2.0 ? (T.dark ? '#f87171' : '#dc2626')
                : dm >= 1.5 ? (T.dark ? '#fb923c' : '#ea580c')
                : dm >= 1.25 ? (T.dark ? '#fbbf24' : '#d97706')
                : (T.dark ? '#818cf8' : '#4f46e5');
              const rateGlow = dm >= 2.0 ? '0 0 28px rgba(248,113,113,0.5)'
                : dm >= 1.5 ? '0 0 28px rgba(251,146,60,0.5)'
                : dm >= 1.25 ? '0 0 28px rgba(251,191,36,0.5)'
                : 'none';
              const cardBg = active
                ? (dm >= 2.0 ? (T.dark ? 'linear-gradient(135deg, #1f0707, #450a0a)' : 'linear-gradient(135deg, #fef2f2, #fee2e2)')
                  : dm >= 1.5 ? (T.dark ? 'linear-gradient(135deg, #1c0e05, #431407)' : 'linear-gradient(135deg, #fff7ed, #ffedd5)')
                  : (T.dark ? 'linear-gradient(135deg, #1c1500, #3d2e00)' : 'linear-gradient(135deg, #fffbeb, #fef3c7)'))
                : (T.dark ? 'linear-gradient(135deg, #13131f, #1e1b4b)' : 'linear-gradient(135deg, #f5f3ff, #ede9fe)');
              const cardBorder = active
                ? `1px solid ${dm >= 2.0 ? (T.dark ? 'rgba(248,113,113,0.3)' : 'rgba(220,38,38,0.25)') : dm >= 1.5 ? (T.dark ? 'rgba(251,146,60,0.3)' : 'rgba(234,88,12,0.25)') : (T.dark ? 'rgba(251,191,36,0.3)' : 'rgba(217,119,6,0.25)')}`
                : (T.dark ? '1px solid rgba(129,140,248,0.2)' : '1px solid rgba(79,70,229,0.15)');

              const fmtTime = (hhmm) => {
                if (!hhmm) return '';
                const [h, m] = hhmm.split(':').map(Number);
                const ampm = h >= 12 ? 'PM' : 'AM';
                const h12 = h % 12 || 12;
                return m ? `${h12}:${String(m).padStart(2, '0')} ${ampm}` : `${h12} ${ampm}`;
              };
              const nowIST = (() => {
                const ist = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
                return ist.getHours() * 60 + ist.getMinutes();
              })();
              const slotMins = (hhmm) => { const [h, m] = (hhmm || '00:00').split(':').map(Number); return h * 60 + m; };
              const isSlotActive = (s) => { const f = slotMins(s.from), t = slotMins(s.to); return nowIST >= f && nowIST < t; };

              return (
                <DemandSlides T={T} active={active} rateColor={rateColor} rateGlow={rateGlow}
                  cardBg={cardBg} cardBorder={cardBorder} dm={dm} slots={slots}
                  hasSchedule={hasSchedule} fmtTime={fmtTime} isSlotActive={isSlotActive}
                  tierData={tierData} />
              );
            })()}

            {isPastSeason ? (
              seasonDataLoading ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {[80, 120, 200].map((h, i) => <div key={i} style={{ height: h, borderRadius: RADIUS, background: T.ink(.05) }} />)}
                </div>
              ) : seasonData ? (
                <>
                  <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                    {[
                      { label: 'Total Earned', value: fmtINR(seasonData.totalConvertedPaise / 100), color: '#10b981' },
                      { label: 'Total Calls', value: (seasonData.calls?.total ?? 0).toLocaleString('en-IN'), color: '#6366f1' },
                      { label: 'Total Mins', value: fmtMins(seasonData.calls?.totalSecs || 0), color: '#0ea5e9' },
                    ].map(({ label, value, color }) => (
                      <StatTile key={label} T={T} label={label} value={value} color={color} size={18} pad="14px 10px" />
                    ))}
                  </div>
                  {seasonData.period && (
                    <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                      {[
                        { label: 'Audio Mins', value: `${Math.round(seasonData.period.audioMinutes)} mins`, color: SERIES[0].color },
                        { label: 'Video Mins', value: `${Math.round(seasonData.period.videoMinutes)} mins`, color: SERIES[1].color },
                        { label: 'Bonus Mins', value: `${Math.round(seasonData.period.bonusMinutes || 0)} mins`, color: '#f97316', icon: '🔥' },
                        { label: 'Peak Tier', value: seasonData.period.peakTier ? tierName(seasonData.period.peakTier) : '-', color: (seasonData.period.peakTier && tierColorOf(seasonData.period.peakTier)) || '#ec4899' },
                      ].map(({ label, value, color, icon }) => (
                        <StatTile key={label} T={T} label={label} value={value} color={color} icon={icon} size={14} pad="12px 6px" />
                      ))}
                    </div>
                  )}
                  <Card T={T} style={{ padding: 16, marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.head, fontFamily: FONT_HDG }}>
                          {seasonData.season ? `Season ${seasonData.season.number}` : 'Past Season'}
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: T.sub }}>{fmtINR(weekINR)} earned</p>
                      </div>
                      {bestDayVal > 0 && days[bestIdx] && (
                        <span style={{ padding: '4px 11px', borderRadius: 999, background: 'rgba(139,92,246,0.12)', color: '#8b5cf6', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' }}>
                          Best: {days[bestIdx].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} {fmtINR(bestDayVal)}
                        </span>
                      )}
                    </div>
                    <div style={{ background: T.inner, border: T.innerBorder, borderRadius: 14, padding: '12px 10px 6px' }}>
                      <WeeklyChart T={T} days={days} data={dailyData} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, marginTop: 10 }}>
                      {[SERIES[0], SERIES[1]].map(s => (
                        <div key={s.key} style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 800, color: T.sub }}>
                            <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />{s.label}
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: T.head }}>{fmtINR(weekBreakdown.find(x => x.key === s.key)?.value || 0)}</div>
                        </div>
                      ))}
                    </div>
                  </Card>
                </>
              ) : (
                <Card T={T} style={{ textAlign: 'center', padding: '40px 20px' }}>
                  <div style={{ fontSize: 13, color: T.sub }}>No data available for this season.</div>
                </Card>
              )
            ) : (
              <>
                {!payoutStatus && (
                  <Card T={T} style={{ marginBottom: 12, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ flex: 1, fontSize: 13, fontWeight: 700, color: '#d97706' }}>Couldn't load your payout and KYC status.</div>
                    <button onClick={loadDashboard}
                      style={{ flexShrink: 0, padding: '9px 14px', borderRadius: 50, border: 'none', cursor: 'pointer', background: T.accent, color: T.onAccent, fontSize: 12.5, fontWeight: 700, fontFamily: FONT }}>
                      Retry
                    </button>
                  </Card>
                )}

                <GoOnlineCard user={(() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })()} style={{ marginBottom: 12 }} />

                {payoutStatus && kyc !== 'verified' && (
                  <Card T={T} style={{ marginBottom: 12, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: kyc === 'rejected' ? '#ef4444' : kyc === 'pending' ? '#d97706' : T.head }}>
                        {kyc === 'pending' ? 'KYC under review' : kyc === 'rejected' ? 'KYC not approved' : 'Complete KYC to enable payouts'}
                      </div>
                      <div style={{ fontSize: 11.5, color: T.sub, marginTop: 2 }}>
                        {kyc === 'pending' ? 'Your verification is under review'
                          : kyc === 'rejected' ? (payoutStatus.kyc_note || 'Resubmit your PAN and Aadhaar details')
                          : 'Submit PAN + Aadhaar last 4 digits to unlock withdrawals'}
                      </div>
                    </div>
                    {kyc !== 'pending' && (
                      <button onClick={() => navigate('/coins')}
                        style={{ flexShrink: 0, padding: '9px 14px', borderRadius: 50, border: 'none', cursor: 'pointer', background: kyc === 'rejected' ? '#ef4444' : T.accent, color: kyc === 'rejected' ? '#fff' : T.onAccent, fontSize: 12.5, fontWeight: 700, fontFamily: FONT, whiteSpace: 'nowrap' }}>
                        {kyc === 'rejected' ? 'Resubmit' : 'Start KYC'}
                      </button>
                    )}
                  </Card>
                )}

                <div style={{ borderRadius: RADIUS, padding: 22, background: T.hero, border: T.heroBorder, boxShadow: T.heroShadow, marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                    <div>
                      <p style={{ margin: '0 0 8px', fontSize: 10, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: T.heroSub }}>Earnings wallet</p>
                      <div style={{ fontSize: 40, fontWeight: 900, color: T.heroText, lineHeight: 1, letterSpacing: '-0.04em', fontFamily: FONT_HDG }}>{fmtINR(walletINR)}</div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: canWithdraw ? '#10b981' : T.heroSub, marginTop: 8 }}>
                        {canWithdraw ? 'Available to withdraw' : (withdrawBlock || '')}
                      </div>
                      {pref === 'weekly' && kyc === 'verified' && (
                        <div style={{ marginTop: 8, fontSize: 11, color: T.heroSub }}>
                          Need money sooner?{' '}
                          <span onClick={() => navigate('/coins')} style={{ color: T.accent, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
                            Switch to daily payouts
                          </span>
                          {' '}(min ₹300)
                        </div>
                      )}
                    </div>
                    <button onClick={() => { if (canWithdraw) navigate('/coins'); else setWithdrawMsg(withdrawBlock); }}
                      aria-disabled={!canWithdraw}
                      style={{ padding: '12px 22px', borderRadius: 50, border: 'none', fontSize: 14, fontWeight: 700, fontFamily: FONT, whiteSpace: 'nowrap', background: T.dark ? '#059669' : '#10b981', color: '#fff', cursor: 'pointer', opacity: canWithdraw ? 1 : 0.9 }}>
                      Withdraw
                    </button>
                  </div>
                  <WithdrawBlockedModal message={!canWithdraw ? withdrawMsg : null} onClose={() => setWithdrawMsg(null)} />
                </div>

                <MinutesCard T={T} tierData={tierData} tierName={tierName} tierColorOf={tierColorOf}
                  chatWeekINR={weekBreakdown.find(s => s.key === 'chat')?.value || 0}
                  chatWeekMsgs={dailyData.reduce((s, d) => s + (d.chatMsgs || 0), 0)}
                  nextPayoutDate={payoutStatus?.next_payout_date}
                  payoutPref={pref}
                  onConverted={loadDashboard} />

                <ReferralNetworkCard T={T} network={network} />
                <TierCard T={T} tierData={tierData} />

                <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                  {periodCard('Today', callStats.today || 0, callStats.today_seconds, todayINR)}
                  {periodCard('Total Earnings', callStats.all_time || 0, callStats.all_time_seconds, (totalWithdrawnPaise || 0) / 100)}
                </div>

                <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                  {[
                    { label: 'Total Mins Earned', value: (() => { const m = Math.floor((callStats.all_time_seconds || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}mins` : `${m} mins`; })() },
                    { label: 'Lifetime Earnings', value: fmtK((totalWithdrawnPaise || 0) / 100) },
                    { label: 'Total Calls', value: (callStats.all_time ?? 0).toLocaleString('en-IN') },
                  ].map(({ label, value }) => (
                    <Card key={label} T={T} style={{ flex: 1, minWidth: 0, padding: '12px 8px', textAlign: 'center' }}>
                      <div style={{ fontSize: 17, fontWeight: 900, color: T.head, letterSpacing: '-0.02em' }}>{value}</div>
                      <div style={{ fontSize: 9.5, fontWeight: 800, color: T.sub, textTransform: 'uppercase', letterSpacing: '.07em', marginTop: 3 }}>{label}</div>
                    </Card>
                  ))}
                </div>

                <Card T={T} style={{ padding: 16, marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.head, fontFamily: FONT_HDG }}>{tierData?.season?.label || 'This season'}</h3>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: T.sub }}>{fmtINR(weekINR)} earned</p>
                    </div>
                    {bestDayVal > 0 && days[bestIdx] && (
                      <span style={{ padding: '4px 11px', borderRadius: 999, background: T.accentSoft, color: T.accent, fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' }}>
                        Best: {days[bestIdx].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} {fmtINR(bestDayVal)}
                      </span>
                    )}
                  </div>
                  <div style={{ background: T.inner, border: T.innerBorder, borderRadius: 14, padding: '12px 10px 6px' }}>
                    <WeeklyChart T={T} days={days} data={dailyData} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 10 }}>
                    {weekBreakdown.map(s => (
                      <div key={s.key} style={{ textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 800, color: T.sub }}>
                          <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />{s.label}
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 800, color: T.head }}>{fmtINR(s.value)}</div>
                      </div>
                    ))}
                  </div>
                  {(summary?.allTime?.messages_paise || 0) > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 11.5, color: T.sub }}>
                      <MessageCircle size={13} color="#14b8a6" />
                      Premium chat all-time: <strong style={{ color: T.head }}>{fmtINR(summary.allTime.messages_paise / 100)}</strong>
                    </div>
                  )}
                </Card>

                <RecentCalls T={T} calls={recentCalls} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
