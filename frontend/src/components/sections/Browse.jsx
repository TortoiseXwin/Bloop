import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { profileAPI } from '../../api';
import UserAvatar from '../shared/UserAvatar';
import SmartAdSlot from '../shared/SmartAdSlot';
import { useTheme } from '../../context/ThemeContext';
import { useWindowWidth } from '../../hooks/useWindowWidth';

/* ---------- Helpers ---------- */
const pick = (cond, a, b) => (cond ? a : b);

/* ---------- SVG icons (decorative, hidden from screen readers) ---------- */
function Svg({ size = 14, strokeWidth = 2.2, children }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const SearchIcon = () => (
  <Svg size={18} strokeWidth={2}>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.35-4.35" />
  </Svg>
);
const UsersIcon = () => (
  <Svg size={15}>
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </Svg>
);
const CheckBadgeIcon = () => (
  <Svg>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <polyline points="9 12 11 14 15 10" />
  </Svg>
);
const GlobeIcon = () => (
  <Svg size={13}>
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </Svg>
);
// NOTE: sparkle path wasn't fully readable in the photo – swap in your original if different.
const SparkleIcon = () => (
  <Svg size={14}>
    <path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z" />
  </Svg>
);
const MapPinIcon = () => (
  <Svg size={12}>
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </Svg>
);
const MessageIcon = () => (
  <Svg size={14}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Svg>
);
const XIcon = () => (
  <Svg size={14} strokeWidth={2.5}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </Svg>
);

/* ---------- Gender gradient map ---------- */
const genderGradient = {
  female: 'linear-gradient(135deg, #EC4899, #F472B6)',
  male: 'linear-gradient(135deg, #3B82F6, #60A5FA)',
  default: 'linear-gradient(135deg, #667eea, #764ba2)',
};
const getGradient = (gender) => genderGradient[gender?.toLowerCase()] || genderGradient.default;

const GENDER_SHADOW = {
  female: 'rgba(236,72,153,0.3)',
  male: 'rgba(59,130,246,0.3)',
};
const getAvatarShadow = (gender) =>
  `0 4px 12px ${GENDER_SHADOW[gender] || 'rgba(102,126,234,0.3)'}`;

/* ---------- Online status pill ---------- */
const PILL_VARIANTS = {
  busy: {
    dot: '#f59e0b',
    color: '#d97706',
    bg: 'rgba(245,158,11,0.12)',
    border: 'rgba(245,158,11,0.3)',
    label: 'Busy',
  },
  online: {
    dot: '#10b981',
    color: '#10b981',
    bg: 'linear-gradient(135deg, rgba(16,185,129,0.15), rgba(5,150,105,0.1))',
    border: 'rgba(16,185,129,0.3)',
    label: 'Online',
    pulse: true,
  },
};

function getPillVariant(isOnline, status, darkMode) {
  if (status === 'busy') return PILL_VARIANTS.busy;
  if (isOnline) return PILL_VARIANTS.online;
  return {
    dot: pick(darkMode, 'rgba(255,255,255,0.2)', '#cbd5e1'),
    color: pick(darkMode, '#94a3b8', '#94a3b8'),
    bg: pick(darkMode, 'rgba(255,255,255,0.05)', 'rgba(100,116,139,0.07)'),
    border: pick(darkMode, 'rgba(255,255,255,0.08)', 'rgba(100,116,139,0.12)'),
    label: 'Offline',
  };
}

function OnlinePill({ isOnline, status, darkMode }) {
  const v = getPillVariant(isOnline, status, darkMode);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '4px 10px',
        borderRadius: 20,
        background: v.bg,
        border: `1px solid ${v.border}`,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '0.02em',
        color: v.color,
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: v.dot,
          flexShrink: 0,
          boxShadow: v.pulse ? '0 0 0 2px rgba(16,185,129,0.25)' : 'none',
          animation: v.pulse ? 'browseOnlinePulse 2s ease-in-out infinite' : 'none',
        }}
      />
      {v.label}
    </span>
  );
}

