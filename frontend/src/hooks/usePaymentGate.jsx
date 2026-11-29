import React, { useState, useCallback } from 'react';
import PaymentModal from '../components/coins/PaymentModal';

// Complexity is 5.2 It's time to do something...
export function usePaymentGate() {
  const [config, setConfig] = useState(null);

  const charge = useCallback(({ cost, label, onSuccess }) => {
    setConfig({ isOpen: true, cost, label, onSuccess });
  }, []);

  const PaymentModalSlot = config ? (
    <PaymentModal
      isOpen={config.isOpen}
      cost={config.cost}
      label={config.label}
      onSuccess={() => { config.onSuccess?.(); setConfig(null); }}
      onClose={() => setConfig(null)}
    />
  ) : null;

  return { charge, PaymentModalSlot };
}