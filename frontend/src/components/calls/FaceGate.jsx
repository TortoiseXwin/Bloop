import React from 'react';
import styles from './FaceGate.module.css';

export default function FaceGate() {
  return (
    <div className={styles.gate}>
      <svg
        className={styles.silhouette}
        viewBox="0 0 64 64"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Head */}
        <circle cx="32" cy="22" r="14" />
        {/* Shoulders */}
        <path d="M8 58 Q8 42 32 42 Q56 42 56 58" />
      </svg>
      <p className={styles.hint}>Show your face</p>
    </div>
  );
}
