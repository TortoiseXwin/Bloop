import React from 'react';
import CoinIcon from '../shared/CoinIcon';
import { PAYER_RATE_LABELS } from '../../config/callConfig';
import usePayerPricing, { rateLabelFor } from '../../hooks/usePayerPricing';
import { formatSlotTime } from '../../hooks/useDemandBoost';

export function minutesUntilIST(hhmm) {
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
  const [th, tm] = hhmm.split(':').map(Number);
  return (th * 60 + tm) - (h * 60 + m);
}

export function PeakPricingNotice({ pricing, darkMode }) {
  if (!pricing) return null;
  const next = pricing.next;
  const startsSoon = !pricing.boosted && next && !next.tomorrow && minutesUntilIST(next.from) <= 60;
  if (!pricing.boosted && !startsSoon) return null;
  const text = pricing.boosted
    ? `Peak pricing ${pricing.priceMultiplier}x${pricing.activeUntil ? ` until ${formatSlotTime(pricing.activeUntil)}` : ''}`
    : `Peak pricing ${next.multiplier}x starts at ${formatSlotTime(next.from)}`;
  return (
    <div role="status" style={{
      margin: '0 auto 10px', maxWidth: 270, padding: '6px 12px', borderRadius: 999, textAlign: 'center', fontSize: 11.5, fontWeight: 700,
      color: darkMode ? '#fbbf24' : '#645309', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)',
    }}>
      {text}
    </div>
  );
}

export default function CoinRate({ mode, size = 13, darkMode }) {
  const pricing = usePayerPricing();
  const boosted = !!pricing?.boosted && !!pricing?.[mode];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
      <CoinIcon size={size} darkMode={darkMode} />
      {rateLabelFor(pricing, mode, PAYER_RATE_LABELS[mode])}
      {boosted && <span aria-label="Peak pricing" title="Peak pricing">⚡</span>}
    </span>
  );
}
