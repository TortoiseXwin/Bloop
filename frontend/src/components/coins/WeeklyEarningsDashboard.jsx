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

// ─── earnerUtils ───

const FONT     = "'Inter','Open Sans',sans-serif";
const FONT_HDG = "'Poppins','SF Pro Display',-apple-system,sans-serif";
const RADIUS   = 18;

const SERIES = [
  { key: 'audio',    label: 'Audio',    color: '#f59e0b' },
  { key: 'video',    label: 'Video',    color: '#8b5cf6' },
  { key: 'chat',     label: 'Chat',     color: '#14b8a6' },
  { key: 'referral', label: 'Referral', color: '#94a3b8' },
];

const GOLD = '#d4a24c';
const r1 = n => Math.round((Number(n) || 0) * 10) / 10;

function fmtINR(v) { return `₹${Math.round(v || 0).toLocaleString('en-IN')}`; }
function fmtPaise(v) { return `₹${(v / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function fmtK(v) {
  if (v >= 100_000) return `₹${(v / 100_000).toFixed(1)}L`;
  if (v >= 1_000)   return `₹${(v / 1_000).toFixed(1)}k`;
  return fmtINR(v);
}
function fmtMins(secs) { const m = Math.floor((secs || 0) / 60); return m >= 60 ? `${Math.floor(m/60)}h ${m%60}mins` : `${m} mins`; }
function fmtDur(secs) {
  if (!secs) return '—';
  const m = Math.floor(secs / 60), s = secs % 60;
  return m > 0 ? `${m}mins ${s}s` : `${s}s`;
}
function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60)    return 'just now';
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
const istKey = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
function getLast7Days() {
  const out = [];
  for (let i = 6; i >= 0; i--) out.push(new Date(Date.now() - i * 86400000));
  return out;
}

// ─── earnerDashboardTheme ───

function makeTheme(dark) {
  const ink = a => dark ? `rgba(250,250,249,${a})` : `rgba(28,25,23,${a})`;
  return dark ? {
    dark, ink,
    bg: '#0c0a09', card: '#1c1917', border: '1px solid rgba(255,255,255,.08)', shadow: 'none',
    head: '#fafaf9', val: '#ffffff', sub: ink(.55), mute: ink(.38),
    inner: 'rgba(255,255,255,.04)', innerBorder: '1px solid rgba(255,255,255,.07)',
    accent: '#fbbf24', onAccent: '#1c1917', accentSoft: 'rgba(251,191,36,.12)',
    hero: 'linear-gradient(135deg,#1c1917,#292524)', heroBorder: '1px solid rgba(202,138,4,0.55)',
    heroShadow: '0 10px 30px rgba(202,138,4,.15)', heroText: '#fbbf24', heroSub: 'rgba(251,191,36,.7)',
    headerBg: 'rgba(12,10,9,0.92)',
  } : {
    dark, ink,
    bg: '#fdfaf3', card: '#ffffff', border: '1px solid rgba(161,98,7,0.14)', shadow: '0 2px 12px rgba(120,53,15,0.06)',
    head: '#1c1917', val: '#1c1917', sub: '#78716c', mute: '#a8a29e',
    inner: 'rgba(161,98,7,0.05)', innerBorder: '1px solid rgba(161,98,7,0.12)',
    accent: '#b45309', onAccent: '#ffffff', accentSoft: 'rgba(180,83,9,.10)',
    hero: 'linear-gradient(135deg,#fffbeb,#fef3c7)', heroBorder: '1px solid rgba(161,98,7,0.3)',
    heroShadow: 'inset 0 1px 0 rgba(255,255,255,.8), 0 4px 18px rgba(161,98,7,.10)', heroText: '#92400e', heroSub: '#b45309',
    headerBg: 'rgba(253,250,243,0.95)',
  };
}

// ─── EarnerSharedComponents ───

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
  return <p style={{ margin: 0, fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: T.sub, ...style }}>{children}</p>;
}

function StatTile({ T, label, value, color, icon, size = 15, pad = '12px 8px' }) {
  return (
    <div style={{ flex: 1, minWidth: 0, padding: pad, textAlign: 'center', position: 'relative', overflow: 'hidden', borderRadius: 14,
      background: `linear-gradient(180deg,${color}${T.dark ? '24' : '1a'},${color}08)`, border: `1px solid ${color}${T.dark ? '40' : '33'}` }}>
      <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: color }} />
      <div style={{ fontSize: size, fontWeight: 900, color, letterSpacing: '-.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{icon ? `${icon} ` : ''}{value}</div>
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
