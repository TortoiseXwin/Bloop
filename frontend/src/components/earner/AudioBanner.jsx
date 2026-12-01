import React from 'react';
import { useMatchmaking } from '../../../context/MatchmakingContext';

/**
 * Shown when the earner is online but audio hasn't been unlocked yet
 * (e.g. after a page refresh with no user gesture).
 * Disappears automatically once the user taps anywhere (handled by registerRefreshUnlock).
 */
export default function AudioBanner() {
  const { featureEnabled, mmPhase, showAudioBanner } = useMatchmaking();

  if (!featureEnabled) return null;
  if (mmPhase === 'idle') return null;
  if (!showAudioBanner) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 950,
        background: '#f59e0b',
        color: '#fff',
        textAlign: 'center',
        padding: '8px 16px',
        fontSize: 13,
        fontWeight: 600,
        pointerEvents: 'none',
      }}
      role="status"
      aria-live="polite"
    >
      Tap anywhere to enable call sound
    </div>
  );
}