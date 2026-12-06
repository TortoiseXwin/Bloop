import { useEffect, useRef } from 'react';
import { useAdSense } from '../../hooks/useAdSense';

/**
 * Renders a single Google AdSense ad unit.
 * Returns null silently if AdSense is not configured (VITE_ADSENSE_CLIENT placeholder or missing).
 *
 * Props:
 *   adSlot   - numeric slot ID from AdSense dashboard (e.g. "1234567890")
 *   adFormat - "auto" | "rectangle" | "horizontal" | "vertical" (default: "auto")
 *   style    - extra inline styles for the wrapper div
 */
export default function GoogleAdUnit({ adSlot, adFormat = 'auto', style = {} }) {
  const adRef = useRef(null);
  const pushed = useRef(false);
  const isActive = useAdSense();

  useEffect(() => {
    if (!isActive || !adRef.current || pushed.current) return;
    pushed.current = true;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {}
  }, [isActive]);

  if (!isActive) return null;

  return (
    <div style={{ overflow: 'hidden', textAlign: 'center', width: '100%', ...style }}>
      <ins
        ref={adRef}
        className="adsbygoogle"
        style={{ display: 'block' }}
        data-ad-client={import.meta.env.VITE_ADSENSE_CLIENT}
        data-ad-slot={adSlot}
        data-ad-format={adFormat}
        data-full-width-responsive="true"
      />
    </div>
  );
}
