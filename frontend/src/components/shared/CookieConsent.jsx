import { useState, useEffect } from 'react';
import { useTheme } from '../../context/ThemeContext';

const STORAGE_KEY = 'bloop_cookie_consent';

export default function CookieConsent() {
  const { darkMode } = useTheme();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Show only if user hasn't already decided
    if (!localStorage.getItem(STORAGE_KEY)) {
      // Small delay so it doesn't clash with page load animations
      const t = setTimeout(() => setVisible(true), 800);
      return () => clearTimeout(t);
    }
  }, []);

  const accept = () => {
    localStorage.setItem(STORAGE_KEY, 'accepted');
    setVisible(false);
  };

  const decline = () => {
    localStorage.setItem(STORAGE_KEY, 'declined');
    setVisible(false);
  };

  if (!visible) return null;

  const bg = darkMode ? 'rgba(13,13,18,0.97)' : 'rgba(255,255,255,0.97)';
  const border = darkMode ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.07)';
  const textColor = darkMode ? '#e2e8f0' : '#1a1a2e';
  const subText = darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';

  return (
    <div style={{
      position: 'fixed',
      bottom: 20,
      left: '50%',
      transform: 'translateX(-50%)',
      width: 'calc(100% - 40px)',
      maxWidth: 560,
      zIndex: 9999,
      background: bg,
      border,
      borderRadius: 16,
      padding: '16px 20px',
      boxShadow: darkMode
        ? '0 8px 40px rgba(0,0,0,0.6)'
        : '0 8px 40px rgba(0,0,0,0.12)',
      backdropFilter: 'blur(20px)',
      WebkitBackdropFilter: 'blur(20px)',
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
      animation: 'cookieSlideUp 0.35s cubic-bezier(0.34,1.56,0.64,1)',
    }}>
      <style>{`
        @keyframes cookieSlideUp {
          from { opacity: 0; transform: translateX(-50%) translateY(20px); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0); }
        }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        {/* Cookie icon */}
        <div style={{
          width: 36, height: 36, borderRadius: 10, flexShrink: 0,
          background: 'linear-gradient(135deg,#667eea,#764ba2)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <path d="M8 12h.01M12 8h.01M16 12h.01M12 16h.01"/>
          </svg>
        </div>

        <div style={{ flex: 1 }}>
          <p style={{ margin: '0 0 3px', fontSize: 14, fontWeight: 700, color: textColor }}>
            We use cookies
          </p>
          <p style={{ margin: 0, fontSize: 12, color: subText, lineHeight: 1.5 }}>
            We use essential cookies to keep you logged in and improve your experience.
            By continuing, you agree to our{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer"
              style={{ color: '#667eea', fontWeight: 600, textDecoration: 'none' }}>
              Privacy Policy
            </a>
            {' '}and{' '}
            <a href="/cookies" target="_blank" rel="noopener noreferrer"
              style={{ color: '#667eea', fontWeight: 600, textDecoration: 'none' }}>
              Cookie Policy
            </a>.
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={decline} style={{
          padding: '8px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600,
          background: 'transparent', cursor: 'pointer', color: subText,
          border: darkMode ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.12)',
          transition: 'all 0.2s',
        }}>
          Decline
        </button>
        <button onClick={accept} style={{
          padding: '8px 20px', borderRadius: 10, fontSize: 13, fontWeight: 700,
          background: 'linear-gradient(135deg,#667eea,#764ba2)',
          color: '#fff', border: 'none', cursor: 'pointer',
          boxShadow: '0 4px 12px rgba(102,126,234,0.35)',
          transition: 'all 0.2s',
        }}>
          Accept
        </button>
      </div>
    </div>
  );
}
