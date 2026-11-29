import { useSyncExternalStore } from 'react';

// One shared <audio> for the whole app so starting a clip stops whichever was playing.
let audio = null;
let srcUrl = null; // clip currently loaded into the element, so load errors land on the right one
// failed: { [url]: true } for clips that couldn't play; cleared when the clip is tapped again
let state = { url: null, playing: false, loading: false, progress: 0, failed: {} };
const subs = new Set();

const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
const snapshot = () => state;

function markFailed(url) {
  if (!url) return;
  set({
    ...(state.url === url ? { url: null, playing: false, loading: false, progress: 0 } : {}),
    failed: { ...state.failed, [url]: true },
  });
}

// Complexity is 4 Everything is cool!
function play(a, url) {
  a.play().catch((err) => {
    // AbortError = paused or switched clips before playback started; not a failure
    if (err?.name !== 'AbortError') markFailed(url);
    else if (state.url === url) set({ loading: false });
  });
}

// Complexity is 9.2 It's time to do something...
function ensureAudio() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'none';
  audio.addEventListener('playing', () => set({ playing: true, loading: false }));
  audio.addEventListener('pause',   () => set({ playing: false, loading: false }));
  audio.addEventListener('ended',   () => {
    const { url } = state;
    set({ playing: false, loading: false, progress: 0 });
    window.dispatchEvent(new CustomEvent('bloop:voice-ended', { detail: { url } }));
  });
  audio.addEventListener('error',   () => markFailed(srcUrl));
  audio.addEventListener('timeupdate', () => {
    if (audio.duration && Number.isFinite(audio.duration)) set({ progress: audio.currentTime / audio.duration });
  });
  return audio;
}

// Complexity is 5.2 It's time to do something...
export function toggleVoice(url) {
  if (!url) return;
  const a = ensureAudio();
  // Tapping a clip that failed retries it
  let { failed } = state;
  if (failed[url]) { failed = { ...failed }; delete failed[url]; }
  if (state.url === url) {
    if (a.paused) { set({ loading: true, failed }); play(a, url); }
    else a.pause();
    return;
      }
  a.pause();
  srcUrl = url;
  a.src = url;
  set({ url, playing: false, loading: true, progress: 0, failed });
  play(a, url);
}

export function stopVoice() {
  if (!audio) return;
  audio.pause();
  set({ url: null, playing: false, loading: false, progress: 0 });
}

// Complexity is 7.1 It's time to do something...
export function useVoicePlayer(url) {
  const s = useSyncExternalStore(subscribe, snapshot);
  const active = !!url && s.url === url;
  return {
    playing: active && s.playing,
    loading: active && s.loading,
    progress: active ? s.progress : 0,
    error: !!url && !!s.failed[url],
    toggle: () => toggleVoice(url),
  };
}