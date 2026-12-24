import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { coinsAPI, paymentsAPI } from '../../api';
import {
  ChevronLeft, ArrowUpRight, ArrowDownLeft, ShoppingCart,
  Gift, Star, Zap, RefreshCw, TrendingUp, CreditCard,
  Users, Eye, Receipt, ChevronDown, ChevronUp,
} from 'lucide-react';
import CoinIcon from '../shared/CoinIcon';
import { isEarnerGender } from '../../utils/genderAccent';

/* ── Filter tabs ───────────────────────────────────────────── */
const FILTERS = [
  { key: 'all',      label: 'All'       },
  { key: 'purchase', label: 'Purchased' },
  { key: 'earn',     label: 'Earned'    },
  { key: 'spend',    label: 'Spent'     },
];

/* ── Transaction type metadata ─────────────────────────────── */
const TYPE_META = {
  purchase:           { icon: ShoppingCart, color: '#8b5cf6', bg: 'rgba(139,92,246,0.1)', label: 'Coins Purchased',      positive: true  },
  earn:               { icon: TrendingUp,   color: '#10b981', bg: 'rgba(16,185,129,0.1)', label: 'Coins Earned',         positive: true  },
  daily_claim:        { icon: Gift,         color: '#f97316', bg: 'rgba(249,115,22,0.1)', label: 'Promo Coins',          positive: true  },
  promo_daily_claim:  { icon: Gift,         color: '#f97316', bg: 'rgba(249,115,22,0.1)', label: 'Promo Coins',          positive: true  },
  promo_expired:      { icon: Gift,         color: '#94a3b8', bg: 'rgba(148,163,184,0.1)', label: 'Promo Coins Expired', positive: false },
  phone_verify_trial: { icon: Gift,         color: '#f97316', bg: 'rgba(249,115,22,0.1)', label: 'Promotional Coins',    positive: true  },
  referral:           { icon: Users,        color: '#6366f1', bg: 'rgba(99,102,241,0.1)', label: 'Referral Bonus',       positive: true  },
  refer:              { icon: Users,        color: '#6366f1', bg: 'rgba(99,102,241,0.1)', label: 'Referral Bonus',       positive: true  },
  profile_complete:   { icon: Star,         color: '#f59e0b', bg: 'rgba(245,158,11,0.1)', label: 'Profile Bonus',        positive: true  },
  profile:            { icon: Star,         color: '#f59e0b', bg: 'rgba(245,158,11,0.1)', label: 'Profile Bonus',        positive: true  },
  comeback_reward:    { icon: TrendingUp,   color: '#10b981', bg: 'rgba(16,185,129,0.1)', label: 'Welcome Back',         positive: true  },
  gift_received:      { icon: Gift,         color: '#10b981', bg: 'rgba(16,185,129,0.1)', label: 'Gift Received',        positive: true  },
  spend:              { icon: Zap,          color: '#6366f1', bg: 'rgba(99,102,241,0.1)', label: 'Coins Spent',          positive: false },
  gift_sent:          { icon: Gift,         color: '#ec4899', bg: 'rgba(236,72,153,0.1)', label: 'Gift Sent',            positive: false },
  access:             { icon: Eye,          color: '#6366f1', bg: 'rgba(99,102,241,0.1)', label: 'Feature Access',       positive: false },
};

function getMeta(type, change) {
  if (!type) {
    return change > 0
      ? { icon: ArrowUpRight,  color: '#10b981', bg: 'rgba(16,185,129,0.1)', label: 'Credit', positive: true  }
      : { icon: ArrowDownLeft, color: '#ef4444', bg: 'rgba(239,68,68,0.1)',  label: 'Debit',  positive: false };
  }
  return TYPE_META[type] || (change > 0
    ? { icon: ArrowUpRight,  color: '#10b981', bg: 'rgba(16,185,129,0.1)', label: type, positive: true  }
    : { icon: ArrowDownLeft, color: '#ef4444', bg: 'rgba(239,68,68,0.1)',  label: type, positive: false });
}

function filterCategory(txn) {
  const r = (txn.reason || '').toLowerCase();
  const c = txn.change ?? txn.amount ?? 0;
  if (r.includes('purchase') || r.includes('razorpay') || r.includes('paddle')) return 'purchase';
  if (r.includes('promo_expired')) return 'spend';
  if (r.includes('spend') || r.includes('gift_sent') || r.includes('access') || c < 0) return 'spend';
  return 'earn';
}

