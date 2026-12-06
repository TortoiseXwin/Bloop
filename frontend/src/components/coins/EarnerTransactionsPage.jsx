import React, { useState, useEffect, useCallback } from 'react';
import { walletAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';

const FONT = '"Inter", "Open Sans", sans-serif';
const FONT_HDG = '"Poppins", "SF Pro Display", -apple-system, sans-serif';
const PAGE_SIZE = 50;

function makeTheme(dark) {
  const ink = a => dark ? `rgba(250, 250, 249, ${a})` : `rgba(28, 25, 23, ${a})`;
  return dark ? {
    dark, ink,
    bg: '#0c0a09', card: '#1c1917', border: '1px solid rgba(255,255,255,.08)',
    head: '#fafaf9', sub: ink(.55), mute: ink(.38),
    inner: 'rgba(255,255,255,.04)', innerBorder: '1px solid rgba(255,255,255,.07)',
    accent: '#fbbf24', onAccent: '#1c1917',
    hero: 'linear-gradient(135deg, #1a1200 0%, #2a1f0a 100%)',
    heroText: '#fbbf24', heroSub: 'rgba(251,191,36,.65)',
    heroBorder: '1px solid rgba(251,191,36,0.2)',
  } : {
    dark, ink,
    bg: '#fdfaf3', card: '#ffffff', border: '1px solid rgba(161,98,7,0.14)',
    head: '#1c1917', sub: '#78716c', mute: '#a8a29e',
    inner: 'rgba(161,98,7,0.05)', innerBorder: '1px solid rgba(161,98,7,0.12)',
    accent: '#b45309', onAccent: '#ffffff',
    hero: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
    heroText: '#92400e', heroSub: '#b45309',
    heroBorder: '1px solid rgba(161,98,7,0.25)',
  };
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' +
    d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function statusBadge(t, T) {
  const status = t.status || 'completed';
  const map = {
    pending: { label: 'Pending', bg: 'rgba(251,191,36,0.15)', color: '#d97706' },
    completed: { label: 'Paid', bg: 'rgba(16,185,129,0.12)', color: '#059669' },
    failed: { label: 'Failed', bg: 'rgba(239,68,68,0.12)', color: '#ef4444' },
    cancelled: { label: 'Cancelled', bg: 'rgba(148,163,184,0.15)', color: '#64748b' },
  };
  const s = map[status] || map.completed;
  return (
    <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase',
      padding: '3px 8px', borderRadius: 99, background: s.bg, color: s.color }}>
      {s.label}
    </span>
  );
}

