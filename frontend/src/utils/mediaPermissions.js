// Single entry point for microphone / camera access.
// ensureMedia() shows a short "why" sheet before the browser prompt, skips it when access is
// already granted, and shows platform-specific unlock steps when access is blocked.
// The UI lives in <MediaPermissionHost/>, which registers itself here.

let host = null;
const EXPLAINED_KEY = 'bloop_media_explained';

export function registerMediaPermissionHost(h) {
  host = h;
  return () => { if (host === h) host = null; };
}

export async function queryPermission(kind) {
  try {
    const status = await navigator.permissions.query({ name: kind });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export function detectPlatform() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  let browser = 'other';
  if (/FxiOS|Firefox/i.test(ua)) browser = 'firefox';
  else if (/EdgA|EdgiOS|Edg\//.test(ua)) browser = 'edge';
  else if (/CriOS|Chrome/.test(ua)) browser = 'chrome';
  else if (/Safari/.test(ua)) browser = 'safari';
  return { ios, android, browser, inApp: isInAppBrowser() };
}

export function isInAppBrowser() {
  const ua = navigator.userAgent || '';
  return /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|Snapchat|MicroMessenger|Twitter|LinkedInApp|; wv\)/i.test(ua);
}

const mediaSupported = () => !!navigator.mediaDevices?.getUserMedia;

async function requestStream(audio, video) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio, video });
    stream.getTracks().forEach(t => t.stop());
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.name || 'Error' };
  }
}

async function needsExplainer(audio, video) {
  const states = await Promise.all([audio ? queryPermission('microphone') : 'granted', video ? queryPermission('camera') : 'granted']);
  if (states.every((s) => s === 'granted')) return { states, explain: false };
  // When state is 'prompt' the browser will show its own native dialog - skip the
  // in-app explainer so getUserMedia fires inside the same user-gesture tick.
  // Chrome invalidates the gesture the moment we await anything else first.
  if (states.some((s) => s === 'prompt')) return { states, explain: false };
  // Browsers without the Permissions API (Firefox, older Safari): explain once per session.
  let explained = false;
  try { explained = sessionStorage.getItem(EXPLAINED_KEY) === '1'; } catch {}
  return { states, explain: !explained && states.some((s) => s === 'unknown') };
}

/**
 * Make sure the user has granted the requested devices.
 * @param {{ audio?: boolean, video?: boolean, reason?: 'call'|'video'|'online'|'voice'|'search', silent?: boolean }} opts
 *    silent: never show UI, just report (used for background checks).
 * @returns {Promise<{ audio: boolean, video: boolean }>}
 */
export async function ensureMedia({ audio = true, video = false, reason = 'call', silent = false } = {}) {
  if (!audio && !video) return { audio: true, video: true };

  if (!mediaSupported()) {
    if (!silent) await host?.show({ type: isInAppBrowser() ? 'inapp' : 'unsupported', audio, video, reason });
    return { audio: false, video: false };
  }

  // Request devices immediately - before any async permission checks - so the
  // browser prompt fires inside the user-gesture tick. Chrome revokes the activation
  // the moment we await anything else first (including queryPermission).
  // Mic and camera are requested separately so a camera denial doesn't cost the mic.
  const micRes = audio ? await requestStream(true, false) : { ok: true };
  const camRes = video ? await requestStream(false, true) : { ok: true };

  // If both succeeded we are done - skip the permission-state queries entirely.
  if (micRes.ok && camRes.ok) return { audio: true, video: true };

  const blockedMic = audio && !micRes.ok && /NotAllowed|PermissionDenied|Security/.test(micRes.error);
  const blockedCam = video && !camRes.ok && /NotAllowed|PermissionDenied|Security/.test(camRes.error);
  const failedMic = audio && !micRes.ok;
  const failedCam = video && !camRes.ok;
  if ((failedMic || failedCam) && !silent) {
    const fixed = await host?.show(blockedMic || blockedCam
      ? { type: 'blocked', audio: blockedMic, video: blockedCam, reason }
      : { type: 'device', error: failedMic ? micRes.error : camRes.error, audio: failedMic, video: failedCam, reason });
    if (fixed) return { audio: true, video: true };
  }
  return { audio: micRes.ok, video: camRes.ok };
}

// Devices a call surface needs: audio -> mic, video -> mic + camera, chat -> nothing.
export async function ensureForSurface(surface, reason = 'online') {
  if (surface === 'chat') return true;
  const r = await ensureMedia({ audio: true, video: surface === 'video', reason });
  return surface === 'video' ? r.audio && r.video : r.audio;
}

export function showMediaBlocked({ audio = true, video = false, reason = 'call' } = {}) {
  return host?.show({ type: 'blocked', audio, video, reason });
}