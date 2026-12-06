import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import styles from './ExpertConnectPage.module.css';

const EMPTY_CONFIG = {
  audio: {
    icon: '',
    headline: 'No voice experts in this category',
    action1: { label: 'Show all categories' },
    action2: { label: 'Try all modes', path: '/call-connect' },
  },
  video: {
    icon: '',
    headline: 'No video experts right now',
    action1: { label: 'Show all categories' },
    action2: { label: 'Try all modes', path: '/call-connect' },
  },
  chat: {
    icon: '',
    headline: 'No chat experts right now',
    action1: { label: 'Show all categories' },
    action2: { label: 'Try calls instead', path: '/call-connect' },
  },
};

export default function EmptyState({ mode, activeCategory, onClearCategory }) {
  const navigate = useNavigate();
  const location = useLocation();
  const cfg = EMPTY_CONFIG[mode] || EMPTY_CONFIG.audio;
  const hasCategory = activeCategory && activeCategory !== 'All';

  const handleAction2 = () => {
    const params = new URLSearchParams(location.search);
    const cat = params.get('category');
    const dest = cfg.action2.path + (cat ? `?category=${cat}` : '');
    navigate(dest);
  };

  return (
    <div className={styles.emptyState} role="status">
      <span className={styles.emptyIcon} aria-hidden="true">{cfg.icon}</span>
      <h2 className={styles.emptyTitle}>{cfg.headline}</h2>
      <p className={styles.emptySubtitle}>Check back soon new experts join every day.</p>
      <div className={styles.emptyActions}>
        {hasCategory && (
          <button className={styles.emptyBtnPrimary} onClick={onClearCategory}>
            {cfg.action1.label}
          </button>
        )}
        <button className={styles.emptyBtnSecondary} onClick={handleAction2}>
          {cfg.action2.label}
        </button>
      </div>
    </div>
  );
}
