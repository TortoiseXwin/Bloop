import React from 'react';
import { EARNER_RATE_LABELS } from '../../config/callConfig';

/* __________________________________________________________________________
   Earner mode config - the ONE source of truth for audio/video/chat across
   the earner Home, Calls, and Coins surfaces.
   __________________________________________________________________________ */

// Green is the app's presence/online semantic (never the availability accent).
export const LIVE_COLOR = '#22c55e';

export const EARNER_MODES = [
  {
    key: 'audio',
    label: 'Audio',
    color: '#6366f1',
    grad: 'linear-gradient(135deg,#6366f1,#4f46e5)',
    rateLabel: EARNER_RATE_LABELS.audio,
  },
  {
    key: 'video',
    label: 'Video',
    color: '#8b5cf6',
    grad: 'linear-gradient(135deg,#8b5cf6,#06b6d4)',
    rateLabel: EARNER_RATE_LABELS.video,
  },
  {
    key: 'chat',
    label: 'Chat',
    color: '#10b981',
    grad: 'linear-gradient(135deg,#10b981,#059669)',
    rateLabel: '₹10/4 msgs',
  },
];

// Keyed lookup for quick access, e.g. MODE_BY_KEY.audio.color
export const MODE_BY_KEY = EARNER_MODES.reduce((acc, m) => { acc[m.key] = m; return acc; }, {});

/* Canonical audio/video/chat glyphs (24x24, 2.4 stroke - the "Bloop icon
   style"). One implementation for every earner surface. */
export function ModeIcon({ mode, size = 16 }) {
  const common = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round',
    strokeLinejoin: 'round', 'aria-hidden': true,
  };

  if (mode === 'video') {
    return (
      <svg {...common}>
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
      </svg>
    );
  }

  if (mode === 'chat') {
    return (
      <svg {...common}>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }

  // audio (phone)
  return (
    <svg {...common}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 5.71 5.71l.97-.97a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}