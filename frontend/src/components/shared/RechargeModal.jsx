import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { coinsAPI } from '../../api';

const toSheetPack = (p) => ({
  id: p.id,
  coins: p.coins,
  price_inr: p.price_inr,
  bonus: p.bonus ?? 0,
  badge: p.popular ? 'popular' : p.bestValue ? 'best' : null,
});

export default function RechargeModal({ onClose, shortfall = 15 }) {
  const navigate = useNavigate();
  const [packs, setPacks] = useState([]);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let cancelled = false;
    coinsAPI
      .getPacks()
      .then((r) => {
        const list = (r?.data?.packs || []).map(toSheetPack).sort((a, b) => a.coins - b.coins);
        if (cancelled || !list.length) return;
        // Show up to 5 packs; prefer ones that cover the shortfall
        const fits = list.filter((p) => p.coins + p.bonus >= shortfall);
        const shown = fits.length >= 3 ? fits.slice(0, 5) : list.slice(0, 5);
        setPacks(shown);
        // Default select the middle pack (highlighted)
        setSelected(shown[Math.floor(shown.length / 2)]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shortfall]);

  const handleBuy = () => {
    onClose();
    navigate('/coins');
  };

  const popularIdx = packs.length >= 3 ? Math.floor(packs.length / 2) : packs.length - 1;

  return (
    <>
      <style>{`
        @keyframes rmSlideUp { from { transform: translateY(100%); } to { transform: none; } }
        @keyframes rmFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes rmPop { 0% { transform: scale(.92); opacity: 0; } 100% { transform: none; opacity: 1; } }
        .rm-packs::-webkit-scrollbar { display: none; }
      `}</style>

      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9100,
          background: 'rgba(0,0,0,0.55)',
          backdropFilter: 'blur(3px)',
          animation: 'rmFade .2s ease-out both',
        }}
      />

      {/* Sheet */}
      <div
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 9101,
          background: 'var(--bg-primary, #fff)',
          borderRadius: '24px 24px 0 0',
          padding: '8px 0 calc(28px + env(safe-area-inset-bottom, 0px))',
          maxWidth: 560,
          margin: '0 auto',
          animation: 'rmSlideUp 0.32s cubic-bezier(0.32,0.72,0,1)',
          boxShadow: '0 -4px 40px rgba(0,0,0,0.18)',
        }}
      >
        {/* Drag handle */}
        <div style={{ width: 40, height: 4, borderRadius: 2, background: 'rgba(0,0,0,0.12)', margin: '8px auto 20px' }} />

        {/* Header */}
        <div style={{ padding: '0 20px 20px' }}>
          <div style={{ fontSize: 24, marginBottom: 8 }}>🪙</div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 900,
              color: 'var(--text-primary, #1a1a2e)',
              fontFamily: 'var(--font-heading, Poppins, sans-serif)',
              marginBottom: 6,
            }}
          >
            Top up to keep connecting
          </div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              background: 'rgba(99,102,241,0.08)',
              color: '#6366f1',
              padding: '4px 10px',
              borderRadius: 999,
            }}
          >
            <span>⚡</span> {shortfall} coins needed to start this call
          </div>
        </div>

        {/* Packs - horizontally scrollable, 3 visible at a time */}
        <div
          className="rm-packs"
          style={{
            display: 'flex',
            gap: 10,
            overflowX: 'auto',
            scrollSnapType: 'x mandatory',
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            WebkitOverflowScrolling: 'touch',
            padding: '8px 20px 12px',
          }}
        >
          {packs.map((pack, i) => {
            const isSelected = selected?.id === pack.id;
            const isPopular = i === popularIdx;
            const total = pack.coins + pack.bonus;
            return (
              <button
                key={pack.id}
                onClick={() => setSelected(pack)}
                style={{
                  flexShrink: 0,
                  width: 'calc(33.33% - 8px)',
                  scrollSnapAlign: 'start',
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '20px 8px 14px',
                  borderRadius: 18,
                  border: `2px solid ${isSelected ? '#6366f1' : isPopular ? 'rgba(99,102,241,0.4)' : 'rgba(0,0,0,0.08)'}`,
                  background: isSelected
                    ? 'rgba(99,102,241,0.07)'
                    : isPopular
                    ? 'rgba(99,102,241,0.04)'
                    : 'var(--bg-card, #f8fafc)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  transform: isSelected ? 'translateY(-2px)' : 'none',
                  transition: 'border-color .15s, transform .15s, background .15s',
                  boxShadow: isPopular ? '0 0 0 1px rgba(99,102,241,0.15)' : 'none',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                {isPopular && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -10,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      padding: '2px 10px',
                      borderRadius: 999,
                      background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                      color: '#fff',
                      fontSize: 9,
                      fontWeight: 900,
                      letterSpacing: '0.07em',
                      textTransform: 'uppercase',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Popular
                  </span>
                )}

                {/* Coin icon */}
                <span style={{ fontSize: 22, marginBottom: 4 }}>🪙</span>
                <span
                  style={{
                    fontSize: 20,
                    fontWeight: 900,
                    lineHeight: 1,
                    letterSpacing: '-0.03em',
                    fontVariantNumeric: 'tabular-nums',
                    color: isSelected || isPopular ? '#6366f1' : 'var(--text-primary, #1a1a2e)',
                    fontFamily: 'var(--font-heading, Poppins, sans-serif)',
                  }}
                >
                  {total.toLocaleString()}
                </span>
                <span style={{ fontSize: 10, fontWeight: 700, color: 'rgba(0,0,0,0.4)', marginTop: 2 }}>coins</span>
                {pack.bonus > 0 && (
                  <span
                    style={{
                      marginTop: 4,
                      fontSize: 9,
                      fontWeight: 800,
                      color: '#16a34a',
                      background: 'rgba(22,163,74,0.1)',
                      padding: '2px 6px',
                      borderRadius: 999,
                    }}
                  >
                    +{pack.bonus} bonus
                  </span>
                )}
                <span style={{ width: '55%', height: 1, background: 'rgba(0,0,0,0.08)', margin: '10px 0 8px' }} />
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 900,
                    color: isSelected || isPopular ? '#6366f1' : 'var(--text-primary, #1a1a2e)',
                    fontFamily: 'var(--font-heading, Poppins, sans-serif)',
                  }}
                >
                  ₹{pack.price_inr}
                </span>
              </button>
            );
          })}
        </div>

        {/* Scroll hint dots */}
        {packs.length > 3 && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 5, marginBottom: 16 }}>
            {packs.map((_, i) => (
              <span
                key={i}
                style={{
                  width: selected && packs.indexOf(selected) === i ? 16 : 5,
                  height: 5,
                  borderRadius: 3,
                  background: selected && packs.indexOf(selected) === i ? '#6366f1' : 'rgba(99,102,241,0.25)',
                  transition: 'width .2s, background .2s',
                }}
              />
            ))}
          </div>
        )}

        {/* CTA */}
        <div style={{ padding: '0 20px' }}>
          <button
            onClick={handleBuy}
            style={{
              width: '100%',
              padding: '16px',
              borderRadius: 999,
              border: 'none',
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              color: '#fff',
              fontSize: 15,
              fontWeight: 800,
              cursor: 'pointer',
              fontFamily: 'var(--font-heading, Poppins, sans-serif)',
              boxShadow: '0 6px 20px rgba(99,102,241,0.35)',
              transition: 'opacity 0.15s',
            }}
          >
            {selected
              ? `Buy ${(selected.coins + selected.bonus).toLocaleString()} Coins - ₹${selected.price_inr}`
              : 'Open Coin Shop'}
          </button>
        </div>
      </div>
    </>
  );
}
