import React from 'react';
import GoogleAdUnit from './GoogleAdUnit';
import { useAdSense } from '../../hooks/useAdSense';

/**
 * AdSlot — drop-in ad placement.
 * Renders a real AdSense unit when VITE_ADSENSE_CLIENT + adSlot are set;
 * otherwise shows a styled placeholder so the layout space is reserved.
 *
 * Props:
 *   adSlot    - AdSense ad-unit slot ID (e.g. "1234567890")
 *   adFormat  - "auto" | "rectangle" | "horizontal" (default: "auto")
 *   label     - label shown in the placeholder (default: "Advertisement")
 *   style     - extra wrapper styles
 */
export default function AdSlot({ adSlot, adFormat = 'auto', label = 'Advertisement', style = {} }) {
  const isActive = useAdSense();

  if (isActive && adSlot) {
    return <GoogleAdUnit adSlot={adSlot} adFormat={adFormat} style={style} />;
  }

  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      minHeight: 90, width: '100%', borderRadius: 10,
      border: '1px dashed rgba(148,163,184,0.25)',
      background: 'rgba(148,163,184,0.04)',
      color: 'rgba(148,163,184,0.5)',
      fontSize: 11, fontWeight: 600, letterSpacing: '0.08em',
      textTransform: 'uppercase', userSelect: 'none',
      ...style,
    }}>
      {label}
    </div>
  );
}
