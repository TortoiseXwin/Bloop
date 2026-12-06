import React, { useRef } from 'react';

let _coinUid = 0;

// Same infinity-mark path as BloopLogo.jsx – shares CoinIcon's 0 0 36 36
// viewBox and (18,18) center, so it drops in with just a scale transform.
const LOGO_PATH = `
  M 18 18
  C 18 18, 14 10, 8 10
  C 2 10, 2 26, 8 26
  C 14 26, 18 18, 18 18
  C 18 18, 22 10, 28 10
  C 34 10, 34 26, 28 26
  C 22 26, 18 18, 18 18
  Z
`;

/*
  Premium Halo Coin
  – Deep-purple filled face gives the coin visual weight
  – Thick gradient metallic rim (indigo → violet → teal) circles the edge
  – Outer + inner hairline rings simulate coin-edge depth
  – Specular radial glow adds top-left lit reflection
  – White Bloop infinity mark inscribed in the face, with a soft glow pass
    behind it for depth, scaled to fit inside the inner separator ring
*/
export default function CoinIcon({ size = 22, darkMode = false }) {
  const n = useRef(null);
  if (n.current === null) n.current = ++_coinUid;
  const uid = n.current;
  /* unique IDs so multiple coins on one page don't fight over defs */
  const dFace = `ci_f${uid}`;
  const dRim  = `ci_m${uid}`;
  const dSpec = `ci_s${uid}`;
  const dGlow = `ci_g${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <defs>
        {/* Coin face: deep purple – top-left brighter, bottom-right very dark */}
        <radialGradient id={dFace} cx="12" cy="11" r="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%"   stopColor={darkMode ? '#4c2080' : '#3b1472'} />
          <stop offset="100%" stopColor={darkMode ? '#160540' : '#0e0322'} />
        </radialGradient>

        {/* Metallic halo rim: soft indigo → brand purple → teal accent */}
        <linearGradient id={dRim} x1="1" y1="1" x2="35" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%"   stopColor="#a78bfa" />
          <stop offset="48%"  stopColor="#7c3aed" />
          <stop offset="100%" stopColor="#2dd4bf" />
        </linearGradient>

        {/* Specular: diffuse top-left reflection */}
        <radialGradient id={dSpec} cx="10" cy="10" r="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%"   stopColor="rgba(255,255,255,0.32)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0)"    />
        </radialGradient>

        {/* Soft blur behind the logo mark, for a subtle glow/depth effect */}
        <filter id={dGlow} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
      </defs>

      {/* Coin face – filled deep-purple disc gives the icon visual weight */}
      <circle cx="18" cy="18" r="17" fill={`url(#${dFace})`} />

      {/* Metallic gradient rim – thick outer band, acts as the "halo" */}
      <circle cx="18" cy="18" r="14.8"
        stroke={`url(#${dRim})`} strokeWidth="5.5" fill="none" />

      {/* Outer edge highlight – bright top-arc, simulates coin beveled edge */}
      <circle cx="18" cy="18" r="17"
        stroke="rgba(255,255,255,0.2)" strokeWidth="0.7" fill="none" />

      {/* Inner separator – crisp line between face field and metallic rim */}
      <circle cx="18" cy="18" r="11.8"
        stroke="rgba(255,255,255,0.16)" strokeWidth="0.7" fill="none" />

      {/* Specular overlay on the face */}
      <circle cx="18" cy="18" r="17" fill={`url(#${dSpec})`} />

      {/* Bloop infinity mark – white, with a soft glow pass behind the crisp
          stroke for depth. Scaled to fit inside the inner separator ring. */}
      <g transform="translate(18,18) scale(0.65) translate(-18,-18)">
        <path
          d={LOGO_PATH}
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${dGlow})`}
        />
        <path
          d={LOGO_PATH}
          stroke="rgba(255,255,255,0.97)"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
