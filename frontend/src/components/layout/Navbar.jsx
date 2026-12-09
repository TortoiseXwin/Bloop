import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { useSafeMode } from '../../context/SafeModeContext';
import { ShieldCheck } from 'lucide-react';
import BloopLogo from '../shared/BloopLogo';
import CoinsDisplay from '../coins/CoinsDisplay';
import EarnerWalletDisplay from '../coins/EarnerWalletDisplay';
import NotificationsPanel from '../shared/NotificationsPanel';
import { useBadges, formatBadge } from '../../context/BadgeContext';
import LanguageSwitcher from '../shared/LanguageSwitcher';
import UserAvatar from '../shared/UserAvatar';
import SecondaryMenu from './SecondaryMenu';
import { PRIMARY_LINKS, getSecondaryLinks, isPathActive } from './navConfig';
import { useIsMobile } from '../../hooks/useWindowWidth';
import { isEarnerGender } from '../../utils/genderAccent';
import { profileAPI } from '../../api';

/* Responsive Navbar */
export default function Navbar({ user, onLogout }) {
  const { t } = useTranslation();
  const { darkMode, toggleDarkMode } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const {
    strangerUnreadCount: unreadMsgs,
    strangerRequestCount: strangerRequests,
    friendRequests: pendingFriendRequests,
    notifs: unreadNotifs,
    premiumUnreadCount: unreadPremium,
    missedCalls,
  } = useBadges();

  useEffect(() => {
    const handler = () => setNotifOpen(true);
    window.addEventListener('bloop:open-notifs', handler);
    return () => window.removeEventListener('bloop:open-notifs', handler);
  }, []);

  const menuRef = useRef(null);

  // Heartbeat for online presence
  useEffect(() => {
    const sendHeartbeat = () => {
      profileAPI.heartbeat().catch(() => {});
    };
    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 60000);
    return () => clearInterval(interval);
  }, []);

  // Close menus when clicking outside
  useEffect(() => {
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMobileOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const isMobile = useIsMobile();
  const isEarner = isEarnerGender(user?.gender);
  const { safeMode } = useSafeMode();

  // Unified SVG icon system
  const Icon = ({ d, size = 18 }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      {typeof d === 'string' ? <path d={d} /> : d}
    </svg>
  );

  const icons = {
    bell: (
      <Icon
        d={
          <>
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </>
        }
      />
    ),
    sun: (
      <Icon
        d={
          <>
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          </>
        }
      />
    ),
    moon: (
      <Icon
        d={
          <>
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </>
        }
      />
    ),
    logout: (
      <Icon
        d={
          <>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </>
        }
      />
    ),
  };

  const desktopLinks = useRef(null);
  const SIDENAV_WIDTH = 176;
  const sideNavLinks = [
    ...PRIMARY_LINKS,
    ...getSecondaryLinks(isEarner).filter((l) => !PRIMARY_LINKS.some((p) => p.path === l.path)),
  ];

  const isActive = (path) => isPathActive(location.pathname, path);

  const bg = darkMode ? 'rgba(20,20,35,0.95)' : 'rgba(255,255,255,0.95)';
  const borderColor = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.13)';
  const textColor = darkMode ? '#fff' : '#1a1a2e';
  const subText = darkMode ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.60)';

  // MOBILE NAVBAR
  if (isMobile) {
    // Icon-button base Glow Glass style
    const iconBtn = (extra = {}) => ({
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 38,
      height: 38,
      borderRadius: 12,
      flexShrink: 0,
      border: `1px solid ${darkMode ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.18)'}`,
      background: darkMode ? 'rgba(99,102,241,0.08)' : 'rgba(255,255,255,0.82)',
      boxShadow: darkMode
        ? '0 0 10px rgba(99,102,241,0.18), inset 0 1px 0 rgba(255,255,255,0.06)'
        : '0 2px 12px rgba(99,102,241,0.10), inset 0 1px 0 rgba(255,255,255,0.8)',
      backdropFilter: 'blur(8px)',
      cursor: 'pointer',
      transition: 'transform 0.18s, border-color 0.22s, box-shadow 0.22s, background 0.22s',
      WebkitTapHighlightColor: 'transparent',
      position: 'relative',
      color: darkMode ? 'rgba(165,180,252,0.85)' : 'rgba(99,102,241,0.80)',
      ...extra,
    });

    return (
      <nav
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 1000,
          width: '100%',
          boxSizing: 'border-box',
          background: bg,
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          borderBottom: `1px solid ${borderColor}`,
          boxShadow: darkMode ? 'none' : '0 1px 12px rgba(0,0,0,0.08)',
          padding: '0 12px',
          height: 64,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {/* Coins */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexShrink: 0,
            maxWidth: 'calc(50% - 20px)',
            overflow: 'hidden',
          }}
        >
          {isEarner ? <EarnerWalletDisplay /> : <CoinsDisplay />}
        </div>

        {/* CENTER Bloop brand / home, absolutely centered */}
        <button
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            zIndex: 1,
          }}
          onClick={() => navigate('/home')}
          aria-label={t('nav.home')}
        >
          <span
            style={{ display: 'inline-flex', alignItems: 'center', gap: 26 * 0.32, lineHeight: 1 }}
          >
            <BloopLogo size={26} darkMode={darkMode} withText />
            {false && (
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">
                <defs>
                  <linearGradient id="branchGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor={darkMode ? '#818cf8' : '#667eea'} />
                    <stop offset="100%" stopColor={darkMode ? '#f093fb' : '#8b5cf6'} />
                  </linearGradient>
                  {/* Lotus pad gradient waxy green sheen */}
                  <radialGradient id="padGrad" cx="35%" cy="30%" r="70%">
                    <stop offset="0%" stopColor="#bbf7d0" />
                    <stop offset="35%" stopColor="#22c55e" />
                    <stop offset="100%" stopColor="#14532d" />
                  </radialGradient>
                  {/* Lotus petal gradients outer-pale pink, mid rich pink, inner deep magenta */}
                  <radialGradient id="lOuter" cx="50%" cy="15%" r="85%">
                    <stop offset="0%" stopColor="#fff1f5" />
                    <stop offset="40%" stopColor="#fbcfe8" />
                    <stop offset="100%" stopColor="#db2777" />
                  </radialGradient>
                  <radialGradient id="lMid" cx="50%" cy="15%" r="85%">
                    <stop offset="0%" stopColor="#fbcfe8" />
                    <stop offset="50%" stopColor="#ec4899" />
                    <stop offset="100%" stopColor="#9d174d" />
                  </radialGradient>
                  <radialGradient id="lInner" cx="50%" cy="20%" r="80%">
                    <stop offset="0%" stopColor="#f9a8d4" />
                    <stop offset="100%" stopColor="#be185d" />
                  </radialGradient>
                  <radialGradient id="lCenter" cx="50%" cy="40%" r="60%">
                    <stop offset="0%" stopColor="#fef08a" />
                    <stop offset="70%" stopColor="#a3e635" />
                    <stop offset="100%" stopColor="#4d7c0f" />
                  </radialGradient>
                  <filter id="lotusShadow" x="-40%" y="-40%" width="180%" height="180%">
                    <feDropShadow dx="0" dy="0.8" stdDeviation="0.8" floodColor="#9d174d44" />
                  </filter>
                </defs>
                {/* Main branch */}
                <path
                  d="M 0 7 Q 20 5 40 7 Q 60 9 80 7 Q 100 5 120 7"
                  stroke="url(#branchGrad)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                {/* Twigs along branch */}
                <path
                  d="M 22 7 Q 19 4 16 2"
                  stroke="url(#branchGrad)"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  opacity="0.5"
                />
                <path
                  d="M 25 7 Q 27 4 30 2"
                  stroke="url(#branchGrad)"
                  strokeWidth="1.1"
                  strokeLinecap="round"
                  opacity="0.38"
                />
                <path
                  d="M 57 7 Q 55 3 53 1"
                  stroke="url(#branchGrad)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity="0.55"
                />
                <path
                  d="M 60 7 Q 62 3 64 1"
                  stroke="url(#branchGrad)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  opacity="0.4"
                />
                {/* Lotus: pad resting on branch, flower rising just above */}
                <g>
                  {/* Pad stem pad sits right at branch */}
                  <path
                    d="M 92 6 Q 93 9 92 11"
                    stroke="#15803d"
                    strokeWidth="0.8"
                    fill="none"
                    strokeLinecap="round"
                  />
                  {/* Short flower stem from pad centre up to flower */}
                  <path
                    d="M 92 11 Q 91 9 92 7"
                    stroke="#15803d"
                    strokeWidth="0.6"
                    fill="none"
                    strokeLinecap="round"
                  />
                  {/* Lily pad center (92,11) radius 9, notch pointing up toward branch */}
                  <g transform="translate(92, 11)">
                    <path
                      d="M -1.5 -8.8 A 9 9 0 1 0 1.5 -8.8 L 0 -4 Z"
                      fill="url(#padGrad)"
                      opacity="0.94"
                    />
                    <circle
                      cx="0"
                      cy="0"
                      r="6"
                      fill="none"
                      stroke="#15803d"
                      strokeWidth="0.3"
                      opacity="0.3"
                    />
                    {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((r) => (
                      <line
                        key={r}
                        x1={Math.sin((r * Math.PI) / 180) * 1.2}
                        y1={-Math.cos((r * Math.PI) / 180) * 1.2}
                        x2={Math.sin((r * Math.PI) / 180) * 8.5}
                        y2={-Math.cos((r * Math.PI) / 180) * 8.5}
                        stroke="#14532d"
                        strokeWidth="0.28"
                        opacity="0.5"
                      />
                    ))}
                    <path
                      d="M -5 -6 Q -3 -8.5 0 -9"
                      stroke="#bbf7d0"
                      strokeWidth="0.5"
                      fill="none"
                      opacity="0.5"
                      strokeLinecap="round"
                    />
                  </g>
                  {/* Lotus blossoms 3 rings of elongated pointed petals */}
                  {[92].map((cx) => (
                    <g
                      key={cx}
                      transform={`translate(${cx}, 7) scale(1.6)`}
                      filter="url(#lotusShadow)"
                    >
                      {/* Outer ring 12 long slender petals */}
                      {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((r) => (
                        <path
                          key={r}
                          transform={`rotate(${r})`}
                          d="M 0 0 C -1.5 -1 -1.2 -5.8 0 -7 C 1.2 -5.8 1.5 -1 0 0 Z"
                          fill="url(#lOuter)"
                          opacity="0.88"
                        />
                      ))}
                      {/* Mid ring 8 petals, offset 22.5° */}
                      {[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((r) => (
                        <path
                          key={r}
                          transform={`rotate(${r})`}
                          d="M 0 0 C -1.2 -0.8 -0.9 -4.2 0 -5 C 0.9 -4.2 1.2 -0.8 0 0 Z"
                          fill="url(#lMid)"
                          opacity="0.95"
                        />
                      ))}
                      {/* Inner ring 6 short upright petals */}
                      {[0, 60, 120, 180, 240, 300].map((r) => (
                        <path
                          key={r}
                          transform={`rotate(${r})`}
                          d="M 0 0 C -0.8 -0.5 -0.6 -2.5 0 -3.1 C 0.6 -2.5 0.8 -0.5 0 0 Z"
                          fill="url(#lInner)"
                        />
                      ))}
                      {/* Seed pod centre */}
                      <circle cx="0" cy="0" r="1.4" fill="url(#lCenter)" />
                      {/* Seed dots on pod */}
                      {[0, 60, 120, 180, 240, 300].map((r) => (
                        <circle
                          key={r}
                          cx={Math.cos(((r - 90) * Math.PI) / 180) * 0.85}
                          cy={Math.sin(((r - 90) * Math.PI) / 180) * 0.85}
                          r="0.22"
                          fill="#365314"
                          opacity="0.8"
                        />
                      ))}
                    </g>
                  ))}
                  {/* Left bud smaller, on left side of pad */}
                  <g transform="translate(73, 10) scale(1.05)" filter="url(#lotusShadow)">
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -1.5 -1 -1.2 -5.8 0 -7 C 1.2 -5.8 1.5 -1 0 0 Z"
                        fill="url(#lOuter)"
                        opacity="0.82"
                      />
                    ))}
                    {[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -1.2 -0.8 -0.9 -4.2 0 -5 C 0.9 -4.2 1.2 -0.8 0 0 Z"
                        fill="url(#lMid)"
                        opacity="0.9"
                      />
                    ))}
                    {[0, 60, 120, 180, 240, 300].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -0.8 -0.5 -0.6 -2.5 0 -3.1 C 0.6 -2.5 0.8 -0.5 0 0 Z"
                        fill="url(#lInner)"
                      />
                    ))}
                    <circle cx="0" cy="0" r="1.2" fill="url(#lCenter)" />
                  </g>
                  {/* Right bud smaller, on right side of pad */}
                  <g transform="translate(111, 10) scale(1.05)" filter="url(#lotusShadow)">
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -1.5 -1 -1.2 -5.8 0 -7 C 1.2 -5.8 1.5 -1 0 0 Z"
                        fill="url(#lOuter)"
                        opacity="0.78"
                      />
                    ))}
                    {[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -1.2 -0.8 -0.9 -4.2 0 -5 C 0.9 -4.2 1.2 -0.8 0 0 Z"
                        fill="url(#lMid)"
                        opacity="0.88"
                      />
                    ))}
                    {[0, 60, 120, 180, 240, 300].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -0.8 -0.5 -0.6 -2.5 0 -3.1 C 0.6 -2.5 0.8 -0.5 0 0 Z"
                        fill="url(#lInner)"
                      />
                    ))}
                    <circle cx="0" cy="0" r="1.1" fill="url(#lCenter)" />
                  </g>
                </g>
                {/* Left-end lotus small, at x=10 */}
                <g>
                  <path
                    d="M 10 6 Q 11 9 10 11"
                    stroke="#15803d"
                    strokeWidth="0.7"
                    fill="none"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 10 11 Q 9 9 10 7"
                    stroke="#15803d"
                    strokeWidth="0.5"
                    fill="none"
                    strokeLinecap="round"
                  />
                  <g transform="translate(10, 11)">
                    <path
                      d="M -1.2 -7 A 7 7 0 1 0 1.2 -7 L 0 -3.2 Z"
                      fill="url(#padGrad)"
                      opacity="0.92"
                    />
                    <circle
                      cx="0"
                      cy="0"
                      r="4.5"
                      fill="none"
                      stroke="#15803d"
                      strokeWidth="0.28"
                      opacity="0.3"
                    />
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((r) => (
                      <line
                        key={r}
                        x1={Math.sin((r * Math.PI) / 180) * 1}
                        y1={-Math.cos((r * Math.PI) / 180) * 1}
                        x2={Math.sin((r * Math.PI) / 180) * 6.5}
                        y2={-Math.cos((r * Math.PI) / 180) * 6.5}
                        stroke="#14532d"
                        strokeWidth="0.25"
                        opacity="0.45"
                      />
                    ))}
                  </g>
                  <g transform="translate(10, 7) scale(1.0)" filter="url(#lotusShadow)">
                    {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -1.5 -1 -1.2 -5.8 0 -7 C 1.2 -5.8 1.5 -1 0 0 Z"
                        fill="url(#lOuter)"
                        opacity="0.85"
                      />
                    ))}
                    {[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -1.2 -0.8 -0.9 -4.2 0 -5 C 0.9 -4.2 1.2 -0.8 0 0 Z"
                        fill="url(#lMid)"
                        opacity="0.92"
                      />
                    ))}
                    {[0, 60, 120, 180, 240, 300].map((r) => (
                      <path
                        key={r}
                        transform={`rotate(${r})`}
                        d="M 0 0 C -0.8 -0.5 -0.6 -2.5 0 -3.1 C 0.6 -2.5 0.8 -0.5 0 0 Z"
                        fill="url(#lInner)"
                      />
                    ))}
                    <circle cx="0" cy="0" r="1.2" fill="url(#lCenter)" />
                  </g>
                </g>
              </svg>
            )}
          </span>
        </button>

        {/* RIGHT Notifications Messages Dark mode Hamburger */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            flexShrink: 0,
            marginLeft: 'auto',
          }}
        >
          {/* Premium messages /premium-chat */}
          <button
            onClick={() => navigate('/premium-chat')}
            aria-label={t('nav.premiumChat')}
            style={{
              ...iconBtn(),
              border: darkMode
                ? '1px solid rgba(255,255,255,0.14)'
                : '1px solid rgba(0,0,0,0.14)',
              background: darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
              boxShadow: darkMode ? '0 0 10px rgba(0,0,0,0.3)' : '0 2px 8px rgba(0,0,0,0.08)',
              color: darkMode ? '#fff' : '#000',
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 18.5C4.8 18.5 3 16.7 3 14.5V7.5C3 5.3 4.8 3.5 7 3.5H17C19.2 3.5 21 5.3 21 7.5V14.5C21 16.7 19.2 18.5 17 18.5H10L6 21V18.5H7Z" />
              <path d="M8 10.5H16" />
              <path d="M8 14H13.5" />
            </svg>
            {unreadPremium > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #f43f5e, #e11d48)',
                  color: '#fff',
                  fontSize: 8.5,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 4px',
                  boxShadow:
                    '0 0 0 2px var(--bg-nav, #fff), 0 2px 8px rgba(244,63,94,0.55)',
                  letterSpacing: '0.02em',
                }}
              >
                {formatBadge(unreadPremium)}
              </span>
            )}
          </button>

          <style>{`@media (max-width: 320px) { .navbar-theme-toggle { display: none !important; } }`}</style>
          <button
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="navbar-theme-toggle"
            style={{
              ...iconBtn(),
              border: darkMode
                ? '1px solid rgba(255,255,255,0.18)'
                : '1px solid rgba(0,0,0,0.16)',
              background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
              boxShadow: darkMode ? '0 0 10px rgba(0,0,0,0.35)' : '0 2px 8px rgba(0,0,0,0.09)',
              color: darkMode ? 'rgba(255,255,255,0.88)' : 'rgba(0,0,0,0.70)',
            }}
          >
            {darkMode ? icons.sun : icons.moon}
          </button>

          {/* Menu */}
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={t('nav.menu')}
            aria-expanded={mobileOpen}
            style={iconBtn(
              mobileOpen
                ? {
                    border: '1px solid rgba(99,102,241,0.55)',
                    background: darkMode ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.12)',
                    boxShadow:
                      '0 0 14px rgba(99,102,241,0.38), inset 0 1px 0 rgba(255,255,255,0.08)',
                    color: 'var(--accent)',
                  }
                : {}
            )}
          >
            {pendingFriendRequests + unreadNotifs + missedCalls > 0 && !mobileOpen && (
              <span
                style={{
                  position: 'absolute',
                  top: -5,
                  right: -5,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: 9,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 4px',
                  boxShadow:
                    '0 0 0 2px ' +
                    (darkMode ? 'rgba(20,20,35,0.95)' : 'rgba(255,255,255,0.95)'),
                  pointerEvents: 'none',
                }}
              >
                {formatBadge(pendingFriendRequests + unreadNotifs + missedCalls)}
              </span>
            )}
            <span
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 5 }}
            >
              <motion.span
                animate={{
                  rotate: mobileOpen ? 45 : 0,
                  y: mobileOpen ? 3.75 : 0,
                  backgroundColor: mobileOpen
                    ? '#6366f1'
                    : darkMode
                    ? 'rgba(255,255,255,0.7)'
                    : '#1e293b',
                }}
                transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                style={{
                  display: 'block',
                  width: 18,
                  height: 2.5,
                  borderRadius: 999,
                  transformOrigin: 'center',
                }}
              />
              <motion.span
                initial={{ x: 6, width: 12 }}
                animate={{
                  rotate: mobileOpen ? -45 : 0,
                  y: mobileOpen ? -3.75 : 0,
                  x: mobileOpen ? 0 : 6,
                  width: mobileOpen ? 18 : 12,
                  backgroundColor: mobileOpen
                    ? '#6366f1'
                    : darkMode
                    ? 'rgba(255,255,255,0.7)'
                    : '#1e293b',
                }}
                transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                style={{
                  display: 'block',
                  height: 2.5,
                  borderRadius: 999,
                  transformOrigin: 'center',
                }}
              />
            </span>
          </button>
        </div>

        <style>{`
          @keyframes fadeIn { from { opacity:0; transform: translateY(-8px); } to { opacity:1; transform: translateY(0); } }
          @keyframes slideDown { from { opacity:0; transform: translateY(-10px); } to { opacity:1; transform: translateY(0); } }
        `}</style>
        <NotificationsPanel isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
        <AnimatePresence>
          {mobileOpen && (
            <SecondaryMenu
              onClose={() => setMobileOpen(false)}
              onLogout={onLogout}
              pendingFriendRequests={pendingFriendRequests}
              unreadNotifs={unreadNotifs}
              missedCalls={missedCalls}
              onOpenNotifs={() => {
                setMobileOpen(false);
                setNotifOpen(true);
              }}
            />
          )}
        </AnimatePresence>
      </nav>
    );
  }

  // DESKTOP NAVBAR
  return (
    <>
      <aside
        className="desktop-sidebar"
        style={{
          position: 'fixed',
          inset: '0 auto 0 0',
          zIndex: 1000,
          width: SIDENAV_WIDTH,
          borderRight: darkMode
            ? '1px solid rgba(255,255,255,0.07)'
            : '1px solid rgba(0,0,0,0.12)',
          boxShadow: darkMode ? 'none' : '2px 0 16px rgba(0,0,0,0.07)',
          background: darkMode
            ? 'linear-gradient(180deg, rgba(11,14,30,0.96) 0%, rgba(7,10,22,0.98) 100%)'
            : 'linear-gradient(180deg, rgba(255,255,255,0.97) 0%, rgba(246,248,255,0.97) 100%)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          display: 'flex',
          flexDirection: 'column',
          padding: '18px 10px 12px',
        }}
      >
        <Link
          to="/home"
          style={{
            textDecoration: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 62,
            borderRadius: 16,
            background: darkMode ? 'rgba(99,102,241,0.1)' : 'rgba(99,102,241,0.08)',
            border: darkMode
              ? '1px solid rgba(99,102,241,0.24)'
              : '1px solid rgba(99,102,241,0.2)',
            boxShadow: darkMode
              ? '0 6px 18px rgba(15,23,42,0.45)'
              : '0 6px 18px rgba(99,102,241,0.12)',
            padding: '8px',
          }}
        >
          <BloopLogo size={26} darkMode={darkMode} withText />
        </Link>

        <div
          style={{
            margin: '10px 0 4px',
            padding: '8px 10px',
            borderRadius: 12,
            border: darkMode
              ? '1px solid rgba(255,255,255,0.07)'
              : '1px solid rgba(0,0,0,0.08)',
            background: darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.02)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {isEarner ? <EarnerWalletDisplay /> : <CoinsDisplay />}
        </div>

        <nav
          ref={desktopLinks}
          style={{
            marginTop: 14,
            display: 'grid',
            gap: 8,
            overflowY: 'auto',
            paddingRight: 2,
          }}
        >
          {sideNavLinks.map((link) => {
            const active = isActive(link.path);
            const isDiscover = link.path === '/chat-with-strangers';
            let badgeCount = 0;
            if (link.path === '/chat-with-strangers/messages') badgeCount = unreadMsgs;
            else if (isDiscover) badgeCount = strangerRequests;
            else if (link.path === '/home') badgeCount = unreadPremium;
            else if (link.path === '/call-connect') badgeCount = missedCalls;
            else if (link.path === '/premium-chat') badgeCount = unreadPremium;
            else if (link.path === '/friends') badgeCount = pendingFriendRequests;
            else if (link.path === '/recents') badgeCount = missedCalls;
            const showBadge = badgeCount > 0 && !active;

            return (
              <Link
                key={link.path}
                to={link.path}
                onClick={() => {
                  if(active && link.path === '/chat-with-strangers/messages'){
                    window.dispatchEvent(new CustomEvent('bloop:messages-home'));
                }
                }}
                title={t(link.labelKey)}
                style={{
                  minHeight: 54,
                  borderRadius: 13,
                  padding: '10px 11px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  textDecoration: 'none',
                  color: active ? '#6366f1' : subText,
                  background: active
                    ? darkMode
                      ? 'rgba(99,102,241,0.18)'
                      : 'rgba(99,102,241,0.10)'
                    : 'transparent',
                  border: active
                    ? darkMode
                      ? '1px solid rgba(99,102,241,0.38)'
                      : '1px solid rgba(99,102,241,0.28)'
                    : '1px solid transparent',
                  boxShadow: active
                    ? darkMode
                      ? '0 4px 18px rgba(99,102,241,0.28), inset 0 1px 0 rgba(255,255,255,0.05)'
                      : '0 4px 14px rgba(99,102,241,0.18)'
                    : 'none',
                  transition: 'all 0.18s ease',
                  position: 'relative',
                }}
              >
                <span style={{ display: 'flex', position: 'relative' }}>
                  {link.icon(18)}
                  {showBadge && (
                    <span
                      style={{
                        position: 'absolute',
                        top: -5,
                        right: -5,
                        minWidth: 16,
                        height: 16,
                        borderRadius: 10,
                        background: 'linear-gradient(135deg, #f43f5e, #e11d48)',
                        color: '#fff',
                        fontSize: 8,
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0 3px',
                        boxShadow:
                          '0 0 0 2px ' +
                          (darkMode ? 'rgba(11,14,30,0.96)' : 'rgba(255,255,255,0.97)') +
                          ', 0 2px 8px rgba(244,63,94,0.5)',
                        letterSpacing: '0.02em',
                      }}
                    >
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </span>
                  )}
                </span>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    lineHeight: 1.1,
                    textAlign: 'left',
                    letterSpacing: '0.01em',
                  }}
                >
                  {t(link.labelKey)}
                </span>
              </Link>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto' }}>
          <div
            style={{
              borderRadius: 14,
              border: darkMode
                ? '1px solid rgba(255,255,255,0.08)'
                : '1px solid rgba(0,0,0,0.14)',
              background: darkMode ? 'rgba(255,255,255,0.04)' : '#ffffff',
              padding: '8px',
              display: 'grid',
              gap: 8,
              justifyItems: 'center',
            }}
          >
            <button
              onClick={onLogout}
              title={t('nav.logout')}
              style={{
                width: '100%',
                minHeight: 34,
                borderRadius: 10,
                border: 'none',
                background: 'rgba(239,68,68,0.1)',
                color: '#ef4444',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                fontFamily: 'inherit',
              }}
            >
              {icons.logout}
              <span style={{ fontSize: 12, fontWeight: 700 }}>{t('nav.logout')}</span>
            </button>
          </div>
        </div>
      </aside>

      <div
        className="desktop-toolbar"
        style={{
          position: 'fixed',
          top: 10,
          right: 14,
          zIndex: 1001,
          minHeight: 54,
          borderRadius: 14,
          border: darkMode ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.14)',
          background: darkMode ? 'rgba(12,16,35,0.92)' : 'rgba(255,255,255,0.92)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          boxShadow: darkMode
            ? '0 8px 24px rgba(0,0,0,0.35)'
            : '0 8px 24px rgba(15,23,42,0.12)',
          padding: '8px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <LanguageSwitcher />

        <button
          onClick={() => setNotifOpen(!notifOpen)}
          title={t('nav.notifications')}
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            border: 'none',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: notifOpen ? '#6366f1' : subText,
            background: notifOpen
              ? darkMode
                ? 'rgba(99,102,241,0.18)'
                : 'rgba(99,102,241,0.10)'
              : darkMode
              ? 'rgba(255,255,255,0.05)'
              : 'rgba(0,0,0,0.03)',
            boxShadow: notifOpen
              ? darkMode
                ? '0 0 0 1px rgba(99,102,241,0.38)'
                : '0 0 0 1px rgba(99,102,241,0.22)'
              : 'none',
          }}
        >
          {icons.bell}
          {unreadNotifs > 0 && (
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
              }}
            >
              {unreadNotifs > 9 ? '9+' : unreadNotifs}
            </span>
          )}
        </button>

        {/* Dark mode toggle */}
        <button
          onClick={toggleDarkMode}
          title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: subText,
            background: darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
            transition: 'background 0.18s, color 0.18s',
          }}
        >
          {darkMode ? icons.sun : icons.moon}
        </button>

        <button
          onClick={() => navigate('/premium-chat')}
          title={t('nav.premiumChat')}
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            border: 'none',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: isActive('/premium-chat') ? '#6366f1' : subText,
            background: isActive('/premium-chat')
              ? darkMode
                ? 'rgba(99,102,241,0.18)'
                : 'rgba(99,102,241,0.10)'
              : darkMode
              ? 'rgba(255,255,255,0.05)'
              : 'rgba(0,0,0,0.03)',
            boxShadow: isActive('/premium-chat')
              ? darkMode
                ? '0 0 0 1px rgba(99,102,241,0.38)'
                : '0 0 0 1px rgba(99,102,241,0.22)'
              : 'none',
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 18.5C4.8 18.5 3 16.7 3 14.5V7.5C3 5.3 4.8 3.5 7 3.5H17C19.2 3.5 21 5.3 21 7.5V14.5C21 16.7 19.2 18.5 17 18.5H10L6 21V18.5H7Z" />
            <path d="M8 10.5H16" />
            <path d="M8 14H13.5" />
          </svg>
          {unreadPremium > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -4,
                right: -4,
                minWidth: 16,
                height: 16,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #f43f5e, #e11d48)',
                color: '#fff',
                fontSize: 9,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 4px',
                boxShadow:
                  '0 0 0 2px var(--bg-nav, #fff), 0 2px 8px rgba(244,63,94,0.55)',
                letterSpacing: '0.02em',
              }}
            >
              {formatBadge(unreadPremium)}
            </span>
          )}
        </button>

        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <button
            onClick={() => navigate('/profile')}
            title={t('nav.profile')}
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: 'none',
              background: 'transparent',
              padding: 0,
              cursor: 'pointer',
              outline: darkMode
                ? '2px solid rgba(255,255,255,0.16)'
                : '2px solid rgba(99,102,241,0.25)',
              outlineOffset: 1,
              overflow: 'hidden',
            }}
          >
            <UserAvatar user={user} size={36} />
          </button>
          {safeMode && (
            <span
              aria-label={t('nav.safeModeOn')}
              style={{
                position: 'absolute',
                bottom: -1,
                right: -1,
                width: 15,
                height: 15,
                borderRadius: '50%',
                background: '#6366f1',
                border: '2px solid var(--bg-nav, #fff)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 1px 4px rgba(99,102,241,0.45)',
              }}
            >
              <ShieldCheck size={8} color="#fff" strokeWidth={2.5} aria-hidden />
            </span>
          )}
        </span>
      </div>

      <NotificationsPanel isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
    </>
  );
}
