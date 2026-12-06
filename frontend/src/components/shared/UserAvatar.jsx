import React, { useState } from 'react';
import BoringAvatar from 'boring-avatars';
import { getAvatarUrl, getBoringSeedFromPic, BORING_COLORS, getIllustratedAvatarData, getIllustratedTileStyle } from '../../utils/avatar';

const INITIAL_STYLES = [
  { bg: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(99,102,241,0.45)' },
  { bg: 'linear-gradient(135deg, #ec4899, #f43f5e)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(236,72,153,0.45)' },
  { bg: 'linear-gradient(135deg, #0ea5e9, #06b6d4)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(14,165,233,0.45)' },
  { bg: 'linear-gradient(135deg, #10b981, #059669)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(16,185,129,0.45)' },
  { bg: 'linear-gradient(135deg, #f59e0b, #ef4444)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(245,158,11,0.45)' },
  { bg: 'linear-gradient(135deg, #8b5cf6, #ec4899)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(139,92,246,0.45)' },
  { bg: 'linear-gradient(135deg, #14b8a6, #6366f1)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(20,184,166,0.45)' },
  { bg: 'linear-gradient(135deg, #f97316, #fcd34d)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(249,115,22,0.45)' },
  { bg: 'linear-gradient(135deg, #a855f7, #3b82f6)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(168,85,247,0.45)' },
  { bg: 'linear-gradient(135deg, #22d3ee, #10b981)', color: '#fff', border: 'none', shadow: '0 2px 8px rgba(34,211,238,0.45)' },
  { bg: 'linear-gradient(135deg, #1e1b4b, #312e81)', color: '#a78bfa', border: '1.5px solid rgba(167,139,250,0.4)', shadow: '0 2px 8px rgba(49,46,129,0.5)' },
  { bg: 'linear-gradient(135deg, #052e16, #064e3b)', color: '#34d399', border: '1.5px solid rgba(52,211,153,0.35)', shadow: '0 2px 8px rgba(6,78,59,0.5)' },
  { bg: 'linear-gradient(135deg, #4a044e, #831843)', color: '#f9a8d4', border: '1.5px solid rgba(249,168,212,0.35)', shadow: '0 2px 8px rgba(131,24,67,0.5)' },
  { bg: 'linear-gradient(135deg, #0c1445, #0e3a5c)', color: '#67e8f9', border: '1.5px solid rgba(103,232,249,0.35)', shadow: '0 2px 8px rgba(14,58,92,0.5)' },
  { bg: 'linear-gradient(135deg, #27200a, #422006)', color: '#fcd34d', border: '1.5px solid rgba(252,211,77,0.35)', shadow: '0 2px 8px rgba(66,32,6,0.5)' },
  { bg: 'rgba(99,102,241,0.15)', color: '#818cf8', border: '1.5px solid rgba(99,102,241,0.4)', shadow: 'none' },
  { bg: 'rgba(236,72,153,0.12)', color: '#f472b6', border: '1.5px solid rgba(236,72,153,0.35)', shadow: 'none' },
  { bg: 'rgba(16,185,129,0.12)', color: '#34d399', border: '1.5px solid rgba(16,185,129,0.35)', shadow: 'none' },
  { bg: 'rgba(245,158,11,0.12)', color: '#fbbf24', border: '1.5px solid rgba(245,158,11,0.35)', shadow: 'none' },
  { bg: 'rgba(14,165,233,0.12)', color: '#38bdf8', border: '1.5px solid rgba(14,165,233,0.35)', shadow: 'none' },
];

function getInitialStyle(name) {
  const seed = (name || '?').split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return INITIAL_STYLES[seed % INITIAL_STYLES.length];
}

export default function UserAvatar({ user, size = 40, onClick, style = {}, className = '', forceInitials = false }) {
  // Remember which URL failed, so a new photo is tried as soon as src changes
  const [erroredSrc, setErroredSrc] = useState(null);
  const photoUrl = !forceInitials ? getAvatarUrl(user) : null;
  const src = photoUrl && photoUrl !== erroredSrc ? photoUrl : null;

  const base = {
    width: size,
    height: size,
    borderRadius: '50%',
    display: 'block',
    flexShrink: 0,
    cursor: onClick ? 'pointer' : 'default',
    overflow: 'hidden',
    ...style,
  };

  // Illustrated sprite-sheet tile (e.g. "illustrated:female:3")
  const illustratedData = !forceInitials ? getIllustratedAvatarData(user?.profile_picture) : null;
  if (illustratedData) {
    const tileStyle = getIllustratedTileStyle(illustratedData.index, size, illustratedData.gender);
    return <div onClick={onClick} className={className} style={{ ...base, ...tileStyle }} />;
  }

  // Programmatic BoringAvatar selected from the in-app picker
  const boringSeed = !forceInitials ? getBoringSeedFromPic(user?.profile_picture) : null;
  if (boringSeed) {
    return (
      <div onClick={onClick} className={className} style={{ ...base, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <BoringAvatar size={size} name={boringSeed} variant="beam" colors={BORING_COLORS} />
      </div>
    );
  }

  if (!src) {
    const s = getInitialStyle(user?.name);
    return (
      <div
        onClick={onClick}
        className={className}
        style={{
          ...base,
          background: s.bg,
          border: s.border,
          boxShadow: s.shadow,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: Math.round(size * 0.42),
          fontWeight: 800,
          color: s.color,
          fontFamily: '"Inter", system-ui, sans-serif',
          userSelect: 'none',
          boxSizing: 'border-box',
          letterSpacing: '-0.5px',
        }}
      >
        {(user?.name || '?')[0].toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={user?.name || 'User'}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onClick={onClick}
      onError={() => setErroredSrc(src)}
      className={className}
      style={{ ...base, objectFit: 'cover' }}
    />
  );
}
