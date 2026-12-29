import { notificationsAPI } from '../api';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw    = atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

// Subscribe this browser to web push and register the subscription with the backend.
// Returns true on success, false if the user denied or the browser doesn't support it.
export async function subscribeToPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return false;

    const reg = await navigator.serviceWorker.ready;

    // Check for existing subscription first
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { data } = await notificationsAPI.getVapidPublicKey();
      if (!data?.publicKey) return false;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(data.publicKey),
      });
    }

    await notificationsAPI.saveDeviceToken(JSON.stringify(sub), 'web');
    return true;
  } catch (err) {
    console.warn('[WebPush] subscribe error:', err.message);
    return false;
  }
}