import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { profileAPI } from '../../api';
import UserAvatar from '../shared/UserAvatar';
import SmartAdSlot from '../shared/SmartAdSlot';
import { useTheme } from '../../context/ThemeContext';
import { useWindowWidth } from '../../hooks/useWindowWidth';

// -- SVG Icons ----------------------------------------------------------------
const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
  </svg>
);

const UsersIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>
);

const CheckBadgeIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/>
  </svg>
);

const GlobeIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
  </svg>
);

const MapPinIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
  </svg>
);

const MessageIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </svg>
);

const XIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

const SparkleIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>
    <path d="M5 3v4M19 17v4M3 5h4M17 19h4"/>
  </svg>
);

// -- Gender gradient map ------------------------------------------------------
const genderGradient = {
  female:  'linear-gradient(135deg, #EC4899, #F472B6)',
  male:    'linear-gradient(135deg, #3B82F6, #60A5FA)',
  default: 'linear-gradient(135deg, #667eea, #764ba2)',
};
const getGradient = (gender) => genderGradient[gender?.toLowerCase()] || genderGradient.default;

// -- Online Status Pill -------------------------------------------------------
function OnlinePill({ isOnline, status, darkMode }) {
  if (status === 'busy') {
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '4px 10px', borderRadius: 20,
        background: 'rgba(245,158,11,0.12)',
        border: '1px solid rgba(245,158,11,0.3)',
        fontSize: 11, fontWeight: 700, letterSpacing: '0.02em',
        color: '#b45309',
      }}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#f59e0b', flexShrink: 0 }}/>
        Busy
      </span>
    );
  }
  if (isOnline) {
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '4px 10px', borderRadius: 20,
        background: 'linear-gradient(135deg, rgba(16,185,129,0.15), rgba(5,150,105,0.1))',
        border: '1px solid rgba(16,185,129,0.3)',
        fontSize: 11, fontWeight: 700, letterSpacing: '0.02em',
        color: '#10B981',
      }}>
        <span style={{
          width: 7, height: 7, borderRadius: '50%',
          background: '#10B981',
          boxShadow: '0 0 0 2px rgba(16,185,129,0.25)',
          animation: 'browseOnlinePulse 2s ease-in-out infinite',
          flexShrink: 0,
        }}/>
        Online
      </span>
    );
  }
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '4px 10px', borderRadius: 20,
      background: darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(100,116,139,0.07)',
      border: `1px solid ${darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(100,116,139,0.12)'}`,
      fontSize: 11, fontWeight: 600, letterSpacing: '0.01em',
      color: darkMode ? 'rgba(255,255,255,0.35)' : '#94a3b8',
    }}>
      <span style={{
        width: 7, height: 7, borderRadius: '50%',
        background: darkMode ? 'rgba(255,255,255,0.2)' : '#cbd5e1',
        flexShrink: 0,
      }}/>
      Offline
    </span>
  );
}

