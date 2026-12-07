import React, { useState, useRef, useEffect } from 'react';
import { authAPI } from '../../api';
import { refreshUser } from '../../utils/user';
import { useTheme } from '../../context/ThemeContext';

/**
 * OTP-based gender verification modal for signed-in users.
 *
 * Props:
 *   onVerified   - called with the updated user object when OTP passes
 *   onClose      - called when user dismisses without completing
 *   userEmail    - pre-filled email to show in the UI
 */

// Complexity is 68.4 Bloody hell...
export default function GenderVerifyModal({ onVerified, onClose, userEmail }) {
  const { darkMode } = useTheme();
  const [step, setStep] = useState('intro'); // 'intro' | 'sending' | 'code' | 'verifying' | 'success'
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [error, setError] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const inputRefs = useRef([]);
  const cooldownRef = useRef(null);

  useEffect(() => () => clearInterval(cooldownRef.current), []);

  // Complexity is 4.2 Everything is cool!
  const startCooldown = () => {
    clearInterval(cooldownRef.current);
    setResendCooldown(60);
    cooldownRef.current = setInterval(() => {
      setResendCooldown(prev => {
        if (prev <= 1) { clearInterval(cooldownRef.current); return 0; }
        return prev - 1;
      });
    }, 1000);
  };

  // Complexity is 6 It's time to do something...
  const sendOtp = async () => {
    setStep('sending');
    setError('');
    try {
      await authAPI.sendGenderOtp();
      startCooldown();
      setStep('code');
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (err) {
      setError(err.response?.data?.error || (err.response ? 'Failed to send code. Try again.' : 'Cannot reach the server. Check your connection and try again.'));
      setStep('intro');
    }
  };

  // Complexity is 7.1 It's time to do something...
  const handleDigit = (idx, val) => {
    if (!/^\d?$/.test(val)) return;
    const next = [...code];
    next[idx] = val;
    setCode(next);
    if (val && idx < 5) inputRefs.current[idx + 1]?.focus();
    if (next.every(d => d !== '') && val) submitCode(next.join(''));
  };

  // Complexity is 4 Everything is cool!
  const handleKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !code[idx] && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted.length === 6) {
      setCode(pasted.split(''));
      submitCode(pasted);
    }
    e.preventDefault();
  };

  // Complexity is 7 It's time to do something...
  const submitCode = async (fullCode) => {
    setStep('verifying');
    setError('');
    try {
      const res = await authAPI.verifyGenderOtp(fullCode);
      const updated = res.data?.user;
      // The OTP only proves email ownership; take whatever the server now says (never assume gender_verified).
      await refreshUser();
      setStep('success');
      setTimeout(() => onVerified(updated), 1800);
    } catch (err) {
      setError(err.response?.data?.error || (err.response ? 'Incorrect code. Check and try again.' : 'Cannot reach the server. Check your connection and try again.'));
      setCode(['', '', '', '', '', '']);
      setStep('code');
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
    }
  };

  const bg = darkMode ? 'rgba(0,0,0,0.75)' : 'rgba(0,0,0,0.45)';
  const card = darkMode ? '#1a1a2e' : '#fff';
  const text = darkMode ? '#f1f5f9' : '#1a1a2e';
  const sub = darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.48)';
  const border = darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.09)';
  const inputBg = darkMode ? 'rgba(255,255,255,0.07)' : '#f8fafc';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.14)' : 'rgba(99,102,241,0.22)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verify your gender"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9000,
        background: bg, backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        padding: '0 0 env(safe-area-inset-bottom)',
        animation: 'gvFadeIn 0.18s ease',
      }}
    >
      <div style={{
        width: '100%', maxWidth: 460,
        background: card, borderRadius: '20px 20px 0 0',
        padding: '28px 24px calc(24px + env(safe-area-inset-bottom))',
        border: `1px solid ${border}`, borderBottom: 'none',
        boxShadow: '0 -8px 40px rgba(0,0,0,0.18)',
        animation: 'gvSlideUp 0.22s cubic-bezier(0.32,0.72,0,1)',
      }}>
        {/* drag handle */}
        <div style={{
          width: 36, height: 4, borderRadius: 2,
          background: darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',
          margin: '-12px auto 20px',
        }} />

        {step === 'intro' && (
          <>
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <div style={{
                width: 56, height: 56, borderRadius: '50%', margin: '0 auto 14px',
                background: 'linear-gradient(135deg, #7c3aed, #ec4899)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                </svg>
              </div>
              <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800, color: text }}>Verify Your Email</h2>
              <p style={{ margin: 0, fontSize: 13, color: sub, lineHeight: 1.6 }}>
                We'll send a 6-digit code to your registered email.<br />
                This checks access to that email, not gender, age, or identity. Earning and payout eligibility have additional requirements.
              </p>
            </div>

            {userEmail && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '11px 14px', borderRadius: 12,
                background: darkMode ? 'rgba(99,102,241,0.1)' : 'rgba(99,102,241,0.06)',
                border: `1px solid ${inputBorder}`, marginBottom: 20,
              }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                  <polyline points="22,6 12,13 2,6"/>
                </svg>
                <span style={{ fontSize: 13, fontWeight: 600, color: text }}>{userEmail}</span>
              </div>
            )}

            {error && <ErrorBanner message={error} />}

            <button
              onClick={sendOtp}
              style={{
                width: '100%', padding: '14px', border: 'none', borderRadius: 14,
                background: 'linear-gradient(135deg, #7c3aed, #6366f1)',
                color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer',
                boxShadow: '0 4px 20px rgba(99,102,241,0.35)', marginBottom: 10,
              }}
            >
              Send Verification Code
            </button>
            <button
              onClick={onClose}
              style={{
                width: '100%', padding: '13px', border: `1px solid ${border}`,
                borderRadius: 14, background: 'transparent', color: sub,
                fontSize: 14, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Not now
            </button>
          </>
        )}

        {step === 'sending' && (
          <div style={{ textAlign: 'center', padding: '32px 0' }}>
            <Spinner />
            <p style={{ marginTop: 16, fontSize: 14, color: sub }}>Sending code to your email...</p>
          </div>
        )}

        {(step === 'code' || step === 'verifying') && (
          <>
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800, color: text }}>Enter Code</h2>
              <p style={{ margin: 0, fontSize: 13, color: sub }}>
                Sent to <strong>{userEmail}</strong>
              </p>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginBottom: 20 }}>
              {/* Complexity is 7.1 It's time to do something... */}
              {code.map((digit, idx) => (
                <input
                  key={idx}
                  ref={el => (inputRefs.current[idx] = el)}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={e => handleDigit(idx, e.target.value)}
                  onKeyDown={e => handleKeyDown(idx, e)}
                  onPaste={idx === 0 ? handlePaste : undefined}
                  disabled={step === 'verifying'}
                  aria-label={`Digit ${idx + 1}`}
                  style={{
                    width: 44, height: 52, textAlign: 'center',
                    fontSize: 22, fontWeight: 700, borderRadius: 12,
                    border: `2px solid ${digit ? '#6366f1' : inputBorder}`,
                    background: inputBg, color: text, outline: 'none',
                    transition: 'border-color 0.15s',
                    opacity: step === 'verifying' ? 0.6 : 1,
                  }}
                />
              ))}
            </div>

            {step === 'verifying' && (
              <div style={{ textAlign: 'center', marginBottom: 12 }}>
                <Spinner small />
              </div>
            )}

            {error && <ErrorBanner message={error} />}

            <div style={{ textAlign: 'center', marginTop: 8 }}>
              {resendCooldown > 0 ? (
                <span style={{ fontSize: 12, color: sub }}>Resend in {resendCooldown}s</span>
              ) : (
                <button
                  onClick={sendOtp}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    fontSize: 13, color: '#6366f1', fontWeight: 600, padding: '4px 8px',
                  }}
                >
                  Resend code
                </button>
              )}
            </div>
          </>
        )}

        {step === 'success' && (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <div style={{
              width: 64, height: 64, borderRadius: '50%', margin: '0 auto 16px',
              background: 'linear-gradient(135deg, #10b981, #059669)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 8px 28px rgba(16,185,129,0.35)',
              animation: 'gvPop 0.4s cubic-bezier(0.175,0.885,0.32,1.275)',
            }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800, color: text }}>Email Code Confirmed</h2>
            <p style={{ margin: 0, fontSize: 13, color: sub }}>This confirms the email code, not gender or identity. Check Earnings for your earning and payout eligibility.</p>
          </div>
        )}

        <style>{`
          @keyframes gvFadeIn { from { opacity:0 } to { opacity:1 } }
          @keyframes gvSlideUp { from { transform:translateY(60px); opacity:0 } to { transform:translateY(0); opacity:1 } }
          @keyframes gvPop { from { transform:scale(0.6); opacity:0 } to { transform:scale(1); opacity:1 } }
          @keyframes gvSpin { to { transform:rotate(360deg) } }
        `}</style>
      </div>
    </div>
  );
}

function Spinner({ small }) {
  const s = small ? 18 : 28;
  return (
    <div style={{
      width: s, height: s, border: `${small ? 2 : 3}px solid rgba(99,102,241,0.25)`,
      borderTopColor: '#6366f1', borderRadius: '50%',
      animation: 'gvSpin 0.7s linear infinite',
      margin: '0 auto',
    }} aria-hidden="true" />
  );
}

function ErrorBanner({ message }) {
  return (
    <div role="alert" style={{
      padding: '10px 14px', borderRadius: 10, marginBottom: 14,
      background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
      color: '#ef4444', fontSize: 13, fontWeight: 600,
      display: 'flex', alignItems: 'center', gap: 8,
    }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      {message}
    </div>
  );
}