import React from 'react';
import styles from './ProfileLayout.module.css';

const hexToRgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',');

export function MenuGroup({ label, children }) {
  return (
    <>
      {label && <h3 className={styles.groupLabel}>{label}</h3>}
      <section className={styles.card}>{children}</section>
    </>
  );
}

export function MenuRow({ icon, label, desc, right, color, onClick, chevron = true }) {
  const rowStyle = color ? { '--row-color': color, '--row-rgb': hexToRgb(color) } : undefined;
  return (
    <button type="button" className={styles.row} onClick={onClick} style={rowStyle}>
      <span className={styles.rowIcon}>{icon}</span>
      <span className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        {desc && <span className={styles.rowDesc}>{desc}</span>}
      </span>
      {right && (typeof right === 'string' ? <span className={styles.rowRight}>{right}</span> : right)}
      {chevron && (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      )}
    </button>
  );
}
