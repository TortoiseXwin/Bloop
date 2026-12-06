import React, { useState } from 'react';
import NotificationsPanel from './NotificationsPanel';
import { useBadges } from '../../context/BadgeContext';
import { useTheme } from '../../context/ThemeContext';

export default function NotificationBellButton({ color, size = 34 }) {
  const { darkMode } = useTheme();
  const { notifs: unread } = useBadges();
  const [open, setOpen] = useState(false);

  const iconColor = color || (darkMode ? 'rgba(255,255,255,0.7)' : '#475569');
  const bg = color
    ? 'rgba(255,255,255,0.14)'
    : darkMode
      ? 'rgba(255,255,255,0.05)'
      : 'rgba(0,0,0,0.04)';
  const border = color
    ? '1px solid rgba(255,255,255,0.2)'
    : `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`;

  return (
    <>
      <button
        onClick={() => setOpen(o => !o)}
        title="Notifications"
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          border,
          background: open ? (darkMode ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.10)') : bg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          flexShrink: 0,
          position: 'relative',
          color: open ? '#6366f1' : iconColor,
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -3,
              right: -2,
              minWidth: 16,
              height: 16,
              borderRadius: 8,
              background: '#ef4444',
              color: '#fff',
              fontSize: 9,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 4px',
              pointerEvents: 'none',
            }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <NotificationsPanel isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}