/* ---------- User card theming ---------- */
function getCardTheme(darkMode, hovered) {
  const cardBg = pick(darkMode, 'rgba(255,255,255,0.04)', '#ffffff');
  const border = pick(
    darkMode,
    pick(hovered, 'rgba(102,126,234,0.35)', 'rgba(255,255,255,0.07)'),
    pick(hovered, 'rgba(102,126,234,0.3)', 'rgba(102,126,234,0.12)')
  );
  const hoverShadow = pick(
    darkMode,
    '0 16px 40px rgba(0,0,0,0.5), 0 0 0 1px rgba(102,126,234,0.2)',
    '0 16px 40px rgba(102,126,234,0.18), 0 0 0 1px rgba(102,126,234,0.12)'
  );
  const restShadow = pick(darkMode, '0 2px 12px rgba(0,0,0,0.3)', '0 2px 12px rgba(102,126,234,0.06)');

  return {
    cardBg,
    border,
    shadow: pick(hovered, hoverShadow, restShadow),
    nameColor: pick(darkMode, '#f1f5f9', '#0f172a'),
    metaColor: pick(darkMode, 'rgba(255,255,255,0.45)', '#64748b'),
    bioColor: pick(darkMode, 'rgba(255,255,255,0.55)', '#475569'),
    tagBg: pick(darkMode, 'rgba(102,126,234,0.12)', 'rgba(102,126,234,0.07)'),
    tagBorder: pick(darkMode, 'rgba(102,126,234,0.25)', 'rgba(102,126,234,0.15)'),
  };
}

function CardAvatar({ u, darkMode }) {
  const wrapStyle = { position: 'relative', flexShrink: 0 };
  const dotBg = u.is_online ? '#10b981' : pick(darkMode, '#374151', '#cbd5e1');

  return (
    <div style={wrapStyle}>
      {u.profile_picture ? (
        <UserAvatar
          user={u}
          size={56}
          style={{
            borderRadius: 16,
            border: `2px solid ${pick(darkMode, 'rgba(255,255,255,0.1)', 'rgba(102,126,234,0.15)')}`,
            boxSizing: 'border-box',
          }}
        />
      ) : (
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: 16,
            background: getGradient(u.gender),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 22,
            fontWeight: 800,
            color: '#fff',
            letterSpacing: '-0.5px',
            boxShadow: getAvatarShadow(u.gender),
          }}
        >
          {(u.name || '?').charAt(0).toUpperCase()}
        </div>
      )}
      {/* Online indicator dot */}
      <span
        style={{
          position: 'absolute',
          bottom: -2,
          right: -2,
          width: 14,
          height: 14,
          borderRadius: '50%',
          background: dotBg,
          border: `2.5px solid ${pick(darkMode, '#0f0f1a', '#ffffff')}`,
          boxShadow: u.is_online ? '0 0 6px rgba(16,185,129,0.6)' : 'none',
          animation: u.is_online ? 'browseOnlinePulse 2.5s ease-in-out infinite' : 'none',
        }}
      />
    </div>
  );
}

function CardMeta({ u, metaColor }) {
  const place = u.location || u.country;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: metaColor, flexWrap: 'wrap' }}>
      {u.age && <span style={{ fontWeight: 600 }}>{u.age}</span>}
      {u.gender && (
        <>
          <span style={{ opacity: 0.4 }}>·</span>
          <span style={{ textTransform: 'capitalize' }}>{u.gender}</span>
        </>
      )}
      {place && (
        <>
          <span style={{ opacity: 0.4 }}>·</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: metaColor }}>
            <MapPinIcon />
            {place}
          </span>
        </>
      )}
    </div>
  );
}

function CardInterests({ interests, theme }) {
  if (!interests?.length) return null;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {interests.slice(0, 3).map((tag) => (
        <span
          key={tag}
          style={{
            padding: '3px 10px',
            borderRadius: 20,
            background: theme.tagBg,
            border: `1px solid ${theme.tagBorder}`,
            fontSize: 11,
            fontWeight: 600,
            color: '#667eea',
            letterSpacing: '0.01em',
          }}
        >
          {tag}
        </span>
      ))}
      {interests.length > 3 && (
        <span style={{ fontSize: 11, color: theme.metaColor, alignSelf: 'center', fontWeight: 600 }}>
          +{interests.length - 3} more
        </span>
      )}
    </div>
  );
}

