import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

const OFFER_DURATION_SECS = 10 * 60; // 10-minute flash sale

function getSecsLeft() {
  const stored = sessionStorage.getItem('offer_end_epoch');
  if (stored) return Math.max(0, Math.floor((parseInt(stored) - Date.now()) / 1000));
  const end = Date.now() + OFFER_DURATION_SECS * 1000;
  sessionStorage.setItem('offer_end_epoch', String(end));
  return OFFER_DURATION_SECS;
}

// Best value example pack for the offer preview
const EXAMPLE = { label: '2,800 + 500 bonus', coins: 3300, mrp: 999, offer: 599, save: 400 };

export default function OfferModal({ onClose, trigger = 'value_moment', deficitCoins = 0 }) {
  const navigate = useNavigate();
  const [secsLeft, setSecsLeft] = useState(getSecsLeft);
  const intervalRef = useRef(null);

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setSecsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(intervalRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(intervalRef.current);
  }, []);

  const mm = Math.floor(secsLeft / 60).toString().padStart(2, '0');
  const ss = (secsLeft % 60).toString().padStart(2, '0');

  const isContextual = trigger === 'coin_shortage';
  const headlinePercent = '40%';
  const headlineTitle = isContextual ? `You're ${deficitCoins} coins short` : 'Off All Packs';
  const supportingLine = isContextual
    ? `Get ${EXAMPLE.label} and continue instantly.`
    : `e.g. ${EXAMPLE.label} coins — ₹${EXAMPLE.offer.toLocaleString()} (save ₹${EXAMPLE.save})`;

  const handleClose = () => {
    onClose?.('dismiss');
  };

  const handleViewPacks = () => {
    onClose?.('cta_view_packs');
    navigate('/buy-coins');
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9200,
        background: 'rgba(0,0,0,0.78)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
      onClick={handleClose}
    >
      <div
        style={{
          background: '#070F23',
          border: '1px solid rgba(200,144,42,0.22)',
          borderRadius: 24,
          width: '100%',
          maxWidth: 360,
          overflow: 'hidden',
          boxShadow: '0 32px 96px rgba(0,0,0,0.8), 0 0 0 1px rgba(200,144,42,0.1)',
          animation: 'popIn 0.35s cubic-bezier(0.34,1.56,0.64,1)',
          position: 'relative',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Gold top bar with burn fill */}
        <div
          style={{
            height: 3,
            background: 'linear-gradient(90deg, #7A4D12, #C8902A 55%, #ECC060)',
            boxShadow: '0 0 12px rgba(200,144,42,0.5)',
          }}
        />

        <div style={{ padding: '22px 24px 26px' }}>
          {/* Close */}
          <button
            onClick={handleClose}
            aria-label="Close offer"
            style={{
              position: 'absolute',
              top: 16,
              right: 16,
              width: 30,
              height: 30,
              borderRadius: '50%',
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: 'rgba(255,255,255,0.45)',
              fontSize: 12,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.15s, color 0.15s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.1)';
              e.currentTarget.style.color = '#fff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
              e.currentTarget.style.color = 'rgba(255,255,255,0.45)';
            }}
          >
            ✕
          </button>

          {/* Header row: eyebrow + timer */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                letterSpacing: '0.15em',
                textTransform: 'uppercase',
                color: '#C8902A',
              }}
            >
              {isContextual ? 'Top-Up Offer' : 'Flash Sale'}
            </span>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(200,144,42,0.1)',
                border: '1px solid rgba(200,144,42,0.22)',
                borderRadius: 100,
                padding: '4px 10px',
              }}
            >
              <span style={{ fontSize: 10, color: 'rgba(200,144,42,0.7)', fontWeight: 600 }}>Ends in</span>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#C8902A',
                  fontVariantNumeric: 'tabular-nums',
                  letterSpacing: '0.04em',
                  animation: secsLeft <= 60 ? 'blink 0.85s ease-in-out infinite alternate' : 'none',
                }}
              >
                {mm}:{ss}
              </span>
            </div>
          </div>

          {/* Hero */}
          <div style={{ marginBottom: 8 }}>
            <div
              style={{
                fontSize: 88,
                fontWeight: 800,
                letterSpacing: '-5px',
                color: '#C8902A',
                lineHeight: 1,
              }}
            >
              {headlinePercent}
            </div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 700,
                letterSpacing: '-0.5px',
                color: '#EDE9E0',
                marginBottom: 8,
              }}
            >
              {headlineTitle}
            </div>
            <div style={{ fontSize: 13, color: 'rgba(237,233,224,0.32)', lineHeight: 1.45 }}>
              {supportingLine}
              {!isContextual && (
                <>
                  <br />
                  <span style={{ textDecoration: 'line-through' }}>₹{EXAMPLE.mrp}</span>
                  &nbsp; save <span style={{ color: '#35C98A', fontWeight: 700 }}>₹{EXAMPLE.save}</span>
                </>
              )}
            </div>
          </div>

          {/* CTA */}
          <button
            onClick={handleViewPacks}
            style={{
              width: '100%',
              padding: 16,
              marginTop: 24,
              borderRadius: 14,
              border: 'none',
              background: '#C8902A',
              color: '#060A12',
              fontSize: 15,
              fontWeight: 700,
              cursor: 'pointer',
              letterSpacing: '-0.2px',
              WebkitFontSmoothing: 'antialiased',
              transition: 'background 0.15s, transform 0.12s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#D9A43C';
              e.currentTarget.style.transform = 'translateY(-1px)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = '#C8902A';
              e.currentTarget.style.transform = 'none';
            }}
          >
            {isContextual ? 'Top Up and Continue' : 'View All Packs'}
          </button>

          <p
            style={{
              textAlign: 'center',
              marginTop: 12,
              fontSize: 11,
              color: 'rgba(237,233,224,0.2)',
              fontWeight: 500,
            }}
          >
            <strong style={{ color: 'rgba(237,233,224,0.35)', fontWeight: 600 }}>Full price</strong> returns after offer
            ends
          </p>
        </div>
      </div>

      <style>{`
        @keyframes popIn {
          from { transform: scale(0.88); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
        @keyframes blink { from { opacity: 0.4; } to { opacity: 1; } }
      `}</style>
    </div>
  );
}
