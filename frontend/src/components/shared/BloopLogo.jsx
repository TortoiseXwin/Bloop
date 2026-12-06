import React from 'react';
import { BRAND } from '../../config/brand';

/**
 * BloopLogo — SVG infinity/loop mark.
 * Wordmark + gradient colours read from src/config/brand.js so the brand
 * can be re-skinned in one place.
 *
 * Props:
 *   size      - px dimension of the SVG icon (default 28)
 *   darkMode  - boolean, shifts gradient colours for dark backgrounds
 *   withText  - boolean, renders the brand wordmark beside the icon
 *   style     - extra style overrides on the wrapper
 */
const BloopLogo = ({ size = 28, darkMode = false, withText = false, style = {} }) => {
  const id = `bloopGrad_${size}`;
  const textId = `bloopTextGrad_${size}`;

  const colorA = darkMode ? BRAND.logo.gradientFromDark : BRAND.logo.gradientFrom;
  const colorB = darkMode ? BRAND.logo.gradientToDark : BRAND.logo.gradientTo;

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.32, lineHeight: 1, ...style }}>
      {/* Infinity mark */}
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none"
        xmlns="http://www.w3.org/2000/svg" style={{ flexShrink: 0 }} aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={colorA} />
            <stop offset="100%" stopColor={colorB} />
          </linearGradient>
        </defs>
        <path
          d="
            M 18 18
            C 18 18, 14 10, 8 10
            C 2 10, 2 26, 8 26
            C 14 26, 18 18, 18 18
            C 18 18, 22 10, 28 10
            C 34 10, 34 26, 28 26
            C 22 26, 18 18, 18 18
            Z
          "
          stroke={`url(#${id})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {/* Optional wordmark */}
      {withText && (
        <svg height={size * 0.72} viewBox="0 0 88 24" fill="none"
          xmlns="http://www.w3.org/2000/svg" style={{ flexShrink: 0 }} aria-label={BRAND.shortName}>
          <defs>
            <linearGradient id={textId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={colorA} />
              <stop offset="100%" stopColor={colorB} />
            </linearGradient>
          </defs>
          <text x="0" y="20" fontFamily="Poppins, Montserrat, sans-serif" fontWeight="900"
            fontSize="22" letterSpacing="-0.8" fill={`url(#${textId})`}>
            {BRAND.shortName}
          </text>
        </svg>
      )}
    </span>
  );
};

export default BloopLogo;
