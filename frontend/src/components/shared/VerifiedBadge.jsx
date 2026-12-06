import React from 'react';

/**
 * Shared verification badge - used across Profile, Browse, Discover, Friends.
 *
 * Props:
 *   isVerified      - account verified (email) -> Tier 1
 *   genderVerified  - camera-based selfie match -> Tier 2
 *   idVerified      - government ID verified -> Tier 3 (gold)
 *   gender          - 'male' | 'female'
 *   size            - 'sm' | 'md' (default) | 'lg'
 *   showLabel       - show text label next to icon
 *   animate         - play badgePop entrance animation
 *
 * Tier hierarchy:
 *   Tier 3 (gold)   - ID verified -> highest trust
 *   Tier 2 (silver) - Photo verified
 *   Tier 1 (bronze) - Email verified
 */
export default function VerifiedBadge({
  isVerified,
  genderVerified,
  idVerified = false,
  gender,
  size = 'md',
  showLabel = false,
  animate = false,
}) {
  if (!isVerified && !genderVerified && !idVerified) return null;

  const sizes = {
    sm: { icon: 12, font: 9, pad: '1px 5px', gap: 3 },
    md: { icon: 14, font: 11, pad: '2px 8px', gap: 4 },
    lg: { icon: 18, font: 13, pad: '4px 12px', gap: 6 },
  };
  const s = sizes[size] || sizes.md;

  const animStyle = animate ? { animation: 'badgePop 0.5s cubic-bezier(0.34,1.56,0.64,1) both' } : {};

  // Tier 3: ID Verified - gold crown badge
  if (idVerified) {
    return (
      <span
        title="ID Verified — highest trust"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: s.gap,
          background: 'rgba(245,158,11,0.14)',
          color: '#d97706',
          border: '1px solid rgba(245,158,11,0.35)',
          borderRadius: 20,
          padding: s.pad,
          fontSize: s.font,
          fontWeight: 700,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          verticalAlign: 'middle',
          ...animStyle,
        }}
      >
        <svg width={s.icon} height={s.icon} viewBox="0 0 24 24" fill="#d97706" stroke="none">
          <path d="M5 16L3 5l5.5 5L12 2l3.5 8L21 5l-2 11H5zm0 3a1 1 0 000 2h14a1 1 0 000-2H5z" />
        </svg>
        {showLabel && 'ID Verified'}
      </span>
    );
  }

  // Tier 2: Gender / Photo Verified - silver shield badge
  if (genderVerified) {
    const genderLabel = gender === 'female' ? 'Verified Female' : gender === 'male' ? 'Verified Male' : 'Verified';
    const bg = gender === 'female' ? 'rgba(236,72,153,0.12)' : gender === 'male' ? 'rgba(59,130,246,0.12)' : 'rgba(139,92,246,0.12)';
    const color = gender === 'female' ? '#EC4899' : gender === 'male' ? '#3B82F6' : '#8B5CF6';
    return (
      <span
        title={genderLabel}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: s.gap,
          background: bg,
          color,
          border: `1px solid ${color}44`,
          borderRadius: 20,
          padding: s.pad,
          fontSize: s.font,
          fontWeight: 700,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          verticalAlign: 'middle',
          ...animStyle,
        }}
      >
        <svg width={s.icon} height={s.icon} viewBox="0 0 24 24" fill={color} stroke="none">
          <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
        {showLabel && genderLabel}
      </span>
    );
  }

  // Tier 1: Email Verified - bronze check badge
  return (
    <span
      title="Email Verified"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: s.gap,
        background: 'rgba(16,185,129,0.12)',
        color: '#10B981',
        border: '1px solid rgba(16,185,129,0.28)',
        borderRadius: 20,
        padding: s.pad,
        fontSize: s.font,
        fontWeight: 700,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        verticalAlign: 'middle',
        ...animStyle,
      }}
    >
      <svg width={s.icon} height={s.icon} viewBox="0 0 24 24" fill="#10B981" stroke="none">
        <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
      {showLabel && 'Verified'}
    </span>
  );
}

/**
 * UnverifiedEarnerBadge - shown on earner cards/profiles before they hit 5 qualifying calls.
 *
 * Props:
 *   onReport   - callback when payer taps "Report"
 *   size       - 'sm' | 'md' (default)
 *   showReport - whether to show the report button (default true)
 */
export function UnverifiedEarnerBadge({ onReport, size = 'md', showReport = true }) {
  const s =
    size === 'sm'
      ? { font: 9, pad: '1px 6px', gap: 4, iconSize: 11 }
      : { font: 11, pad: '2px 8px', gap: 5, iconSize: 13 };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span
        title="New companion — fewer than 5 verified calls completed"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: s.gap,
          background: 'rgba(234,179,8,0.12)',
          color: '#ca8a04',
          border: '1px solid rgba(234,179,8,0.3)',
          borderRadius: 20,
          padding: s.pad,
          fontSize: s.font,
          fontWeight: 700,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          verticalAlign: 'middle',
        }}
      >
        <svg width={s.iconSize} height={s.iconSize} viewBox="0 0 24 24" fill="none" stroke="#ca8a04" strokeWidth="2" strokeLinecap="round">
          <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
        </svg>
        New &amp; Unverified
      </span>
      {showReport && onReport && (
        <button
          onClick={onReport}
          style={{
            background: 'none',
            border: '1px solid rgba(239,68,68,0.3)',
            color: '#ef4444',
            borderRadius: 20,
            padding: s.pad,
            fontSize: s.font,
            fontWeight: 600,
            cursor: 'pointer',
            lineHeight: 1,
            whiteSpace: 'nowrap',
          }}
          title="Report this companion as fake"
        >
          Report fake
        </button>
      )}
    </span>
  );
}

/**
 * OnlineStatus - reusable across pages.
 *
 * Props:
 *   isOnline   - boolean
 *   status     - string (e.g., 'busy')
 *   lastActive - ISO date string (optional, for "X min ago")
 *   size       - pixel diameter (default 10)
 *   style      - extra styles
 */
export function OnlineStatus({ isOnline, status, lastActive, size = 10, style = {} }) {
  const isBusy = status === 'busy';
  let label = isBusy ? 'Busy' : isOnline ? 'Online' : 'Offline';
  if (!isOnline && !isBusy && lastActive) {
    const diff = Date.now() - new Date(lastActive).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) label = `${mins}m ago`;
    else if (mins < 1440) label = `${Math.floor(mins / 60)}h ago`;
    else label = `${Math.floor(mins / 1440)}d ago`;
  }

  return (
    <span
      title={label}
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: '50%',
        background: isBusy ? '#C4580A' : isOnline ? '#f59e0b' : '#9ca3af',
        border: '2px solid #fff',
        boxShadow: 'none',
        flexShrink: 0,
        ...style,
      }}
    />
  );
}