// -- User Card ----------------------------------------------------------------
function UserCard({ u, darkMode, onClick }) {
  const [hovered, setHovered] = useState(false);

  const cardBg   = darkMode ? 'rgba(255,255,255,0.04)' : '#ffffff';
  const border   = darkMode
    ? hovered ? 'rgba(102,126,234,0.35)' : 'rgba(255,255,255,0.07)'
    : hovered ? 'rgba(102,126,234,0.3)'  : 'rgba(102,126,234,0.1)';
  const shadow   = hovered
    ? darkMode
      ? '0 16px 40px rgba(0,0,0,0.5), 0 0 0 1px rgba(102,126,234,0.2)'
      : '0 16px 40px rgba(102,126,234,0.18), 0 0 0 1px rgba(102,126,234,0.12)'
    : darkMode
      ? '0 2px 12px rgba(0,0,0,0.3)'
      : '0 2px 12px rgba(102,126,234,0.06)';

  const nameColor  = darkMode ? '#f1f5f9' : '#0f172a';
  const metaColor  = darkMode ? 'rgba(255,255,255,0.45)' : '#64748b';
  const bioColor   = darkMode ? 'rgba(255,255,255,0.55)' : '#475569';
  const tagBg      = darkMode ? 'rgba(102,126,234,0.12)' : 'rgba(102,126,234,0.07)';
  const tagBorder  = darkMode ? 'rgba(102,126,234,0.25)' : 'rgba(102,126,234,0.15)';

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: cardBg,
        borderRadius: 20,
        border: `1px solid ${border}`,
        boxShadow: shadow,
        padding: '16px',
        cursor: 'pointer',
        transition: 'transform 0.22s cubic-bezier(.34,1.56,.64,1), box-shadow 0.22s ease, border-color 0.22s ease',
        transform: hovered ? 'translateY(-5px) scale(1.01)' : 'translateY(0) scale(1)',
        display: 'flex', flexDirection: 'column', gap: 12,
        position: 'relative', overflow: 'hidden',
        WebkitTapHighlightColor: 'transparent',
        userSelect: 'none',
      }}
    >
      {/* Gradient accent bar at top */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 3,
        background: u.is_online
          ? 'linear-gradient(90deg, #10B981, #059669)'
          : getGradient(u.gender),
        opacity: hovered ? 1 : 0,
        transition: 'opacity 0.22s ease',
        borderRadius: '20px 20px 0 0',
      }}/>

      {/* Avatar + Name row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 13 }}>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          {/* UserAvatar renders photos and the illustrated:/boring: avatar keys */}
          {u.profile_picture ? (
            <UserAvatar
              user={u}
              size={56}
              style={{
                borderRadius: 16,
                border: `2px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(102,126,234,0.15)'}`,
                boxSizing: 'border-box',
              }}
            />
          ) : (
            <div style={{
              width: 56, height: 56, borderRadius: 16,
              background: getGradient(u.gender),
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 22, fontWeight: 800, color: '#fff',
              letterSpacing: '-0.5px',
              boxShadow: `0 4px 12px ${
                u.gender === 'female' ? 'rgba(236,72,153,0.3)'
                  : u.gender === 'male' ? 'rgba(59,130,246,0.3)'
                  : 'rgba(102,126,234,0.3)'
              }`,
            }}>
              {(u.name || '?').charAt(0).toUpperCase()}
            </div>
          )}
          {/* Online indicator dot */}
          <span style={{
            position: 'absolute', bottom: -2, right: -2,
            width: 14, height: 14, borderRadius: '50%',
            background: u.is_online ? '#10B981' : (darkMode ? '#374151' : '#cbd5e1'),
            border: `2.5px solid ${darkMode ? '#0f0f1a' : '#ffffff'}`,
            boxShadow: u.is_online ? '0 0 6px rgba(16,185,129,0.6)' : 'none',
            animation: u.is_online ? 'browseOnlinePulse 2.5s ease-in-out infinite' : 'none',
          }}/>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 3 }}>
            <span style={{
              fontSize: 15, fontWeight: 700, color: nameColor,
              letterSpacing: '-0.2px', lineHeight: 1.2,
            }}>
              {u.name}
            </span>
          </div>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 4,
            fontSize: 12, color: metaColor, flexWrap: 'wrap',
          }}>
            {u.age && <span style={{ fontWeight: 600 }}>{u.age}</span>}
            {u.gender && (
              <>
                <span style={{ opacity: 0.4 }}>·</span>
                <span style={{ textTransform: 'capitalize' }}>{u.gender}</span>
              </>
            )}
            {(u.location || u.country) && (
              <>
                <span style={{ opacity: 0.4 }}>·</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: metaColor }}>
                  <MapPinIcon />
                  {u.location || u.country}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Online pill - top right */}
        <div style={{ flexShrink: 0 }}>
          <OnlinePill isOnline={u.is_online} status={u.status} darkMode={darkMode} />
        </div>
      </div>

      {/* Bio */}
      {u.bio && (
        <p style={{
          fontSize: 13, color: bioColor, margin: 0, lineHeight: 1.6,
          display: '-webkit-box', WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {u.bio}
        </p>
      )}

      {/* Interests */}
      {u.interests && u.interests.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {u.interests.slice(0, 3).map((tag, i) => (
            <span key={i} style={{
              padding: '3px 10px', borderRadius: 20,
              background: tagBg, border: `1px solid ${tagBorder}`,
              fontSize: 11, fontWeight: 600, color: '#667eea',
              letterSpacing: '0.01em',
            }}>
              {tag}
            </span>
          ))}
          {u.interests.length > 3 && (
            <span style={{ fontSize: 11, color: metaColor, alignSelf: 'center', fontWeight: 600 }}>
              +{u.interests.length - 3} more
            </span>
          )}
        </div>
      )}

      {/* Footer: message button hint */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        paddingTop: 10,
        borderTop: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(102,126,234,0.07)'}`,
      }}>
        <span style={{ fontSize: 11, color: metaColor, fontWeight: 500 }}>
          View profile
        </span>
        <span style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 28, height: 28, borderRadius: 8,
          background: hovered
            ? 'linear-gradient(135deg, #667eea, #764ba2)'
            : (darkMode ? 'rgba(102,126,234,0.1)' : 'rgba(102,126,234,0.08)'),
          color: hovered ? '#fff' : '#667eea',
          transition: 'all 0.2s ease',
        }}>
          <MessageIcon />
        </span>
      </div>
    </div>
  );
}

