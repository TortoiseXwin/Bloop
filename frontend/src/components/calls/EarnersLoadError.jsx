import React from 'react';

const LOAD_ERROR_COPY = {
  offline: {
    status: 'No connection',
    title: "You're offline",
    body: "Check your Wi-Fi or mobile data. Companions reload the moment you're back."
  },
  unreachable: {
    status: 'Server not responding',
    title: 'Bloop is taking a breather',
    body: "Our servers aren't answering right now. This is usually brief — we're reconnecting for you."
  },
  auth: {
    status: 'Signed out',
    title: 'Your session has ended',
    body: "Sign in again to see who's available to talk."
  },
  server: {
    status: 'Something broke',
    title: 'We hit a snag',
    body: "Companions didn't load this time. We'll keep trying in the background."
  },
};

const LOAD_ERROR_ICONS = {
  offline: <><line x1="2" y1="2" x2="22" y2="22" /><path d="M8.5 16.5a5 5 0 0 1 7 0" /><path d="M2 8.82a15 15 0 0 1 4.17-2.65" /><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" /><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" /><path d="M5 13a10 10 0 0 1 5.24-2.76" /><line x1="12" y1="20" x2="12.01" y2="20" /></>,
  unreachable: <><path d="M22 17.5l-4.5-4.5a9 9 0 1 0-2.2 2.2l4.5 4.5z" /><line x1="12" y1="15" x2="12" y2="18" /><line x1="12" y1="21" x2="12.01" y2="21" /></>,
  auth: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  server: <><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>,
};

export default function EarnersLoadError({ kind, darkMode, retrying, attempt = 0, retryTotal = 0, retryIn, onRetry, onLogin }) {
  const copy = LOAD_ERROR_COPY[kind] || LOAD_ERROR_COPY.server;
  const isAuth = kind === 'auth';
  const tone = kind === 'offline' ? '#f59e0b' : '#f43f5e';
  const cardBg = darkMode ? '#14141f' : '#ffffff';
  const progress = retryTotal > 0 ? Math.max(0, Math.min(1, 1 - retryIn / retryTotal)) : 0;
  const glow = darkMode ? 'rgba(244,63,94,0.16)' : 'rgba(244,63,94,0.10)';

  return (
    <div role="alert" aria-live="polite" style={{ padding: '28px 16px 88px', display: 'flex', justifyContent: 'center' }}>
      <style>{`
        @keyframes elRing { 0% { transform: scale(.85); opacity: .55; } 100% { transform: scale(1.9); opacity: 0; } }
        @keyframes elFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @keyframes elSpin { to { transform: rotate(360deg); } }
        @keyframes elDot { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
        @keyframes elIn { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
        .el-btn { transition: transform 0.14s ease, box-shadow 0.2s ease, filter 0.2s ease; -webkit-tap-highlight-color: transparent; }
        .el-btn:hover:not(:disabled) { filter: brightness(1.05); box-shadow: 0 10px 28px rgba(244,63,94,0.38); }
        .el-btn:active:not(:disabled) { transform: scale(.97); }
        .el-btn:focus-visible { outline: 2px solid #f43f5e; outline-offset: 3px; }
        @media (prefers-reduced-motion: reduce) { .el-anim { animation: none !important; } }
      `}</style>
      <div style={{
        position: 'relative', width: '100%', maxWidth: 380, textAlign: 'center',
        borderRadius: 24, padding: '30px 22px 20px', overflow: 'hidden',
        border: '1px solid transparent',
        background: `linear-gradient(${cardBg}, ${cardBg}) padding-box, linear-gradient(140deg, rgba(244,63,94,0.45), rgba(251,191,36,0.30) 55%, ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'}) border-box`,
        boxShadow: darkMode ? '0 18px 50px rgba(0,0,0,0.5)' : '0 18px 44px rgba(15,23,42,0.08)',
        animation: 'elIn 0.4s cubic-bezier(.22,1,.36,1) both',
      }} className="el-anim">
        <div aria-hidden style={{ position: 'absolute', top: -90, left: '50%', width: 260, height: 200, transform: 'translateX(-50%)', borderRadius: '50%', background: `radial-gradient(closest-side, ${glow}, transparent)`, pointerEvents: 'none' }} />
        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, marginBottom: 18, background: `${tone}14`, border: `1px solid ${tone}33`, color: tone, fontSize: 10.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          <span className="el-anim" style={{ width: 6, height: 6, borderRadius: '50%', background: tone, animation: 'elDot 1.4s ease-in-out infinite' }} />
          {retrying ? 'Reconnecting' : copy.status}
        </div>

        <div style={{ position: 'relative', width: 76, height: 76, margin: '0 auto 18px' }}>
          {!isAuth && [0, 0.9].map(d => (
            <span key={d} className="el-anim" aria-hidden style={{ position: 'absolute', inset: 8, borderRadius: '50%', border: `1.5px solid ${tone}`, opacity: 0, animation: `elRing 2.4s ${d}s ease-out infinite` }} />
          ))}
          <div className="el-anim" style={{ position: 'absolute', inset: 6, borderRadius: '50%', display: 'grid', placeItems: 'center', background: `linear-gradient(145deg, ${tone}22, ${tone}0d)`, border: `1px solid ${tone}40`, color: tone, boxShadow: `0 8px 22px ${tone}2e, inset 0 1px 0 rgba(255,255,255,${darkMode ? 0.06 : 0.6})`, animation: 'elFloat 3.2s ease-in-out infinite' }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {LOAD_ERROR_ICONS[kind] || LOAD_ERROR_ICONS.server}
            </svg>
          </div>
        </div>

        <div style={{ position: 'relative', fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text-primary)', fontFamily: 'var(--font-heading, inherit)', marginBottom: 8 }}>{copy.title}</div>
        <div style={{ position: 'relative', fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)', margin: '0 auto 22px', maxWidth: 300 }}>{copy.body}</div>

        <button
          type="button"
          className="el-btn"
          onClick={isAuth ? onLogin : onRetry}
          disabled={retrying}
          style={{
            position: 'relative', width: '100%', height: 48, borderRadius: 999, border: 'none', cursor: retrying ? 'default' : 'pointer', fontFamily: 'inherit',
            background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 55%, #fbbf24 100%)',
            color: '#fff', fontSize: 14.5, fontWeight: 800, letterSpacing: '0.005em',
            boxShadow: '0 8px 22px rgba(244,63,94,0.30)',
            opacity: retrying ? 0.85 : 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          {isAuth ? (
            <>Sign in again</>
          ) : (
            <>
              <svg className="el-anim" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ animation: retrying ? 'elSpin 1s linear infinite' : 'none' }}>
                <path d="M21 12a9 9 0 1 1-2.64-6.36" /><polyline points="21 3 21 9 15 9" />
              </svg>
              {retrying ? 'Reconnecting...' : 'Try again now'}
            </>
          )}
        </button>

        {!isAuth && (
          <div style={{ position: 'relative', marginTop: 16 }}>
            <div style={{ height: 3, borderRadius: 3, overflow: 'hidden', background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)' }} aria-hidden>
              <div style={{ height: '100%', width: `${(retrying ? 1 : progress) * 100}%`, borderRadius: 3, background: 'linear-gradient(90deg, #f43f5e, #fbbf24)', transition: 'width 1s linear' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11.5, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              <span>{retrying ? 'Checking the connection...' : (retryIn > 0 ? `Auto-retry in ${retryIn}s` : 'Retrying...')}</span>
              {attempt > 1 && <span>Attempt {attempt}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
