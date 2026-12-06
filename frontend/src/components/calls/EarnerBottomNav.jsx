import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useBadges, formatBadge } from '../../context/BadgeContext';

const TABS = [
  {
    key: 'earnings', label: 'Earnings', path: '/coins',
    icon: (s, active) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 2} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 6v2m0 8v2M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3m.08 4h.01" />
      </svg>
    ),
  },
  {
    key: 'home', label: 'Home', path: '/home',
    icon: (s, active) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
  },
  {
    key: 'inbox', label: 'Inbox', path: '/premium-chat',
    icon: (s, active) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    ),
  },
  {
    key: 'profile', label: 'Profile', path: '/profile',
    icon: (s, active) => (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
];

export default function EarnerBottomNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const { premiumUnreadCount, strangerUnreadCount, strangerVipUnread } = useBadges();
  const inboxCount = premiumUnreadCount + strangerUnreadCount;
  const inboxPath = strangerUnreadCount > 0 && premiumUnreadCount === 0 ? '/chat-with-strangers/messages' : '/premium-chat';

  return (
    <>
      <nav
        role="tablist"
        aria-label="Companion navigation"
        style={{
          position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 1100,
          background: 'var(--bg-nav,rgba(15,15,20,0.92))',
          borderTop: '1px solid var(--border-color, rgba(255,255,255,0.08))',
          backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
          display: 'flex', alignItems: 'stretch',
          height: 64, paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          boxShadow: '0 1px 0 rgba(0,0,0,0.18), 0 -4px 20px rgba(0,0,0,0.12)',
        }}
      >
        {TABS.map(({ key, label, path, icon }, i) => {
          const active = location.pathname === path;
          const target = key === 'inbox' ? inboxPath : path;
          const badge = key === 'inbox' && !active ? inboxCount : 0;
          return (
            <button
              key={key}
              role="tab"
              aria-label={badge > 0 ? `${label}, ${badge} unread` : label}
              aria-selected={active}
              onClick={() => navigate(target)}
              style={{
                flex: 1, minWidth: 0,
                display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', gap: 3,
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '6px 4px',
                WebkitTapHighlightColor: 'transparent',
                animation: `enDropIn 0.26s cubic-bezier(0.34,1.56,0.64,1) ${i * 0.04 + 0.04}s both`,
              }}
            >
              <span style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative',
                padding: '5px 11px', borderRadius: 12,
                background: active ? 'rgba(99,102,241,0.18)' : 'transparent',
                border: active ? '1px solid rgba(99,102,241,0.40)' : '1px solid transparent',
                boxShadow: active ? '0 0 12px rgba(99,102,241,0.30)' : 'none',
                transition: 'all 0.2s',
                color: active ? '#818cf8' : 'var(--text-muted, rgba(255,255,255,0.45))',
                transform: active ? 'scale(1.10) translateY(-1px)' : 'scale(1)',
              }}>
                {icon(active ? 21 : 19, active)}
                {badge > 0 && (
                  <span style={{
                    position: 'absolute', top: -4, right: 2,
                    minWidth: 16, height: 16, borderRadius: 8, padding: '0 3px',
                    background: strangerVipUnread ? '#f59e0b' : '#ef4444', color: '#fff',
                    fontSize: 9, fontWeight: 800, lineHeight: 1,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    border: '2px solid var(--bg-nav,rgba(15,15,20,0.92))',
                  }}>
                    {formatBadge(badge)}
                  </span>
                )}
              </span>
              <span style={{
                fontSize: 10, fontWeight: 700, letterSpacing: '0.02em',
                fontFamily: 'var(--font-heading, inherit)',
                color: active ? '#818cf8' : 'var(--text-muted, rgba(255,255,255,0.45))',
                transition: 'color 0.25s',
              }}>
                {label}
              </span>
            </button>
          );
        })}
      </nav>
      <style>{`
        @keyframes enDropIn {
          from { transform: translateY(10px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
    </>
  );
}