function CardFooter({ darkMode, hovered, metaColor }) {
  const messageBg = pick(
    hovered,
    'linear-gradient(135deg, #667eea, #764ba2)',
    pick(darkMode, 'rgba(102,126,234,0.1)', 'rgba(102,126,234,0.08)')
  );
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 10,
        borderTop: `1px solid ${pick(darkMode, 'rgba(255,255,255,0.06)', 'rgba(102,126,234,0.07)')}`,
      }}
    >
      <span style={{ fontSize: 11, color: metaColor, fontWeight: 500 }}>View profile</span>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 28,
          height: 28,
          borderRadius: 8,
          background: messageBg,
          color: pick(hovered, '#fff', '#667eea'),
          transition: 'all 0.25s ease',
        }}
      >
        <MessageIcon />
      </span>
    </div>
  );
}

/* ---------- User card ---------- */
function UserCard({ u, darkMode, onClick }) {
  const [hovered, setHovered] = useState(false);
  const theme = getCardTheme(darkMode, hovered);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      style={{
        background: theme.cardBg,
        borderRadius: 20,
        border: `1px solid ${theme.border}`,
        boxShadow: theme.shadow,
        padding: '16px',
        cursor: 'pointer',
        transition: 'transform 0.22s cubic-bezier(.34,1.56,.64,1), box-shadow 0.22s ease, border-color 0.22s ease',
        transform: pick(hovered, 'translateY(-5px) scale(1.01)', 'translateY(0) scale(1)'),
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        position: 'relative',
        overflow: 'hidden',
        WebkitTapHighlightColor: 'transparent',
        userSelect: 'none',
      }}
    >
      {/* Gradient accent bar at top */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 3,
          background: pick(u.is_online, 'linear-gradient(90deg, #10B981, #059669)', getGradient(u.gender)),
          opacity: pick(hovered, 1, 0),
          transition: 'opacity 0.22s ease',
          borderRadius: '20px 20px 0 0',
        }}
      />

      {/* Avatar + Name row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 13 }}>
        <CardAvatar u={u} darkMode={darkMode} />

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 3 }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: theme.nameColor, letterSpacing: '-0.2px', lineHeight: 1.2 }}>
              {u.name}
            </span>
          </div>
          <CardMeta u={u} metaColor={theme.metaColor} />
        </div>

        {/* Online pill — top right */}
        <div style={{ flexShrink: 0 }}>
          <OnlinePill isOnline={u.is_online} status={u.status} darkMode={darkMode} />
        </div>
      </div>

      {/* Bio */}
      {u.bio && (
        <p
          style={{
            fontSize: 13,
            color: theme.bioColor,
            margin: 0,
            lineHeight: 1.6,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {u.bio}
        </p>
      )}

      {/* Interests */}
      <CardInterests interests={u.interests} theme={theme} />

      {/* Footer: message button hint */}
      <CardFooter darkMode={darkMode} hovered={hovered} metaColor={theme.metaColor} />
    </div>
  );
}

