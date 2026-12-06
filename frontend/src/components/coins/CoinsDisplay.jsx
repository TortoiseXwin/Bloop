import React, { useRef, useEffect, useState } from 'react';
import { useCoins } from '../../context/CoinsContext';
import { useTheme } from '../../context/ThemeContext';
import { useNavigate } from 'react-router-dom';
import CoinIcon from '../shared/CoinIcon';

function useCountUp(target, duration = 600) {
  const [displayed, setDisplayed] = useState(target);
  const prev = useRef(target);
  const raf = useRef(null);
  useEffect(() => {
    const from = prev.current;
    if (from === target) return;
    const start = performance.now();
    const diff = target - from;
    const step = (now) => {
      const t = Math.min((now - start) / duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      setDisplayed(Math.round(from + diff * ease));
      if (t < 1) raf.current = requestAnimationFrame(step);
      else { setDisplayed(target); prev.current = target; }
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [target, duration]);
  return displayed;
}

export default function CoinsDisplay() {
  const { totalBalance, earning, lastEarned } = useCoins();
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const prevBalance = useRef(totalBalance);
  const displayed = useCountUp(totalBalance);

  useEffect(() => { prevBalance.current = totalBalance; }, [totalBalance]);

  return (
    <button
      onClick={() => navigate('/buy-coins')}
      title={`${totalBalance} coins - tap to see shop`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '5px 10px',
        borderRadius: 999,
        border: darkMode ? '1px solid rgba(251,191,36,0.22)' : '1px solid rgba(180,83,9,0.18)',
        background: darkMode ? 'rgba(251,191,36,0.06)' : 'rgba(180,83,9,0.07)',
        cursor: 'pointer',
        position: 'relative',
        userSelect: 'none',
        flexShrink: 0,
        transition: 'background 0.2s',
        animation: earning ? 'coinPillGlow 1.5s ease-out' : 'none',
      }}
      onMouseEnter={e => e.currentTarget.style.background = darkMode ? 'rgba(251,191,36,0.11)' : 'rgba(251,191,36,0.12)'}
      onMouseLeave={e => e.currentTarget.style.background = darkMode ? 'rgba(251,191,36,0.06)' : 'rgba(251,191,36,0.07)'}
    >
      <span
        style={{
          display: 'inline-flex',
          animation: earning ? 'coinFlip 0.7s ease-in-out' : 'none',
        }}
      >
        <CoinIcon size={16} darkMode={darkMode} />
      </span>

      <span style={{
        fontSize: 13,
        fontWeight: 700,
        fontFamily: 'var(--font-heading)',
        color: darkMode ? '#fcd34d' : '#92400e',
        minWidth: 20,
        textAlign: 'right',
        transition: 'all 0.3s',
      }}>
        {displayed.toLocaleString()}
      </span>

      <span style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 14, height: 14, borderRadius: '50%',
        background: darkMode ? 'rgba(251,191,36,0.22)' : 'rgba(180,83,9,0.14)',
        color: darkMode ? '#fcd34d' : '#92400e',
        fontSize: 11, fontWeight: 900, lineHeight: 1, flexShrink: 0,
      }}>+</span>

      {earning && lastEarned > 0 && (
        <span
          key={Date.now()}
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            fontSize: 11,
            fontWeight: 800,
            color: darkMode ? '#fcd34d' : '#92400e',
            fontFamily: 'var(--font-heading)',
            animation: 'coinFloat 1.4s ease-out forwards',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          +{lastEarned}
        </span>
      )}
    </button>
  );
}
