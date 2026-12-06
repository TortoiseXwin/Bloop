import { useEffect, useRef, useState } from 'react';

const TONES = {
  dark: { text: '#fff', cell: 'rgba(255,255,255,0.05)', cellFilled: 'rgba(124,58,237,0.16)', border: 'rgba(139,92,246,0.3)', accent: '#7c3aed' },
  light: { text: '#0f172a', cell: 'rgba(255,255,255,0.7)', cellFilled: 'rgba(99,102,241,0.1)', border: 'rgba(99,102,241,0.3)', accent: '#6366f1' },
};

// One real <input> (native paste, SMS autofill, screen-reader friendly) with decorative cells drawn on top.
export default function OtpInput({ value, onChange, onComplete, length = 6, disabled, error, autoFocus, tone = 'dark', label = 'Verification code', accent }) {
  const ref = useRef(null);
  const [focused, setFocused] = useState(false);
  const base = TONES[tone] || TONES.dark;
  const t = accent ? { ...base, accent, border: `${accent}55`, cellFilled: `${accent}1f` } : base;

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const handleChange = (e) => {
    const next = e.target.value.replace(/\D/g, '').slice(0, length);
    onChange(next);
    if (next.length === length && next !== value) onComplete?.(next);
  };

  const activeIndex = Math.min(value.length, length - 1);

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 360, margin: '0 auto' }}>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        pattern="\d*"
        autoComplete="one-time-code"
        value={value}
        disabled={disabled}
        aria-label={`${label}, ${length} digits`}
        aria-invalid={!!error}
        onChange={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, fontSize: 16, cursor: 'text', zIndex: 1 }}
      />
      <div aria-hidden="true" style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
        {Array.from({ length }, (_, i) => {
          const char = value[i] || '';
          const isActive = focused && i === activeIndex && !disabled;
          let borderColor = t.border;
          if (error) borderColor = '#ef4444';
          else if (isActive || char) borderColor = t.accent;
          return (
            <div key={i} style={{
              flex: 1, maxWidth: 48, height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: 12, border: `2px solid ${borderColor}`, color: t.text, fontSize: 24, fontWeight: 700,
              background: char ? t.cellFilled : t.cell, opacity: disabled ? 0.6 : 1,
              boxShadow: isActive ? `0 0 0 3px ${t.accent}33` : 'none',
              transition: 'border-color 0.15s, box-shadow 0.15s', position: 'relative',
            }}>
              {char}
              {isActive && !char && <span style={{ position: 'absolute', width: 2, height: 24, background: t.accent, animation: 'otpCaret 1s step-end infinite' }} />}
            </div>
          );
        })}
      </div>
      <style>{'@keyframes otpCaret { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }'}</style>
    </div>
  );
}
