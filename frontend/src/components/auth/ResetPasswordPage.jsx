import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { authAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';
import TurnstileWidget from '../shared/TurnstileWidget';

export default function ResetPasswordPage() {
  const { darkMode: dm } = useTheme();
  const [params] = useSearchParams();
  const token = params.get('token');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [turnstile, setTurnstile] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [devLink, setDevLink] = useState('');
  const [expired, setExpired] = useState(false);

  const c = dm
    ? {
        bg: '#0b0b10',
        card: '#14141b',
        line: 'rgba(255,255,255,0.09)',
        ink: '#f5f5f7',
        sub: 'rgba(245, 245, 247, 0.55)',
        field: 'rgba(255,255,255,0.05)',
      }
    : {
        bg: '#f7f6f3',
        card: '#ffffff',
        line: 'rgba(15,15,20,0.09)',
        ink: '#111114',
        sub: 'rgba(17,17,20,0.55)',
        field: '#fafafa',
      };

  const input = {
    width: '100%',
    boxSizing: 'border-box',
    height: 48,
    padding: '0 14px',
    borderRadius: 12,
    border: `1px solid ${c.line}`,
    background: c.field,
    color: c.ink,
    fontSize: 15,
    fontFamily: 'inherit',
    marginBottom: 12,
    outline: 'none',
  };

  const btn = {
    width: '100%',
    height: 50,
    border: 'none',
    borderRadius: 14,
    background: 'linear-gradient(135deg, #7173f6 0%, #4f46e5 52%, #6d28d9 100%)',
    color: '#fff',
    fontSize: 15,
    fontWeight: 700,
    cursor: loading ? 'progress' : 'pointer',
    opacity: loading ? 0.8 : 1,
    fontFamily: 'inherit',
  };

  const goSignIn = () => {
    window.location.href = '/';
  };

  const request = async (e) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Enter a valid email address');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data } = await authAPI.forgotPassword({
        email: email.trim(),
        cfTurnstileToken: turnstile,
      });
      setDevLink(data.devLink || '');
      setDone(data.message || 'If an account exists for that email, a reset link is on its way.');
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Please try again.');
      setTurnstile('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  const reset = async (e) => {
    e.preventDefault();
    if (pw.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (pw !== pw2) {
      setError("Passwords don't match");
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data } = await authAPI.resetPassword({ token, newPassword: pw });
      setDone(data.message || 'Password updated. Sign in with your new password.');
    } catch (err) {
      if (err.response?.data?.code === 'RESET_EXPIRED') setExpired(true);
      setError(err.response?.data?.error || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: c.bg,
        color: c.ink,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 400,
          background: c.card,
          border: `1px solid ${c.line}`,
          borderRadius: 24,
          padding: '30px 26px',
        }}
      >
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em' }}>
          {token ? 'Choose a new password' : 'Reset your password'}
        </h1>

        {done ? (
          <>
            <p style={{ margin: '12px 0 22px', fontSize: 14, color: c.sub, lineHeight: 1.5 }}>
              {done}
            </p>
            {devLink && (
              <p style={{ margin: '0 0 18px', fontSize: 12, color: c.sub, wordBreak: 'break-all' }}>
                Dev mode — email not sent:{' '}
                <a href={devLink} style={{ color: '#6366f1' }}>
                  open reset link
                </a>
              </p>
            )}
            <button type="button" onClick={goSignIn} style={btn}>
              Back to sign in
            </button>
          </>
        ) : token ? (
          <form onSubmit={reset}>
            <p style={{ margin: '10px 0 20px', fontSize: 14, color: c.sub }}>
              You'll be signed out on every device.
            </p>
            <input
              type="password"
              autoComplete="new-password"
              placeholder="New password"
              aria-label="New password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              style={input}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
              style={input}
            />
            {error && (
              <div role="alert" style={{ fontSize: 13, color: '#ef4444', margin: '2px 0 12px' }}>
                {error}
              </div>
            )}
            {expired ? (
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/reset-password';
                }}
                style={btn}
              >
                Request a new link
              </button>
            ) : (
              <button type="submit" disabled={loading} style={btn}>
                {loading ? 'Saving...' : 'Update password'}
              </button>
            )}
          </form>
        ) : (
          <form onSubmit={request}>
            <p style={{ margin: '10px 0 20px', fontSize: 14, color: c.sub }}>
              Enter your account email and we'll send you a reset link.
            </p>
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={input}
            />
            <TurnstileWidget key={turnstileKey} onVerify={setTurnstile} />
            {error && (
              <div role="alert" style={{ fontSize: 13, color: '#ef4444', margin: '2px 0 12px' }}>
                {error}
              </div>
            )}
            <button type="submit" disabled={loading} style={btn}>
              {loading ? 'Sending...' : 'Send reset link'}
            </button>
          </form>
        )}

        {!done && (
          <button
            type="button"
            onClick={goSignIn}
            style={{
              display: 'block',
              margin: '16px auto 0',
              background: 'none',
              border: 'none',
              color: c.sub,
              fontSize: 13,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Back to sign in
          </button>
        )}
      </div>
    </div>
  );
}
