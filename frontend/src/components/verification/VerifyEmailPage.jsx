import { useEffect, useState } from 'react';
import { authAPI } from '../../api';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';

const inflight = new Map();
// Tokens are single-use. React StrictMode runs effects twice in dev, so share one request per token.
const confirmOnce = (token) => {
  if (!inflight.has(token)) {
    inflight.set(token, authAPI.confirmEmailToken(token)
      .then(() => 'success')
      .catch((err) => {
        const status = err?.response?.data?.status;
        // Network/server failure: forget it so a retry in this session really retries.
        if (!status) inflight.delete(token);
        return status || 'error';
      }));
  }
  return inflight.get(token);
};

const COPY = {
  verifying: { icon: '⏳', title: 'Verifying your email...', body: 'One moment.' },
  success: { icon: '✅', title: 'Email verified', body: 'Thanks — your email address is confirmed.' },
  expired: { icon: '⌛', title: 'Link expired or already used', body: 'Request a fresh verification email from the Verify page.' },
  invalid: { icon: '⚠️', title: 'This link is not valid', body: 'It may have been copied incorrectly, or your email address has changed since it was sent.' },
  error: { icon: '⚠️', title: 'Something went wrong', body: 'We could not verify your email right now. Please try the link again in a moment.' },
};

export default function VerifyEmailPage({ loggedIn }) {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token');
  const [status, setStatus] = useState(token ? 'verifying' : 'invalid');

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    confirmOnce(token).then((result) => {
      if (cancelled) return;
      setStatus(result);
      if (result === 'success') window.dispatchEvent(new Event('bloop:verification-changed'));
    });
    return () => { cancelled = true; };
  }, [token]);

  const { icon, title, body } = COPY[status] || COPY.error;
  const retryable = status === 'expired' || status === 'invalid';

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: darkMode ? '#0f0f1a' : '#f3f4f6' }}>
      <div role="status" style={{
        width: '100%', maxWidth: 400, textAlign: 'center', padding: '36px 28px', borderRadius: 20,
        background: darkMode ? '#171726' : '#fff',
        border: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`,
        color: darkMode ? '#f0f0f0' : '#111827',
      }}>
        <div style={{ fontSize: 44, marginBottom: 12 }}>{icon}</div>
        <h1 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 8px' }}>{title}</h1>
        <p style={{ margin: '0 0 24px', fontSize: 14, lineHeight: 1.6, color: darkMode ? '#94a3b8' : '#6b7280' }}>{body}</p>
        {status !== 'verifying' && (
          <button
            type="button"
            onClick={() => navigate(retryable && loggedIn ? '/verify' : '/home', { replace: true })}
            style={{
              padding: '12px 28px', borderRadius: 99, border: 'none', cursor: 'pointer',
              background: 'linear-gradient(135deg, #7c3aed, #6366f1)', color: '#fff', fontSize: 14, fontWeight: 700,
            }}
          >
            {retryable && loggedIn ? 'Go to Verify' : 'Continue to Bloop'}
          </button>
        )}
      </div>
    </div>
  );
}
