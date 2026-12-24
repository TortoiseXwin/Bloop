import React, { useState } from 'react';
import { useCoins } from '../../context/CoinsContext';

const PAY_PER_USE_FEATURES = [
  { id: 'profile_boost',    label: 'Profile Boost',           coins: 20, emoji: '🚀', desc: '24-hour 3× profile visibility boost' },
  { id: 'see_who_liked',    label: 'See Who Liked You',       coins: 15, emoji: '👀', desc: 'Reveal all pending likes (one-time)' },
  { id: 'super_like',       label: 'Super Like',              coins: 5,  emoji: '⭐', desc: 'Stand out with a super like' },
  { id: 'read_receipt',     label: 'Read Receipts (1 week)',  coins: 10, emoji: '✅', desc: 'See when messages are read for 7 days' },
  { id: 'incognito_browse', label: 'Incognito Browse',        coins: 25, emoji: '🕵️', desc: 'Browse profiles invisibly for 24h' },
];

/**
 * PayPerUse — unlock individual premium features with coins.
 */
export default function PayPerUse({ onUnlocked }) {
  const { balance, spend } = useCoins();
  const [unlocking, setUnlocking] = useState(null);
  const [unlocked, setUnlocked]   = useState({});
  const [error, setError]         = useState('');

  const handleUnlock = async (feature) => {
    if (balance < feature.coins) { setError(`Not enough coins. Need ${feature.coins}, you have ${balance}.`); return; }
    setUnlocking(feature.id);
    setError('');
    const ok = await spend(feature.coins, feature.id);
    if (ok) {
      setUnlocked(prev => ({ ...prev, [feature.id]: true }));
      onUnlocked?.(feature.id);
    } else {
      setError('Could not unlock. Try again.');
    }
    setUnlocking(null);
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
          Pay-Per-Use Features
        </h2>
        <span style={{ fontSize: 13, color: '#f59e0b', fontWeight: 700 }}>🪙 {balance}</span>
      </div>

      {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {PAY_PER_USE_FEATURES.map(f => (
          <div
            key={f.id}
            className="card"
            style={{
              display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px',
              margin: 0,
              opacity: unlocked[f.id] ? 0.6 : 1,
              border: unlocked[f.id] ? '1px solid rgba(16,185,129,0.4)' : '1px solid var(--border-color)',
            }}
          >
            <span style={{ fontSize: 26 }}>{f.emoji}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
                {f.label}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{f.desc}</div>
            </div>
            <button
              onClick={() => handleUnlock(f)}
              disabled={unlocking === f.id || unlocked[f.id] || balance < f.coins}
              className="btn btn-primary"
              style={{
                padding: '7px 14px', fontSize: 12, fontWeight: 700,
                background: unlocked[f.id] ? '#10b981' : undefined,
                flexShrink: 0,
              }}
            >
              {unlocked[f.id]
                ? '✓ Active'
                : unlocking === f.id
                ? '…'
                : `🪙 ${f.coins}`}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
