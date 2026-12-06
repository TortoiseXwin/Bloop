import { useId } from 'react';

export const AUTH_TONES = {
  phone: { from: '#38bdf8', to: '#2563eb', shadow: 'rgba(37,99,235,0.35)' },
  guest: { from: '#fbbf24', to: '#ea580c', shadow: 'rgba(234,88,12,0.32)' },
};

export function PhoneGlyph({ size = 18 }) {
  const id = 'ph' + useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <mask id={id}>
        <rect x="6.3" y="1" width="11.4" height="22" rx="3.2" fill="#fff" />
        <rect x="10.4" y="2.5" width="3.2" height="0.7" rx="0.35" fill="#000" />
        <rect x="8.2" y="4" width="7.6" height="6.3" rx="0.9" fill="#000" />
        <circle cx="12" cy="12.85" r="1.05" fill="#000" />
        <rect x="8.4" y="11.75" width="2" height="0.6" rx="0.3" fill="#000" />
        <rect x="13.6" y="11.75" width="2" height="0.6" rx="0.3" fill="#000" />
        <rect x="8.3" y="14.3" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="11.1" y="14.3" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="13.9" y="14.3" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="8.3" y="16.1" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="11.1" y="16.1" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="13.9" y="16.1" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="8.3" y="17.9" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="11.1" y="17.9" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="13.9" y="17.9" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="8.3" y="19.7" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="11.1" y="19.7" width="1.8" height="0.95" rx="0.45" fill="#000" />
        <rect x="13.9" y="19.7" width="1.8" height="0.95" rx="0.45" fill="#000" />
      </mask>
      <rect x="0" y="0" width="24" height="24" fill="#fff" mask={`url(#${id})`} />
    </svg>
  );
}

export function GuestGlyph({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4.2" fill="#fff" />
      <path
        fill="#fff"
        d="M4 20.2c0-3.9 3.6-6.4 8-6.4s8 2.5 8 6.4c0 .5-.4.8-.8.8H4.8c-.4 0-.8-.3-.8-.8z"
      />
      <path
        fill="none"
        stroke="#fff"
        strokeOpacity="0.85"
        strokeWidth="1.5"
        strokeLinecap="round"
        d="M18.6 3.2v3M17.1 4.7h3"
      />
    </svg>
  );
}

export function AppIconTile({ tone, size = 36, radius = 10, children }) {
  const t = AUTH_TONES[tone];
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: `linear-gradient(160deg, ${t.from} 0%, ${t.to} 100%)`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -1px 0 rgba(0,0,0,0.12), 0 2px 6px ${t.shadow}`,
      }}
    >
      {children}
    </span>
  );
}

// Minimal error line shared by the auth screens.
export function AuthError({ children, darkMode }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '10px 14px',
        marginBottom: 16,
        borderRadius: 12,
        background: 'rgba(239,68,68,0.08)',
        border: '1px solid rgba(239,68,68,0.2)',
        color: darkMode ? '#fca5a5' : '#dc2626',
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
      <span>{children}</span>
    </div>
  );
}

// Sticky so "Back" stays reachable while the card scrolls (e.g. the long guest form). One per sub-screen, always top-left.
export function AuthTopBar({ darkMode, onBack, label = 'Back', right = null }) {
  return (
    <div
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 5,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        margin: '-10px -8px 14px',
        padding: '10px 8px 6px',
        borderRadius: 14,
        background: darkMode ? 'rgba(10,12,22,0.7)' : 'rgba(247,246,255,0.82)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
      }}
    >
      <AuthBackButton darkMode={darkMode} onClick={onBack} label={label} flush />
      {right}
    </div>
  );
}

export function AuthBackButton({ onClick, label, darkMode, flush = false }) {
  const c = darkMode
    ? {
        bg: 'rgba(255,255,255,0.05)',
        bgHover: 'rgba(255,255,255,0.1)',
        border: 'rgba(255,255,255,0.12)',
        text: '#e2e8f0',
        ic: 'rgba(255,255,255,0.1)',
      }
    : {
        bg: 'rgba(255,255,255,0.75)',
        bgHover: '#fff',
        border: 'rgba(15,23,42,0.1)',
        text: '#1f2937',
        ic: 'rgba(15,23,42,0.06)',
      };
  return (
    <>
      <style>{`
        .auth-back { transition: background .15s ease, border-color .15s ease, box-shadow .15s ease; }
        .auth-back:hover { background: var(--ab-hover) !important; box-shadow: 0 2px 8px rgba(15,23,42,0.08); }
        .auth-back-ic svg { transition: transform .15s ease; }
        .auth-back:hover .auth-back-ic svg { transform: translateX(-2px); }
        .auth-back:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
      `}</style>
      <button
        type="button"
        className="auth-back"
        onClick={onClick}
        style={{
          '--ab-hover': c.bgHover,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          height: 34,
          padding: '0 14px 0 4px',
          borderRadius: 999,
          border: `1px solid ${c.border}`,
          background: c.bg,
          color: c.text,
          fontSize: 13,
          fontWeight: 600,
          fontFamily: 'inherit',
          cursor: 'pointer',
          marginBottom: flush ? 0 : 20,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        }}
      >
        <span
          className="auth-back-ic"
          style={{
            width: 26,
            height: 26,
            borderRadius: '50%',
            background: c.ic,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 12H5M11 18l-6-6 6-6" />
          </svg>
        </span>
        {label}
      </button>
    </>
  );
}
