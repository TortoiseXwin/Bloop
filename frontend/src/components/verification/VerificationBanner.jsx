import { useState, useCallback, useEffect } from 'react';
import { authAPI } from '../../api';
import { refreshUser } from '../../utils/user';
import { useTheme } from '../../context/ThemeContext';
import PhoneOtpModal from './PhoneOtpModal';
import useVerificationSync from './useVerificationSync';

export default function VerificationBanner({ user, onUserUpdate, hasBottomBar }) {
  const { darkMode } = useTheme();
  const [emailSent, setEmailSent] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [navHidden, setNavHidden] = useState(false);

  useEffect(() => {
    const handler = (e) => setNavHidden(e.detail);
    window.addEventListener('bloop:nav-hidden', handler);
    return () => window.removeEventListener('bloop:nav-hidden', handler);
  }, []);

  const [searchPillVisible, setSearchPillVisible] = useState(() => document.documentElement.dataset.searchPill === '1');
  useEffect(() => {
    const read = () => setSearchPillVisible(document.documentElement.dataset.searchPill === '1');
    const onEvent = (e) => setSearchPillVisible(!!e.detail);
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-search-pill'] });
    window.addEventListener('bloop:search-pill', onEvent);
    read();
    return () => { window.removeEventListener('bloop:search-pill', onEvent); mo.disconnect(); };
  }, []);

  const [reminderVisible, setReminderVisible] = useState(() => document.documentElement.dataset.reminderSheet === '1');
  useEffect(() => {
    const mo = new MutationObserver(() => setReminderVisible(document.documentElement.dataset.reminderSheet === '1'));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reminder-sheet'] });
    return () => mo.disconnect();
  }, []);

  const readBarH = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--home-connect-bar-h')) || 0;
  const [connectBarH, setConnectBarH] = useState(readBarH);
  useEffect(() => {
    const mo = new MutationObserver(() => setConnectBarH(readBarH()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    setConnectBarH(readBarH());
    return () => mo.disconnect();
  }, []);
  const parkAboveBar = connectBarH > 0;

  const isGuest = user?.is_guest || user?.account_type === 'guest';
  const { verification, refresh: refreshStatus } = useVerificationSync(user, onUserUpdate);

  useEffect(() => {
    if (!emailSent) return undefined;
    const t = setTimeout(() => setEmailSent(false), 60000);
    return () => clearTimeout(t);
  }, [emailSent]);

  useEffect(() => {
    if (!error) return undefined;
    const t = setTimeout(() => setError(''), 4000);
    return () => clearTimeout(t);
  }, [error]);

  const handleSendEmail = useCallback(async () => {
    setEmailLoading(true);
    setError('');
    try {
      const { data } = await authAPI.sendEmailVerification();
      if (data.alreadyVerified) await refreshStatus();
      else if (data.emailDelivered === false) setError('Email not delivered (dev mode). Link is in the server log.');
      else setEmailSent(true);
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not send the email. Try again.');
    } finally {
      setEmailLoading(false);
    }
  }, [refreshStatus]);

  const effective = verification || (user && {
    status: (user.email_verified || user.phone_verified) ? 'verified' : 'unverified',
  });

  if (isGuest || !effective || effective.status === 'verified' || reminderVisible) return null;

  const title = 'Get verified to view profiles';
  const subtitle = 'Verify your phone number or email';

  const accentText = darkMode ? 'rgba(200,190,255,0.9)' : '#4c1d95';
  const mutedText = darkMode ? 'rgba(200,190,255,0.6)' : 'rgba(76,29,149,0.65)';

  return (
    <>
      <div
        role="status"
        style={{
          position: 'fixed',
          bottom: parkAboveBar
            ? `calc(env(safe-area-inset-bottom, 0px) + ${connectBarH + 8}px)`
            : searchPillVisible
              ? 'calc(env(safe-area-inset-bottom, 0px) + 122px)'
              : hasBottomBar
                ? 'calc(env(safe-area-inset-bottom, 0px) + 68px)'
                : 'env(safe-area-inset-bottom, 0px)',
          left: 0,
          right: 0,
          zIndex: 1050,
          background: darkMode ? 'rgba(15,10,30,0.94)' : 'rgba(255,255,255,0.95)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          borderTop: darkMode ? '1px solid rgba(139,92,246,0.2)' : '1px solid rgba(109,40,217,0.12)',
          boxShadow: darkMode ? '0 -2px 20px rgba(0,0,0,0.5)' : '0 -2px 12px rgba(109,40,217,0.08)',
          transform: navHidden && !parkAboveBar ? 'translateY(calc(100% + 8px))' : 'translateY(0)',
          transition: 'bottom 0.28s cubic-bezier(0.4,0,0.2,1), transform 0.28s cubic-bezier(0.4,0,0.2,1)',
          pointerEvents: navHidden && !parkAboveBar ? 'none' : 'auto',
        }}
      >
        <div style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            aria-hidden="true"
            style={{
              width: 30, height: 30, borderRadius: 10, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: darkMode ? 'rgba(139,92,246,0.18)' : 'rgba(124,58,237,0.1)',
              color: darkMode ? '#c4b5fd' : '#6d28d9',
              animation: 'vbPulse 2.4s ease-in-out infinite',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <polyline points="9 12 11 14 15 10" />
            </svg>
          </span>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: accentText, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </div>
            <div style={{ fontSize: 11, fontWeight: 500, marginTop: 1, color: error ? (darkMode ? '#fca5a5' : '#b91c1c') : mutedText, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {error || subtitle}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
            {emailSent ? (
              <span style={{ fontSize: 11, color: darkMode ? '#86efac' : '#15803d', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                Check inbox
              </span>
            ) : (
              <button
                type="button"
                onClick={handleSendEmail}
                disabled={emailLoading}
                style={{
                  padding: '5px 12px', borderRadius: 99, border: 'none',
                  background: 'linear-gradient(135deg, #7c3aed, #6366f1)', color: '#fff',
                  fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', letterSpacing: '0.2px',
                  cursor: emailLoading ? 'default' : 'pointer', opacity: emailLoading ? 0.7 : 1,
                  boxShadow: '0 2px 8px rgba(99,102,241,0.35)',
                }}
              >
                {emailLoading ? 'Sending...' : 'Verify email'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPhoneModal(true)}
              style={{
                padding: '5px 12px', borderRadius: 99, background: 'transparent',
                border: `1px solid ${darkMode ? 'rgba(139,92,246,0.4)' : 'rgba(109,40,217,0.28)'}`,
                color: darkMode ? '#c4b5fd' : '#6d28d9',
                fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', letterSpacing: '0.2px', cursor: 'pointer',
              }}
            >
              Verify phone
            </button>
          </div>
        </div>
        <style>{`@keyframes vbPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(139,92,246,0.3); } 50% { box-shadow: 0 0 0 5px rgba(139,92,246,0); } }`}</style>
      </div>

      {showPhoneModal && (
        <PhoneOtpModal
          user={user}
          onClose={() => setShowPhoneModal(false)}
          onVerified={async () => {
            setShowPhoneModal(false);
            onUserUpdate?.({ ...user, phone_verified: true });
            await refreshStatus();
            await refreshUser();
          }}
        />
      )}
    </>
  );
}
