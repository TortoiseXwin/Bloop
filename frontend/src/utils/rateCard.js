import { useEffect, useState } from 'react';
import { earnerAPI } from '../api';
import { TIER_PAISE_PER_MIN, EARNER_RATE_LABELS } from '../config/callConfig';

// Earner rates come from the admin Tier Engine via /api/earner/rate-card.
// The callConfig constants are only a fallback until it loads (or if it fails).
let cache = null;
let inflight = null;

export function loadRateCard() {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = earnerAPI.getRateCard()
      .then(r => { cache = r.data; return cache; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export function useRateCard() {
  const [card, setCard] = useState(cache);
  useEffect(() => {
    if (cache) return;
    let alive = true;
    loadRateCard().then(c => { if (alive) setCard(c); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return card;
}

const pick = (obj, surface) => (surface === 'video' ? obj.videoPaise : obj.audioPaise);

export function earnerRatePaise(card, tierKey, surface) {
  if (card) {
    if (!card.tiered) return pick(card.equal, surface);
    const t = card.tiers.find(x => x.key === tierKey) || card.tiers[0];
    if (t) return pick(t, surface);
  }
  return (TIER_PAISE_PER_MIN[tierKey] || TIER_PAISE_PER_MIN.starter)[surface];
}

const fmt = p => '₹' + (p / 100).toFixed(2).replace(/\.00$/, '');

export function rateRangeLabel(card, surface) {
  if (!card) return EARNER_RATE_LABELS[surface];
  const vals = card.tiered && card.tiers.length ? card.tiers.map(t => pick(t, surface)) : [pick(card.equal, surface)];
  const min = Math.min(...vals), max = Math.max(...vals);
  return min === max ? `${fmt(min)}/min` : `${fmt(min)}–${fmt(max)}/min`;
}

export function useEarnerRateLabel(surface) {
  return rateRangeLabel(useRateCard(), surface);
}