/* ── Date grouping helpers ─────────────────────────────────── */
function sectionLabel(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();
  const diff = Math.floor((now - d) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString('en-IN', { weekday: 'long' });
  if (diff < 365) return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function groupByDate(txns) {
  const groups = {};
  txns.forEach(txn => {
    const key = new Date(txn.created_at || txn.timestamp || Date.now()).toDateString();
    if (!groups[key]) groups[key] = [];
    groups[key].push(txn);
  });
  return Object.entries(groups).map(([_, items]) => ({
    label: sectionLabel(items[0].created_at || items[0].timestamp),
    items,
  }));
}

function formatTime(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

/* ── Empty state ───────────────────────────────────────────── */
function EmptyState({ filter, darkMode, t }) {
  const label = filter === 'all' ? 'transactions' : FILTERS.find(f => f.key === filter)?.label.toLowerCase() || 'transactions';
  return (
    <div style={{
      padding: '56px 24px', textAlign: 'center',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14,
    }}>
      <div style={{
        width: 72, height: 72, borderRadius: 22,
        background: darkMode
          ? 'linear-gradient(145deg, rgba(134,235,34,0.14), rgba(134,235,34,0.08), rgba(134,235,34,0.04))'
          : 'linear-gradient(145deg, rgba(134,235,34,0.14), rgba(134,235,34,0.08), rgba(134,235,34,0.04))',
        border: `1.5px solid ${darkMode ? 'rgba(134,235,34,0.26)' : 'rgba(134,235,34,0.18)'}`,
        boxShadow: darkMode ? '0 6px 20px rgba(134,235,34,0.14)' : '0 6px 20px rgba(134,235,34,0.08)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <CoinIcon size={32} darkMode={darkMode} />
      </div>
      <div style={{ fontSize: 17, fontWeight: 800, color: t.text, fontFamily: 'var(--font-heading)', letterSpacing: '-0.3px' }}>
        No {label} yet
      </div>
      <div style={{ fontSize: 13, color: t.sub, lineHeight: 1.65, maxWidth: 260 }}>
        {filter === 'all'
          ? 'Your transaction history will appear here once you earn or spend coins.'
          : `No ${label} to show. Start ${filter === 'earn' ? 'earning' : filter === 'spend' ? 'spending' : 'purchasing'} coins!`}
      </div>
    </div>
  );
}

/* ── Transaction row ───────────────────────────────────────── */
function TxnRow({ txn, darkMode, t, isLast }) {
  const change = txn.change ?? txn.amount ?? 0;
  const meta = getMeta(txn.reason, change);
  const Icon = meta.icon;
  const desc = txn.description || txn.reason?.replace(/_/g, ' ') || meta.label;
  const time = formatTime(txn.created_at || txn.timestamp);
  const afterBal = txn.balance_after;

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 13,
      padding: '13px 16px',
      borderBottom: isLast ? 'none' : `1px solid ${t.border}`,
      transition: 'background 0.15s',
    }}>
      {/* Icon tile — gradient tint */}
      <div style={{
        width: 42, height: 42, borderRadius: 13, flexShrink: 0,
        background: `linear-gradient(145deg, ${meta.color}28, ${meta.color}14)`,
        border: `1.5px solid ${meta.color}30`,
        boxShadow: `0 2px 8px ${meta.color}18, inset 0 1px 0 rgba(255,255,255,0.12)`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: meta.color,
      }}>
        <Icon size={18} aria-hidden="true" />
      </div>

      {/* Label + time */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 13.5, fontWeight: 700, color: t.text,
          textTransform: 'capitalize',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          letterSpacing: '-0.01em',
        }}>
          {meta.label}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2.5 }}>
          {time && (
            <span style={{ fontSize: 11, color: t.sub, fontWeight: 500 }}>{time}</span>
          )}
          {afterBal != null && (
            <>
              <span style={{ fontSize: 10, color: t.muted }}>·</span>
              <span style={{ fontSize: 10, color: t.muted, fontWeight: 500 }}>
                Bal: {afterBal.toLocaleString()}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Amount */}
      <div style={{
        fontSize: 15.5, fontWeight: 800, flexShrink: 0, textAlign: 'right',
        color: meta.positive ? '#16a34a' : '#dc2626',
        fontFamily: 'var(--font-heading)',
        letterSpacing: '-0.02em',
      }}>
        {meta.positive ? '+' : ''}{change.toLocaleString()}
        <span style={{ fontSize: 10, fontWeight: 600, marginLeft: 2, opacity: 0.65 }}>🪙</span>
      </div>
    </div>
  );
}

