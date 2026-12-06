import React, { useEffect, useMemo, useRef, useState } from 'react';
import { coinsAPI } from '../../api';
import { useCoinPurchase } from '../../hooks/useCoinPurchase';

const TARGET_MINUTES = [10, 30, 60];

function pickPacks(packs, rate) {
  if (!rate || !packs.length) return [];
  const sorted = [...packs].filter(p => p.coins > 0).sort((a, b) => a.coins - b.coins);
  const chosen = [];
  for (const mins of TARGET_MINUTES) {
    const p = sorted.find(x => x.coins >= mins * rate && !chosen.includes(x));
    if (p) chosen.push(p);
  }
  if (!chosen.length && sorted.length) chosen.push(sorted[sorted.length - 1]);
  return chosen;
}

const STYLES = `
@keyframes ictuUp { from { transform: translateY(100%) } to { transform: none } }
@keyframes ictuFade { from { opacity: 0 } to { opacity: 1 } }
@keyframes ictuBlink { 0%, 100% { opacity: 1 } 50% { opacity: 35% } }
@keyframes ictuPop { from { transform: scale(.85); opacity: 0 } to { transform: none; opacity: 1 } }
@keyframes ictuSpin { to { transform: rotate(360deg) } }
.ictu-packs::-webkit-scrollbar { display: none }
`;

export default function InCallTopUpSheet({
  open,
  onClose,
  rateCoinsPerMin,
  secondsLeft,
  darkMode,
  zIndex = 10050,
}) {
  const { buyPack, purchasing } = useCoinPurchase();
  const [packs, setPacks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [selId, setSelId] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setDone('');
    if (packs.length) return;
    setLoading(true);
    coinsAPI
      .getPacks()
      .then((r) => setPacks(r.data?.packs || []))
      .catch(() => setError('Could not load coin packs.'))
      .finally(() => setLoading(false));
  }, [open, packs.length]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Auto-close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const recommended = useMemo(
    () => pickPacks(packs, rateCoinsPerMin),
    [packs, rateCoinsPerMin]
  );

  const handleBuy = async (pack) => {
    setError('');
    setDone('');
    setSelId(pack.id);
    try {
      await buyPack(pack);
      setDone('Coins added!');
    } catch (e) {
      setError(e?.message || 'Purchase failed.');
    } finally {
      setSelId(null);
    }
  };

  if (!open) return null;

  return (
    <>
      <style>{STYLES}</style>
      <div
        onClick={() => onCloseRef.current?.()}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.55)',
          zIndex: zIndex - 1,
          animation: 'ictuFade .18s ease-out both',
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex,
          background: darkMode ? '#111' : '#fff',
          color: darkMode ? '#fff' : '#111',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          padding: '14px 16px calc(14px + env(safe-area-inset-bottom))',
          boxShadow: '0 -8px 24px rgba(0,0,0,0.25)',
          animation: 'ictuUp .22s ease-out both',
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 16 }}>Top up coins</div>
          <button
            onClick={() => onCloseRef.current?.()}
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              fontSize: 20,
              cursor: 'pointer',
            }}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {rateCoinsPerMin ? (
          <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 10 }}>
            {Math.ceil(secondsLeft / 60)} min left · {rateCoinsPerMin} coins/min
          </div>
        ) : null}

        {loading && (
          <div style={{ padding: 24, textAlign: 'center', animation: 'ictuBlink 1.2s ease-in-out infinite' }}>
            Loading packs…
          </div>
        )}

        {error && <div style={{ color: '#e5484d', padding: '8px 0' }}>{error}</div>}
        {done && <div style={{ color: '#30a46c', padding: '8px 0' }}>{done}</div>}

        {!loading && !packs.length && (
          <div style={{ padding: 24, textAlign: 'center', opacity: 0.7 }}>
            No packs available right now.
          </div>
        )}

        <div
          className="ictu-packs"
          style={{
            display: 'flex',
            gap: 10,
            overflowX: 'auto',
            padding: '4px 2px',
            margin: '0 -2px',
          }}
        >
          {packs.map((p) => {
            const isSel = selId === p.id;
            const isRec = recommended.some((r) => r.id === p.id);
            const isPopular = p.popular;
            return (
              <button
                key={p.id}
                disabled={purchasing || isSel}
                onClick={() => handleBuy(p)}
                style={{
                  position: 'relative',
                  minWidth: 110,
                  padding: '12px 10px',
                  borderRadius: 14,
                  border: `1px solid ${isSel ? 'var(--accent, #0b6c6f)' : darkMode ? '#333' : '#e5e5e5'}`,
                  background: darkMode ? '#1a1a1a' : '#fafafa',
                  color: 'inherit',
                  cursor: purchasing ? 'wait' : 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                  transition: 'transform .15s, box-shadow .15s',
                  transform: isSel ? 'scale(0.97)' : 'none',
                  animation: 'ictuPop .18s ease-out both',
                }}
              >
                {(isRec || isPopular) && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -8,
                      right: -6,
                      fontSize: 10,
                      background: '#ffb224',
                      color: '#111',
                      padding: '2px 6px',
                      borderRadius: 999,
                      fontWeight: 700,
                    }}
                  >
                    {isPopular ? 'Popular' : 'Best value'}
                  </span>
                )}
                <span style={{ fontSize: 18, fontWeight: 800 }}>{p.coins}</span>
                <span style={{ fontSize: 11, opacity: 0.7 }}>coins</span>
                <span style={{ fontSize: 12, fontWeight: 600 }}>{p.price_display || `$${p.price}`}</span>
                {isSel && <span style={{ fontSize: 10, opacity: 0.7 }}>Processing…</span>}
              </button>
            );
          })}
        </div>

        <div style={{ fontSize: 11, opacity: 0.6, marginTop: 10, textAlign: 'center' }}>
          You must be logged in to purchase.
        </div>
      </div>
    </>
  );
}