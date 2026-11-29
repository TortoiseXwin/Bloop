// Daily-reward claim state, shared by the HomePage banner and the CoinsShop card.
// Both render the same reward and must agree on whether today's claim is done,
// so the cache key, the date comparison and the cross-component event all live here.

// Fired after a successful claim so any other mounted reward UI marks itself claimed.
export const DAILY_CLAIM_EVENT = 'bloop:daily-claimed';

export function getDailyCacheKey() {
  try {
    return `bloop:daily_claimed:${JSON.parse(localStorage.getItem('user') || '{}').id || 'anon'}`;
  } catch {
    return 'bloop:daily_claimed:anon';
  }
}

export function isTodayClaimed() {
  try { return localStorage.getItem(getDailyCacheKey()) === new Date().toDateString(); }
  catch { return false; }
}

export function markTodayClaimed() {
  try { localStorage.setItem(getDailyCacheKey(), new Date().toDateString()); } catch {}
}