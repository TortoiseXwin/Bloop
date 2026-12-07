import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { useEarnerAvailability } from './useEarnerAvailability';
import GenderVerifyModal from '../coins/GenderVerifyModal';
import useDemandBoost from '../../hooks/useDemandBoost';

export default function GoOnlineCard({ user, className, style }) {
  const av = useEarnerAvailability();
  const { darkMode } = useTheme();
  const { boost } = useDemandBoost();
  const boosted = boost > 1;

  return (
    <>
      <style>{`
        @keyframes hpGoIn { from{opacity:0;transform:translateY(-6px)} to{opacity:1;transform:translateY(0)} }
        @keyframes hpGoLivePulse { 0%,100%{box-shadow:0 8px 24px rgba(16,185,129,0.35)} 50%{box-shadow:0 8px 32px rgba(16,185,129,0.6),0 0 0 7px rgba(16,185,129,0.12)} }
        @keyframes hpGoBoostPulse { 0%,100%{box-shadow:0 8px 24px rgba(239,68,68,0.35)} 50%{box-shadow:0 8px 32px rgba(249,115,22,0.6),0 0 0 7px rgba(249,115,22,0.14)} }
      `}</style>

      {!av.anyOn && !av.loading && (
        <section className={className} style={style}>
          <div
            style={{
              margin: 0,
              borderRadius: 16,
              position: 'relative',
              overflow: 'hidden',
              background: darkMode
                ? 'rgba(255,255,255,0.03)'
                : 'linear-gradient(135deg,#fffefb 55%,#f0fdf4 100%)',
              border: `1.5px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(16,185,129,0.2)'}`,
              boxShadow: darkMode ? 'none' : '0 2px 12px rgba(16,185,129,0.08)',
              animation: 'hpGoIn 0.25s ease both',
            }}
          >
            <div
              style={{
                position: 'absolute',
                right: 0,
                top: 0,
                bottom: 0,
                width: '42%',
                background: darkMode
                  ? 'linear-gradient(to left, rgba(16,185,129,0.07), transparent)'
                  : 'linear-gradient(to left, rgba(16,185,129,0.1), transparent)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                padding: '14px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                position: 'relative',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    letterSpacing: '-0.3px',
                    color: darkMode ? '#fff' : '#0f0f0f',
                  }}
                >
                  Go Live
                </div>
                <div
                  style={{
                    fontSize: 11,
                    marginTop: 2,
                    color: darkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.52)',
                    fontWeight: 400,
                  }}
                >
                  Tap to start receiving calls
                </div>
              </div>

              <button
                onClick={() => av.goOnline()}
                disabled={av.saving}
                aria-label={boosted ? `Go Online Now - $${boost} boost active` : undefined}
                style={{
                  position: 'relative',
                  padding: '12px 26px',
                  borderRadius: 50,
                  border: '1px solid rgba(255,255,255,0.15)',
                  flexShrink: 0,
                  background: boosted
                    ? 'linear-gradient(135deg,#f97316,#ef4444 60%,#dc2626)'
                    : 'linear-gradient(135deg,#10b981,#059669)',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  opacity: av.saving ? 0.6 : 1,
                  whiteSpace: 'nowrap',
                  letterSpacing: '-0.1px',
                  animation: av.saving
                    ? 'none'
                    : `${boosted ? 'hpGoBoostPulse' : 'hpGoLivePulse'} 2.2s ease-in-out infinite`,
                  boxShadow: '0 2px 8px rgba(220,38,38,0.35)',
                  border: '1px solid rgba(220,38,38,0.25)',
                  pointerEvents: 'none',
                }}
              >
                {av.saving ? 'Starting…' : 'Go Online Now'}
                
                {boosted && !av.saving && (
                  // Absolutely positioned so it never changes the button's size or its label.
                  <span
                    aria-hidden
                    style={{
                      position: 'absolute',
                      top: -9,
                      right: -4,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: '#fff',
                      color: '#dc2626',
                      fontSize: 10,
                      fontWeight: 900,
                      lineHeight: 1.3,
                      letterSpacing: '0.02em',
                      boxShadow: '0 2px 8px rgba(220,38,38,0.35)',
                      border: '1px solid rgba(220,38,38,0.25)',
                      pointerEvents: 'none',
                    }}
                  >
                    🔥
                    {boost}
                  </span>
                )}
              </button>
            </div>
          </div>
        </section>
      )}

      {/*
      {av.verifyOpen && (
        <GenderVerifyModal
          onClose={av.closeVerify}
          onVerified={av.markVerified}
          userEmail={user?.email}
        />
      )}
      */}
    </>
  );
}