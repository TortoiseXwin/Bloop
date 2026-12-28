import { useTranslation } from 'react-i18next';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { icons, isPathActive } from './navConfig';
import { useCall } from '../../context/CallContext';
import { useBadges, formatBadge } from '../../context/BadgeContext';
import { useProfileQuery } from '../../hooks/useProfileQuery';
import { isPayerSearching } from '../../utils/mmState';
import { isEarnerGender } from '../../utils/genderAccent';

/* Mobile Bottom Navigation Bar
Five fixed, evenly-spaced slots — no horizontal scroll. One active
treatment: the active tab simply turns the brand accent color (no pill,
glow, gradient text, or accent bar). Red count badges: Discover unread
stranger chats + pending chat requests, Calls ringing / missed calls.
Home gets a dot for unread premium chats. Counts come from BadgeContext. */
export default function MobileBottomBar() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [prefsBadge, setPrefsBadge] = useState(false);
  const { incomingCall } = useCall();
  const { premiumUnreadCount, strangerUnreadCount, strangerRequestCount, missedCalls } =
    useBadges();
  const homeBadge = premiumUnreadCount;
  const discoverBadge = strangerUnreadCount + strangerRequestCount;
  const { data: myProfile } = useProfileQuery();
  const needsVoiceIntro =
    !!myProfile && myProfile.account_type !== 'guest' && !myProfile.voice_intro_url;
  const btnRefs = useRef([]);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const emit = (v) => window.dispatchEvent(new CustomEvent('bloop:nav-visible', { detail: v }));
    emit(true);
    // Don't reset hidden on route change — let the page control it via bloop:nav-hidden
  }, [location.pathname]);

  useEffect(() => {
    const handler = (e) => setHidden(e.detail);
    window.addEventListener('bloop:nav-hidden', handler);
    return () => window.removeEventListener('bloop:nav-hidden', handler);
  }, []);

  useEffect(() => {
    const handler = () => setPrefsBadge(true);
    window.addEventListener('bloop:prefs-nudge', handler);
    return () => window.removeEventListener('bloop:prefs-nudge', handler);
  }, []);

  // Determine earner role and guest status from localStorage
  const { isEarner, isGuest } = useMemo(() => {
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      return {
        isEarner: isEarnerGender(u?.gender),
        isGuest: u?.account_type === 'guest',
      };
    } catch {
      return { isEarner: false, isGuest: false };
    }
  }, []);

  const [payerSearching, setPayerSearching] = useState(isPayerSearching);

  useEffect(() => {
    const sync = () => setPayerSearching(isPayerSearching());
    sync();
    window.addEventListener('bloop:mm-change', sync);
    return () => window.removeEventListener('bloop:mm-change', sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const hideForCalls = false;
  //const scrollableNav =
  //  location.pathname === '/earner-standby' || (isEarner && location.pathname === '/call-connect');
  const scrollableNav =
    location.pathname === '/earner-standby' ;

  const TABS = [
    { key: 'calls', path: '/call-connect', labelKey: 'nav.calls', icon: icons.calls },
    { key: 'users', path: '/chat-with-strangers', labelKey: 'nav.discover', icon: icons.strangers },
    { key: 'home', path: '/home', labelKey: 'nav.home', icon: icons.home },
    {
      key: 'confessions',
      path: '/confessions',
      labelKey: 'nav.confessions',
      icon: icons.confessions,
    },
    { key: 'profile', path: '/profile', labelKey: 'nav.profile', icon: icons.profile },
  ];

  const activeIdx = TABS
    ? TABS.findIndex((t) =>
        t.key === 'home'
          ? location.pathname === '/home' || location.pathname === '/'
          : isPathActive(location.pathname, t.path)
      )
    : -1;
  const [focusedIdx, setFocusedIdx] = useState(activeIdx >= 0 ? activeIdx : 2);

  useEffect(() => {
    const idx = TABS.findIndex((t) =>
      t.key === 'home'
        ? location.pathname === '/home' || location.pathname === '/'
        : isPathActive(location.pathname, t.path)
    );
    if (idx >= 0) setFocusedIdx(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const handleNavKeyDown = (e) => {
    let next = focusedIdx;
    if (e.key === 'ArrowLeft') next = (focusedIdx - 1 + TABS.length) % TABS.length;
    if (e.key === 'ArrowRight') next = (focusedIdx + 1) % TABS.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = TABS.length - 1;
    if (next !== focusedIdx) {
      e.preventDefault();
      setFocusedIdx(next);
      btnRefs.current[next]?.focus();
    }
  };

  const pillStyle = (active) => ({
    display: 'flex',
    position: 'relative',
    borderRadius: 14,
    padding: '6px 12px',
    background: active ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0)',
    border: active ? '1px solid rgba(99,102,241,0.45)' : '1px solid transparent',
    boxShadow: active
      ? '0 0 14px rgba(99,102,241,0.38), inset 0 1px 0 rgba(255,255,255,0.08)'
      : 'none',
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    transition: 'background 0.22s, color 0.22s, border-color 0.22s, box-shadow 0.22s',
    backdropFilter: active ? 'blur(8px)' : 'none',
  });

  const labelStyle = (active) => ({
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: '0.02em',
    fontFamily: 'var(--font-heading)',
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    transition: 'color 0.22s',
    textShadow: active ? '0 0 8px rgba(99,102,241,0.5)' : 'none',
  });

  const navStyle = {
    position: scrollableNav ? 'static' : 'fixed',
    bottom: scrollableNav ? 'auto' : 0,
    left: scrollableNav ? 'auto' : 0,
    right: scrollableNav ? 'auto' : 0,
    width: scrollableNav ? '100%' : undefined,
    zIndex: scrollableNav ? 1 : 1000,
    background: 'var(--bg-nav)',
    borderTop: '1px solid var(--border-color)',
    backdropFilter: 'blur(24px)',
    WebkitBackdropFilter: 'blur(24px)',
    display:  (hidden || hideForCalls) ? 'none' : 'flex',
    alignItems: 'stretch',
    height: 68,
    paddingBottom: 'env(safe-area-inset-bottom)',
    boxShadow: '0 -1px 0 rgba(0,0,0,0.12), 0 -4px 16px rgba(0,0,0,0.08)',
    // transform: scrollableNav && (hidden || hideForCalls) ? 'translateY(100%)' : 'translateY(0)',
    // transition: 'transform 0.28s cubic-bezier(0.4,0,0.2,1)',
    pointerEvents: hidden || hideForCalls ? 'none' : 'auto',
  };

  const btnBase = (i) => ({
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: '6px 4px',
    WebkitTapHighlightColor: 'transparent',
    animation: `bbDropIn 0.28s cubic-bezier(0.34,1.56,0.64,1) ${i * 0.04 + 0.04}s both`,
  });

  const styleSheet = (
    <style>{`
      @keyframes bbDropIn {
        from { transform: translateY(-8px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }
      @keyframes phoneRing {
        0%, 40%, 100% { transform: rotate(0deg) scale(1); }
        42% { transform: rotate(-18deg) scale(1.12); }
        44% { transform: rotate(16deg) scale(1.12); }
        46% { transform: rotate(-14deg) scale(1.1); }
        48% { transform: rotate(12deg) scale(1.1); }
        50% { transform: rotate(-10deg) scale(1.06); }
        52% { transform: rotate(8deg) scale(1.06); }
        54% { transform: rotate(-5deg) scale(1.03); }
        56% { transform: rotate(0deg) scale(1); }
      }
      @keyframes bbCallBadgePop { 0% { transform: scale(0); opacity: 0; } 65% { transform: scale(1.35); } 100% { transform: scale(1); opacity: 1; } }
      @keyframes bbCallBadgePulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.7); } 50% { box-shadow: 0 0 0 5px rgba(239,68,68,0); } }
      @keyframes bbMissedPop { 0% { transform: scale(0) rotate(-12deg); opacity: 0; } 60% { transform: scale(1.3) rotate(4deg); } 100% { transform: scale(1) rotate(0deg); opacity: 1; } }
      @keyframes bbDotPulse { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.5); opacity: 0.6; } }
      nav[role="tablist"] button:focus-visible .bbFocusTarget {
        outline: 2px solid #ffffff;
        outline-offset: 2px;
        box-shadow: 0 0 0 4px rgba(99,102,241,0.75), 0 0 14px rgba(99,102,241,0.4);
        border-radius: 14px;
      }
      nav[role="tablist"] button:focus { outline: none; }
    `}</style>
  );

  const guestBannerHeight = isGuest && !hidden ? 32 : 0;

  const guestBanner =
    isGuest && !hidden ? (
      <div
        style={{
          height: 32,
          backdropFilter: 'blur(8px)',
          position: 'fixed',
          bottom: 68 + (typeof CSS !== 'undefined' ? 0 : 0), // sits just above the nav bar
          left: 0,
          right: 0,
          zIndex: 1001,
          background: 'rgba(99,102,241,0.92)',
          WebkitBackdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          borderTop: '1px solid rgba(255,255,255,0.12)',
          paddingBottom: 0,
        }}
      >
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 600,
            color: 'rgba(255,255,255,0.85)',
            letterSpacing: '0.01em',
          }}
        >
          You're browsing as a guest -
        </span>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'))}
          style={{
            background: '#fff',
            color: '#4f46e5',
            border: 'none',
            borderRadius: 20,
            padding: '2px 12px',
            fontSize: 11,
            fontWeight: 800,
            cursor: 'pointer',
            lineHeight: 1.5,
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          }}
        >
          Sign Up / Login Now
        </button>
      </div>
    ) : null;

  // Default: 5-tab full nav
  return (
    <>
      {guestBanner}
      <nav
        style={navStyle}
        role="tablist"
        aria-label={t('nav.mainNavigation')}
        onKeyDown={handleNavKeyDown}
      >
        {TABS.map(({ key, path, labelKey, icon }, i) => {
          const active =
            key === 'home'
              ? location.pathname === '/home' || location.pathname === '/'
              : isPathActive(location.pathname, path);
          const showDiscoverCount = key === 'users' && discoverBadge > 0 && !active;
          const showMissed = key === 'calls' && !incomingCall && missedCalls > 0 && !active;
          const showFree = key === 'users';

          return (
            <button
              key={key}
              ref={(el) => (btnRefs.current[i] = el)}
              role="tab"
              aria-selected={active}
              aria-label={t(labelKey)}
              tabIndex={focusedIdx === i ? 0 : -1}
              onClick={() => {
                setFocusedIdx(i);
                navigate(path);
              }}
              style={btnBase(i)}
            >
              <span className="bbFocusTarget" style={pillStyle(active)}>
                <span
                  style={{
                    display: 'inline-flex',
                    transform: active ? 'scale(1.12) translateY(-1px)' : 'scale(1) translateY(0)',
                    transition: 'transform 0.22s cubic-bezier(0.34,1.56,0.64,1)',
                    ...(key === 'calls'
                      ? { animation: 'phoneRing 2.4s ease-in-out infinite' }
                      : {}),
                  }}
                >
                  {icon(active ? 22 : 20)}
                </span>
                {key === 'profile' && needsVoiceIntro && !active && (
                  <span
                    aria-label={t('nav.voiceIntroMissing')}
                    style={{
                      position: 'absolute',
                      top: -4,
                      right: -4,
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: 'var(--accent, #6366f1)',
                      boxShadow: '0 0 0 2px var(--bg-nav)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
                {key === 'calls' && incomingCall && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -3,
                      right: -3,
                      minWidth: 16,
                      height: 16,
                      borderRadius: 8,
                      background: '#ef4444',
                      color: '#fff',
                      fontSize: 9,
                      fontWeight: 800,
                      lineHeight: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 3px',
                      animation:
                        'bbCallBadgePop 0.3s cubic-bezier(0.34,1.56,0.64,1) both, bbCallBadgePulse 1.4s ease-in-out 0.3s infinite',
                    }}
                  >
                    1
                  </span>
                )}
                {showDiscoverCount && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -6,
                      right: -7,
                      minWidth: 15,
                      height: 15,
                      borderRadius: 8,
                      background: '#22c55e',
                      color: '#fff',
                      fontSize: 8.5,
                      fontWeight: 800,
                      lineHeight: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 3px',
                      border: '2px solid var(--bg-nav)',
                      boxShadow: '0 2px 5px rgba(34,197,94,0.45)',
                    }}
                  >
                    {formatBadge(discoverBadge)}
                  </span>
                )}
                {showFree && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: -6,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      padding: '1px 5px',
                      borderRadius: 6,
                      background: '#22c55e',
                      color: '#fff',
                      fontSize: 8,
                      fontWeight: 800,
                      lineHeight: 1.4,
                      letterSpacing: '0.03em',
                      border: '2px solid var(--bg-nav)',
                      boxShadow: '0 2px 6px rgba(34,197,94,0.4)',
                    }}
                  >
                    FREE
                  </span>
                )}
              </span>
              <span
                style={{
                  ...labelStyle(active),
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                {t(labelKey)}
                {key === 'calls' && showMissed && (
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: '#ef4444',
                      flexShrink: 0,
                      boxShadow: '0 0 0 1.5px var(--bg-nav)',
                      animation: 'bbDotPulse 1.4s ease-in-out infinite',
                    }}
                  />
                )}
              </span>
            </button>
          );
        })}
        {styleSheet}
      </nav>
    </>
  );
}
