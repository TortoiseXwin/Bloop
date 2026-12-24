import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

// Shown when Withdraw is tapped but a requirement isn't met (e.g. minimum ₹50).
export default function WithdrawBlockedModal({ message, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!message) return null;
  return createPortal(
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)',
      WebkitBackdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div role="alertdialog" aria-modal="true" aria-label="Can't withdraw yet" onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 340, borderRadius: 20, background: '#fff', color: '#0f172a', padding: '24px 22px 20px',
        textAlign: 'center', boxShadow: '0 24px 60px rgba(0,0,0,0.35)', fontFamily: 'var(--font-body)' }}>
        <div aria-hidden style={{ fontSize: 34, marginBottom: 8 }}>💸</div>
        <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 6, fontFamily: 'var(--font-heading)' }}>Can't withdraw yet</div>
        <div style={{ fontSize: 14, lineHeight: 1.5, color: '#475569', marginBottom: 18 }}>{message}</div>
        <button type="button" onClick={onClose} autoFocus
          style={{ width: '100%', height: 44, borderRadius: 999, border: 'none', background: '#10b981', color: '#fff', fontSize: 14,
          fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
          Got it
        </button>
      </div>
    </div>,
    document.body,
  );
}