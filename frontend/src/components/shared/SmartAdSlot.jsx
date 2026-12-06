import AdSlot from './AdSlot';

/**
 * SmartAdSlot - premium-aware ad slot.
 * Premium users see nothing; free users see the AdSense unit (or placeholder).
 */
export default function SmartAdSlot({ adSlot, adFormat, label, style, isPremium = false }) {
  if (isPremium) return null;
  return <AdSlot adSlot={adSlot} adFormat={adFormat} label={label} style={style} />;
}
