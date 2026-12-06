import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, Pause, Flag, AlertCircle } from 'lucide-react';
import { useVoicePlayer } from '../../hooks/useVoicePlayer';

/**
 * Voice intro player. Uses the app-wide shared <audio> (useVoicePlayer), so starting
 * one clip stops whichever was playing.
 *
 * Props (stable):
 *   src         - clip URL (renders nothing when empty)
 *   durationSec - clip length in seconds (optional; shown as the countdown)
 *   compact     - true = small pill for cards; false = full-width bar for profiles
 *   onReport    - optional () => void; shows a Report button (full variant only)
 *   label       - optional heading override (full variant)
 */
const fmtTime = (s) => {
  const n = Math.max(0, Math.round(s || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

// Stable pseudo-random bar heights per clip so each voice has its own shape.
function barHeights(seed, count) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return Array.from({ length: count }, () => {
    h = (h * 1103515245 + 12345) >>> 0;
    return 0.3 + ((h >>> 16) % 70) / 100;
  });
}

const spinnerStyle = (size) => ({
  width: size,
  height: size,
  borderRadius: '50%',
  border: '2px solid currentColor',
  borderTopColor: 'transparent',
  display: 'block',
  animation: 'vipSpin .7s linear infinite',
});

const KEYFRAMES =
  '@keyframes vipSpin{to{transform:rotate(360deg)}}@keyframes vipBar{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}';

export default function VoiceIntroPlayer({ src, durationSec, compact = false, onReport, label }) {
  const { t } = useTranslation();
  const { playing, loading, progress, error, toggle } = useVoicePlayer(src);
  const ref = useRef(null);
  const heights = useMemo(() => barHeights(src || '', compact ? 6 : 40), [src, compact]);

  // Cards use native touch listeners for swipe/long-press; keep taps here from reaching them.
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const stop = (e) => e.stopPropagation();
    const events = ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup'];
    events.forEach((ev) => el.addEventListener(ev, stop, { passive: true }));
    return () => events.forEach((ev) => el.removeEventListener(ev, stop));
  }, []);

  if (!src) return null;

  const onClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
    toggle();
  };
  const remaining = playing || progress > 0 ? (durationSec || 0) * (1 - progress) : durationSec;
  const heading = label || t('profile.voice.title');
  // Failed clip: "Something went wrong. Try again" - tapping retries
  const errorText = `${t('common.error')}. ${t('common.retry')}`;
  const actionLabel = error ? `${t('profile.voice.play')}: ${errorText}` : playing ? t('profile.voice.pause') : t('profile.voice.play');
  const accent = error ? 'var(--color-danger, #ef4444)' : 'var(--accent, var(--color-primary))';
  const icon = (size) =>
    error ? (
      <AlertCircle size={size} aria-hidden="true" />
    ) : loading ? (
      <span style={spinnerStyle(size)} />
    ) : playing ? (
      <Pause size={size} fill="currentColor" aria-hidden="true" />
    ) : (
      <Play size={size} fill="currentColor" aria-hidden="true" />
    );

  if (compact) {
    return (
      <button
        ref={ref}
        type="button"
        onClick={onClick}
        aria-label={actionLabel}
        aria-pressed={playing}
        title={error ? errorText : undefined}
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
          border: `1px solid ${playing || error ? accent : 'var(--border-color)'}`,
          background: 'var(--bg-input)',
          color: accent,
        }}
      >
        <style>{KEYFRAMES}</style>
        <span style={{ width: 15, height: 15, borderRadius: '50%', display: 'grid', placeItems: 'center', background: accent, color: '#fff' }}>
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
                animation: playing ? `vipBar .9s ease-in-out ${i * 0.08}s infinite` : 'none',
              }}
            />
          ))}
        </span>
        {durationSec ? (
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
            {fmtTime(remaining)}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <div
      ref={ref}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 12px 10px 10px',
        borderRadius: 16,
        background: 'var(--bg-input)',
        border: `1px solid ${error ? accent : 'var(--border-color)'}`,
        minWidth: 0,
      }}
    >
      <style>{KEYFRAMES}</style>
      <button
        type="button"
        onClick={onClick}
        aria-label={actionLabel}
        aria-pressed={playing}
        style={{
          flexShrink: 0,
          width: 44,
          height: 44,
          borderRadius: '50%',
          border: 'none',
          cursor: 'pointer',
          display: 'grid',
          placeItems: 'center',
          background: accent,
          color: '#fff',
          boxShadow: error ? 'none' : '0 4px 14px rgba(var(--accent-rgb, 99,102,241), 0.35)',
        }}
      >
        {icon(18)}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--text-muted)',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            marginBottom: 6,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {heading}
        </div>
        {error && (
          <div role="alert" style={{ fontSize: 12, fontWeight: 600, color: accent, marginBottom: 4 }}>
            {errorText}
          </div>
        )}
        <div
          role="progressbar"
          aria-label={t('profile.voice.progress')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          style={{ display: 'flex', alignItems: 'center', gap: 2, height: 24 }}
        >
          {heights.map((h, i) => (
            <span
              key={i}
              style={{
                flex: 1,
                height: `${h * 100}%`,
                borderRadius: 2,
                background: i / heights.length < progress ? 'var(--accent, var(--color-primary))' : 'var(--border-color)',
                transition: 'background .15s',
              }}
            />
          ))}
        </div>
      </div>
      {durationSec ? (
        <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {fmtTime(remaining)}
        </span>
      ) : null}
      {onReport && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReport();
          }}
          aria-label={t('profile.voice.report')}
          title={t('profile.voice.report')}
          style={{
            flexShrink: 0,
            width: 32,
            height: 32,
            borderRadius: '50%',
            border: 'none',
            background: 'transparent',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Flag size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
