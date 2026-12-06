/**
 * BloopLoader – branded loading/searching spinner.
 * Replaces generic spinners and "Loading..." text everywhere.
 *
 * Props:
 *   message  – text shown below the logo (default: BRAND.loadingMessage)
 *   size     – logo size in px (default: 40, compact mode auto-shrinks to 28)
 *   darkMode – boolean
 *   fullPage – boolean: vertically centred, ~60vh tall
 *   compact  – boolean: smaller padding + smaller logo, for in-page sections
 *   overlay  – boolean: renders as an absolute-positioned overlay (semi-transparent)
 */
import React from 'react';
import BloopLogo from './BloopLogo';
import { BRAND } from '../../config/brand';

export default function BloopLoader({
  message,
  size,
  darkMode = false,
  fullPage = false,
  compact = false,
  overlay = false,
}) {
  const muted = darkMode ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.4)';
  const resolvedSize = size ?? (compact ? 28 : 40);
  const resolvedMessage = message ?? BRAND.loadingMessage;

  const inner = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: compact ? 10 : 14 }}>
      <style>{`
        @keyframes bloopPulse {
          0%, 100% { opacity: 1;    transform: scale(1); }
          50%      { opacity: 0.55; transform: scale(0.88); }
        }
        @keyframes bloopDot {
          0%, 80%, 100% { opacity: 0.25; transform: scale(0.7); }
          40%           { opacity: 1;    transform: scale(1); }
        }
      `}</style>

      <div style={{ animation: 'bloopPulse 1.6s ease-in-out infinite' }}>
        <BloopLogo size={resolvedSize} darkMode={darkMode} withText={!compact} />
      </div>

      {resolvedMessage && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6,
          fontSize: compact ? 12 : 13, color: muted, fontWeight: 500,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}>
          <span>{resolvedMessage}</span>
          <span style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
            {[0, 0.28, 0.56].map((delay, i) => (
              <span key={i} style={{
                width: 4, height: 4, borderRadius: '50%', background: muted,
                display: 'inline-block',
                animation: `bloopDot 1.4s ease-in-out ${delay}s infinite`,
              }} />
            ))}
          </span>
        </div>
      )}
    </div>
  );

  if (overlay) {
    return (
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: darkMode ? 'rgba(15,15,26,0.72)' : 'rgba(248,249,250,0.78)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        zIndex: 5,
        animation: 'fadeIn 0.18s ease',
      }}>
        {inner}
      </div>
    );
  }

  if (fullPage) {
    return (
      <div style={{
        minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'transparent',
      }}>
        {inner}
      </div>
    );
  }

  return (
    <div style={{
      padding: compact ? '24px 16px' : '40px 20px',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {inner}
    </div>
  );
}
