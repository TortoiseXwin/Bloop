import { useTranslation } from 'react-i18next';
import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { getSecondaryLinks, ACCOUNT_LINKS, icons, isPathActive } from './navConfig';
import { profileAPI } from '../../api';
import { isEarnerGender } from '../../utils/genderAccent';

/* Shared secondary navigation sheet
Bottom-sheet opened from the mobile header "Menu" (hamburger) and the
mobile bottom-bar "More" tab — one component so the two never diverge.
Features: live search, quick-access tile grid, organized list. */

// Paths already visible in bottom bar / primary nav skip in this sheet
const PRIMARY_PATHS = new Set(['/call-connect', '/premium-chat', '/chat-with-strangers']);

export default function SecondaryMenu({
  onClose,
  onLogout,
  pendingFriendRequests = 0,
  unreadNotifs = 0,
  missedCalls = 0,
  onOpenNotifs,
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { darkMode, toggleDarkMode } = useTheme();

  const isEarner = useMemo(() => {
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      return isEarnerGender(u.gender);
    } catch {
      return false;
    }
  }, []);

  const TILE_PATHS = useMemo(
    () => ['/profile', '/coins', '/friends', '/referrals', '/confessions', '/recents'],
    [isEarner]
  );

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);

  const go = (path) => {
    onClose?.();
    setTimeout(() => navigate(path), 10);
  };

  const handleLogout = () => {
    onClose?.();
    if (onLogout) {
      onLogout();
      return;
    }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('loginTime');
    window.location.href = '/';
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      setDeleteError('Please enter your password.');
      return;
    }

    try {
      setDeleteLoading(true);
      setDeleteError('');
      await profileAPI.deleteAccount(deletePassword);
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('loginTime');
      window.location.href = '/';
    } catch (err) {
      // Balances to forfeit need the full review screen (owner decision 6), which lives in Settings.
      setDeleteError(
        err?.response?.data?.code === 'FORFEIT_CONFIRMATION_REQUIRED'
          ? 'You still have coins or earnings on this account. Open Settings -> Delete account to review what you would lose.'
          : err?.response?.data?.error || 'Failed to delete account. Check your password.'
      );
      setDeleteLoading(false);
    }
  };

  // All navigable items no duplicates of primary nav
  const allNav = useMemo(
    () => [
      ...getSecondaryLinks(isEarner).filter((l) => !PRIMARY_PATHS.has(l.path)),
      ...ACCOUNT_LINKS,
    ],
    [isEarner]
  );

  const quickTiles = useMemo(
    () => TILE_PATHS.map((p) => allNav.find((l) => l.path === p)).filter(Boolean),
    [TILE_PATHS, allNav]
  );

  const NEUTRAL_TILE_BG = darkMode ? 'rgba(255,248,235,0.10)' : 'rgba(0,0,0,0.06)';
  const TILE_COLORS = {
    '/profile': { bg: NEUTRAL_TILE_BG, icon: '#6366f1', grad: NEUTRAL_TILE_BG },
    '/coins': { bg: NEUTRAL_TILE_BG, icon: '#f59e0b', grad: NEUTRAL_TILE_BG },
    '/friends': { bg: NEUTRAL_TILE_BG, icon: '#22c55e', grad: NEUTRAL_TILE_BG },
    '/referrals': { bg: NEUTRAL_TILE_BG, icon: '#ec4899', grad: NEUTRAL_TILE_BG },
    '/confessions': { bg: NEUTRAL_TILE_BG, icon: '#8b5cf6', grad: NEUTRAL_TILE_BG },
    '/recents': { bg: NEUTRAL_TILE_BG, icon: '#06b6d4', grad: NEUTRAL_TILE_BG },
  };

  const Tile = ({ item }) => {
    const active = isPathActive(location.pathname, item.path);
    const isFriends = item.path === '/friends';
    const hasFriendDot = isFriends && pendingFriendRequests > 0 && !active;
    const tileCount = active
      ? 0
      : isFriends
      ? pendingFriendRequests
      : item.path === '/recents'
      ? missedCalls
      : 0;
    const colors = TILE_COLORS[item.path] || {
      bg: 'var(--bg-card-alt)',
      icon: 'var(--text-muted)',
      grad: 'transparent',
    };

    return (
      <motion.button
        onClick={() => go(item.path)}
        data-path={item.path}
        whileTap={{ scale: 0.93 }}
        animate={
          isFriends && !active
            ? {
                boxShadow: [
                  '0 0 0 0px rgba(34,197,94,0)',
                  '0 0 0 4px rgba(34,197,94,0.22)',
                  '0 0 0 0px rgba(34,197,94,0)',
                ],
              }
            : {}
        }
        transition={
          isFriends && !active
            ? {
                duration: 2.2,
                repeat: Infinity,
                ease: 'easeInOut',
                repeatDelay: 1.4,
              }
            : {}
        }
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 7,
          padding: '16px 8px 13px',
          borderRadius: 16,
          border: 'none',
          cursor: 'pointer',
          background: active ? colors.bg : `linear-gradient(145deg, ${colors.bg}, ${colors.grad})`,
          color: active ? colors.icon : 'var(--text-primary)',
          textAlign: 'center',
          fontFamily: 'var(--font-body)',
          WebkitTapHighlightColor: 'transparent',
          transition: 'opacity 0.15s, transform 0.15s',
          position: 'relative',
          boxShadow: active
            ? `0 0 0 1.5px ${colors.icon}40, 0 2px 8px ${colors.icon}22`
            : '0 1px 4px rgba(0,0,0,0.07)',
        }}
      >
        <span
          style={{
            width: 42,
            height: 42,
            borderRadius: 12,
            background: active ? `${colors.icon}22` : `${colors.icon}18`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <motion.span
            animate={isFriends && !active ? { scale: [1, 1.12, 1] } : {}}
            transition={
              isFriends && !active
                ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.4 }
                : {}
            }
            style={{ color: colors.icon, display: 'flex' }}
          >
            {item.icon(20)}
          </motion.span>
        </span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            lineHeight: 1.2,
            color: active ? colors.icon : 'var(--text-secondary)',
            letterSpacing: '0.01em',
          }}
        >
          {t(item.labelKey)}
        </span>
        {tileCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: 7,
              right: 7,
              minWidth: 17,
              height: 17,
              borderRadius: 9,
              background: '#ef4444',
              color: '#fff',
              fontSize: 9,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 4px',
              boxShadow: '0 0 0 2px var(--bg-card)',
            }}
          >
            {tileCount > 9 ? '9+' : tileCount}
          </span>
        )}
        {isFriends && !active && !hasFriendDot && (
          <span
            style={{
              position: 'absolute',
              top: 7,
              right: 7,
              fontSize: 8,
              lineHeight: 1,
            }}
          >
            ✨
          </span>
        )}
      </motion.button>
    );
  };

  const Divider = () => (
    <div style={{ height: 1, background: 'var(--border-color)', margin: '8px 6px' }} />
  );

  return createPortal(
    <>
      {/* Backdrop */}
      <motion.div
        key="sm-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.22 }}
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9200,
          background: 'rgba(0,0,0,0.5)',
          backdropFilter: 'blur(3px)',
        }}
      />

      {/* Sheet */}
      <motion.div
        key="sm-sheet"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 360, damping: 34, mass: 0.9 }}
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 9201,
          background: 'var(--bg-card)',
          borderRadius: '24px 24px 0 0',
          maxWidth: 560,
          margin: '0 auto',
          boxShadow: '0 -4px 40px rgba(0,0,0,0.22)',
          paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
          maxHeight: '82vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Drag handle */}
        <div
          style={{
            width: 40,
            height: 4,
            borderRadius: 2,
            background: 'var(--border-color)',
            margin: '10px auto 0',
            flexShrink: 0,
          }}
        />

        {/* Close button row */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            padding: '6px 12px 4px',
            flexShrink: 0,
          }}
        >
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              width: 32,
              height: 32,
              borderRadius: 10,
              border: 'none',
              cursor: 'pointer',
              background: 'var(--bg-card-alt)',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Scrollable content */}
        <div style={{ overflowY: 'auto', padding: '0 8px 8px' }}>
          {/* Quick-access tile grid */}
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--text-muted)',
              padding: '4px 14px 6px',
              fontFamily: 'var(--font-heading)',
            }}
          >
            Quick Access
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 8,
              padding: '0 6px 4px',
            }}
          >
            {quickTiles.map((item) => (
              <Tile key={item.path} item={item} />
            ))}
          </div>

          {/* Action cards */}
          <Divider />

          {/* Utility tiles: notifications, dark mode, settings */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 8,
              padding: '4px 6px 0',
            }}
          >
            {/* Notifications */}
            <button
              onClick={onOpenNotifs}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                padding: '14px 8px 11px',
                borderRadius: 16,
                border: 'none',
                background: darkMode ? 'rgba(255, 248, 235,0.10)' : 'rgba(0,0,0,0.06)',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                fontFamily: 'var(--font-body)',
                WebkitTapHighlightColor: 'transparent',
                boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
                position: 'relative',
              }}
            >
              <span
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: 'rgba(99,102,241,0.18)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  position: 'relative',
                }}
              >
                <span style={{ color: '#6366f1', display: 'flex' }}>{icons.bell(20)}</span>
                {unreadNotifs > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -3,
                      right: -3,
                      minWidth: 15,
                      height: 15,
                      borderRadius: 8,
                      background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                      color: '#fff',
                      fontSize: 8,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 3px',
                      boxShadow: '0 0 0 2px var(--bg-card)',
                    }}
                  >
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2 }}>
                {t('nav.notifications')}
              </span>
            </button>

            {/* Dark Mode */}
            <button
              onClick={toggleDarkMode}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                padding: '14px 8px 11px',
                borderRadius: 16,
                border: 'none',
                background: darkMode ? 'rgba(255, 248, 235,0.10)' : 'rgba(0,0,0,0.06)',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                fontFamily: 'var(--font-body)',
                WebkitTapHighlightColor: 'transparent',
                boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
              }}
            >
              <span
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: darkMode ? 'rgba(245,158,11,0.18)' : 'rgba(99,102,241,0.14)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <span style={{ color: darkMode ? '#f59e0b' : '#6366f1' }}>
                  {darkMode ? icons.sun(20) : icons.moon(20)}
                </span>
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2 }}>
                {darkMode ? t('nav.lightMode') : t('nav.darkMode')}
              </span>
            </button>

            {/* Settings */}
            <button
              onClick={() => go('/settings')}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                padding: '14px 8px 11px',
                borderRadius: 16,
                border: 'none',
                background: darkMode ? 'rgba(255,248,235,0.10)' : 'rgba(0,0,0,0.06)',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                fontFamily: 'var(--font-body)',
                WebkitTapHighlightColor: 'transparent',
                boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
              }}
            >
              <span
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  background: 'rgba(6,182,212,0.18)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <span style={{ color: '#06b6d4' }}>{icons.settings(20)}</span>
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2 }}>
                {t('nav.accountSettings')}
              </span>
            </button>
          </div>

          {/* Logout full-width row */}
          <div style={{ padding: '8px 6px 0' }}>
            <button
              onClick={() => setShowLogoutConfirm(true)}
              style={{
                width: '100%',
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                padding: '13px 16px',
                borderRadius: 16,
                border: 'none',
                background: darkMode ? 'rgba(255, 248, 235,0.10)' : 'rgba(0,0,0,0.06)',
                color: '#ef4444',
                cursor: 'pointer',
                fontFamily: 'var(--font-body)',
                WebkitTapHighlightColor: 'transparent',
                boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
              }}
            >
              <span style={{ color: '#ef4444', display: 'flex' }}>{icons.logout(18)}</span>
              <span style={{ fontSize: 14, fontWeight: 700 }}>{t('nav.logout')}</span>
            </button>
          </div>
        </div>
      </motion.div>

      {/* Logout confirmation modal */}
      {showLogoutConfirm && (
        <>
          <div
            onClick={() => setShowLogoutConfirm(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9300,
              background: 'rgba(0,0,0,0.6)',
              backdropFilter: 'blur(4px)',
            }}
          />
          <div
            style={{
              position: 'fixed',
              zIndex: 9301,
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 'min(320px, calc(100vw - 32px))',
              background: 'var(--bg-card)',
              borderRadius: 20,
              padding: '24px 20px 20px',
              boxShadow: '0 8px 40px rgba(0,0,0,0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              fontFamily: 'var(--font-body)',
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 14,
                  background: 'rgba(239,68,68,0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px',
                }}
              >
                {icons.logout(22)}
              </div>
              <div
                style={{
                  fontSize: 17,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  marginBottom: 6,
                }}
              >
                Log out?
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                You'll need to sign in again to use Bloop.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setShowLogoutConfirm(false)}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: 12,
                  border: 'none',
                  background: 'var(--bg-card-alt)',
                  color: 'var(--text-primary)',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-body)',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowLogoutConfirm(false);
                  handleLogout();
                }}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: 12,
                  border: 'none',
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-body)',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                Log out
              </button>
            </div>
          </div>
        </>
      )}

      {/* Delete Account confirmation modal */}
      {showDeleteConfirm && (
        <>
          <div
            onClick={() => !deleteLoading && setShowDeleteConfirm(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9300,
              background: 'rgba(0,0,0,0.6)',
              backdropFilter: 'blur(4px)',
            }}
          />
          <div
            style={{
              position: 'fixed',
              zIndex: 9301,
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 'min(340px, calc(100vw - 32px))',
              background: 'var(--bg-card)',
              borderRadius: 20,
              padding: '28px 24px 24px',
              boxShadow: '0 8px 40px rgba(0,0,0,0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              fontFamily: 'var(--font-body)',
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 16,
                  background: 'rgba(239,68,68,0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px',
                }}
              >
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6M14 11v6" />
                  <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                </svg>
              </div>
              <div
                style={{
                  fontSize: 17,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  marginBottom: 6,
                }}
              >
                Delete Account
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                This will permanently delete your account and all your data. This action cannot be
                undone.
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  letterSpacing: '0.04em',
                }}
              >
                CONFIRM YOUR PASSWORD
              </label>
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  setDeleteError('');
                }}
                placeholder="Enter your password"
                autoFocus
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: 12,
                  border: `1.5px solid ${deleteError ? '#ef4444' : 'var(--border-color)'}`,
                  background: 'var(--bg-card-alt)',
                  fontSize: 15,
                  fontWeight: 500,
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-body)',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
                onKeyDown={(e) => e.key === 'Enter' && handleDeleteAccount()}
              />
              {deleteError && (
                <div style={{ fontSize: 12, color: '#ef4444', fontWeight: 500 }}>{deleteError}</div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleteLoading}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: 12,
                  border: 'none',
                  background: 'var(--bg-card-alt)',
                  color: 'var(--text-primary)',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-body)',
                  WebkitTapHighlightColor: 'transparent',
                  opacity: deleteLoading ? 0.5 : 1,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={deleteLoading}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: 12,
                  border: 'none',
                  background: deleteLoading ? 'rgba(239,68,68,0.4)' : '#ef4444',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: deleteLoading ? 'default' : 'pointer',
                  fontFamily: 'var(--font-body)',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                {deleteLoading ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </>
      )}
    </>,
    document.body
  );
}
