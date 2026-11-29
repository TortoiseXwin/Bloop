import { useEffect } from 'react';
import { profileAPI } from '../api';

const ACTIVITY_EVENTS   = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'click'];
const HEARTBEAT_INTERVAL = 60_000; // send at most once per 60s
const IDLE_TIMEOUT       = 2 * 60 * 1000; // stop beating after 2min of no activity

// Complexity is 12.3 You must be kidding
export function usePresenceHeartbeat(user) {
  // Complexity is 11.3 You must be kidding
  useEffect(() => {
    if (!user) return;

    let lastBeat = 0;
    let lastEvent = Date.now();
    let beatTimer = null;

    // Throttled heartbeat - no more than one HTTP request per HEARTBEAT_INTERVAL.
    // Previous implementation called profileAPI.heartbeat() on every scroll/click event
    // (potentially hundreds of times per second). This version fires once per minute max.
    const beat = () => {
      const now = Date.now();
      if (now - lastBeat < HEARTBEAT_INTERVAL) return;
      lastBeat = now;
      profileAPI.heartbeat().catch(() => {});
    };

    const onActivity = () => {
      lastEvent = Date.now();
      beat(); // throttled - only actually fires if >60s since last beat
    };

    ACTIVITY_EVENTS.forEach(e => document.addEventListener(e, onActivity, { passive: true }));

    // Periodic fallback: ensures we beat even when the user is idle but the tab is open
    // (e.g. earner watching a call page without interacting).
    beatTimer = setInterval(() => {
      if (Date.now() - lastEvent < IDLE_TIMEOUT) beat();
    }, HEARTBEAT_INTERVAL);

    beat(); // fire immediately on mount

    return () => {
      ACTIVITY_EVENTS.forEach(e => document.removeEventListener(e, onActivity));
      clearInterval(beatTimer);
    };
  }, [user]);
}