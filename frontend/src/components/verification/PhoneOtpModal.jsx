import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { authAPI } from '../../api';
import OtpInput from './OtpInput';
import { PHONE_COUNTRIES, flagEmoji } from './phoneCountries';

const RESEND_COOLDOWN = 60; // seconds

export default function PhoneOtpModal({ user, onClose, onVerified }) {
  const [step, setStep] = useState('phone'); // 'phone' | 'otp'
  const [country, setCountry] = useState('IN');
  const [phone, setPhone] = useState(user?.phone_number || '');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [maskedPhone, setMaskedPhone] = useState('');
  const [devNote, setDevNote] = useState(null); // { otp, reason } only returned by the server outside production
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => () => clearInterval(timerRef.current), []);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const startCooldown = (seconds = RESEND_COOLDOWN) => {
    clearInterval(timerRef.current);
    setCooldown(seconds);
    timerRef.current = setInterval(() => {
      setCooldown(prev => {
        if (prev <= 1) { clearInterval(timerRef.current); return 0; }
        return prev - 1;
      });
    }, 1000);
  };

  const goToOtpStep = (masked) => {
    setMaskedPhone(masked);
    setOtp('');
    setStep('otp');
  };

  const handleSendOtp = useCallback(async () => {
    setError('');
    if (phone.replace(/\D/g, '').length < 6) {
      setError('Enter your phone number');
      return;
    }
    setLoading(true);
    try {
      const { data } = await authAPI.sendPhoneOtp(phone.trim(), country);
      if (data.alreadyVerified) {
        onVerified();
        return;
      }
      setDevNote(data.devOtp ? { otp: data.devOtp, reason: data.smsError } : null);
      goToOtpStep(data.maskedPhone || phone.trim());
      startCooldown();
    } catch (err) {
      const res = err?.response;
      if (res?.status === 429 && res.data?.retryAfter) {
        // A code was sent moments ago — let the user enter it rather than dead-ending
        goToOtpStep(phone.trim());
        startCooldown(res.data.retryAfter);
      } else if (!res) {
        setError('Cannot reach the server. Check your connection and try again.');
      } else {
        setError(res.data?.error || 'Failed to send the code. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [phone, country, onVerified]);

  const handleVerify = useCallback(async (codeArg) => {
    const code = typeof codeArg === 'string' ? codeArg : otp;
    if (code.length < 6) { setError('Enter the 6-digit code'); return; }
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const { data } = await authAPI.confirmPhoneOtp(code);
      onVerified(data?.verification);
    } catch (err) {
      const res = err?.response;
      const msg = res ? (res.data?.error || 'Incorrect code') : 'Cannot reach the server. Try again.';
      const left = res?.data?.attemptsLeft;
      setError(left == null ? msg : `${msg} (${left} attempt${left === 1 ? '' : 's'} left)`);
      setOtp('');
    } finally {
      setLoading(false);
    }
  }, [otp, loading, onVerified]);

  const dial = PHONE_COUNTRIES.find(c => c[0] === country)?.[2] || '';
  const isInternational = phone.trim().startsWith('+');
  const borderColor = error ? '#f87171' : 'rgba(139,92,246,0.4)';

  const modal = (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Verify your phone"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 440, background: '#1a1a2e', borderRadius: '20px 20px 0 0',
          padding: '28px 24px 40px', border: '1px solid rgba(139,92,246,0.22)',
        }}
      >
        <div style={{ width: 40, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.15)', margin: '0 auto 24px' }} />

        {step === 'phone' ? (
          <>
            <h3 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700, color: '#fff' }}>Verify your phone</h3>
            <p style={{ margin: '0 0 24px', color: 'rgba(255,255,255,0.55)', fontSize: 14, lineHeight: 1.5 }}>
              We'll text you a 6-digit code. Standard message rates may apply.
            </p>

            <label htmlFor="bloop-phone" style={{ display: 'block', color: 'rgba(255,255,255,0.6)', fontSize: 12, marginBottom: 6 }}>
              Phone number
            </label>
            <div style={{ display: 'flex', gap: 8, marginBottom: error ? 8 : 20 }}>
              <select
                value={country}
                onChange={e => { setCountry(e.target.value); setError(''); }}
                disabled={isInternational}
                aria-label="Country"
                style={{
                  flexShrink: 0, padding: '12px 8px', borderRadius: 12, fontSize: 15, maxWidth: 120,
                  border: `1px solid ${borderColor}`, background: 'rgba(255,255,255,0.05)', color: '#fff',
                  outline: 'none', opacity: isInternational ? 0.4 : 1,
                }}
              >
                {PHONE_COUNTRIES.map(([code, name, d]) => (
                  <option key={code} value={code} style={{ color: '#111' }}>{flagEmoji(code)} {d} {name}</option>
                ))}
              </select>
              <input
                id="bloop-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={e => { setPhone(e.target.value); setError(''); }}
                onKeyDown={e => e.key === 'Enter' && handleSendOtp()}
                placeholder={isInternational ? '+91 98765 43210' : '98765 43210'}
                autoFocus
                style={{
                  flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12,
                  border: `1px solid ${borderColor}`, background: 'rgba(255,255,255,0.05)',
                  color: '#fff', fontSize: 16, outline: 'none',
                }}
              />
            </div>

            {error && <p role="alert" style={{ color: '#f87171', fontSize: 13, margin: '0 0 16px' }}>{error}</p>}
            {!error && !isInternational && (
              <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12, margin: '-10px 0 18px' }}>
                Enter the number without {dial}. Spaces and dashes are fine.
              </p>
            )}

            <button
              type="button"
              onClick={handleSendOtp}
              disabled={loading}
              style={{
                width: '100%', padding: '14px', borderRadius: 12, border: 'none',
                background: loading ? 'rgba(139,92,246,0.4)' : 'linear-gradient(135deg, #7c3aed, #6366f1)',
                color: '#fff', fontSize: 15, fontWeight: 700, cursor: loading ? 'default' : 'pointer',
              }}
            >
              {loading ? 'Sending...' : 'Send code'}
            </button>
          </>
        ) : (
          <>
            <h3 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700, color: '#fff' }}>Enter the code</h3>
            <p style={{ margin: '0 0 20px', color: 'rgba(255,255,255,0.55)', fontSize: 14, lineHeight: 1.5 }}>
              Sent to {maskedPhone}. Valid for 10 minutes.{' '}
              <button
                type="button"
                onClick={() => { setStep('phone'); setOtp(''); setError(''); setDevNote(null); }}
                style={{ background: 'none', border: 'none', color: '#a5b4fc', fontSize: 14, cursor: 'pointer', padding: 0 }}
              >
                Change number
              </button>
            </p>

            {devNote && (
              <div style={{ marginBottom: 16, padding: '10px 12px', borderRadius: 10, background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)', color: '#fcd34d', fontSize: 12.5, lineHeight: 1.5 }}>
                Dev mode — the SMS wasn't delivered{devNote.reason ? ` (${devNote.reason})` : ''}. Use code <strong style={{ letterSpacing: 2 }}>{devNote.otp}</strong>.
              </div>
            )}

            <div style={{ marginBottom: 16 }}>
              <OtpInput
                value={otp}
                onChange={(v) => { setOtp(v); setError(''); }}
                onComplete={handleVerify}
                disabled={loading}
                error={error}
                autoFocus
              />
            </div>

            {error && <p role="alert" style={{ color: '#f87171', fontSize: 13, textAlign: 'center', margin: '0 0 16px' }}>{error}</p>}

            <button
              type="button"
              onClick={() => handleVerify()}
              disabled={loading || otp.length < 6}
              style={{
                width: '100%', padding: '14px', borderRadius: 12, border: 'none', marginBottom: 14,
                background: loading || otp.length < 6 ? 'rgba(139,92,246,0.3)' : 'linear-gradient(135deg, #7c3aed, #6366f1)',
                color: '#fff', fontSize: 15, fontWeight: 700,
                cursor: loading || otp.length < 6 ? 'default' : 'pointer',
              }}
            >
              {loading ? 'Verifying...' : 'Verify'}
            </button>

            <div style={{ textAlign: 'center' }}>
              {cooldown > 0 ? (
                <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13 }}>Resend in {cooldown}s</span>
              ) : (
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={loading}
                  style={{ background: 'none', border: 'none', color: '#a5b4fc', fontSize: 13, cursor: 'pointer' }}
                >
                  Resend code
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
