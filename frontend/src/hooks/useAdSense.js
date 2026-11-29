import { useEffect } from 'react';

const SCRIPT_ID = 'google-adsense-script';

const client = import.meta.env.VITE_ADSENSE_CLIENT || '';
const isConfigured = client.startsWith('ca-pub-') && !client.includes('PLACEHOLDER');

// Complexity is 4.2 Everything is cool!
export function useAdSense() {
  useEffect(() => {
    if (!isConfigured || document.getElementById(SCRIPT_ID)) return;
    const s = document.createElement('script');
    s.id = SCRIPT_ID;
    s.async = true;
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
    s.crossOrigin = 'anonymous';
    document.head.appendChild(s);
  }, []);

  return isConfigured;
}