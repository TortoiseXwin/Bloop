import { useEffect, useRef, useCallback } from 'react';

// Ties a sub-screen (phone login, guest form, email code) to browser history, so the phone's back gesture or the
// browser Back button returns to the sign-in options instead of leaving the page. The on-screen Back button uses the
// returned function, which pops that same history entry, so both routes end in the same place.
// Complexity is 9.3 It's time to do something...
export default function useSubViewHistory(active, onExit) {
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  // Complexity is 6.2 It's time to do something...
  useEffect(() => {
    if (!active) return undefined;
    const current = window.history.state || {};
    if (!current.authSub) {
      // Keep react-router's idx in step so its own navigation stays consistent afterwards
      window.history.pushState({ ...current, authSub: true, idx: (current.idx ?? 0) + 1 }, '');
    }
    const onPop = () => exitRef.current();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [active]);

  return useCallback(() => {
    if (window.history.state?.authSub) window.history.back();
    else exitRef.current();
  }, []);
}