import React, { useEffect, useState } from 'react';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';

const RECONNECT_BANNER_DELAY_MS = 4000;

function isEarner() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    return u?.gender === 'female' || u?.gender === 'woman';
  } catch {
    return false;
  }
}

export default function OfflineBanner() {
  const { isOnline } = useNetworkStatus();
  const [socketDown, setSocketDown] = useState(false);
  const [serverError, setServerError] = useState(null); // { status }

  useEffect(() => {
    let timer = null;
    const loggedIn = () => {
      try {
        return !!localStorage.getItem('user');
      } catch {
        return false;
      }
    };
    const onDown = (e) => {
      if (e.detail === 'io client disconnect' || !loggedIn()) return;
      clearTimeout(timer);
      timer = setTimeout(() => setSocketDown(true), RECONNECT_BANNER_DELAY_MS);
    };
    const onUp = () => {
      clearTimeout(timer);
      setSocketDown(false);
    };
    window.addEventListener('bloop:socket-disconnected', onDown);
    window.addEventListener('bloop:socket-connected', onUp);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('bloop:socket-disconnected', onDown);
      window.removeEventListener('bloop:socket-connected', onUp);
    };
  }, []);

  useEffect(() => {
    const onServerError = (e) => setServerError(e.detail);
    const onServerBack = () => setServerError(null);
    window.addEventListener('bloop:server-error', onServerError);
    window.addEventListener('bloop:socket-connected', onServerBack);
    return () => {
      window.removeEventListener('bloop:server-error', onServerError);
      window.removeEventListener('bloop:socket-connected', onServerBack);
    };
  }, []);

  const earner = isEarner();

  // Top strip: offline or socket down
  let stripCfg = null;
  if (!isOnline) {
    stripCfg = {
      bg: '#111827',
      icon: (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <line x1="1" y1="1" x2="23" y2="23" />
          <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
          <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
          <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
          <line x1="12" y1="20" x2="12.01" y2="20" />
        </svg>
      ),
      title: earner ? "You're offline — callers can't reach you" : "You're offline",
      sub: 'Check your connection',
    };
  } else if (socketDown) {
    stripCfg = {
      bg: '#1c1917',
      icon: (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
        </svg>
      ),
      title: earner ? "You've been paused — callers can't reach you right now" : 'Connection lost',
      sub: 'Reconnecting...',
      pulse: true,
    };
  }

  // Bottom popup: server/backend error
  const showPopup = !!serverError;
  const isNetworkError = serverError?.status === 0;
  const is5xx = serverError?.status >= 500;

  return (
    <>
      <style>{`
        @keyframes ob-pulse { 0%, 100% { opacity: 1 } 50% { opacity: 0.55 } }
        @keyframes ob-fade-in { from { opacity: 0 } to { opacity: 1 } }
        @keyframes ob-rise { from { opacity: 0; transform: translateY(32px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes ob-orbit {
          0% { transform: rotate(0deg) translateX(68px) rotate(0deg); }
          100% { transform: rotate(360deg) translateX(68px) rotate(-360deg); }
        }
        @keyframes ob-orbit2 {
          0% { transform: rotate(220deg) translateX(52px) rotate(-220deg); }
          100% { transform: rotate(580deg) translateX(52px) rotate(-580deg); }
        }
        @keyframes ob-breath { 0%, 100% { opacity: 0.4; transform: scale(1) } 50% { opacity: 0.9; transform: scale(1.06) } }
        @keyframes ob-glow-drift {
          0%, 100% { transform: translateX(-50%) translateY(0); opacity: 0.6; }
          50% { transform: translateX(-50%) translateY(-20px); opacity: 1; }
        }
        @keyframes ob-spin-slow { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
        @keyframes ob-counter-spin { from { transform: rotate(0deg) } to { transform: rotate(-360deg) } }
        @keyframes ob-dot-pulse {
          0%, 100% { box-shadow: 0 0 6px 2px rgba(139,92,246,0.5) }
          50% { box-shadow: 0 0 14px 4px rgba(139,92,246,0.9) }
        }
      `}</style>

      {/* Top strip */}
      {stripCfg && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 99999,
            background: stripCfg.bg,
            borderBottom: '1px solid rgba(255,255,255,0.06)',
            color: '#f9fafb',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: '9px 16px',
            boxShadow: '0 2px 16px rgba(0,0,0,0.5)',
            fontFamily: '"Inter", system-ui, sans-serif',
            animation: stripCfg.pulse ? 'ob-pulse 2s ease-in-out infinite' : undefined,
          }}
        >
          <span style={{ flexShrink: 0, opacity: 0.85 }}>{stripCfg.icon}</span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.01em' }}>{stripCfg.title}</span>
            <span style={{ fontSize: 11, opacity: 0.55, fontWeight: 500 }}>{stripCfg.sub}</span>
          </span>
        </div>
      )}

      {/* Full-page overlay for backend/server errors */}
      {showPopup && (
        <div
          role="alertdialog"
          aria-label="Service unavailable"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99998,
            background: '#050609',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '32px 24px',
            fontFamily: '"Inter", system-ui, sans-serif',
            animation: 'ob-fade-in 0.6s cubic-bezier(0.22,1,0.36,1)',
            overflow: 'hidden',
          }}
        >
          {/* Deep background glow centered behind icon */}
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            <div
              style={{
                position: 'absolute',
                top: '30%',
                left: '50%',
                transform: 'translateX(-50%) translateY(-50%)',
                width: 600,
                height: 600,
                borderRadius: '50%',
                background:
                  'radial-gradient(circle, rgba(99,102,241,0.13) 0%, rgba(139,92,246,0.06) 40%, transparent 70%)',
                animation: 'ob-glow-drift 6s ease-in-out infinite',
              }}
            />
            <div
              style={{
                position: 'absolute',
                bottom: '5%',
                right: '15%',
                width: 220,
                height: 220,
                borderRadius: '50%',
                background: 'radial-gradient(circle, rgba(236,72,153,0.05) 0%, transparent 70%)',
              }}
            />
          </div>

          {/* Icon assembly */}
          <div
            style={{
              position: 'relative',
              width: 140,
              height: 140,
              marginBottom: 52,
              animation: 'ob-rise 0.7s cubic-bezier(0.22,1,0.36,1) 0.1s both',
            }}
          >
            {/* Outer dashed ring slow spin */}
            <svg
              style={{ position: 'absolute', inset: 0, animation: 'ob-spin-slow 18s linear infinite' }}
              width="140"
              height="140"
              viewBox="0 0 140 140"
              fill="none"
            >
              <circle
                cx="70"
                cy="70"
                r="64"
                stroke="rgba(99,102,241,0.18)"
                strokeWidth="1"
                strokeDasharray="4 8"
              />
            </svg>

            {/* Inner solid ring counter spin */}
            <svg
              style={{ position: 'absolute', inset: 10, animation: 'ob-counter-spin 12s linear infinite' }}
              width="120"
              height="120"
              viewBox="0 0 120 120"
              fill="none"
            >
              <circle
                cx="60"
                cy="60"
                r="54"
                stroke="rgba(139,92,246,0.12)"
                strokeWidth="1"
                strokeDasharray="2 12"
              />
            </svg>

            {/* Orbiting dots */}
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                marginTop: -5,
                marginLeft: -5,
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #818cf8, #a78bfa)',
                animation: 'ob-orbit 5s linear infinite, ob-dot-pulse 2s ease-in-out infinite',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                marginTop: -3,
                marginLeft: -3,
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: 'rgba(236,72,153,0.7)',
                animation: 'ob-orbit2 8s linear infinite',
              }}
            />

            {/* Center circle */}
            <div
              style={{
                position: 'absolute',
                inset: 24,
                borderRadius: '50%',
                background: 'linear-gradient(145deg, rgba(99,102,241,0.14) 0%, rgba(139,92,246,0.08) 100%)',
                border: '1px solid rgba(99,102,241,0.25)',
                boxShadow: '0 0 32px rgba(99,102,241,0.12), inset 0 1px 0 rgba(255,255,255,0.06)',
                backdropFilter: 'blur(8px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isNetworkError ? (
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <defs>
                    <linearGradient id="ob-icon-g" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#a5b4fc" />
                      <stop offset="100%" stopColor="#c084fc" />
                    </linearGradient>
                  </defs>
                  <path d="M18.364 5.636a9 9 0 1 1-12.728 0" stroke="url(#ob-icon-g)" />
                  <line x1="12" y1="2" x2="12" y2="12" stroke="url(#ob-icon-g)" />
                </svg>
              ) : (
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <defs>
                    <linearGradient id="ob-icon-g2" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#a5b4fc" />
                      <stop offset="100%" stopColor="#c084fc" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"
                    stroke="url(#ob-icon-g2)"
                  />
                </svg>
              )}
            </div>
          </div>

          {/* Text block */}
          <div
            style={{
              textAlign: 'center',
              animation: 'ob-rise 0.7s cubic-bezier(0.22,1,0.36,1) 0.22s both',
            }}
          >
            {/* Bloop wordmark */}
            <svg width="30" height="30" viewBox="0 0 36 36" fill="none" style={{ display: 'block', margin: '0 auto 16px' }}>
              <defs>
                <linearGradient id="ob-182" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#a5b4fc" stopOpacity="0.7" />
                  <stop offset="100%" stopColor="#c084fc" stopOpacity="0.5" />
                </linearGradient>
              </defs>
              <path
                d="M18 18 C18 18,14 10,8 10 C2 10,2 26,8 26 C14 26,18 18,18 18 C18 18,22 10,28 10 C34 10,34 26,28 26 C22 26,18 18,18 18 Z"
                stroke="url(#ob-182)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            {/* Badge */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 20,
                padding: '5px 14px',
                borderRadius: 100,
                background: 'rgba(99,102,241,0.1)',
                border: '1px solid rgba(99,102,241,0.2)',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: isNetworkError ? '#f87171' : '#fbbf24',
                  boxShadow: isNetworkError
                    ? '0 0 6px rgba(248,113,113,0.8)'
                    : '0 0 6px rgba(251,191,36,0.8)',
                }}
              />
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: '#94a3b8',
                }}
              >
                {isNetworkError ? 'Connection Issue' : 'Maintenance'}
              </span>
            </div>

            <h2
              style={{
                margin: '0 0 14px',
                fontSize: 28,
                fontWeight: 800,
                letterSpacing: '-0.6px',
                lineHeight: 1.2,
                fontFamily: '"Poppins", "Inter", system-ui, sans-serif',
                background: 'linear-gradient(135deg, #e2e8f0 0%, #cbd5e1 60%, #94a3b8 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              {isNetworkError ? "We'll be right back" : "We're under maintenance"}
            </h2>

            <p
              style={{
                margin: '0 auto',
                fontSize: 14,
                color: '#475569',
                lineHeight: 1.7,
                maxWidth: 240,
                fontWeight: 400,
              }}
            >
              {isNetworkError ? 'Hang tight while we restore the connection.' : 'Thanks for your patience.'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
