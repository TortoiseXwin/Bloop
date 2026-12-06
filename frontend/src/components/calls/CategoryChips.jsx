import React from 'react';
import { BRAND } from '../../config/brand';
import styles from './ExpertConnectPage.module.css';

export default function CategoryChips({ activeCategory, onSelect }) {
  return (
    <div className={styles.chipRow} role="group" aria-label="Filter experts by category">
      {BRAND.expertCategories.map(cat => (
        <button
          key={cat}
          className={activeCategory === cat ? styles.chipActive : styles.chip}
          onClick={() => onSelect(cat)}
          aria-pressed={activeCategory === cat}
        >
          {cat}
        </button>
      ))}
    </div>
  );
}
