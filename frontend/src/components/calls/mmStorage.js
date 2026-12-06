import { getSocket } from '../../utils/socketManager';

export const MM_STORAGE_KEY = 'bloop_mm_state';
export const SURFACE_TIMEOUT_MS = { audio: 120_000, video: 90_000, chat: 150_000 };

export function readMmStorage() {
  try {
    const raw = sessionStorage.getItem(MM_STORAGE_KEY);
    if (!raw) return null;
    const { surface, ts } = JSON.parse(raw);
    const timeout = SURFACE_TIMEOUT_MS[surface] ?? 60_000;
    if (Date.now() - ts > timeout) {
      sessionStorage.removeItem(MM_STORAGE_KEY);
      window.dispatchEvent(new Event('bloop:mm-change'));
      return null;
    }
    return { surface, ts };
  } catch { return null; }
}

export function writeMmStorage(surface) {
  try { sessionStorage.setItem(MM_STORAGE_KEY, JSON.stringify({ surface, ts: Date.now() })); } catch {}
  window.dispatchEvent(new Event('bloop:mm-change'));
}

export function clearMmStorage() {
  try { sessionStorage.removeItem(MM_STORAGE_KEY); } catch {}
  window.dispatchEvent(new Event('bloop:mm-change'));
}

export function leaveMmSearch() {
  if (!readMmStorage()) return;
  clearMmStorage();
  getSocket()?.emit('matchmaking:leave');
}
