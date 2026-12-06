import React, { useState, useEffect } from 'react';
import { safetyAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';

const TABS = ['guide', 'resources'];

const ICON_MAP = {
  purpose: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  ),
  heart: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  ),
  warning: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  shield: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  ),
};

const ACCENT_MAP = {
  purpose: { color: '#6366f1', bg: 'rgba(99,102,241,0.08)' },
  heart: { color: '#ec4899', bg: 'rgba(236,72,153,0.08)' },
  warning: { color: '#f59e0b', bg: 'rgba(245,158,11,0.08)' },
  shield: { color: '#10b981', bg: 'rgba(16,185,129,0.08)' },
};

export default function Safety() {
  const { darkMode } = useTheme();
  const [activeTab, setActiveTab] = useState('guide');
  const [tips, setTips] = useState([]);
  const [resources, setResources] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (activeTab === 'guide') fetchTips();
    if (activeTab === 'resources') fetchResources();
  }, [activeTab]);

  const fetchTips = async () => {
    try {
      const { data } = await safetyAPI.getTips();
      setTips(data.tips);
    } catch {
      setError('Failed to load safety guide');
    }
  };

  const fetchResources = async () => {
    try {
      const { data } = await safetyAPI.getResources();
      setResources(data.resources);
    } catch {
      setError('Failed to load resources');
    }
  };

  const s = {
    tab: (active) => ({
      padding: '10px 20px',
      border: 'none',
      background: 'none',
      cursor: 'pointer',
      borderBottom: active ? '3px solid #4A90E2' : '3px solid transparent',
      color: active ? '#4A90E2' : 'var(--text-secondary)',
      fontWeight: active ? '700' : '500',
      fontSize: 14,
      transition: 'color 0.15s',
    }),
    card: (accent) => ({
      borderRadius: 16,
      padding: '18px 20px',
      marginBottom: 14,
      background: darkMode ? 'rgba(255,255,255,0.03)' : '#fff',
      border: `1px solid ${darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'}`,
      borderLeft: `4px solid ${accent.color}`,
    }),
    categoryHeader: (accent) => ({
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      marginBottom: 14,
    }),
    iconWrap: (accent) => ({
      width: 34,
      height: 34,
      borderRadius: 10,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: accent.bg,
      color: accent.color,
      flexShrink: 0,
    }),
    categoryTitle: {
      fontSize: 15,
      fontWeight: 700,
      color: 'var(--text-primary)',
      margin: 0,
    },
    tipRow: {
      display: 'flex',
      alignItems: 'flex-start',
      gap: 10,
      padding: '7px 0',
      borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'}`,
    },
    dot: (color) => ({
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: color,
      marginTop: 7,
      flexShrink: 0,
    }),
    tipText: {
      fontSize: 13,
      lineHeight: 1.6,
      color: 'var(--text-secondary)',
      margin: 0,
    },
  };

  return (
    <div className="container">
      <h2
        style={{
          background: 'linear-gradient(135deg, #4A90E2, #E91E63)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
          marginBottom: '24px',
          fontWeight: '700',
          fontSize: 26,
        }}
      >
        Safety Center
      </h2>

      <div
        style={{
          borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`,
          marginBottom: 24,
          display: 'flex',
        }}
      >
        {TABS.map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)} style={s.tab(activeTab === tab)}>
            {tab === 'guide' ? 'Safety Guide' : 'Help & Resources'}
          </button>
        ))}
      </div>

      {error && <div className="error">{error}</div>}

      {activeTab === 'guide' && (
        <div>
          {tips.map((section, idx) => {
            const accent = ACCENT_MAP[section.icon] || ACCENT_MAP.shield;
            return (
              <div key={idx} style={s.card(accent)}>
                <div style={s.categoryHeader(accent)}>
                  <div style={s.iconWrap(accent)}>{ICON_MAP[section.icon]}</div>
                  <p style={s.categoryTitle}>{section.category}</p>
                </div>
                <div>
                  {section.tips.map((tip, tipIdx) => (
                    <div
                      key={tipIdx}
                      style={{
                        ...s.tipRow,
                        ...(tipIdx === section.tips.length - 1 ? { borderBottom: 'none', paddingBottom: 0 } : {}),
                      }}
                    >
                      <span style={s.dot(accent.color)} />
                      <p style={s.tipText}>{tip}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'resources' && (
        <div>
          {resources.map((resource, idx) => (
            <div key={idx} style={{ ...s.card({ color: '#4A90E2' }), borderLeft: '4px solid #4A90E2' }}>
              <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
                {resource.name}
              </p>
              <p
                style={{
                  fontSize: 13,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.6,
                  marginBottom: resource.phone || resource.website ? 10 : 0,
                }}
              >
                {resource.description}
              </p>
              {resource.phone && (
                <p
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    marginBottom: resource.website ? 6 : 0,
                  }}
                >
                  {resource.phone}
                </p>
              )}
              {resource.website && (
                <a
                  href={resource.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 13, fontWeight: 600, color: '#4A90E2', textDecoration: 'none' }}
                >
                  Visit Website →
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