/* ---------- Skeleton card ---------- */
function SkeletonCard({ darkMode }) {
  const shimmer = pick(
    darkMode,
    'linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.04) 75%)',
    'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)'
  );
  const base = {
    background: shimmer,
    backgroundSize: '200% 100%',
    animation: 'browseShimmer 1.5s infinite',
    borderRadius: 8,
  };
  const bg = pick(darkMode, 'rgba(255,255,255,0.04)', '#ffffff');
  const br = pick(darkMode, 'rgba(255,255,255,0.06)', 'rgba(102,126,234,0.08)');

  return (
    <div style={{ background: bg, borderRadius: 20, border: `1px solid ${br}`, padding: 20 }}>
      <div style={{ display: 'flex', gap: 13, marginBottom: 14 }}>
        <div style={{ ...base, width: 56, height: 56, borderRadius: 16, flexShrink: 0 }} />
        <div style={{ flex: 1 }}>
          <div style={{ ...base, height: 14, width: '55%', marginBottom: 8 }} />
          <div style={{ ...base, height: 10, width: '35%' }} />
        </div>
      </div>
      <div style={{ ...base, height: 10, width: '85%', marginBottom: 8 }} />
      <div style={{ ...base, height: 10, width: '60%', marginBottom: 14 }} />
      <div style={{ display: 'flex', gap: 6 }}>
        {[1, 2, 3].map((n) => (
          <div key={n} style={{ ...base, height: 22, width: 56, borderRadius: 20 }} />
        ))}
      </div>
    </div>
  );
}

/* ---------- Data filtering ---------- */
const FILTER_PREDICATES = {
  all: () => true,
  online: (u) => u.is_online,
  verified: (u) => u.is_verified, // server-computed: phone OR email verified
};

function filterUsers(users, searchQuery, filter) {
  const q = searchQuery.toLowerCase();
  const matchesFilter = FILTER_PREDICATES[filter] || FILTER_PREDICATES.all;
  const haystack = (u) => [u.name, u.bio, u.location, u.country].map((v) => (v || '').toLowerCase());
  return users.filter((u) => haystack(u).some((s) => s.includes(q)) && matchesFilter(u));
}

/* ---------- Page-level theme ---------- */
function getColors(darkMode) {
  return {
    textPrimary: pick(darkMode, '#f1f5f9', '#0f172a'),
    textSub: pick(darkMode, 'rgba(255,255,255,0.45)', '#64748b'),
    inputBg: pick(darkMode, 'rgba(255,255,255,0.06)', '#ffffff'),
    inputBorder: pick(darkMode, 'rgba(255,255,255,0.1)', 'rgba(102,126,234,0.2)'),
    inputText: pick(darkMode, '#f1f5f9', '#0f172a'),
    inputPH: pick(darkMode, 'rgba(255,255,255,0.3)', '#94a3b8'),
  };
}

function getToastBg(type) {
  if (type === 'success') return '#10B981';
  if (type === 'error') return '#ef4444';
  return '#667eea';
}

/* ---------- Search + filter bar pieces ---------- */
function SearchInput({ value, onChange, colors, isMobile }) {
  return (
    <div style={{ flex: 1, minWidth: 220, position: 'relative' }}>
      <span
        style={{
          position: 'absolute',
          left: 14,
          top: '50%',
          transform: 'translateY(-50%)',
          color: colors.inputPH,
          pointerEvents: 'none',
          display: 'flex',
        }}
      >
        <SearchIcon />
      </span>
      <input
        type="text"
        placeholder="Search by name, bio or location…"
        aria-label="Search people"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%',
          padding: '11px 40px 11px 42px',
          borderRadius: 14,
          border: `1.5px solid ${colors.inputBorder}`,
          background: colors.inputBg,
          color: colors.inputText,
          fontSize: 14,
          outline: 'none',
          boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
          transition: 'border-color 0.25s, box-shadow 0.25s',
          boxSizing: 'border-box',
        }}
        onFocus={(e) => {
          e.target.style.borderColor = '#667eea';
          e.target.style.boxShadow = '0 0 0 3px rgba(102,126,234,0.12)';
        }}
        onBlur={(e) => {
          e.target.style.borderColor = colors.inputBorder;
          e.target.style.boxShadow = '0 1px 4px rgba(0,0,0,0.04)';
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          style={{
            position: 'absolute',
            right: 12,
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            color: colors.textSub,
            cursor: 'pointer',
            display: 'flex',
            padding: 4,
          }}
        >
          <XIcon />
        </button>
      )}
    </div>
  );
}

