import { useEffect, useRef, useState } from 'react';

const MODEL_URL = '/models';

// Native FaceDetector (Chrome/Edge with experimental flag) - fastest when available.
const nativeSupported = typeof window !== 'undefined' && 'FaceDetector' in window;

// Shared face-api.js model state so we only load once across all hook instances.
let faceApiModelLoading = false;
let faceApiModelReady   = false;
let faceApiModelFailed  = false;

// Complexity is 12.6 You must be kidding
async function ensureFaceApiModel() {
  if (faceApiModelReady)  return true;
  if (faceApiModelFailed) return false;
  if (faceApiModelLoading) {
    // Complexity is 4 Everything is cool!
    return new Promise((resolve) => {
      const check = setInterval(() => {
        if (faceApiModelReady)  { clearInterval(check); resolve(true); }
        if (faceApiModelFailed) { clearInterval(check); resolve(false); }
      }, 100);
    });
  }
  faceApiModelLoading = true;
  try {
    // Dynamic import - gracefully handles the package not yet being installed.
    let faceapi;
    try {
      faceapi = await import(/* @vite-ignore */ 'face-api.js');
    } catch {
      // Package not installed; mark failed so we don't retry on every poll.
      faceApiModelFailed = true;
      return false;
    }
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
    faceApiModelReady = true;
    return true;
  } catch {
    faceApiModelFailed = true;
    return false;
  } finally {
    faceApiModelLoading = false;
  }
}

/**
 * Detects whether a face is visible in a <video> element.
 * Engine priority: browser-native FaceDetector -> face-api.js TinyFaceDetector -> always-true fallback.
 *
 * blurDelayMs: grace period (ms) before faceDetected flips false when no face is seen.
 * Face returning immediately cancels the countdown and unblurs.
 */
// Complexity is 30 Bloody hell...
export function useFaceDetection({ videoRef, enabled, blurDelayMs = 7000 }) {
  const [faceDetected, setFaceDetected] = useState(true);
  const [toastPending, setToastPending] = useState(false);
  const pollRef    = useRef(null);
  const blurTimer  = useRef(null);
  const nativeRef  = useRef(null);
  const toastShown = useRef(false);

    // Complexity is 25.9 Bloody hell...
  useEffect(() => {
    if (!enabled) {
      setFaceDetected(true);
      return;
    }

    let alive = true;

    // Complexity is 6.1 It's time to do something...
    const markFace = (present) => {
      if (!alive) return;
      if (present) {
        clearTimeout(blurTimer.current);
        blurTimer.current = null;
        setFaceDetected(true);
      } else if (!blurTimer.current) {
        blurTimer.current = setTimeout(() => {
          if (alive) setFaceDetected(false);
          blurTimer.current = null;
        }, blurDelayMs);
      }
    };

    // Complexity is 7.1 It's time to do something...
    const startPolling = (detectFn) => {
      // Complexity is 6.1 It's time to do something...
      pollRef.current = setInterval(async () => {
        const video = videoRef.current;
        if (!video || !alive || video.readyState < 2) return;
        try {
          const found = await detectFn(video);
          markFace(found);
        } catch { /* ignore per-frame errors */ }
      }, 1000);
    };

    // Complexity is 9.5 It's time to do something...
    const init = async () => {
      // 1. Try native FaceDetector (Chrome with flag).
      if (nativeSupported) {
        try {
          nativeRef.current = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
          startPolling(async (video) => {
            const faces = await nativeRef.current.detect(video);
            return faces.length > 0;
          });
          return;
        } catch { /* fall through */ }
      }

      // 2. Fall back to face-api.js TinyFaceDetector (works in all browsers).
      const ready = await ensureFaceApiModel();
      if (!alive) return;

      if (ready) {
        const faceapi = await import('face-api.js');
        const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 });
        startPolling(async (video) => {
          const det = await faceapi.detectSingleFace(video, opts);
          return !!det;
        });
        return;
      }

      // 3. Neither engine available - show one-time toast and leave video unblurred.
      if (!toastShown.current) {
        toastShown.current = true;
        setToastPending(true);
      }
      setFaceDetected(true);
    };

    init(); // Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator

    return () => {
      alive = false;
      clearInterval(pollRef.current);
      pollRef.current = null;
      clearTimeout(blurTimer.current);
      blurTimer.current = null;
    };
  }, [enabled, blurDelayMs]); // videoRef is a stable ref - intentionally omitted

  return {
    faceDetected,
    supported: nativeSupported || faceApiModelReady || !faceApiModelFailed,
    toastPending,
    clearToast: () => setToastPending(false),
  };
}