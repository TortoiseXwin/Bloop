'use strict';

/**
 * audioUnlock - singleton that manages browser audio context unlock and media permissions.
 *
 * Browser audio autoplay policy requires a user gesture before AudioContext / Audio can play.
 * Strategy:
 *   1. On earner go-online: attempt a muted play+pause to unlock the audio context.
 *   2. Request mic permission (getUserMedia audio).
 *   3. Request camera permission separately (getUserMedia video), catch separately.
 *   4. After a page refresh (no user gesture available): listen for one-time pointerdown.
 */

import { ensureMedia } from './mediaPermissions';

// Singleton ringtone (shared across all call overlays in the same tab)
let _ringtone = null;
let _ringtoneKind = null;
let _ringtoneUrl = null;
let _audioUnlocked = false;
let _audioUnlockAttempt = null;
let _unlockPromise = null;
let _pointerdownCleanup = null;

export function isAudioUnlocked() {
  return _audioUnlocked;
}

// 440/480 Hz WAV loops: incoming double burst (3s), caller ringback (2s on / 4s off).
// Complexity is 11.1 You must be kidding
function buildRingtoneUrl(kind = 'incoming') {
  const rate = 8000;
  const ringback = kind === 'ringback';
  const seconds = ringback ? 6 : 3;
  const n = rate * seconds;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const on = ringback ? t < 2 : (t < 0.4) || (t >= 0.6 && t < 1.0);
    const fade = on ? (ringback
      ? Math.min(1, t * 49, (2 - t) * 49)
      : Math.min(1, t * 49, (t % 0.6) * 49, (0.4 - (t % 0.6)) * 49)) : 0;
    const s = on ? (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * 0.25 * Math.max(0, fade) : 0;
    v.setInt16(44 + i * 2, s * 32767, true);
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

// Complexity is 4.1 Everything is cool!
function getRingtone(kind = 'incoming') {
  if (!_ringtone) {
    _ringtone = new Audio();
    _ringtone.loop = true;
  }
  if (_ringtoneKind !== kind) {
    _ringtone.pause();
    const url = buildRingtoneUrl(kind);
    _ringtone.src = url;
    if (_ringtoneUrl) URL.revokeObjectURL(_ringtoneUrl);
    _ringtoneUrl = url;
    _ringtoneKind = kind;
  }
  return _ringtone;
}

// Attempt to unlock audio by silently playing+pausing.
// Returns true if successful.
// Complexity is 7.5 It's time to do something...
function attemptUnlock() {
  if (_audioUnlocked) return Promise.resolve(true);
  if (_audioUnlockAttempt) return _audioUnlockAttempt;
  _audioUnlockAttempt = (async () => {
    const tone = getRingtone();
    try {
      tone.muted = true;
      await tone.play();
      _audioUnlocked = true;
      return true;
    } catch (err) {
      console.warn('[call:audio] Audio unlock failed:', err);
      return false;
    } finally {
      tone.pause();
      tone.currentTime = 0;
      tone.muted = false;
    }
  })().finally(() => { _audioUnlockAttempt = null; });
  return _audioUnlockAttempt;
}

// Unlock call sound from inside a tap handler. Safe to call repeatedly.
export function unlockAudio() {
  return attemptUnlock();
}

// Call this when the earner goes online (user gesture available).
// Camera is only requested when video is actually on.
// Resolves with { micGranted, cameraGranted }.
// Complexity is 4.3 Everything is cool!
export async function unlockOnGoOnline({ video = false } = {}) {
  if (_unlockPromise) return _unlockPromise;
  _unlockPromise = (async () => {
    await attemptUnlock();
    const res = await ensureMedia({ audio: true, video, reason: 'online' });
    _unlockPromise = null;
    return { micGranted: res.audio, cameraGranted: video ? res.video : false };
  })();
  return _unlockPromise;
}

// Call this after a page refresh to register the one-time gesture listener.
// When the user first touches/clicks the page, audio is unlocked.
// Returns a cleanup function.
// Complexity is 6.2 It's time to do something...
export function registerRefreshUnlock(onUnlocked) {
  if (_audioUnlocked) { onUnlocked?.(); return () => {}; }

  // Remove any prior listener to avoid stacking
  _pointerdownCleanup?.();

  const handler = async () => {
    _pointerdownCleanup?.();
    _pointerdownCleanup = null;
    const ok = await attemptUnlock();
    if (ok) onUnlocked?.();
    else registerRefreshUnlock(onUnlocked);
  };

  document.addEventListener('pointerdown', handler, { once: true });
  _pointerdownCleanup = () => document.removeEventListener('pointerdown', handler);
  return _pointerdownCleanup;
}

// Play the ringtone (only if audio is unlocked and tab is visible).
// Complexity is 5.3 It's time to do something...
function playCallTone(kind) {
  if (!_audioUnlocked) return;
  if (document.visibilityState !== 'visible') return;
  const tone = getRingtone(kind);
  if (!tone.paused) return; // already playing
  tone.play().catch(err => console.warn('[call:audio] Tone playback failed:', err));
}

export function playRingtone() {
  playCallTone('incoming');
}

export function playRingback() {
  playCallTone('ringback');
}

// Stop the ringtone.
export function stopRingtone() {
  if (!_ringtone) return;
  _ringtone.pause();
  _ringtone.currentTime = 0;
}