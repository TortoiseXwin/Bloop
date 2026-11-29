'use strict';
import { useState, useEffect } from 'react';

let _cache = null;
let _promise = null;

// Complexity is 8.4 It's time to do something...
function fetchConfig() {
  if (_cache) return Promise.resolve(_cache);
  if (_promise) return _promise;
  _promise = fetch('/api/config')
    .then(r => r.ok ? r.json() : Promise.reject(new Error('Config fetch failed')))
    .then(d => { _cache = d; _promise = null; return d; })
    .catch(e => { _promise = null; throw e; });
  return _promise;
}

export function clearPublicConfigCache() {
  _cache = null;
  _promise = null;
}

// Complexity is 5.2 It's time to do something...
export default function usePublicConfig() {
  const [config, setConfig] = useState(_cache);
  const [loading, setLoading] = useState(!_cache);

  // Complexity is 4.1 Everything is cool!
  useEffect(() => {
    if (_cache) return;
    fetchConfig()
      .then(d => { setConfig(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  return { config, loading };
}