// -- Skeleton Card ------------------------------------------------------------
function SkeletonCard({ darkMode }) {
  const shimmer = darkMode
    ? 'linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.04) 75%)'
    : 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)';
  const base = { background: shimmer, backgroundSize: '200% 100%', animation: 'browseShimmer 1.5s infinite', borderRadius: 8 };
  const bg   = darkMode ? 'rgba(255,255,255,0.04)' : '#ffffff';
  const br   = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(102,126,234,0.08)';

  return (
    <div style={{ background: bg, borderRadius: 20, border: `1px solid ${br}`, padding: 20 }}>
      <div style={{ display: 'flex', gap: 13, marginBottom: 14 }}>
        <div style={{ ...base, width: 56, height: 56, borderRadius: 16, flexShrink: 0 }}/>
        <div style={{ flex: 1 }}>
          <div style={{ ...base, height: 14, width: '55%', marginBottom: 8 }}/>
          <div style={{ ...base, height: 10, width: '35%' }}/>
        </div>
      </div>
      <div style={{ ...base, height: 10, width: '85%', marginBottom: 8 }}/>
      <div style={{ ...base, height: 10, width: '60%', marginBottom: 14 }}/>
      <div style={{ display: 'flex', gap: 6 }}>
        {[1,2,3].map(i => <div key={i} style={{ ...base, height: 22, width: 56, borderRadius: 20 }}/>)}
      </div>
    </div>
  );
}

