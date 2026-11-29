import { useCallback, useState } from 'react';
import { coinsAPI } from '../api';
import { useCoins } from '../context/CoinsContext';

const BLOOP_LOGO_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 36 36" fill="none">' +
  '<defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">' +
  '<stop offset="0%" stop-color="#818cf8"/><stop offset="100%" stop-color="#f093fb"/>' +
  '</linearGradient></defs>' +
  '<path d="M18 18C18 18,14 10,10 10C2 10,2 26,8 26C14 26,18 18,18 18C18 18,22 10,28 10C34 10,34 26,28 26C22 26,18 18,18 18Z" stroke="url(#g)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>'
)}`;

// Complexity is 4.1 Everything is cool!
export function isIndiaRegion() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  return tz.includes('Calcutta') || tz.includes('Kolkata') || navigator.language === 'hi';
}

// Owner decision 4: Paddle is off for launch, so every purchase goes through Razorpay (the server
// refuses Paddle checkouts too). Set VITE_PADDLE_ENABLED=true only once the Paddle flow is built.
const PADDLE_ENABLED = import.meta.env.VITE_PADDLE_ENABLED === 'true';

// Complexity is 5.2 It's time to do something...
function loadRazorpay() {
  // Complexity is 4.1 Everything is cool!
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

// Resolves { status: 'paid' | 'pending' | 'dismissed' }; throws Error with a user-facing message on failure.
// Complexity is 40.7 Bloody hell...
export function useCoinPurchase() {
  const { refreshBalance } = useCoins();
  const [purchasing, setPurchasing] = useState(null);

  // Complexity is 39.6 Bloody hell.
  const buyPack = useCallback(async (pack) => {
    setPurchasing(pack.id);
    try {
      if (!PADDLE_ENABLED || isIndiaRegion()) {
        const sdkReady = await loadRazorpay();
        if (!sdkReady) throw new Error('Payment service unavailable. Please check your connection and try again.');
        const r = await coinsAPI.purchaseRazorpayOrder(pack.id);
        const { orderId, keyId, amount, currency } = r.data;
        // Complexity is 4.2 Everything is cool!
        const u = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
        let paymentTaken = false;
        try {
          // Complexity is 15.1 You must be kidding
          await new Promise((resolve, reject) => {
            const rz = new window.Razorpay({
              key: keyId, amount, currency, order_id: orderId,
              name: 'Bloop',
              image: BLOOP_LOGO_URI,
              description: `${pack.coins.toLocaleString()} Bloop Coins`,
              prefill: { name: u.name || '', email: u.email || '' },
              notes: { pack_id: pack.id },
                            // Complexity is 10 You must be kidding
              handler: async (response) => {
                // Money has already left the payer's account here. Verify is idempotent server-side,
                // so retry on network/5xx failures; the Razorpay webhook is the backup after that.
                paymentTaken = true;
                let lastErr;
                for (let attempt = 0; attempt < 3; attempt++) {
                  try { await coinsAPI.purchaseRazorpayVerify({ ...response, packId: pack.id }); resolve(); return; }
                  catch (e) {
                    lastErr = e;
                    const st = e?.response?.status;
                    if (st && st < 500) break;
                    await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); // Unexpected `await` inside a loop.
                  }
                }
                const st = lastErr?.response?.status;
                if (!st || st >= 500) {
                  reject(new Error('Your payment went through but we could not confirm it yet. Your coins will be added automatically in a few minutes. Please do not pay again.'));
                } else reject(lastErr);
              },
              // Once the payment has gone through, a modal close must not be reported as "cancelled".
              modal: { ondismiss: () => { if (!paymentTaken) reject(new Error('dismissed')); } },
              theme: { color: '#0f172a' },
            });
            rz.open();
          });
        } catch (e) {
          if (e.message === 'dismissed') return { status: 'dismissed' };
          throw e;
        }
        await refreshBalance();
        return { status: 'paid' };
      }
      const r = await coinsAPI.purchasePaddleCheckout(pack.id);
      // The server returns no hosted checkout URL (successUrl is just this app's own page), so there
      // is nothing to pay on. Fail loudly instead of telling the payer to "finish payment" in a tab.
      const checkoutUrl = r.data?.checkoutUrl;
      if (!checkoutUrl) throw new Error('Checkout is not available in your region yet. Please contact support.');
      const w = window.open(checkoutUrl, '_blank');
      if (!w) throw new Error('Your browser blocked the payment window. Allow pop-ups and try again.');
      try { w.opener = null; } catch { /* cross-origin hardening best-effort */ }
      setTimeout(refreshBalance, 5000);
      return { status: 'pending' };
    } catch (e) {
      throw new Error(e?.response?.data?.error || e?.message || 'Purchase failed. Please try again.');
    } finally {
      setPurchasing(null);
    }
  }, [refreshBalance]);

  return { buyPack, purchasing };
}