function getTabStyle(active, darkMode, colors) {
  const idleColor = pick(darkMode, 'rgba(255,255,255,0.5)', '#64748b');
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '8px 14px',
    borderRadius: 10,
    border: 'none',
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 600,
    transition: 'all 0.18s ease',
    background: pick(active, 'linear-gradient(135deg, #667eea, #764ba2)', 'transparent'),
    color: pick(active, '#fff', idleColor),
    boxShadow: pick(active, '0 4px 12px rgba(102,126,234,0.3)', 'none'),
    whiteSpace: 'nowrap',
    fontFamily: 'inherit',
    ...(colors ? {} : {}),
  };
}

function FilterTabs({ filters, filter, onChange, darkMode, colors }) {
  return (
    <div
      style={{
        display: 'flex',
        gap: 6,
        background: pick(darkMode, 'rgba(255,255,255,0.04)', 'rgba(102,126,234,0.04)'),
        border: `1px solid ${pick(darkMode, 'rgba(255,255,255,0.07)', 'rgba(102,126,234,0.1)')}`,
        borderRadius: 14,
        padding: 4,
      }}
    >
      {filters.map(({ key, Icon, label, count }) => (
        <button
          type="button"
          key={key}
          onClick={() => onChange(key)}
          style={getTabStyle(filter === key, darkMode, colors)}
        >
          <Icon />
          {label}
          {count}
        </button>
      ))}
    </div>
  );
}

