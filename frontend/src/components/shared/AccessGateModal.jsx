/**
 * AccessGateModal – smart, context-aware upsell modal.
 *
 * Renders automatically when requirePremium() or requireCoins() is called
 * via the AccessGateContext. Place this once at your app root:
 *   <AccessGateModal />
 *
 * Handles three states:
 *  1. type='premium'  – user needs to buy premium / get coins
 *  2. type='coins', insufficient balance  – user needs to buy more coins
 *  3. type='coins', sufficient balance    – confirmation before spending
 */
import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useAccessGate } from '../../context/AccessGateContext';
import { useCoins } from '../../context/CoinsContext';

export default function AccessGateModal() {
  const { modal, close } = useAccessGate();
  const { balance, spend } = useCoins();
  const navigate = useNavigate();
  const overlayRef = useRef(null);
  const primaryBtnRef = useRef(null);

  // Focus primary button when modal opens (accessibility)
  useEffect(() => {
    if (modal && primaryBtnRef.current) {
      setTimeout(() => primaryBtnRef.current?.focus(), 60);
    }
  }, [modal]);

  // ESC to close
  useEffect(() => {
    if (!modal) return;
    const handler = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [modal, close]);

  const isPremiumGate = modal?.type === 'premium';
  const hasSufficientCoins = !isPremiumGate && (balance ?? 0) >= (modal?.coinCost ?? 0);

  // — Derived palette —
  const accent    = isPremiumGate ? '#f59e0b' : '#6366f1';
  const accentBg  = isPremiumGate ? 'rgba(245,158,11,0.14)' : 'rgba(99,102,241,0.12)';
  const accentBdr = isPremiumGate ? 'rgba(245,158,11,0.35)' : 'rgba(99,102,241,0.3)';
  const glow      = isPremiumGate ? 'rgba(245,158,11,0.35)' : 'rgba(99,102,241,0.35)';
  const gradientBg = isPremiumGate
    ? 'linear-gradient(135deg, #f59e0b, #f97316)'
    : hasSufficientCoins
    ? 'linear-gradient(135deg, #6366f1, #8b5cf6)'
    : 'linear-gradient(135deg, #6366f1, #8b5cf6)';

  // — Copy —
  const headline = isPremiumGate
    ? `Unlock ${modal?.featureName}`
    : hasSufficientCoins
    ? `Spend coins on ${modal?.featureName}?`
    : 'Not enough coins';

  const body = isPremiumGate
    ? `${modal?.featureName} is a premium feature. Get coins to unlock it and more exclusive perks.`
    : hasSufficientCoins
    ? `This will spend ${modal?.coinCost} 🪙 from your balance. You'll have ${(balance ?? 0) - (modal?.coinCost ?? 0)} coins remaining.`
    : `You need ${modal?.coinCost} 🪙 but only have ${balance}. Top up your coin wallet to continue.`;

  const primaryLabel = isPremiumGate
    ? 'Get Coins 🪙'
    : hasSufficientCoins
    ? `Spend ${modal?.coinCost} 🪙`
    : 'Buy Coins 🪙';

  const icon = isPremiumGate ? '👑' : hasSufficientCoins ? '🪙' : '🔒';

  const handlePrimary = async () => {
    if (isPremiumGate || !hasSufficientCoins) {
      close();
      navigate('/coins');
    } else {
      // Confirmed coin spend
      const ok = await spend(modal.coinCost, modal.featureName);
      close();
      if (ok && modal.onConfirm) modal.onConfirm();
    }
  };

  return (
    <AnimatePresence>
      {modal && (
        <motion.div
          ref={overlayRef}
          role="dialog"
          aria-modal="true"
          aria-label={headline}
          onClick={(e) => { if (e.target === overlayRef.current) close(); }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            background: 'rgba(0,0,0,0.7)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <style>{`
            @keyframes accessIconPulse {
              0%,100% { transform: scale(1); }
              50%     { transform: scale(1.12); }
            }
          `}</style>

          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.88, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 16 }}
            transition={{ type: 'spring', stiffness: 340, damping: 26 }}
            style={{
              background: 'var(--bg-modal, #1c1c30)',
              borderRadius: 24,
              padding: '32px 28px',
              maxWidth: 360,
              width: '100%',
              textAlign: 'center',
              border: `1px solid ${accentBdr}`,
              boxShadow: `0 20px 60px ${glow}, 0 0 0 1px ${accentBdr}`,
            }}
          >
            {/* Icon badge */}
            <div style={{
              width: 68,
              height: 68,
              borderRadius: '50%',
              background: accentBg,
              border: `2px solid ${accentBdr}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 18px',
              fontSize: 30,
              animation: 'accessIconPulse 2.4s ease-in-out infinite',
            }}>
              {icon}
            </div>

            {/* Headline */}
            <h2 style={{
              fontFamily: 'var(--font-heading)',
              fontSize: 20,
              fontWeight: 800,
              color: 'var(--text-primary)',
              margin: '0 0 10px',
              letterSpacing: '-0.3px',
            }}>
              {headline}
            </h2>

            {/* Body */}
            <p style={{
              fontFamily: 'var(--font-body)',
              fontSize: 13,
              lineHeight: 1.75,
              color: 'var(--text-secondary)',
              margin: '0 0 24px',
            }}>
              {body}
            </p>

            {/* Current balance pill (coins modal) */}
            {!isPremiumGate && (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: 'rgba(251,191,36,0.1)',
                border: '1px solid rgba(251,191,36,0.25)',
                borderRadius: 999,
                padding: '5px 14px',
                marginBottom: 20,
                fontSize: 13,
                fontWeight: 700,
                color: '#f59e0b',
                fontFamily: 'var(--font-heading)',
              }}>
                🪙 {balance.toLocaleString()} coins
              </div>
            )}

            {/* Primary CTA */}
            <button
              ref={primaryBtnRef}
              onClick={handlePrimary}
              style={{
                width: '100%',
                padding: '13px',
                borderRadius: 13,
                border: 'none',
                background: gradientBg,
                color: '#fff',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: `0 4px 20px ${glow}`,
                marginBottom: 10,
                fontFamily: 'var(--font-heading)',
                transition: 'opacity 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.opacity = '0.9'}
              onMouseLeave={e => e.currentTarget.style.opacity = '1'}
            >
              {primaryLabel}
            </button>

            {/* Dismiss */}
            <button
              onClick={close}
              style={{
                width: '100%',
                padding: '11px',
                borderRadius: 13,
                border: '1px solid var(--border-color)',
                background: 'transparent',
                color: 'var(--text-muted)',
                fontSize: 13,
                cursor: 'pointer',
                fontFamily: 'var(--font-body)',
              }}
            >
              Not now
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
