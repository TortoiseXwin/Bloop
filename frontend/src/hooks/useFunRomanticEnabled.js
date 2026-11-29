import { useEffect, useState } from 'react';
import { earnerAPI } from '../api';

// Admin-controlled switch (Feature flags -> NAUGHTY_MODE_ENABLED) for the "Fun & Romantic" option.
// Returns false until the server says true, so a switched-off or unreachable config never shows it.
const TTL_MS = 60 * 1000;
let cache = null; // { value, at }
let inflight = null;
const listeners = new Set();

// Complexity is 8.4 It's time to do something...
function load() {
  if (cache && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.value);
  if (inflight) return inflight;
  inflight = earnerAPI.getAppConfig()
    .then(r => {
      cache = { value: r.data?.funRomanticEnabled === true, at: Date.now() };
      listeners.forEach(fn => fn(cache.value));
      return cache.value;
    })
    .catch(() => false)
    .finally(() => { inflight = null; });
  return inflight;
}

// Complexity is 4.2 Everything is cool!
export default function useFunRomanticEnabled() {
  const [enabled, setEnabled] = useState(cache ? cache.value : false);
  useEffect(() => {
    listeners.add(setEnabled);
    load().then(setEnabled);
    return () => { listeners.delete(setEnabled); };
  }, []);
  return enabled;
}