function EmptyState({ users, searchQuery, filter, darkMode, colors, onClear }) {
  const message = users.length === 0 ? 'No users yet' : 'No matches found';
  const hint =
    users.length === 0 ? 'Be the first to join the community' : `No one matches "${searchQuery || filter}"`;
  const showClear = searchQuery || filter !== 'all';

  return (
    <div style={{ textAlign: 'center', padding: '64px 24px' }}>
      <div
        style={{
          width: 64,
          height: 64,
          borderRadius: 20,
          margin: '0 auto 16px',
          background: 'linear-gradient(135deg, rgba(102,126,234,0.15), rgba(118,75,162,0.1))',
          border: `1px solid ${pick(darkMode, 'rgba(255,255,255,0.08)', 'rgba(102,126,234,0.15)')}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <SearchIcon />
      </div>
      <p style={{ fontSize: 16, fontWeight: 700, color: colors.textPrimary, margin: '0 0 8px' }}>{message}</p>
      <p style={{ fontSize: 13, color: colors.textSub, margin: '0 0 20px' }}>{hint}</p>
      {showClear && (
        <button
          type="button"
          onClick={onClear}
          style={{
            padding: '9px 22px',
            borderRadius: 12,
            border: 'none',
            background: 'linear-gradient(135deg, #667eea, #764ba2)',
            color: '#fff',
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(102,126,234,0.3)',
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

/* ---------- Main component ---------- */
export default function Browse() {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [toast, setToast] = useState(null);
  const isMobile = useWindowWidth() < 640;

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await profileAPI.getMatches(100);
      setUsers(response.data.matches || response.data || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load users');
      setUsers([]);
      setToast({ msg: 'Could not load users', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const filteredUsers = filterUsers(users, searchQuery, filter);
  const onlineCount = users.filter((u) => u.is_online).length;
  const verifiedCount = users.filter((u) => u.is_verified).length;
  const colors = getColors(darkMode);

  const filters = [
    { key: 'all', Icon: GlobeIcon, label: 'All', count: users.length },
    { key: 'online', Icon: SparkleIcon, label: 'Online', count: onlineCount },
    { key: 'verified', Icon: CheckBadgeIcon, label: 'Verified', count: verifiedCount },
  ];

  const clearFilters = () => {
    setSearchQuery('');
    setFilter('all');
  };

  const pagePadding = pick(isMobile, '16px 12px', '28px 24px');
  const gridColumns = pick(isMobile, '1fr', 'repeat(auto-fill, minmax(280px, 1fr))');
  const gridGap = pick(isMobile, 12, 16);
  const showGrid = !loading && !error && filteredUsers.length > 0;
  const showEmpty = !loading && !error && filteredUsers.length === 0;
  const peopleLabel = filteredUsers.length === 1 ? 'person' : 'people';

  return (
    <div
      style={{
        padding: pagePadding,
        maxWidth: 1200,
        margin: '0 auto',
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Toast */}
      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 76,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10001,
            padding: '10px 20px',
            borderRadius: 12,
            background: getToastBg(toast.type),
            color: '#fff',
            fontSize: 13,
            fontWeight: 700,
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            animation: 'browseSlideDown 0.25s ease',
            maxWidth: '90vw',
            textAlign: 'center',
          }}
        >
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div style={{ marginBottom: pick(isMobile, 16, 28) }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1
              style={{
                fontSize: 26,
                fontWeight: 800,
                color: colors.textPrimary,
                margin: '0 0 6px',
                letterSpacing: '-0.5px',
                lineHeight: 1.1,
              }}
            >
              Browse People
            </h1>
            <p style={{ color: colors.textSub, fontSize: 14, margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <UsersIcon />
              {loading ? '…' : `${filteredUsers.length} ${peopleLabel}`}
            </p>
          </div>
        </div>
      </div>

      {/* Search + Filters */}
      <div
        style={{
          display: 'flex',
          gap: 10,
          marginBottom: pick(isMobile, 16, 28),
          flexDirection: pick(isMobile, 'column', 'row'),
          flexWrap: 'wrap',
        }}
      >
        <SearchInput value={searchQuery} onChange={setSearchQuery} colors={colors} isMobile={isMobile} />
        <FilterTabs filters={filters} filter={filter} onChange={setFilter} darkMode={darkMode} colors={colors} />
      </div>

      {/* Loading skeletons */}
      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: gridColumns, gap: gridGap }}>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <SkeletonCard key={n} darkMode={darkMode} />
          ))}
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            borderRadius: 20,
            background: pick(darkMode, 'rgba(239,68,68,0.08)', 'rgba(239,68,68,0.05)'),
            border: `1px solid ${pick(darkMode, 'rgba(239,68,68,0.18)', 'rgba(239,68,68,0.18)')}`,
          }}
        >
          <div style={{ fontSize: 36, marginBottom: 12 }} aria-hidden="true">⚠️</div>
          <p style={{ color: '#dc2626', fontWeight: 700, fontSize: 15, margin: '0 0 16px' }}>{error}</p>
          <button
            type="button"
            onClick={fetchUsers}
            style={{
              padding: '10px 24px',
              borderRadius: 12,
              border: 'none',
              background: 'linear-gradient(135deg, #667eea, #764ba2)',
              color: '#fff',
              cursor: 'pointer',
              fontSize: 14,
              fontWeight: 700,
              boxShadow: '0 4px 14px rgba(102,126,234,0.35)',
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* User grid */}
      {showGrid && (
        <div style={{ display: 'grid', gridTemplateColumns: gridColumns, gap: gridGap }}>
          {filteredUsers.map((u, idx) => (
            <React.Fragment key={u.id}>
              {idx > 0 && idx % 6 === 0 && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <SmartAdSlot placement="feed" adSlot="BROWSE_SLOT" style={{ borderRadius: 12 }} />
                </div>
              )}
              <div
                style={{
                  animation: 'cardIn 0.32s cubic-bezier(0.34,1.56,0.64,1) both',
                  animationDelay: `${Math.min(idx * 30, 360)}ms`,
                }}
              >
                <UserCard u={u} darkMode={darkMode} onClick={() => navigate(`/profile/${u.id}`)} />
              </div>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Empty state */}
      {showEmpty && (
        <EmptyState
          users={users}
          searchQuery={searchQuery}
          filter={filter}
          darkMode={darkMode}
          colors={colors}
          onClear={clearFilters}
        />
      )}

      <style>{`
        @keyframes browseShimmer {
          0%   { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
        @keyframes browseOnlinePulse {
          0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(16,185,129,0.5); }
          50%      { opacity: 0.85; box-shadow: 0 0 0 4px rgba(16,185,129,0); }
        }
        @keyframes browseSlideDown {
          from { opacity: 0; transform: translateX(-50%) translateY(-8px); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0); }
        }
      `}</style>
    </div>
  );
}
