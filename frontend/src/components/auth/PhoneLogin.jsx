import { useState, useEffect, useRef, useCallback } from 'react';
import { authAPI } from '../../api';
import TurnstileWidget from '../shared/TurnstileWidget';
import OtpInput from '../verification/OtpInput';
import { friendlyAuthError } from '../../utils/authErrors';
import { PHONE_COUNTRIES, flagEmoji } from '../verification/phoneCountries';
import { PhoneGlyph, AppIconTile, AuthTopBar, AuthError } from './authUi';

const TURNSTILE_ENABLED = !!import.meta.env.VITE_CLOUDFLARE_TURNSTILE_SITE_KEY;
const RESEND_COOLDOWN = 60;

const svgProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const Spinner = () => (
  <svg
    width="16"
    height="16"
    {...svgProps}
    strokeWidth="2.5"
    viewBox="0 0 24 24"
    style={{ animation: 'phSpin 0.8s linear infinite' }}
  >
    <path d="M21 12a9 9 0 1 1-6.2-8.55" />
  </svg>
);

// Passwordless sign-in: number -> SMS code -> signed in. A number with no account gets one created.
export default function PhoneLogin({
  darkMode,
  textColor,
  subText,
  inputStyle,
  labelStyle,
  onBack,
  onSuccess,
}) {
  const [step, setStep] = useState('phone'); // 'phone' | 'otp'
  const [country, setCountry] = useState('IN');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [devNote, setDevNote] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => () => clearInterval(timerRef.current), []);

  const startCooldown = (seconds = RESEND_COOLDOWN) => {
    clearInterval(timerRef.current);
    setCooldown(seconds);
    timerRef.current = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileKey((k) => k + 1);
  };

  const sendCode = useCallback(
    async (e) => {
      e?.preventDefault();
      setError('');
      if (phone.replace(/\D/g, '').length < 6) {
        setError('Enter your phone number');
        return;
      }
      if (TURNSTILE_ENABLED && !turnstileToken) {
        setError('Please complete the security check first.');
        return;
      }
      setLoading(true);
      try {
        const { data } = await authAPI.phoneLoginSend({
          phone_number: phone.trim(),
          country,
          cfTurnstileToken: turnstileToken,
        });
        setDevNote(data.devOtp ? { otp: data.devOtp, reason: data.smsError } : null);
        setMaskedPhone(data.maskedPhone || phone.trim());
        setOtp('');
        setStep('otp');
        startCooldown();
      } catch (err) {
        const res = err?.response;
        if (res?.status === 429 && res.data?.retryAfter) {
          // A code was just sent for this number — let them enter it
          setMaskedPhone(phone.trim());
          setOtp('');
          setStep('otp');
          startCooldown(res.data.retryAfter);
        } else {
          setError(friendlyAuthError(err, 'Could not send the code'));
          resetTurnstile();
        }
      } finally {
        setLoading(false);
      }
    },
    [phone, country, turnstileToken]
  );

  const verify = useCallback(
    async (codeArg) => {
      const code = typeof codeArg === 'string' ? codeArg : otp;
      if (code.length !== 6 || loading) return;
      setLoading(true);
      setError('');
      try {
        const { data } = await authAPI.phoneLoginVerify({
          phone_number: phone.trim(),
          country,
          otp: code,
        });
        onSuccess(data.user, !!data.isNewUser);
      } catch (err) {
        const res = err?.response;
        const msg = friendlyAuthError(err, 'Could not sign you in');
        const left = res?.data?.attemptsLeft;
        setError(left == null ? msg : `${msg} (${left} attempt${left === 1 ? '' : 's'} left)`);
        setOtp('');
        setLoading(false);
      }
    },
    [otp, loading, phone, country, onSuccess]
  );

  // Cloudflare tokens are single-use, so a resend with Turnstile on needs a fresh check on the first screen.
  const handleResend = () => {
    if (TURNSTILE_ENABLED) {
      resetTurnstile();
      setStep('phone');
      setError('Complete the security check to get a new code.');
      return;
    }
    sendCode();
  };

  const isInternational = phone.trim().startsWith('+');
  const dial = PHONE_COUNTRIES.find((c) => c[0] === country)?.[2] || '';

  const c = darkMode
    ? {
        accent: '#818cf8',
        accentText: '#a5b4fc',
        soft: 'rgba(99,102,241,0.14)',
        softBorder: 'rgba(129,140,248,0.3)',
        line: 'rgba(255,255,255,0.1)',
        field: 'rgba(255,255,255,0.04)',
        fieldBorder: 'rgba(255,255,255,0.12)',
        muted: 'rgba(226,232,240,0.55)',
        track: 'rgba(255,255,255,0.1)',
      }
    : {
        accent: '#4f46e5',
        accentText: '#4f46e5',
        soft: 'rgba(99,102,241,0.08)',
        softBorder: 'rgba(79,70,229,0.2)',
        line: 'rgba(15,23,42,0.08)',
        field: '#ffffff',
        fieldBorder: 'rgba(15,23,42,0.12)',
        muted: '#64748b',
        track: 'rgba(15,23,42,0.08)',
      };

  const accentGrad = 'linear-gradient(180deg, #6366f1 0%, #4f46e5 100%)';

  const linkBtn = {
    background: 'none',
    border: 'none',
    padding: 0,
    color: c.accentText,
    fontWeight: 600,
    cursor: 'pointer',
    fontSize: 13,
    fontFamily: 'inherit',
  };

  const primaryBtn = (disabled) => ({
    width: '100%',
    height: 54,
    border: 'none',
    borderRadius: 14,
    fontSize: 15,
    fontWeight: 650,
    letterSpacing: '0.01em',
    fontFamily: 'inherit',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    background: disabled
      ? darkMode
        ? 'rgba(255,255,255,0.08)'
        : 'rgba(15,23,42,0.08)'
      : accentGrad,
    color: disabled ? c.muted : '#fff',
    boxShadow: disabled
      ? 'none'
      : 'inset 0 1px 0 rgba(255,255,255,0.25), 0 1px 2px rgba(67,56,202,0.3), 0 8px 20px -6px rgba(79,70,229,0.5)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    transition: 'transform 0.15s, box-shadow 0.2s, filter 0.2s',
  });

  const topBar = (onClick, stepNo) => (
    <AuthTopBar
      darkMode={darkMode}
      onBack={onClick}
      right={
        <div
          aria-label={`Step ${stepNo} of 2`}
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: c.muted,
            }}
          >
            Step {stepNo} of 2
          </span>
          <span style={{ display: 'flex', gap: 4 }}>
            {[1, 2].map((i) => (
              <span
                key={i}
                style={{
                  width: 14,
                  height: 4,
                  borderRadius: 2,
                  background: i <= stepNo ? c.accent : c.track,
                  transition: 'background 0.3s',
                }}
              />
            ))}
          </span>
        </div>
      }
    />
  );

  const header = (title, sub) => (
    <div style={{ textAlign: 'center', marginBottom: 24 }}>
      <div
        style={{
          position: 'relative',
          width: 84,
          height: 84,
          margin: '0 auto 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${
              darkMode ? 'rgba(37,99,235,0.22)' : 'rgba(59,130,246,0.16)'
            } 0%, transparent 70%)`,
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 10,
            borderRadius: '50%',
            border: `1px solid ${darkMode ? 'rgba(96,165,250,0.3)' : 'rgba(37,99,235,0.2)'}`,
          }}
        />
        <AppIconTile tone="phone" size={52} radius={15}>
          <PhoneGlyph size={28} />
        </AppIconTile>
      </div>
      <h3
        style={{
          margin: '0 0 6px',
          fontSize: 22,
          fontWeight: 750,
          color: textColor,
          letterSpacing: '-0.02em',
          textWrap: 'balance',
        }}
      >
        {title}
      </h3>
      <div style={{ fontSize: 13.5, color: subText, lineHeight: 1.55 }}>{sub}</div>
    </div>
  );

  const errorBox = <AuthError darkMode={darkMode}>{error}</AuthError>;

  const trustRow = (icon, text) => (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        fontSize: 12.5,
        color: c.muted,
        lineHeight: 1.4,
      }}
    >
      <span
        style={{
          width: 26,
          height: 26,
          borderRadius: 8,
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: c.soft,
          color: c.accentText,
        }}
      >
        {icon}
      </span>
      {text}
    </div>
  );

  const trust = (
    <div
      style={{
        marginTop: 22,
        paddingTop: 18,
        borderTop: `1px solid ${c.line}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {trustRow(
        <svg width="13" height="13" viewBox="0 0 24 24" {...svgProps} strokeWidth="2.2">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>,
        'Your number is private — never shown to other people'
      )}
      {trustRow(
        <svg width="13" height="13" viewBox="0 0 24 24" {...svgProps} strokeWidth="2.2">
          <path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5z" />
          <polyline points="9 12 11 14 15 10" />
        </svg>,
        'One-time codes only — no password to remember or leak'
      )}
    </div>
  );

  const styles = (
    <style>{`
      @keyframes phSpin { to { transform: rotate(360deg); } }
      .phone-field { transition: border-color .2s ease, box-shadow .2s ease; }
      .phone-field:focus-within { border-color: #6366f1 !important; box-shadow: 0 0 0 4px rgba(99,102,241,0.15); }
      .phone-input::placeholder { color: ${c.muted}; font-weight: 500; }
      .phone-primary:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(1.05); }
      .phone-primary:active:not(:disabled) { transform: translateY(0); filter: brightness(0.97); }
      .phone-primary:focus-visible { outline: 2px solid #6366f1; outline-offset: 3px; }
      .phone-edit:hover { background: ${c.soft} !important; }
    `}</style>
  );

  const editNumber = () => {
    setStep('phone');
    setError('');
    setDevNote(null);
  };

  if (step === 'otp') {
    const busy = loading;
    const disabled = loading || otp.length !== 6;
    const mm = Math.floor(cooldown / 60);
    const ss = String(cooldown % 60).padStart(2, '0');
    return (
      <div>
        {styles}
        {topBar(editNumber, 2)}
        {header(
          'Verify your number',
          <>
            Enter the 6-digit code we sent to
            <div
              style={{
                marginTop: 10,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 4px 4px 14px',
                borderRadius: 999,
                background: c.soft,
                border: `1px solid ${c.softBorder}`,
              }}
            >
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: textColor,
                  letterSpacing: '0.03em',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {maskedPhone}
              </span>
              <button
                type="button"
                className="phone-edit"
                onClick={editNumber}
                aria-label="Edit number"
                style={{
                  border: 'none',
                  background: 'transparent',
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: c.accentText,
                  cursor: 'pointer',
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" {...svgProps} strokeWidth="2.2">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                </svg>
              </button>
            </div>
          </>
        )}

        {devNote && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'rgba(245,158,11,0.12)',
              border: '1px solid rgba(245,158,11,0.35)',
              color: darkMode ? '#fcd34d' : '#b45309',
              fontSize: 12.5,
              lineHeight: 1.5,
            }}
          >
            Dev mode — the SMS wasn't delivered{devNote.reason ? ` (${devNote.reason})` : ''}. Use
            code <strong style={{ letterSpacing: 2 }}>{devNote.otp}</strong>.
          </div>
        )}

        {errorBox}

        <div style={{ marginBottom: 20 }}>
          <OtpInput
            value={otp}
            onChange={(v) => {
              setOtp(v);
              setError('');
            }}
            onComplete={verify}
            disabled={loading}
            error={error}
            autoFocus
            tone={darkMode ? 'dark' : 'light'}
            accent={darkMode ? '#818cf8' : '#4f46e5'}
          />
        </div>

        <button
          type="button"
          className="phone-primary"
          onClick={() => verify()}
          disabled={disabled}
          style={{ ...primaryBtn(disabled && !busy), opacity: busy ? 0.85 : 1 }}
        >
          {busy ? (
            <>
              <Spinner />
              Verifying...
            </>
          ) : (
            'Verify and continue'
          )}
        </button>

        <div style={{ marginTop: 16, textAlign: 'center', fontSize: 13, color: c.muted }}>
          Didn't get it?{' '}
          {cooldown > 0 ? (
            <span>
              Resend in{' '}
              <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: textColor }}>
                {mm}:{ss}
              </span>
            </span>
          ) : (
            <button type="button" style={linkBtn} onClick={handleResend} disabled={loading}>
              Resend code
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={sendCode} noValidate>
      {styles}
      {topBar(onBack, 1)}
      {header(
        'Sign in with your number',
        "We'll text you a one-time code. New to Bloop? Your account is created automatically."
      )}

      {errorBox}

      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}
      >
        <label htmlFor="phone-login-number" style={{ ...labelStyle, marginBottom: 0 }}>
          Mobile number
        </label>
        <span style={{ fontSize: 11.5, color: c.muted }}>Standard SMS</span>
      </div>

      <div
        className="phone-field"
        style={{
          display: 'flex',
          alignItems: 'stretch',
          height: 56,
          borderRadius: 14,
          background: c.field,
          border: `1px solid ${c.fieldBorder}`,
          boxShadow: darkMode ? 'none' : '0 1px 2px rgba(15,23,42,0.04)',
        }}
      >
        <div style={{ position: 'relative', flexShrink: 0, opacity: isInternational ? 0.45 : 1 }}>
          <div
            aria-hidden="true"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              height: '100%',
              padding: '0 12px 0 16px',
              fontSize: 15,
              fontWeight: 600,
              color: textColor,
              whiteSpace: 'nowrap',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ fontSize: 18, lineHeight: 1 }}>{flagEmoji(country)}</span>
            {dial}
            <svg width="12" height="12" viewBox="0 0 24 24" {...svgProps} strokeWidth="2.6" style={{ opacity: 0.5 }}>
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
          <select
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setError('');
            }}
            disabled={isInternational}
            aria-label="Country"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              opacity: 0,
              cursor: isInternational ? 'default' : 'pointer',
              fontSize: 16,
            }}
          >
            {PHONE_COUNTRIES.map(([code, name, d]) => (
              <option key={code} value={code} style={{ color: '#111' }}>
                {flagEmoji(code)} {d} {name}
              </option>
            ))}
          </select>
        </div>

        <span
          aria-hidden="true"
          style={{ width: 1, margin: '14px 0', background: c.fieldBorder, flexShrink: 0 }}
        />

        <input
          id="phone-login-number"
          className="phone-input"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            setError('');
          }}
          placeholder={isInternational ? `${dial} 000 0000000` : '00000 00000'}
          style={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            color: textColor,
            fontSize: 17,
            fontWeight: 600,
            letterSpacing: '0.03em',
            fontVariantNumeric: 'tabular-nums',
            padding: '0 16px',
            fontFamily: 'inherit',
          }}
        />
      </div>

      <p style={{ margin: '8px 2px 0', fontSize: 12, color: c.muted, lineHeight: 1.45 }}>
        {isInternational ? 'Using the country code you typed.' : `Enter the number without ${dial}.`}
      </p>

      {TURNSTILE_ENABLED && (
        <TurnstileWidget key={`phone-${turnstileKey}`} onVerify={setTurnstileToken} />
      )}

      <button
        type="submit"
        className="phone-primary"
        disabled={loading}
        style={{ ...primaryBtn(false), opacity: loading ? 0.85 : 1, marginTop: 20 }}
      >
        {loading ? (
          <>
            <Spinner />
            Sending code...
          </>
        ) : (
          <>
            Send verification code{' '}
            <svg width="16" height="16" viewBox="0 0 24 24" {...svgProps} strokeWidth="2.5">
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </>
        )}
      </button>

      {trust}
    </form>
  );
}