export default function EarnerTransactionsPage() {
  const { darkMode } = useTheme();
  const T = makeTheme(darkMode);

  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [totalWithdrawn, setTotalWithdrawn] = useState(0);

  const load = useCallback(async (off) => {
    setLoading(true);
    try {
      const r = await walletAPI.getHistory(PAGE_SIZE, off);
      const all = r.data?.history || [];
      const withdrawals = all.filter(t => t.reason === 'withdrawal');
      setTxns(prev => off === 0 ? withdrawals : [...prev, ...withdrawals]);
      setHasMore(all.length === PAGE_SIZE);
      setOffset(off + all.length);
      if (off === 0) {
        const total = withdrawals.reduce((s, t) => s + Math.abs(Number(t.change_inr ?? (t.change / 100))), 0);
        setTotalWithdrawn(total);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(0); }, [load]);

  return (
    <div style={{ background: T.bg, minHeight: '100vh', fontFamily: FONT }}>
      {/* Premium hero header */}
      <div style={{ background: T.hero, borderBottom: T.heroBorder, padding: '32px 20px 24px' }}>
        <div style={{ maxWidth: 700, margin: '0 auto' }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', color: T.heroSub, marginBottom: 6 }}>
            Wallet · Payouts
          </div>
          <div style={{ fontSize: 30, fontWeight: 900, color: T.heroText, fontFamily: FONT_HDG, letterSpacing: '-.03em', lineHeight: 1.1 }}>
            Withdrawal History
          </div>
          <div style={{ fontSize: 12, color: T.heroSub, marginTop: 6 }}>
            Every payout made to your bank account
          </div>
          {totalWithdrawn > 0 && (
            <div style={{ marginTop: 16, display: 'inline-flex', alignItems: 'baseline', gap: 6,
              padding: '8px 16px', borderRadius: 12,
              background: T.dark ? 'rgba(251,191,36,0.1)' : 'rgba(180,83,9,0.08)',
              border: T.dark ? '1px solid rgba(251,191,36,0.2)' : '1px solid rgba(180,83,9,0.15)' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: T.heroSub }}>Total withdrawn</span>
              <span style={{ fontSize: 20, fontWeight: 900, color: T.heroText, fontFamily: FONT_HDG, letterSpacing: '-.02em' }}>
                ₹{totalWithdrawn.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Skeleton */}
      <div style={{ maxWidth: 700, margin: '0 auto', padding: '8px 0 80px' }}>
        {loading && txns.length === 0 && (
          <div>
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', borderBottom: T.innerBorder }}>
                <div style={{ flex: 1 }}>
                  <div style={{ height: 13, width: '45%', borderRadius: 6, background: T.inner, marginBottom: 8 }} />
                  <div style={{ height: 10, width: '30%', borderRadius: 6, background: T.inner }} />
                </div>
                <div style={{ width: 70, height: 18, borderRadius: 6, background: T.inner }} />
              </div>
            ))}
          </div>
        )}

        {/* Error */}
        {error && txns.length === 0 && (
          <div style={{ textAlign: 'center', padding: '64px 24px' }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>⚠️</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.head }}>Couldn't load withdrawals</div>
            <button onClick={() => { setError(false); load(0); }}
              style={{ marginTop: 16, padding: '10px 24px', borderRadius: 50, border: 'none',
                background: T.accent, color: T.onAccent, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>
              Try again
            </button>
          </div>
        )}

        {/* Empty */}
        {!loading && !error && txns.length === 0 && (
          <div style={{ textAlign: 'center', padding: '64px 24px' }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>🏦</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: T.head }}>No withdrawals yet</div>
            <div style={{ fontSize: 12, color: T.sub, marginTop: 6, lineHeight: 1.6 }}>
              Once you withdraw earnings to your bank, <br />each payout will appear here.
            </div>
          </div>
        )}

        {/* List */}
        {txns.map((t, i) => {
          const amt = Math.abs(t.change_inr != null ? Number(t.change_inr) : (t.change || 0) / 100);
          return (
            <div key={t.id || i} style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: '14px 20px',
              borderBottom: i < txns.length - 1 ? T.innerBorder : 'none',
            }}>
              {/* Label + date */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: T.head }}>Bank Withdrawal</span>
                  {statusBadge(t, T)}
                </div>
                <div style={{ fontSize: 11, color: T.sub, marginTop: 3 }}>{fmtDate(t.created_at)}</div>
                {t.reference_id && (
                  <div style={{ fontSize: 10, color: T.mute, marginTop: 2, fontFamily: 'monospace' }}>Ref: {t.reference_id}</div>
                )}
              </div>

              {/* Amount */}
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 900, color: '#059669', letterSpacing: '-.02em' }}>
                  +₹{amt.toFixed(2)}
                </div>
                {t.balance_after_inr != null && (
                  <div style={{ fontSize: 10, color: T.mute, marginTop: 2 }}>bal ₹{Number(t.balance_after_inr).toFixed(2)}</div>
                )}
              </div>
            </div>
          );
        })}

        {/* Load more */}
        {!loading && !error && hasMore && txns.length > 0 && (
          <div style={{ padding: '20px', textAlign: 'center' }}>
            <button onClick={() => load(offset)}
              style={{ padding: '10px 28px', borderRadius: 50, border: `1px solid ${T.accent}`,
                background: 'transparent', color: T.accent, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>
              Load more
            </button>
          </div>
        )}
        {loading && txns.length > 0 && (
          <div style={{ padding: '16px', textAlign: 'center', fontSize: 13, color: T.mute }}>Loading...</div>
        )}
      </div>
    </div>
  );
}
