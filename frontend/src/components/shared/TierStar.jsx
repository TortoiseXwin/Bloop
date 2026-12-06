import React, { useId } from 'react';
import useTierCatalog from '../../hooks/useTierCatalog';

const STAR_PATH = 'M12,2 L14,10 L22,12 L14,14 L12,22 L10,14 L2,12 L10,10 Z';

export function TierStar({ color = '#94a3b8', size = 14, style }) {
  const id = `ts${useId().replace(/:/g, '')}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ flexShrink: 0, filter: `drop-shadow(0 1px 3px ${color}88)`, ...style }}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={color} />
          <stop offset="100%" stopColor={`${color}bb`} />
        </linearGradient>
      </defs>
      <path d={STAR_PATH} fill={`url(#${id})`} />
    </svg>
  );
}

// Star + tier name pill. plain drops the pill background for inline text use.
export function TierBadge({ tierKey, size = 12, plain = false, suffix = '', style }) {
  const { nameOf, colorOf } = useTierCatalog();
  if (!tierKey) return null;
  const color = colorOf(tierKey);

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: Math.round(size * 0.4),
        color,
        fontWeight: 700,
        fontSize: Math.round(size * 0.9),
        letterSpacing: '0.02em',
        ...(plain
          ? {}
          : {
              padding: `2px ${Math.round(size * 0.8)}px 2px ${Math.round(size * 0.45)}px`,
              borderRadius: 999,
              background: `${color}18`,
              border: `1px solid ${color}44`,
            }),
        ...style,
      }}
    >
      <TierStar color={color} size={size + 2} />
      {nameOf(tierKey)}
      {suffix}
    </span>
  );
}

export default TierStar;
