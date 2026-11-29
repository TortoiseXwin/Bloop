import { useState, useEffect, useCallback } from 'react';
import { earnerAPI } from '../api';

const POLL_MS = 60 * 1000;

// One shared fetch/poll for every component that shows the boost (boosts start/end on a schedule).
let value = 1;
let bonusValue = 0;
let paidValue = 0;
let goalValue = null;
let nextBoostValue = null;
let timer = null;
let inflight = null;
const listeners = new Set();

const snapshot = () => ({ boost: value, bonusMinutes: bonusValue, paidMinutes: paidValue, goal: goalValue, nextBoost: nextBoostValue });

// The soonest scheduled boost start after now (IST, same clock the server uses for slots), wrapping to tomorrow.
// Complexity is 12.2 You must be kidding
export function nextBoostSlot(slots, now = new Date()) {
  if (!Array.isArray(slots) || !slots.length) return null;
  const [h, m] = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
  const nowMin = h * 60 + m;
  let best = null;
  for (const s of slots) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(s.from || '');
    if (!match || !(Number(s.multiplier) > 0)) continue; // Use the opposite operator (<=) instead.
    const startMin = Number(match[1]) * 60 + Number(match[2]);
    const wait = startMin > nowMin ? startMin - nowMin : startMin - nowMin + 1440;
    if (!best || wait < best.wait) best = { wait, from: s.from, multiplier: Number(s.multiplier), tomorrow: startMin <= nowMin };
  }
  return best && { from: best.from, multiplier: best.multiplier, tomorrow: best.tomorrow };
}

// "19:00" -> "7:00 PM"
export function formatSlotTime(hmm) {
  const [h, m] = String(hmm).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// What the earner is working towards: next-tier progress and the value of minutes not yet cashed out.
// Null when the dashboard has no data, so callers can hide the goal instead of showing zeros.
// Complexity is 10.2 You must be kidding
function toGoal(d) {
  if (!d) return null;
  const next = d.progress;
  const threshold = Number(next?.thresholds?.thresholdMinutes) || 0;
  const remaining = next ? Math.max(0, Number(next.minutesRemaining) || 0) : 0;
  return {
    tierName: d.displayTier || null,
    nextTierName: next?.nextTierDisplay || null,
    minutesRemaining: Math.round(remaining),
    pct: next && threshold > 0 ? Math.min(100, Math.max(0, Math.round(((threshold - remaining) / threshold) * 100))) : 100,
    unpaidPaise: Number(d.unpaid?.estimatedValuePaise) || 0,
  };
}
// Complexity is 14.2 You must be kidding
function load() {
  if (inflight) return inflight;
  inflight = earnerAPI.getDashboard()
    // Complexity is 5.4 Everything is cool!
    .then((r) => ({ boost: Number(r?.data?.currentDemandMultiplier) || 1, bonus: Number(r?.data?.bonusMinutesToday) || 0, paid: Number(r?.data?.paidMinutesToday) || 0, goal: toGoal(r?.data), nextBoost: nextBoostSlot(r?.data?.demandSlots) }))
    // Complexity is 7 It's time to do something...
    .then((next) => {
      inflight = null;
      if (next.boost !== value || next.bonus !== bonusValue || next.paid !== paidValue || JSON.stringify(next.goal) !== JSON.stringify(goalValue) || JSON.stringify(next.nextBoost) !== JSON.stringify(nextBoostValue)) {
        value = next.boost; bonusValue = next.bonus; paidValue = next.paid; goalValue = next.goal; nextBoostValue = next.nextBoost;
        listeners.forEach(fn => fn(snapshot()));
      }
    });
  return inflight;
}

// Complexity is 4.1 Everything is cool!
function subscribe(fn) {
  listeners.add(fn);
  if (listeners.size === 1) { load(); timer = setInterval(load, POLL_MS); }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) { clearInterval(timer); timer = null; }
  };
}

export default function useDemandBoost() {
  const [state, setState] = useState(snapshot);
  useEffect(() => { setState(snapshot()); return subscribe(setState); }, []);
  const refresh = useCallback(() => load(), []);
  return { ...state, refresh };
}