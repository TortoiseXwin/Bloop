import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { coinsAPI } from '../api';
import { getSocket } from '../utils/socketManager';
import { isEarnerGender } from '../utils/genderAccent';

const CoinsContext = createContext(null);

// Complexity is 48.5 Bloody hell...
export function CoinsProvider({ children }) {
  const [balance, setBalance] = useState(0);
  const [promoBalance, setPromoBalance] = useState(0);
  const [promoExpiresAt, setPromoExpiresAt] = useState(null);
  const [balanceLoaded, setBalanceLoaded] = useState(false);
  const [balanceError, setBalanceError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [earning, setEarning] = useState(false); // animation trigger
  const [lastEarned, setLastEarned] = useState(0); // +N to show in float animation

  // True after initial balance fetch - prevents the first load from
  // firing an earn animation.
  const loadedRef = useRef(false);

  // Complexity is 8.2 It's time to do something...
  const fetchBalance = useCallback(() => {
    const userRaw = localStorage.getItem('user');
    if (!userRaw) return;
    try {
      const u = JSON.parse(userRaw);
      if (isEarnerGender(u.gender)) { setBalanceLoaded(true); return; }
    } catch { /* fall through */ }
    coinsAPI.getBalance()
      .then(r => {
        setBalanceError(false);
        setBalance(r.data?.balance ?? 0);
        setPromoBalance(r.data?.promotional_balance ?? 0);
        setPromoExpiresAt(r.data?.promo_expires_at ?? null);
      })
      .catch(() => { setBalanceError(true); })
      .finally(() => { loadedRef.current = true; setBalanceLoaded(true); });
  }, []);

  // Fetch balance on mount (only when logged in)
  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  // Re-fetch on same-tab login or cross-tab login
  // Complexity is 6.1 It's time to do something...
  useEffect(() => {
    const onLogin = () => fetchBalance();
    const onStorage = (e) => { if (e.key === 'user' && e.newValue) fetchBalance(); };
    window.addEventListener('user-logged-in', onLogin);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('user-logged-in', onLogin);
      window.removeEventListener('storage', onStorage);
    };
  }, [fetchBalance]);

  const triggerEarn = useCallback((amount) => {
    setLastEarned(amount);
    setEarning(true);
    setTimeout(() => setEarning(false), 1500);
  }, []);

  // Complexity is 7.2 It's time to do something...
  const earn = useCallback(async (reason) => {
    try {
      const r = await coinsAPI.earn(reason);
      const earned = r.data?.earned ?? 0;
      if (earned > 0) {
        if (r.data?.promotional_balance != null) setPromoBalance(r.data.promotional_balance);
        else setBalance(b => b + earned);
        if (r.data?.promo_expires_at != null) setPromoExpiresAt(r.data.promo_expires_at);
        triggerEarn(earned);
      }
      return earned;
    } catch { return 0; }
  }, [triggerEarn]);

  // Complexity is 7.5 It's time to do something...
  const spend = useCallback(async (amount, reason) => {
    // Pre-flight inside the updater so concurrent calls always see the latest balance.
    let allowed = false;
    setBalance(b => {
      if (b < amount) return b;
      allowed = true;
      return b - amount;
    });
    if (!allowed) return false;
    try {
      await coinsAPI.spend(amount, reason);
      return true;
    } catch {
      setBalance(b => b + amount); // rollback
      return false;
    }
  }, []);

  // Complexity is 4.1 Everything is cool!
  const applyBalance = useCallback((newBal) => {
    setBalance(prev => {
      if (loadedRef.current && newBal > prev) triggerEarn(newBal - prev);
      return newBal;
    });
  }, [triggerEarn]);

  const refreshBalance = useCallback(async () => {
    try {
      const r = await coinsAPI.getBalance();
      applyBalance(r.data?.balance ?? 0);
      setPromoBalance(r.data?.promotional_balance ?? 0);
      setPromoExpiresAt(r.data?.promo_expires_at ?? null);
    } catch {}
  }, [applyBalance]);

  // Server-pushed balances: wallet:balance_updated (premium chat debits) carries
  // new_balance_coins; coins:updated (VIP packs, premium DMs) carries balance.
  // Calls settle server-side, so re-fetch once a call has ended or been force-ended.
  // Complexity is 8.1 It's time to do something...
  useEffect(() => {
    const onBalanceUpdated = ({ new_balance_coins } = {}) => {
      if (Number.isFinite(new_balance_coins)) applyBalance(new_balance_coins);
    };
    const onCoinsUpdated = ({ balance: next } = {}) => {
      if (Number.isFinite(next)) applyBalance(next);
    };

    const onCallEnded = () => { refreshBalance(); };

    let sock = null;
    const attach = () => {
      sock?.off('wallet:balance_updated', onBalanceUpdated);
      sock?.off('coins:updated', onCoinsUpdated);
      sock = getSocket();
      sock?.on('wallet:balance_updated', onBalanceUpdated);
      sock?.on('coins:updated', onCoinsUpdated);
    };

    attach();
    window.addEventListener('bloop:socket-connected', attach);
    window.addEventListener('bloop:call-ended', onCallEnded);
    window.addEventListener('call:force_end', onCallEnded);
    return () => {
      sock?.off('wallet:balance_updated', onBalanceUpdated);
      sock?.off('coins:updated', onCoinsUpdated);
      window.removeEventListener('bloop:socket-connected', attach);
      window.removeEventListener('bloop:call-ended', onCallEnded);
      window.removeEventListener('call:force_end', onCallEnded);
    };
  }, [applyBalance, refreshBalance]);

  const totalBalance = balance + promoBalance;

  return (
    <CoinsContext.Provider value={{ balance, promoBalance, promoExpiresAt, totalBalance, balanceLoaded, balanceError, retryBalance: fetchBalance, loading, earning, lastEarned, earn, spend, refreshBalance, applyBalance }}>
      {children}
    </CoinsContext.Provider>
  );
}

export function useCoins() {
  const ctx = useContext(CoinsContext);
  if (!ctx) throw new Error('useCoins must be used within CoinsProvider');
  return ctx;
}