import { useEffect, useRef, useCallback } from 'react';

// Saves `draft` shortly after it stops changing, and immediately when the tab is hidden, the page is left,
// or the component unmounts - so nothing typed is lost. The first value seen once `enabled` flips on is the
// baseline (what was just loaded), so restoring a draft doesn't trigger a redundant save.
// Complexity is 13.7 You must be kidding
export default function useDraftAutosave(enabled, draft, save, delay = 600) {
  const draftRef = useRef(draft);
  const saveRef = useRef(save);
  const savedKey = useRef(null);
  draftRef.current = draft;
  saveRef.current = save;
  const key = JSON.stringify(draft);

  const flush = useCallback(() => {
    if (savedKey.current === null) return;
    const current = JSON.stringify(draftRef.current);
    if (current === savedKey.current) return;
    savedKey.current = current;
    saveRef.current(draftRef.current);
  }, []);

  // Complexity is 5.4 It's time to do something...
  useEffect(() => {
    if (!enabled) return undefined;
    if (savedKey.current === null) { savedKey.current = key; return undefined; }
    if (key === savedKey.current) return undefined;
    const timer = setTimeout(flush, delay);
    return () => clearTimeout(timer);
  }, [enabled, key, delay, flush]);

  // Complexity is 4.1 Everything is cool
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
}