import React, { useEffect, useMemo, useRef } from 'react';
import { useVoicePlayer, stopVoice } from '../../hooks/useVoicePlayer';

const fmt = (s) => {
  const n = Math.max(0, Math.round(s || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

// Stable pseudo-random bar heights per clip so each voice has its own "shape".
function bars(seed, count) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return Array.from({ length: count }, () => {
    h = (h * 1103515245 + 12345) >>> 0;
    return 0.3 + ((h >>> 16) % 70) / 100;
  });
}

const PlayIcon = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
  </svg>
);

const PauseIcon = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="5" width="4" height="14" rx="1.2" />
    <rect x="14" y="5" width="4" height="14" rx="1.2" />
  </svg>
);

const AlertIcon = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <line x1="12" y1="6" x2="12" y2="13" />
    <line x1="12" y1="18" x2="12.01" y2="18" />
  </svg>
);

const Spinner = ({ size }) => (
  <span
    style={{
      width: size,
      height: size,
      borderRadius: '50%',
      border: '2px solid currentColor',
      borderTopColor: 'transparent',
      display: 'block',
      animation: 'vpbSpin .7s linear infinite',
    }}
  />
);

/* variant "pill": compact chip for user cards. variant "bar": full-width player for the profile.
   guestLimit: if true, stop playback at 3 s and call onGuestLimit so the caller can show a sign-in gate. */
export default function VoicePlayButton({ url, duration, variant = 'pill', label = 'Voice intro', guestLimit = false, onGuestLimit }) {
  const { playing, loading, progress, error, toggle } = useVoicePlayer(url);
  const ref = useRef(null);
  const guestTimerRef = useRef(null);

  useEffect(() => {
    if (!guestLimit || !playing) {
      clearTimeout(guestTimerRef.current);
      return;
    }
    guestTimerRef.current = setTimeout(() => {
      stopVoice();
      onGuestLimit?.();
    }, 3000);
    return () => clearTimeout(guestTimerRef.current);
  }, [guestLimit, playing, onGuestLimit]);

  const heights = useMemo(() => bars(url || '', variant === 'bar' ? 36 : 6), [url, variant]);

  // Cards use native touch listeners for swipe/long-press; keep taps on this button from reaching them.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = (e) => e.stopPropagation();
    const events = ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup'];
    events.forEach((ev) => el.addEventListener(ev, stop, { passive: true }));
    return () => events.forEach((ev) => el.removeEventListener(ev, stop));
  }, []);

  if (!url) return null;

  const onClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
    toggle();
  };
  const shown = playing || progress > 0 ? (duration || 0) * (1 - progress) : duration;

  const ERROR_TEXT = "Couldn't play — tap to retry";
  const keyframes = (
    <style>{'@keyframes vpbSpin{to{transform:rotate(360deg)}}@keyframes vpbBar{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}'}</style>
  );
  const ariaLabel = error ? `${label}: ${ERROR_TEXT}` : playing ? `Pause ${label}` : `Play ${label}`;
  const icon = (size) => (error ? <AlertIcon size={size} /> : loading ? <Spinner size={size} /> : playing ? <PauseIcon size={size} /> : <PlayIcon size={size} />);

  if (variant === 'bar') {
    return (
      <div
        ref={ref}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '10px 14px 10px 10px',
          borderRadius: 16,
          background: 'var(--bg-input)',
          border: `1px solid ${error ? 'rgba(239,68,68,0.45)' : 'var(--border-color)'}`,
        }}
      >
        {keyframes}
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          style={{
            flexShrink: 0,
            width: 40,
            height: 40,
            borderRadius: '50%',
            border: 'none',
            cursor: 'pointer',
            display: 'grid',
            placeItems: 'center',
            background: error ? '#ef4444' : 'var(--accent, #6366f1)',
            color: '#fff',
            boxShadow: error ? 'none' : '0 4px 14px rgba(99,102,241,0.35)',
          }}
        >
          {icon(16)}
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: 6 }}>
            {label}
          </div>
          {error && (
            <div role="alert" style={{ fontSize: 12, fontWeight: 600, color: '#ef4444', marginBottom: 4 }}>
              {ERROR_TEXT}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, height: 22 }} aria-hidden="true">
            {heights.map((h, i) => (
              <span
                key={i}
                style={{
                  flex: 1,
                  height: `${h * 100}%`,
                  borderRadius: 2,
                  background: i / heights.length < progress ? 'var(--accent, #6366f1)' : 'var(--border-color)',
                  transition: 'background .15s',
                }}
              />
            ))}
          </div>
        </div>
        <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {fmt(shown)}
        </span>
      </div>
    );
  }

  return (
    <>
      {keyframes}
      <button
        ref={ref}
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        title={error ? ERROR_TEXT : undefined}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          height: 24,
          padding: '0 6px 0 3px',
          borderRadius: 12,
          cursor: 'pointer',
          fontFamily: 'inherit',
          flexShrink: 0,
          border: `1px solid ${error ? 'rgba(239,68,68,0.45)' : playing ? 'var(--accent, #6366f1)' : 'var(--border-color)'}`,
          background: playing ? 'rgba(99,102,241,0.12)' : 'var(--bg-input)',
          color: error ? '#ef4444' : 'var(--accent, #6366f1)',
        }}
      >
        <span
          style={{
            width: 15,
            height: 15,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            background: error ? '#ef4444' : 'var(--accent, #6366f1)',
            color: '#fff',
          }}
        >
          {icon(7)}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 1, height: 11 }} aria-hidden="true">
          {heights.map((h, i) => (
            <span
              key={i}
              style={{
                width: 1.5,
                height: `${h * 100}%`,
                borderRadius: 1,
                background: 'currentColor',
                opacity: 0.75,
                animation: playing ? `vpbBar .9s ease-in-out ${i * 0.08}s infinite` : 'none',
              }}
            />
          ))}
        </span>
        {duration ? (
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{fmt(shown)}</span>
        ) : null}
      </button>
    </>
  );
}
