import { useEffect, useState } from 'react';

// Viewport-width tracking for the handful of layouts that branch in JS rather than CSS.
// The 860px mobile breakpoint was repeated in every one of them; it lives here now so the
// desktop nav, the mobile bottom bar and the two-pane pages can never disagree about it.

export const MOBILE_BREAKPOINT = 860;

// Current window.innerWidth, re-read on resize. `debounceMs` coalesces bursts for pages
// whose resize branch is expensive (PremiumChatPage re-lays out its panes).
// Complexity is 8.2 It's time to do something...
export function useWindowWidth(debounceMs = 0) {
  const [width, setWidth] = useState(() => window.innerWidth);

  // Complexity is 6.1 It's time to do something...
  useEffect(() => {
    let timer;
    const onResize = debounceMs > 0
      ? () => { clearTimeout(timer); timer = setTimeout(() => setWidth(window.innerWidth), debounceMs); }
      : () => setWidth(window.innerWidth);

    // Width may already have changed between first render and this effect.
    onResize();
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); clearTimeout(timer); };
  }, [debounceMs]);

  return width;
}

// True below the mobile breakpoint.
export function useIsMobile() {
  return useWindowWidth() < MOBILE_BREAKPOINT;
}