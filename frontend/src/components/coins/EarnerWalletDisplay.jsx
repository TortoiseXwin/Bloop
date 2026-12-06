import React from 'react';
import { useWallet } from '../../context/WalletContext';
import { useTheme } from '../../context/ThemeContext';
import { useNavigate } from 'react-router-dom';

export default function EarnerWalletDisplay() {
  const { balance, netMinutesPaise, commissionPaise } = useWallet();
  const { darkMode } = useTheme();
  const navigate = useNavigate();

  const totalPaise = balance + (netMinutesPaise || 0) + (commissionPaise || 0);
  const inrValue = Math.floor(totalPaise / 100);

  const bg = darkMode
    ? 'linear-gradient(135deg, #1c1208 0%, #2d1f0a 100%)'
    : 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)';
  const border = darkMode ? 'rgba(202,138,4,0.40)' : 'rgba(180,83,9,0.28)';
  const shadow = darkMode ? '0 2px 10px rgba(202,138,4,0.18)' : '0 2px 10px rgba(161,98,7,0.15)';

  return (
    <button
      onClick={() => navigate('/coins')}
      title={`Wallet ₹${inrValue.toLocaleString('en-IN')}`}
      aria-label={`Open wallet. Balance ₹${inrValue.toLocaleString('en-IN')}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '3px 7px 3px 4px',
        borderRadius: 999,
        border: `1px solid ${border}`,
        background: bg,
        boxShadow: shadow,
        cursor: 'pointer',
        userSelect: 'none',
        flexShrink: 0,
        transition: 'transform 0.18s, box-shadow 0.18s',
        WebkitTapHighlightColor: 'transparent',
      }}
      onMouseEnter={e => {
        e.currentTarget.style.transform = 'translateY(-1px)';
        e.currentTarget.style.boxShadow = darkMode
          ? '0 5px 14px rgba(202,138,4,0.26)' : '0 5px 14px rgba(161,98,7,0.22)';
      }}
      onMouseLeave={e => {
        e.currentTarget.style.transform = 'translateY(0)';
        e.currentTarget.style.boxShadow = shadow;
      }}
    >
      {/* Icon circle */}
      <span style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
        background: darkMode ? '#92400e' : '#b45309',
      }}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden>
          <rect x="3" y="6" width="18" height="14" rx="3" stroke="#fff" strokeWidth="2.2" />
          <path d="M3 9h18" stroke="#fff" strokeWidth="2.2" />
          <path d="M16 14h2" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </span>

      {/* Two-line label */}
      <span style={{ display: 'grid', gap: 0, lineHeight: 1 }}>
        <span style={{
          fontSize: 7.5, fontWeight: 800, letterSpacing: '0.07em',
          textTransform: 'uppercase',
          color: darkMode ? '#ca8a04' : '#b45309',
          fontFamily: 'var(--font-heading)',
        }}>Wallet</span>
        <span style={{
          fontSize: 12, fontWeight: 800, letterSpacing: '-0.03em',
          color: darkMode ? '#fbbf24' : '#78350f',
          fontFamily: 'var(--font-heading)',
        }}>
          ₹{inrValue.toLocaleString('en-IN')}
        </span>
      </span>

      {/* Chevron */}
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden
        style={{ flexShrink: 0, color: darkMode ? '#ca8a04' : '#b45309' }}>
        <path d="m9 18 6-6-6-6" stroke="currentColor" strokeWidth="2.5"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
