import React from 'react';

// Single icon set + colors for audio / video / chat / referral, shared across tier and earnings views.
export const RATE_COLORS = {
  audio: '#6366f1',
  video: '#f59e0b',
  chat: '#14b8a6',
  referral: '#ec4899',
};

const svgProps = (size, color) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: color,
  strokeWidth: 2.2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
});

export function MicIcon({ size = 13, color = 'currentColor' }) {
  return (
    <svg {...svgProps(size, color)}>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="22" />
      <line x1="9" y1="22" x2="15" y2="22" />
    </svg>
  );
}

export function VidIcon({ size = 13, color = 'currentColor' }) {
  return (
    <svg {...svgProps(size, color)}>
      <polygon points="23 7 16 12 23 17 23 7" />
      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
    </svg>
  );
}

export function MsgIcon({ size = 13, color = 'currentColor' }) {
  return (
    <svg {...svgProps(size, color)}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function UsersIcon({ size = 13, color = 'currentColor' }) {
  return (
    <svg {...svgProps(size, color)}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}
