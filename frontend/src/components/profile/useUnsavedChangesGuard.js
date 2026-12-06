import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { UNSAFE_NavigationContext } from 'react-router-dom';

/**
 * Blocks leaving the page while `when` is true. The app uses <BrowserRouter> (no data
 * router), so react-router's useBlocker isn't available; instead this:
 *   - intercepts in-app push/replace navigations (links, navigate('/x')),
 *   - keeps a guard history entry so the browser/OS back button lands here first,
 *   - warns on reload / tab close (beforeunload).
 *
 * Returns { blocked, proceed, cancel, leave }:
 *   blocked          - true while the "discard changes?" dialog should show
 *   proceed          - continue the blocked navigation
 *   cancel           - stay on the page
 *   leave(fallback)  - go back one page (used by the page's own Back button), skipping the guard entry
 */
export default function useUnsavedChangesGuard(when) {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [pending, setPending] = useState(null);
  const whenRef = useRef(when);
  const guardRef = useRef(false);
  const leavingRef = useRef(false); // set once we navigate away on purpose
  whenRef.current = when && !leavingRef.current;

  // In-app navigations
  useEffect(() => {
    if (!when || !navigator) return undefined;
    const { push, replace } = navigator;
    navigator.push = (...args) => {
      if (!whenRef.current) return push.apply(navigator, args);
      setPending(() => () => push.apply(navigator, args));
      return undefined;
    };
    navigator.replace = (...args) => {
      if (!whenRef.current) return replace.apply(navigator, args);
      setPending(() => () => replace.apply(navigator, args));
      return undefined;
    };
    return () => { navigator.push = push; navigator.replace = replace; };
  }, [when, navigator]);

  // Browser back: a duplicate entry for this URL absorbs the first back press.
  useEffect(() => {
    if (!when) return undefined;
    if (!guardRef.current) {
      window.history.pushState(window.history.state, '', window.location.href);
      guardRef.current = true;
    }
    const onPop = () => {
      if (!whenRef.current) return;
      guardRef.current = false;
      setPending(() => () => window.history.back());
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // Clean again (saved or discarded): drop the guard entry so Back works in one press.
      if (guardRef.current && !whenRef.current && !leavingRef.current) {
        guardRef.current = false;
        window.history.back();
      }
    };
  }, [when]);

  // Reload / tab close
  useEffect(() => {
    if (!when) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [when]);

  const proceed = useCallback(() => {
    const go = pending;
    setPending(null);
    leavingRef.current = true;
    whenRef.current = false;
    go?.();
  }, [pending]);

  const cancel = useCallback(() => {
    setPending(null);
    // Back press consumed the guard entry - put it back.
    if (whenRef.current && !guardRef.current) {
      window.history.pushState(window.history.state, '', window.location.href);
      guardRef.current = true;
    }
  }, []);

  /** Leave via the page's own Back button. Asks first when there are unsaved changes. */
  const leave = useCallback((fallback) => {
    const go = () => {
      const steps = guardRef.current ? 2 : 1;
      guardRef.current = false;
      leavingRef.current = true;
      whenRef.current = false;
      if (window.history.length > steps) window.history.go(-steps);
      else fallback?.();
    };
    if (whenRef.current) setPending(() => go);
    else go();
  }, []);

  return { blocked: !!pending, proceed, cancel, leave };
}
