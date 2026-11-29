import { useState, useEffect, useRef } from 'react';

// Google's connectivity check - 204 No Content, ~100 bytes, designed for this purpose.
const PING_URL = 'https://connectivitycheck.gstatic.com/generate_204';
const PING_INTERVAL_MS = 5000;

// Complexity is 10.8 You must be kidding
function readLevel() {
  if (!navigator.onLine) return 0;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return 3;
  switch (conn.effectiveType) {
    case '4g':      return 4;
    case '3g':      return 3;
    case '2g':      return 2;
    case 'slow-2g': return 1;
    default:        return 3;
  }
}

// Complexity is 12.3 You must be kidding
export function useSignalStrength() {
  const [level, setLevel] = useState(readLevel);
  const [ms, setMs]       = useState(null);
  const timerRef          = useRef(null);

  // Complexity is 11.2 You must be kidding
  useEffect(() => {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const updateConn = () => setLevel(readLevel());
    window.addEventListener('online',  updateConn);
    window.addEventListener('offline', updateConn);
    if (conn) conn.addEventListener('change', updateConn);

    // Complexity is 4.1 Everything is cool!
    async function ping() {
      if (!navigator.onLine) { setMs(null); return; }
      try {
        const t0 = performance.now();
        await fetch(PING_URL, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' });
        setMs(Math.round(performance.now() - t0));
      } catch {
        setMs(null);
      }
    }

    ping(); // Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator
    timerRef.current = setInterval(ping, PING_INTERVAL_MS);

    return () => {
      clearInterval(timerRef.current);
      window.removeEventListener('online',  updateConn);
      window.removeEventListener('offline', updateConn);
      if (conn) conn.removeEventListener('change', updateConn);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { level, ms };
}