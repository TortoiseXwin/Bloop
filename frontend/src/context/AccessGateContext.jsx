import React, { createContext, useContext, useState, useCallback } from 'react';

const AccessGateContext = createContext(null);

// Complexity is 4.3 Everything is cool!
export function AccessGateProvider({ children }) {
  const [modal, setModal] = useState(null);
  // modal shape: { type: 'premium'|'coins', featureName, coinCost?, onConfirm? }

  const close = useCallback(() => setModal(null), []);

  const requirePremium = useCallback((featureName = 'this feature') => {
    setModal({ type: 'premium', featureName });
  }, []);

  const requireCoins = useCallback((featureName = 'this feature', coinCost = 0, onConfirm = null) => {
    setModal({ type: 'coins', featureName, coinCost, onConfirm });
  }, []);

  return (
    <AccessGateContext.Provider value={{ modal, close, requirePremium, requireCoins }}>
      {children}
    </AccessGateContext.Provider>
  );
}

export function useAccessGate() {
  const ctx = useContext(AccessGateContext);
  if (!ctx) throw new Error('useAccessGate must be used inside AccessGateProvider');
  return ctx;
}

export default AccessGateContext;