// -- Main Component -----------------------------------------------------------
export default function Browse({ user }) {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const [users, setUsers]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter]         = useState('all');
  const [toast, setToast]           = useState(null);
  const isMobile = useWindowWidth() < 640;

  const showToast = (msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await profileAPI.getMatches(100);
      setUsers(response.data.matches || response.data || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load users');
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const filteredUsers = users.filter(u => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (u.name || '').toLowerCase().includes(q) ||
      (u.bio  || '').toLowerCase().includes(q) ||
      (u.location || u.country || '').toLowerCase().includes(q);
    const matchesFilter =
      filter === 'all' ||
      (filter === 'online'   && u.is_online) ||
      (filter === 'verified' && u.is_verified); // server-computed: phone OR email verified
    return matchesSearch && matchesFilter;
  });

  const onlineCount   = users.filter(u => u.is_online).length;
  const verifiedCount = users.filter(u => u.is_verified).length;

  // -- Colors --
  const textPrimary = darkMode ? '#f1f5f9' : '#0f172a';
  const textSub     = darkMode ? 'rgba(255,255,255,0.45)' : '#64748b';
  const inputBg     = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.9)';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.1)'  : 'rgba(102,126,234,0.2)';
  const inputText   = darkMode ? '#f1f5f9' : '#0f172a';
  const inputPH     = darkMode ? 'rgba(255,255,255,0.3)'  : '#94a3b8';

  const filters = [
    { key: 'all',      Icon: GlobeIcon,     label: 'All',      count: users.length },
    { key: 'online',   Icon: SparkleIcon,   label: 'Online',   count: onlineCount },
    { key: 'verified', Icon: CheckBadgeIcon, label: 'Verified', count: verifiedCount },
  ];

  return (
    <div style={{
      padding: isMobile ? '16px 12px' : '28px 24px',
      maxWidth: 1200, margin: '0 auto',
      fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    }}>

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', top: 76, left: '50%', transform: 'translateX(-50%)',
          padding: '10px 20px', borderRadius: 12, zIndex: 10001,
          background: toast.type === 'success' ? '#10B981' : toast.type === 'error' ? '#ef4444' : '#667eea',
          color: '#fff', fontSize: 13, fontWeight: 700,
          boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          animation: 'browseSlideDown 0.25s ease', maxWidth: '90vw', textAlign: 'center',
        }}>{toast.msg}</div>
      )}

      {/* -- Header -- */}
      <div style={{ marginBottom: isMobile ? 16 : 28 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{
              fontSize: 26, fontWeight: 800, color: textPrimary,
              margin: '0 0 6px', letterSpacing: '-0.5px', lineHeight: 1.1,
            }}>
              Browse People
            </h1>
            <p style={{ color: textSub, fontSize: 14, margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <UsersIcon />
              {loading ? '-' : `${filteredUsers.length} ${filteredUsers.length === 1 ? 'person' : 'people'}`}
            </p>
          </div>
        </div>
      </div>

      {/* -- Search + Filters -- */}
      <div style={{ display: 'flex', gap: 10, marginBottom: isMobile ? 16 : 28, flexDirection: isMobile ? 'column' : 'row', flexWrap: 'wrap' }}>
        {/* Search */}
        <div style={{ flex: 1, minWidth: 220, position: 'relative' }}>
          <span style={{
            position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)',
            color: inputPH, pointerEvents: 'none', display: 'flex',
          }}>
            <SearchIcon />
          </span>
          <input
            type="text"
            placeholder="Search by name, bio or location…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{
              width: '100%', padding: '11px 40px 11px 42px',
              borderRadius: 14, border: `1.5px solid ${inputBorder}`,
              background: inputBg, color: inputText,
              fontSize: 14, outline: 'none',
              boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
              transition: 'border-color 0.2s, box-shadow 0.2s',
              boxSizing: 'border-box',
            }}
            onFocus={e => {
              e.target.style.borderColor = '#667eea';
              e.target.style.boxShadow   = '0 0 0 3px rgba(102,126,234,0.12)';
            }}
            onBlur={e => {
              e.target.style.borderColor = inputBorder;
              e.target.style.boxShadow   = '0 1px 4px rgba(0,0,0,0.04)';
            }}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer',
                color: textSub, display: 'flex', padding: 4,
              }}
            >
              <XIcon />
            </button>
          )}
        </div>

        {/* Filter tabs */}
        <div style={{
          display: 'flex', gap: 6,
          background: darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(102,126,234,0.04)',
          border: `1px solid ${darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(102,126,234,0.1)'}`,
          borderRadius: 14, padding: 4,
        }}>
          {filters.map(({ key, Icon, label, count }) => {
            const active = filter === key;
            return (
              <button
                key={key}
                onClick={() => setFilter(key)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '8px 14px', borderRadius: 10, border: 'none',
                  cursor: 'pointer', fontSize: 13, fontWeight: 600,
                  transition: 'all 0.18s ease',
                  background: active
                    ? 'linear-gradient(135deg, #667eea, #764ba2)'
                    : 'transparent',
                  color: active ? '#fff' : (darkMode ? 'rgba(255,255,255,0.5)' : '#64748b'),
                  boxShadow: active ? '0 4px 12px rgba(102,126,234,0.3)' : 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* -- Loading skeletons -- */}
      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(280px, 1fr))', gap: isMobile ? 12 : 16 }}>
          {[1,2,3,4,5,6].map(i => <SkeletonCard key={i} darkMode={darkMode} />)}
        </div>
      )}

      {/* -- Error -- */}
      {!loading && error && (
        <div style={{
          padding: 48, textAlign: 'center', borderRadius: 20,
          background: darkMode ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.05)',
          border: '1px solid rgba(239,68,68,0.18)',
        }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>⚠️</div>
          <p style={{ color: '#dc2626', fontWeight: 700, fontSize: 15, margin: '0 0 16px' }}>{error}</p>
          <button onClick={fetchUsers} style={{
            padding: '10px 24px', borderRadius: 12, border: 'none',
            background: 'linear-gradient(135deg, #667eea, #764ba2)', color: '#fff',
            cursor: 'pointer', fontSize: 14, fontWeight: 700,
            boxShadow: '0 4px 14px rgba(102,126,234,0.35)',
          }}>
            Retry
          </button>
        </div>
      )}

      {/* -- User grid -- */}
      {!loading && !error && filteredUsers.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(280px, 1fr))', gap: isMobile ? 12 : 16 }}>
          {filteredUsers.map((u, idx) => (
            <React.Fragment key={u.id}>
              {idx > 0 && idx % 6 === 0 && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <SmartAdSlot placement="feed" adSlot="BROWSE_SLOT" style={{ borderRadius: 12 }} />
                </div>
              )}
              <div style={{
                animation: 'cardIn 0.32s cubic-bezier(0.34,1.56,0.64,1) both',
                animationDelay: `${Math.min(idx * 30, 360)}ms`,
              }}>
                <UserCard
                  u={u}
                  darkMode={darkMode}
                  onClick={() => navigate(`/profile/${u.id}`)}
                />
              </div>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* -- Empty state -- */}
      {!loading && !error && filteredUsers.length === 0 && (
        <div style={{
          textAlign: 'center', padding: '64px 24px',
          background: darkMode ? 'rgba(255,255,255,0.02)' : 'rgba(102,126,234,0.03)',
          borderRadius: 24, border: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(102,126,234,0.08)'}`,
        }}>
          <div style={{
            width: 64, height: 64, borderRadius: 20, margin: '0 auto 16px',
            background: 'linear-gradient(135deg, rgba(102,126,234,0.15), rgba(118,75,162,0.1))',
            border: '1px solid rgba(102,126,234,0.15)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <SearchIcon />
          </div>
          <p style={{ fontSize: 16, fontWeight: 700, color: textPrimary, margin: '0 0 8px' }}>
            {users.length === 0 ? 'No users yet' : 'No matches found'}
          </p>
          <p style={{ fontSize: 13, color: textSub, margin: '0 0 20px' }}>
            {users.length === 0
              ? 'Be the first to join the community'
              : `No one matches "${searchQuery || filter}"`}
          </p>
          {(searchQuery || filter !== 'all') && (
            <button
              onClick={() => { setSearchQuery(''); setFilter('all'); }}
              style={{
                padding: '9px 22px', borderRadius: 12, border: 'none',
                background: 'linear-gradient(135deg, #667eea, #764ba2)', color: '#fff',
                cursor: 'pointer', fontSize: 13, fontWeight: 700,
                boxShadow: '0 4px 14px rgba(102,126,234,0.3)',
              }}
            >
              Clear filters
            </button>
          )}
        </div>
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