/* ── Summary bar ───────────────────────────────────────────── */
function SummaryBar({ txns, darkMode, t }) {
  const earned = txns.filter(tx => (tx.change ?? tx.amount ?? 0) > 0).reduce((s, tx) => s + (tx.change ?? tx.amount ?? 0), 0);
  const spent = txns.filter(tx => (tx.change ?? tx.amount ?? 0) < 0).reduce((s, tx) => s + Math.abs(tx.change ?? tx.amount ?? 0), 0);
  const purchases = txns.filter(tx => filterCategory(tx) === 'purchase').length;

  return (
    <div style={{
      display: 'flex', gap: 8, padding: '14px 18px 6px', marginBottom: 2,
    }}>
      {[
        { label: 'Earned',    value: `+${earned.toLocaleString()}`, color: '#16a34a', glow: 'rgba(22,163,74,0.22)',  bg: 'rgba(22,163,74,0.10)',  border: 'rgba(22,163,74,0.22)'  },
        { label: 'Spent',     value: `-${spent.toLocaleString()}`,  color: '#dc2626', glow: 'rgba(220,38,38,0.18)',  bg: 'rgba(220,38,38,0.09)',  border: 'rgba(220,38,38,0.20)'  },
        { label: 'Purchases', value: purchases.toString(),          color: '#8b5cf6', glow: 'rgba(139,92,246,0.20)', bg: 'rgba(139,92,246,0.09)', border: 'rgba(139,92,246,0.22)' },
      ].map(({ label, value, color, glow, bg, border }) => (
        <div key={label} style={{
          flex: 1, padding: '11px 8px 10px', borderRadius: 14,
          background: bg,
          border: `1.5px solid ${border}`,
          boxShadow: `0 4px 18px ${glow}, inset 0 1px 0 rgba(255,255,255,0.10)`,
          textAlign: 'center',
          backdropFilter: 'blur(8px)',
        }}>
          <div style={{ fontSize: 15, fontWeight: 900, color, fontFamily: 'var(--font-heading)', letterSpacing: '-0.03em' }}>{value}</div>
          <div style={{ fontSize: 9, fontWeight: 700, color, opacity: 0.72, marginTop: 3, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
        </div>
      ))}
    </div>
  );
}

/* ── Razorpay receipt card ─────────────────────────────────── */
function RzpReceiptCard({ txn, darkMode, t }) {
  const [open, setOpen] = useState(false);
  const fmt = (d) => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const statusColor = txn.status === 'captured' ? '#16a34a' : txn.status === 'created' ? '#f59e0b' : '#94a3b8';

  return (
    <div style={{
      borderRadius: 14,
      background: darkMode ? 'rgba(139,92,246,0.07)' : 'rgba(139,92,246,0.04)',
      border: `1px solid ${darkMode ? 'rgba(139,92,246,0.20)' : 'rgba(139,92,246,0.15)'}`,
      marginBottom: 8, overflow: 'hidden',
    }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', padding: '13px 16px', display: 'flex', alignItems: 'center', gap: 12,
          background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left',
        }}
      >
        <div style={{
          width: 40, height: 40, borderRadius: 12, flexShrink: 0,
          background: 'rgba(139,92,246,0.12)', border: '1px solid rgba(139,92,246,0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Receipt size={18} color="#8b5cf6" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>{txn.packLabel || txn.packId || 'Coin Purchase'}</div>
          <div style={{ fontSize: 11, color: t.sub, marginTop: 2 }}>
            ₹{txn.amountINR?.toFixed(2)} · {txn.coinsCredited} coins · {fmt(txn.createdAt)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{
            fontSize: 10, fontWeight: 700, color: statusColor,
            background: `${statusColor}18`, padding: '2px 8px', borderRadius: 999,
          }}>
            {txn.status === 'captured' ? 'Paid' : txn.status === 'created' ? 'Pending' : txn.status}
          </span>
          {open ? <ChevronUp size={15} color={t.sub} /> : <ChevronDown size={15} color={t.sub} />}
        </div>
      </button>
      {open && (
        <div style={{ padding: '0 16px 14px', borderTop: `1px solid ${t.border}` }}>
          {[
            { label: 'Pack', value: txn.packLabel || txn.packId || '—' },
            { label: 'Amount (INR)', value: `₹${txn.amountINR?.toFixed(2)}` },
            { label: 'Coins Credited', value: `${txn.coinsCredited} coins` },
            { label: 'Status', value: txn.status === 'captured' ? 'Payment Captured' : txn.status === 'created' ? 'Awaiting Payment' : txn.status },
            { label: 'Order ID', value: txn.orderId || '—', mono: true },
            { label: 'Payment ID', value: txn.paymentId || '—', mono: true },
            { label: 'Initiated', value: fmt(txn.createdAt) },
            { label: 'Completed', value: txn.completedAt ? fmt(txn.completedAt) : '—' },
          ].map(({ label, value, mono }) => (
            <div key={label} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
              padding: '7px 0', borderBottom: `1px solid ${t.border}`,
            }}>
              <span style={{ fontSize: 11, color: t.sub, fontWeight: 500, flexShrink: 0, marginRight: 12 }}>{label}</span>
              <span style={{
                fontSize: mono ? 10 : 11, fontWeight: 700, color: t.text, textAlign: 'right',
                fontFamily: mono ? 'monospace' : 'inherit', wordBreak: 'break-all',
              }}>{value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Main page ─────────────────────────────────────────────── */
const PAGE_SIZE = 30;

export default function TransactionsPage() {
  const { darkMode } = useTheme();
  const navigate = useNavigate();

  // Payer guard — transactions history is earner-only
  const isEarner = (() => {
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      return isEarnerGender(u?.gender);
    } catch { return false; }
  })();

  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [hasMore, setHasMore] = useState(false);
  const [rzpTxns, setRzpTxns] = useState([]);
  const offsetRef = useRef(0);

  const t = darkMode ? {
    bg: '#0f0f1a',
    card: 'rgba(255,255,255,0.04)',
    border: 'rgba(255,255,255,0.08)',
    text: '#f1f5f9',
    sub: 'rgba(255,255,255,0.45)',
    muted: 'rgba(255,255,255,0.25)',
  } : {
    bg: '#f8f9fc',
    card: '#fff',
    border: 'rgba(0,0,0,0.07)',
    text: '#0f172a',
    sub: '#64748b',
    muted: '#94a3b8',
  };

  const fetchTxns = useCallback(async (reset = false) => {
    if (reset) {
      setLoading(true);
      offsetRef.current = 0;
      setTxns([]);
    } else {
      setLoadingMore(true);
    }
    setError('');
    try {
      const res = await coinsAPI.getHistory(PAGE_SIZE, offsetRef.current);
      const data = res.data?.transactions || res.data || [];
      const arr = Array.isArray(data) ? data : [];
      setTxns(prev => reset ? arr : [...prev, ...arr]);
      offsetRef.current += arr.length;
      setHasMore(arr.length === PAGE_SIZE);
    } catch {
      setError('Could not load transactions. Please try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (isEarner) { navigate('/coins', { replace: true }); return; }
    fetchTxns(true);
    paymentsAPI.razorpayHistory().then(r => setRzpTxns(r.data.transactions || [])).catch(() => {});
  }, [fetchTxns]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isEarner) return null;

  /* Filter client-side */
  const filtered = txns.filter(tx => {
    if (activeFilter === 'all') return true;
    return filterCategory(tx) === activeFilter;
  });

  const grouped = groupByDate(filtered);

  /* ── Skeleton loader ── */
  const SkeletonRow = () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 13, padding: '13px 16px', borderBottom: `1px solid ${t.border}` }}>
      <div style={{ width: 42, height: 42, borderRadius: 13, background: darkMode ? 'rgba(255,255,255,0.07)' : '#eef0f5', flexShrink: 0, animation: 'txn-pulse 1.4s ease-in-out infinite' }} />
      <div style={{ flex: 1 }}>
        <div style={{ width: '55%', height: 13, borderRadius: 7, background: darkMode ? 'rgba(255,255,255,0.07)' : '#eef0f5', marginBottom: 7, animation: 'txn-pulse 1.4s ease-in-out infinite' }} />
        <div style={{ width: '35%', height: 10, borderRadius: 5, background: darkMode ? 'rgba(255,255,255,0.05)' : '#f5f6fa', animation: 'txn-pulse 1.4s ease-in-out 0.2s infinite' }} />
      </div>
      <div style={{ width: 52, height: 16, borderRadius: 6, background: darkMode ? 'rgba(255,255,255,0.07)' : '#eef0f5', animation: 'txn-pulse 1.4s ease-in-out infinite' }} />
    </div>
  );

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', paddingBottom: 84, background: t.bg, minHeight: '100vh' }}>

      {/* ── Header ── */}
      <div style={{
        position: 'sticky', top: 'var(--nav-top-offset, 72px)', zIndex: 10,
        background: darkMode ? 'rgba(13,13,26,0.92)' : 'rgba(248,249,252,0.92)',
        backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)',
        borderBottom: `1px solid ${t.border}`,
        display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px',
      }}>
        <button
          onClick={() => navigate(-1)}
          style={{
            width: 36, height: 36, borderRadius: 11,
            border: `1px solid ${darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)'}`,
            background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.9)',
            boxShadow: darkMode ? 'none' : '0 2px 8px rgba(0,0,0,0.07)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: darkMode ? 'rgba(255,255,255,0.75)' : '#374151', flexShrink: 0,
          }}
          aria-label="Go back"
        >
          <ChevronLeft size={18} />
        </button>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: t.text, letterSpacing: '-0.4px', flex: 1, fontFamily: 'var(--font-heading)' }}>
          Transactions
        </h1>
        <button
          onClick={() => fetchTxns(true)}
          disabled={loading}
          style={{
            width: 36, height: 36, borderRadius: 11,
            border: `1px solid ${darkMode ? 'rgba(134,235,34,0.28)' : 'rgba(134,235,34,0.22)'}`,
            background: darkMode ? 'rgba(134,235,34,0.10)' : 'rgba(134,235,34,0.06)',
            boxShadow: darkMode ? '0 0 10px rgba(134,235,34,0.14)' : 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: loading ? 'not-allowed' : 'pointer',
            color: '#86EB22',
            opacity: loading ? 0.5 : 1,
          }}
          aria-label="Refresh"
        >
          <RefreshCw size={15} style={{ animation: loading ? 'txn-spin 1s linear infinite' : 'none' }} />
        </button>
      </div>

      {/* ── Summary bar (when data loaded) ── */}
      {!loading && txns.length > 0 && (
        <SummaryBar txns={txns} darkMode={darkMode} t={t} />
      )}

      {/* ── Filter tabs ── */}
      <div style={{ display: 'flex', gap: 6, padding: '12px 18px 4px', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {FILTERS.map(f => {
          const active = activeFilter === f.key;
          const count = f.key === 'all' ? txns.length : txns.filter(tx => filterCategory(tx) === f.key).length;
          return (
            <button
              key={f.key}
              onClick={() => setActiveFilter(f.key)}
              style={{
                padding: '7px 15px', borderRadius: 20,
                border: active ? '1.5px solid rgba(134,235,34,0.40)' : `1.5px solid ${t.border}`,
                cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700,
                whiteSpace: 'nowrap', flexShrink: 0,
                background: active
                  ? '#86EB22'
                  : (darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.8)'),
                color: active ? '#0a0a0a' : t.sub,
                boxShadow: active
                  ? '0 2px 10px rgba(134,235,34,0.28), inset 0 1px 0 rgba(255,255,255,0.25)'
                  : darkMode ? 'none' : '0 1px 4px rgba(0,0,0,0.06)',
                transition: 'all 0.18s',
              }}
            >
              {f.label}
              {!loading && count > 0 && (
                <span style={{
                  marginLeft: 5, fontSize: 10, fontWeight: 700,
                  opacity: active ? 0.85 : 0.60,
                }}>{count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── Error ── */}
      {error && (
        <div style={{
          margin: '14px 18px', padding: '11px 14px', borderRadius: 12,
          background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.18)',
          color: '#b91c1c', fontSize: 13, fontWeight: 600,
        }}>
          {error}
        </div>
      )}

      {/* ── Razorpay receipts (Purchased tab and All tab) ── */}
      {!loading && (activeFilter === 'all' || activeFilter === 'purchase') && rzpTxns.length > 0 && (
        <div style={{ padding: '14px 18px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Receipt size={13} color={t.muted} />
            <span style={{ fontSize: 11, fontWeight: 800, color: t.muted, textTransform: 'uppercase', letterSpacing: '0.09em' }}>
              Payment Receipts
            </span>
            <div style={{ flex: 1, height: 1, background: t.border }} />
          </div>
          {rzpTxns.map(r => <RzpReceiptCard key={r.id} txn={r} darkMode={darkMode} t={t} />)}
        </div>
      )}

      {/* ── Content ── */}
      <div style={{ padding: '12px 18px 0' }}>
        {loading ? (
          /* Skeleton */
          <div style={{
            borderRadius: 18, overflow: 'hidden',
            background: t.card,
            border: `1.5px solid ${t.border}`,
            boxShadow: darkMode ? '0 4px 24px rgba(0,0,0,0.3)' : '0 4px 20px rgba(0,0,0,0.07)',
          }}>
            {Array.from({ length: 8 }).map((_, i) => <SkeletonRow key={i} />)}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{
            borderRadius: 18, background: t.card,
            border: `1.5px solid ${t.border}`,
            boxShadow: darkMode ? '0 4px 24px rgba(0,0,0,0.3)' : '0 4px 20px rgba(0,0,0,0.07)',
          }}>
            <EmptyState filter={activeFilter} darkMode={darkMode} t={t} />
          </div>
        ) : (
          grouped.map(({ label, items }) => (
            <div key={label} style={{ marginBottom: 18 }}>
              {/* Date section header */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 9 }}>
                <span style={{
                  fontSize: 11, fontWeight: 800, color: t.muted,
                  textTransform: 'uppercase', letterSpacing: '0.09em', whiteSpace: 'nowrap',
                }}>{label}</span>
                <div style={{ flex: 1, height: 1, background: t.border }} />
                <span style={{ fontSize: 10, fontWeight: 600, color: t.muted }}>
                  {items.length} txn{items.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Premium card with rows */}
              <div style={{
                borderRadius: 18, overflow: 'hidden',
                background: t.card,
                border: `1.5px solid ${t.border}`,
                boxShadow: darkMode
                  ? '0 4px 24px rgba(0,0,0,0.30), inset 0 1px 0 rgba(255,255,255,0.04)'
                  : '0 4px 20px rgba(0,0,0,0.07), inset 0 1px 0 rgba(255,255,255,0.9)',
              }}>
                {items.map((txn, i) => (
                  <TxnRow
                    key={txn.id || `${txn.created_at}-${i}`}
                    txn={txn}
                    darkMode={darkMode}
                    t={t}
                    isLast={i === items.length - 1}
                  />
                ))}
              </div>
            </div>
          ))
        )}

        {/* ── Load more ── */}
        {!loading && hasMore && (
          <button
            onClick={() => fetchTxns(false)}
            disabled={loadingMore}
            style={{
              width: '100%', padding: '13px', borderRadius: 13, border: `1.5px solid ${t.border}`,
              background: t.card, color: t.sub, fontSize: 13, fontWeight: 700,
              cursor: loadingMore ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              marginTop: 8, transition: 'border-color 0.15s',
              opacity: loadingMore ? 0.6 : 1,
            }}
          >
            {loadingMore ? (
              <>
                <span style={{
                  width: 14, height: 14, borderRadius: '50%',
                  border: '2px solid rgba(99,102,241,0.3)', borderTopColor: '#6366f1',
                  display: 'inline-block', animation: 'txn-spin 0.7s linear infinite',
                }} />
                Loading…
              </>
            ) : (
              'Load older transactions'
            )}
          </button>
        )}

        {/* ── Buy coins CTA ── */}
        {!loading && (
          <button
            onClick={() => navigate('/buy-coins')}
            style={{
              width: '100%', padding: '14px', borderRadius: 13, border: 'none',
              background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 42%, #a855f7 76%, #c026d3 100%)',
              color: '#fff', fontSize: 14, fontWeight: 800,
              cursor: 'pointer', fontFamily: 'var(--font-heading)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              marginTop: 16, letterSpacing: '0.2px',
              boxShadow: '0 4px 20px rgba(99,102,241,0.35), inset 0 1px 0 rgba(255,255,255,0.15)',
            }}
          >
            <CoinIcon size={16} />
            Top Up Coins
          </button>
        )}
      </div>

      <style>{`
        @keyframes txn-spin  { to { transform: rotate(360deg); } }
        @keyframes txn-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }
        ::-webkit-scrollbar  { display: none; }
      `}</style>
    </div>
  );
}
