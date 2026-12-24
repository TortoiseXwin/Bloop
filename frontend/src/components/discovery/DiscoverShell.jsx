import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import { useBadges, formatBadge } from '../../context/BadgeContext';
import { getStoredPrefs } from '../../config/matchPrefs';
import Discover from './Discover';
import Messages from '../social/Messages';
import { useTheme } from '../../context/ThemeContext';

export default function DiscoverShell({ user }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { darkMode, toggleDarkMode } = useTheme();
  const isMessages = location.pathname.startsWith('/chat-with-strangers/messages');
  const { strangerUnreadCount: unreadMsgs, roomOnline } = useBadges();
  const [activeGender, setActiveGender] = useState('all');
  const [freeOnly, setFreeOnly] = useState(false);
  const [showFilterPanel, setShowFilterPanel] = useState(false);

  const [myPurpose, setMyPurpose] = useState(() => getStoredPrefs().purpose || 'Open');
  useEffect(() => {
    const handler = (e) => setMyPurpose(e.detail);
    window.addEventListener('bloop:my-purpose', handler);
    return () => window.removeEventListener('bloop:my-purpose', handler);
  }, []);

  const tabBase = {
    flex: 1, padding: '10px 0', borderRadius: '11px', border: 'none',
    cursor: 'pointer', fontSize: '13px', fontWeight: '500',
    letterSpacing: '0.01em',
    background: 'transparent', boxShadow: 'none',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
    position: 'relative',
  };
  const tabInactiveColor = darkMode ? '#b3b8d4' : '#334155';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <style>{`@keyframes ds-badge-breathe { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: 0.8; transform: scale(0.9) } }`}</style>
      {/* Tab bar lives here so it stays visible on BOTH panes */}
      <div
        className="discover-desktop-controls"
        style={{
          maxWidth: '700px', margin: '0 auto', padding: '0 8px',
          flexShrink: 0, width: '100%',
          position: 'sticky', top: 'var(--nav-top-offset, 72px)', zIndex: 200,
        }}
      >
        <div style={{
          display: 'flex', gap: '4px', padding: 4,
          background: darkMode ? 'rgba(30,30,54,0.95)' : 'rgba(241,245,249,0.95)',
          backdropFilter: 'blur(12px)',
          borderRadius: 14, marginBottom: '10px',
          border: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'}`,
          boxShadow: darkMode ? 'none' : '0 1px 4px rgba(0,0,0,0.06)',
        }}>
          {/* Strangers */}
          <button
            onClick={() => navigate('/chat-with-strangers')}
            style={{ ...tabBase, flex: 1, color: !isMessages ? '#fff' : tabInactiveColor, fontWeight: !isMessages ? '600' : '500' }}
          >
            {!isMessages && (
              <motion.span
                layoutId="discoverActiveTab"
                style={{
                  position: 'absolute', inset: 0, borderRadius: 11,
                  background: 'linear-gradient(135deg, #667eea, #764ba2)',
                  boxShadow: '0 2px 8px rgba(102,126,234,0.3)',
                  zIndex: 0,
                }}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            <span style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              Strangers
              {roomOnline > 0 && (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 3,
                  background: !isMessages ? 'rgba(255,255,255,0.2)' : 'rgba(16,185,129,0.12)',
                  borderRadius: 20, padding: '1px 7px', fontSize: 11, fontWeight: 700,
                  color: !isMessages ? '#fff' : '#10b981',
                }}>
                  <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#10b981', display: 'inline-block', boxShadow: '0 0 4px rgba(16,185,129,0.7)' }} />
                  {roomOnline}
                </span>
              )}
            </span>
          </button>

          {/* Messages */}
          <button
            onClick={() => {
              if(isMessages) window.dispatchEvent(new CustomEvent('bloop:messages-home'));
              else navigate('/chat-with-strangers/messages');
            }}
            style={{ ...tabBase, color: isMessages ? '#fff' : tabInactiveColor, fontWeight: isMessages ? '600' : '500' }}
          >
            {isMessages && (
              <motion.span
                layoutId="discoverActiveTab"
                style={{
                  position: 'absolute', inset: 0, borderRadius: 11,
                  background: 'linear-gradient(135deg, #667eea, #764ba2)',
                  boxShadow: '0 2px 8px rgba(102,126,234,0.3)',
                  zIndex: 0,
                }}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            <span style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
              <svg width="16" height="16" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 18 C18 18,14 10,8 10 C2 10,2 26,8 26 C14 26,18 18,18 18 C18 18,22 10,28 10 C34 10,34 26,28 26 C22 26,18 18,18 18 Z" />
              </svg>
              Messages
              {unreadMsgs > 0 && (
                <span style={{
                  width: 16, height: 16, borderRadius: '50%',
                  background: '#ec4899',
                  color: '#fff', fontSize: 9, fontWeight: 800,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0, lineHeight: '16px',
                  boxShadow: 'none', animation: 'none', padding: 0,
                  textAlign: 'center', verticalAlign: 'middle',
                }}>
                  {formatBadge(unreadMsgs)}
                </span>
              )}
            </span>
          </button>
        </div>

        {/* Gender + Purpose row only on Strangers */}
        {!isMessages && (
          <>
            {/* Row 1: Gender segmented + dark/light toggle + filter icon */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 6, alignItems: 'center' }}>
              <div style={{
                flex: 1, display: 'flex', gap: 2, padding: 3,
                background: darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
                borderRadius: 10,
                border: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'}`,
              }}>
                {[
                  { value: 'all', label: 'All', accent: darkMode ? '#a78bfa' : '#6366f1' },
                  { value: 'male', label: 'Guys', accent: '#3b82f6' },
                  { value: 'female', label: 'Girls', accent: '#ec4899' },
                ].map(({ value, label, accent }) => {
                  const active = activeGender === value;
                  return (
                    <button key={value} onClick={() => setActiveGender(value)} style={{
                      flex: 1, padding: '5px 0', borderRadius: 7, border: 'none',
                      cursor: 'pointer', fontSize: 11, fontWeight: active ? 700 : 500,
                      fontFamily: 'inherit',
                      background: active
                        ? (darkMode ? `rgba(${value === 'all' ? '167,139,250' : value === 'male' ? '59,130,246' : '236,72,153'}, 0.18)` : `${accent}15`)
                        : 'transparent',
                      color: active ? accent : (darkMode ? 'rgba(255,255,255,0.38)' : 'rgba(0,0,0,0.35)'),
                      boxShadow: active ? `inset 0 0 0 1px ${accent}40` : 'none',
                      transition: 'all 0.15s',
                    }}>{label}</button>
                  );
                })}
              </div>

              <button onClick={toggleDarkMode} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} style={{
                width: 32, height: 32, borderRadius: 9, border: 'none',
                cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
                background: darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
                color: darkMode ? '#fcd34d' : '#64748b',
                boxShadow: `inset 0 0 0 1px ${darkMode ? 'rgba(252,211,77,0.25)' : 'rgba(0,0,0,0.05)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.15s',
              }}>
                {darkMode ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="4" />
                    <line x1="12" y1="2" x2="12" y2="4" /><line x1="12" y1="20" x2="12" y2="22" />
                    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                    <line x1="2" y1="12" x2="4" y2="12" /><line x1="20" y1="12" x2="22" y2="12" />
                    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                  </svg>
                ) : (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                )}
              </button>

              <button onClick={() => setShowFilterPanel(v => !v)} style={{
                width: 32, height: 32, borderRadius: 9, border: 'none',
                cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
                background: showFilterPanel
                  ? (darkMode ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.12)')
                  : (darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'),
                color: showFilterPanel ? '#6366f1' : (darkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.35)'),
                boxShadow: showFilterPanel ? 'inset 0 0 0 1px rgba(99,102,241,0.45)' : `inset 0 0 0 1px ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.15s',
              }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="4" y1="6" x2="20" y2="6" /><line x1="8" y1="12" x2="16" y2="12" /><line x1="11" y1="18" x2="13" y2="18" />
                </svg>
              </button>
            </div>

            {/* Row 2: My Purpose labeled compact dropdown */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span style={{
                fontSize: 10, fontWeight: 600, color: darkMode ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)',
                letterSpacing: '0.04em', textTransform: 'uppercase', flexShrink: 0,
              }}>My Purpose</span>
              <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center' }}>
                <select
                  value={myPurpose}
                  onChange={e => {
                    const val = e.target.value;
                    setMyPurpose(val);
                    try {
                      const p = JSON.parse(localStorage.getItem('matchPrefs') || '{}');
                      localStorage.setItem('matchPrefs', JSON.stringify({ ...p, purpose: val }));
                      window.dispatchEvent(new CustomEvent('bloop:my-purpose', { detail: val }));
                    } catch {}
                  }}
                  style={{
                    width: '100%', padding: '4px 22px 4px 8px', borderRadius: 7,
                    border: `1px solid ${darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'}`,
                    backgroundColor: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
                    color: darkMode ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.75)',
                    fontSize: 11, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit',
                    outline: 'none', appearance: 'none', WebkitAppearance: 'none', MozAppearance: 'none',
                  }}
                >
                  {['Open', 'Friends', 'Love', 'Casual'].map(o => (
                    <option key={o} value={o} style={{ background: darkMode ? '#1e1e36' : '#fff', color: darkMode ? '#e2e8f0' : '#1e293b' }}>
                      {o === 'Love' ? 'Love' : o}
                    </option>
                  ))}
                </select>
                <svg
                  width="9" height="9" viewBox="0 0 24 24" fill="none"
                  stroke={darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.45)'}
                  strokeWidth="2.5" strokeLinecap="round"
                  style={{ position: 'absolute', right: 7, pointerEvents: 'none', flexShrink: 0 }}
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Both panes always mounted — CSS toggles visibility instantly */}
      <div style={{ display: isMessages ? 'none' : 'block', flex: 1, minHeight: 0, overflowY: 'auto' , paddingBottom: 'calc(72px +env(safe-area-inset-bottom, 0px))'}}>
        <Discover
          darkMode={darkMode}
          activeGender={activeGender} setActiveGender={setActiveGender}
          freeOnly={freeOnly} setFreeOnly={setFreeOnly}
          showFilterPanel={showFilterPanel} setShowFilterPanel={setShowFilterPanel}
        />
      </div>
      <div style={{ display: isMessages ? 'flex' : 'none', flex: 1, flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        <Messages user={user} darkMode={darkMode} />
      </div>
    </div>
  );
}
