import React from 'react';
import styles from './ProfileLayout.module.css';

/* Earner-side incoming live photo request. Rendered at the page root so it always shows. */
export default function PhotoRequestSheet({ request, countdown, onDecline, onAccept }) {
  if (!request) return null;
  const urgent = countdown < 10;

  return (
    <div className={styles.sheetBackdrop} role="dialog" aria-modal="true" aria-labelledby="photo-req-title">
      <div className={styles.sheet}>
        <div style={{ fontSize: 34, marginBottom: 6 }}>📸</div>
        <h3 id="photo-req-title" style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800 }}>Photo request</h3>
        <p style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>{request.payerName || 'Someone'}</strong> wants a live photo.<br />
          You'll earn <strong style={{ color: 'var(--text-primary)' }}>{request.coinsOffered} 🪙</strong>
        </p>

        <div style={{ fontSize: 22, fontWeight: 900, marginBottom: 20, color: urgent ? '#ef4444' : 'var(--accent)' }} aria-live="polite">
          {countdown}s
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className={styles.secondaryBtn} onClick={onDecline}>Decline</button>
          <button type="button" className={styles.primaryBtn} style={{ flex: 2 }} onClick={onAccept}>Take photo 📷</button>
        </div>
      </div>
    </div>
  );
}
