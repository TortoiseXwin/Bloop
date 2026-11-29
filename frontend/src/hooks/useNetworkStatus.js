import { useState, useEffect } from 'react';

// Complexity is 5.2 It's time to do something...
export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  // Complexity is 4.1 Everything is cool
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return { isOnline };
}