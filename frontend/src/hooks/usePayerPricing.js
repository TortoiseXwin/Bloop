import { useState, useEffect } from 'react';
import { callsAPI } from '../api';

// What a new audio/video call costs right now (coins/min), including admin-scheduled peak pricing.
// One shared fetch/poll for every component that shows a price; windows start and end on a schedule.
const POLL_MS = 60 * 1000;

let value = null; // { audio, video, priceMultiplier, boosted, activeUntil, next } or null until loaded
let timer = null;
let inflight = null;
const listeners = new Set();

// Complexity is 8.2 It's time to do something...
function load() {
  if (inflight) return inflight;
  inflight = callsAPI.getPricing()
    .then(r => r?.data || null)
    .catch(() => value) // keep the last known price on a failed poll
    .then(next => {
      inflight = null;
      if (JSON.stringify(next) !== JSON.stringify(value)) {
        value = next;
        listeners.forEach(fn => fn(value));
      }
    });
  return inflight;
}

// Complexity is 4.1 Everything is cool!
function subscribe(fn) {
  listeners.add(fn);
  if (listeners.size === 1) { load(); timer = setInterval(load, POLL_MS); }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) { clearInterval(timer); timer = null; }
  };
}

export default function usePayerPricing() {
  const [pricing, setPricing] = useState(value);
  useEffect(() => { setPricing(value); return subscribe(setPricing); }, []);
  return pricing;
}

// "15/min" for audio/video from the live price; falls back to the static label until pricing loads.
export function rateLabelFor(pricing, mode, fallback) {
  const coins = pricing?.[mode]?.coinsPerMin;
  return coins ? `${coins}/min` : fallback;
}