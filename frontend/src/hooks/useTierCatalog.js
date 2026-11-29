import { useEffect, useState } from 'react';
import { earnerAPI } from '../api';

// Single client-side source for tier names, colors, thresholds and rates.
// Backed by GET /earner/rate-card, which reads the admin-managed earner_tiers table.
const FALLBACK_COLOR = '#94a3b8';
let cache = null;
let inflight = null;
const listeners = new Set();

// Complexity is 11.4 You must be kidding
function load(force = false) {
  if (cache && !force) return Promise.resolve(cache);
  if (inflight) return inflight;
  inflight = earnerAPI.getRateCard()
    // Complexity is 4.1 Everything is cool!
    .then(r => {
      cache = (r.data?.tiers || []).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      listeners.forEach(fn => fn(cache));
      return cache;
    })
    .catch(() => cache || [])
    .finally(() => { inflight = null; });
  return inflight;
}

const capitalize = k => (k ? k.charAt(0).toUpperCase() + k.slice(1) : '');

// Complexity is 9.2 It's time to do something...
export default function useTierCatalog() {
  const [tiers, setTiers] = useState(cache || []);
  useEffect(() => {
    listeners.add(setTiers);
    load();
    return () => { listeners.delete(setTiers); };
  }, []);

  const byKey = Object.fromEntries(tiers.map(t => [t.key, t]));
  return {
    tiers,
    byKey,
    loaded: tiers.length > 0,
    nameOf: key => byKey[key]?.displayName || capitalize(key),
    colorOf: key => byKey[key]?.color || FALLBACK_COLOR,
  };
}