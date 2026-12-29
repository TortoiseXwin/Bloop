import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  notificationsAPI: {
    getVapidPublicKey: vi.fn(),
    saveDeviceToken: vi.fn(),
  },
}));

import { notificationsAPI } from '../api';
import { subscribeToPush } from './webPush';

describe('subscribeToPush', () => {
  let pushManager;

  beforeEach(() => {
    vi.clearAllMocks();
    pushManager = {
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockResolvedValue({ endpoint: 'https://push.example/subscription' }),
    };
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager }) },
    });
    vi.stubGlobal('Notification', { requestPermission: vi.fn().mockResolvedValue('granted') });
    notificationsAPI.saveDeviceToken.mockResolvedValue({});
  });

  it('does not block when the backend has no VAPID public key', async () => {
    notificationsAPI.getVapidPublicKey.mockResolvedValue({ data: { enabled: false, publicKey: null } });

    await expect(subscribeToPush()).resolves.toBe(false);
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(notificationsAPI.saveDeviceToken).not.toHaveBeenCalled();
  });

  it('uses the publicKey response field when subscribing', async () => {
    notificationsAPI.getVapidPublicKey.mockResolvedValue({ data: { enabled: true, publicKey: 'AQID' } });

    await expect(subscribeToPush()).resolves.toBe(true);
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from([1, 2, 3]),
    });
  });
});
