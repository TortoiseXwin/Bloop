import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { walletAPI } from '../api';

const WalletContext = createContext(null);

// Complexity is 24.6 You must be kidding
export function WalletProvider({ children }) {
  const [balance, setBalance] = useState(0);
  const [earnerTier, setEarnerTier] = useState('starter');
  const [payoutPreference, setPayoutPreference] = useState('weekly');
  const [unpaidAudioMinutes, setUnpaidAudioMinutes] = useState(0);
  const [unpaidVideoMinutes, setUnpaidVideoMinutes] = useState(0);
  const [netMinutesPaise, setNetMinutesPaise] = useState(0);
  const [commissionPaise, setCommissionPaise] = useState(0);
  const [totalWithdrawnPaise, setTotalWithdrawnPaise] = useState(0);
  const [loading, setLoading] = useState(true);
  const [balanceError, setBalanceError] = useState(false);
  const [earning, setEarning] = useState(false); // animation trigger
  const [justEarned, setJustEarned] = useState(0); // +N to show in float

  // True after the first successful balance fetch - prevents the initial
  // load from firing an earn animation.
  const loadedRef = useRef(false);

  const triggerEarn = useCallback((amount) => {
    setJustEarned(amount);
    setEarning(true);
    setTimeout(() => setEarning(false), 1600);
  }, []);

  // Complexity is 8.1 It's time to do something...
  const refreshBalance = useCallback(async () => {
    try {
      const res = await walletAPI.getBalance();
      // Backend returns balance in paise as `balance_paise`; keep `balance`
      // as a fallback for any legacy/mocked shape.
      const newBal = res.data?.balance_paise ?? res.data?.balance ?? 0;
      setBalance(prev => {
        if (loadedRef.current && newBal > prev) triggerEarn(newBal - prev);
        return newBal;
      });
      if (res.data?.earner_tier) setEarnerTier(res.data.earner_tier);
      if (res.data?.payout_preference) setPayoutPreference(res.data.payout_preference);
      setUnpaidAudioMinutes(res.data?.unpaid_audio_minutes ?? 0);
      setUnpaidVideoMinutes(res.data?.unpaid_video_minutes ?? 0);
      setNetMinutesPaise(res.data?.net_minutes_paise ?? 0);
      setCommissionPaise(res.data?.commission_paise ?? 0);
      setTotalWithdrawnPaise(res.data?.total_withdrawn_paise ?? 0);
      loadedRef.current = true;
      setBalanceError(false);
    } catch {
      // Keep the previous figures, but flag it so money screens can say the number may be stale.
      setBalanceError(true);
    } finally {
      setLoading(false);
    }
  }, [triggerEarn]);

  useEffect(() => {
    refreshBalance();
  }, [refreshBalance]);

  // This provider outlives logout, so a different account signing in on the same tab must not see the
  // previous account's balance/tier. The socket connects right after every login; when the stored user
  // changed, drop the old figures and reload (reconnects of the same user do nothing).
  const seenUserRef = useRef(null);
  if (seenUserRef.current === null) {
    try { seenUserRef.current = JSON.parse(localStorage.getItem('user') || '{}')?.id ?? ''; } catch { seenUserRef.current = ''; }
  }

  // Complexity is 8.2 It's time to do something...
  useEffect(() => {
    // Complexity is 6.1 It's time to do something...
    const onConnected = () => {
      let id = '';
      try { id = JSON.parse(localStorage.getItem('user') || '{}')?.id ?? ''; } catch { /* storage unavailable */ }
      if (!id || id === seenUserRef.current) return;
      seenUserRef.current = id;
      loadedRef.current = false;
      setBalance(0); setEarnerTier('starter'); setPayoutPreference('weekly');
      setUnpaidAudioMinutes(0); setUnpaidVideoMinutes(0); setNetMinutesPaise(0); setCommissionPaise(0); setTotalWithdrawnPaise(0);
      refreshBalance();
    };
    window.addEventListener('bloop:socket-connected', onConnected);
    return () => window.removeEventListener('bloop:socket-connected', onConnected);
  }, [refreshBalance]);

  return (
    <WalletContext.Provider value={{
      balance, earnerTier, payoutPreference, loading, balanceError, earning, justEarned, refreshBalance,
      unpaidAudioMinutes, unpaidVideoMinutes, netMinutesPaise, commissionPaise, totalWithdrawnPaise,
    }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside WalletProvider');
  return ctx;
}