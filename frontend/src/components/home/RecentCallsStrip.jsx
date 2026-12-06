import React, { useRef, useState } from 'react';
import { Phone, Video, MessageCircle, ChevronRight, Bell } from 'lucide-react';
import UserAvatar from '../shared/UserAvatar';
import { useTranslation } from 'react-i18next';

/* — helpers ———————————————————————————————— */
function fmtDuration(secs) {
  if (!secs || secs < 1) return null;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

const MEDIUM_COLOR = { audio: '#6366f1', video: '#8b5cf6', chat: '#10b981' };

function MediumIcon({ callType, size = 11 }) {
  if (callType === 'video') return <Video size={size} aria-hidden />;
  if (callType === 'chat')  return <MessageCircle size={size} aria-hidden />;
  return <Phone size={size} aria-hidden />;
}

function AvatarFallback({ name, size }) {
  const hue = (name || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <div aria-hidden style={{
      width: size, height: size, borderRadius: '50%',
      background: `hsl(${hue},50%,36%)`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.42, fontWeight: 700, color: '#fff',
      flexShrink: 0, userSelect: 'none',
    }}>
      {(name || '?').trim().charAt(0).toUpperCase()}
    </div>
  );
}

function SmartAvatar({ name, size = 28, peer, avatarUrl }) {
  const pic = peer?.profile_picture || avatarUrl;
  if (pic) return <UserAvatar user={peer || { profile_picture: pic, name }} size={size} />;
  return <AvatarFallback name={name} size={size} />;
}

/* — Skeleton ———————————————————————————————— */
function SkeletonCard({ darkMode }) {
  const dim = darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
  return (
    <div style={{
      flexShrink: 0, width: 100, borderRadius: 10,
      padding: '8px 9px',
      background: darkMode ? 'rgba(255,255,255,0.04)' : '#fffefb',
      border: `1px solid ${darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'}`,
      display: 'flex', flexDirection: 'column', gap: 7,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ width: 28, height: 28, borderRadius: '50%', background: dim, flexShrink: 0 }} />
        <div style={{ flex: 1 }}>
          <div style={{ height: 8, borderRadius: 3, background: dim, width: '70%', marginBottom: 4 }} />
          <div style={{ height: 7, borderRadius: 3, background: dim, width: '45%' }} />
        </div>
      </div>
      <div style={{ height: 26, borderRadius: 6, background: dim }} />
    </div>
  );
}

/* — Empty state ————————————————————————————— */
function EmptyState({ darkMode, Icon, title, hint, ctaLabel, onCta }) {
  const textPri   = darkMode ? 'rgba(255,255,255,0.88)' : 'rgba(0,0,0,0.82)';
  const textMuted = darkMode ? 'rgba(255,255,255,0.48)' : 'rgba(0,0,0,0.48)';
  return (
    <div style={{
      width: '100%', padding: '18px 12px 14px',
      display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 4,
    }}>
      <div aria-hidden style={{
        width: 40, height: 40, borderRadius: '50%', marginBottom: 6,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)',
        color: textMuted,
      }}>
        <Icon size={18} />
      </div>
      <div style={{ fontSize: 13, fontWeight: 650, color: textPri }}>{title}</div>
      <div style={{ fontSize: 12, fontWeight: 400, color: textMuted, lineHeight: 1.45, maxWidth: 260 }}>{hint}</div>
      {onCta && (
        <button
          onClick={onCta}
          style={{
            marginTop: 10, padding: '7px 16px', borderRadius: 999,
            border: '1px solid rgba(99,102,241,0.35)', background: 'rgba(99,102,241,0.08)',
            color: '#6366f1', fontSize: 12, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          {ctaLabel}
        </button>
      )}
    </div>
  );
}

/* — Online dot ———————————————————————————————— */
function OnlineDot({ size = 8 }) {
  return (
    <span aria-label="Online" style={{
      position: 'absolute', bottom: 0, right: 0,
      width: size, height: size, borderRadius: '50%',
      background: '#22c55e',
      border: '1.5px solid transparent',
      boxSizing: 'border-box',
    }} />
  );
}

/* — Single card ———————————————————————————————— */
function CallCard({ call, darkMode, onToggleFollow, onInvite, onCallBack, isDemoMode }) {
  const { t } = useTranslation();
  const {
    id, name, callType = 'audio',
    outcome = 'answered',
    durationSecs, isFollowing, isOnline, peer, avatarUrl,
  } = call;

  const missed   = outcome === 'missed';
  const noAnswer = outcome === 'no-answer';
  const color    = missed ? '#ef4444' : MEDIUM_COLOR[callType] || '#6366f1';

  const durLabel = fmtDuration(durationSecs) || '';

  const cardBg     = darkMode
    ? `linear-gradient(145deg, ${color}14 0%, rgba(18,18,30,0.82) 100%)`
    : `linear-gradient(145deg, ${color}0c 0%, #ffffff 100%)`;
  const cardBorder = darkMode ? `${color}26` : `${color}20`;
  const textPri    = darkMode ? '#fff' : '#0f0f0f';
  const textMuted  = missed
    ? '#ef4444'
    : darkMode ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.38)';

  return (
    <article
      aria-label={`${name}, ${callType} call, ${outcome}${fmtDuration(durationSecs) ? ', ' + fmtDuration(durationSecs) : ''}`}
      style={{
        flexShrink: 0, width: 'max-content', minWidth: 90, maxWidth: 140, borderRadius: 10,
        padding: '8px 9px',
        background: cardBg,
        border: `1px solid ${cardBorder}`,
        display: 'flex', flexDirection: 'column', gap: 7,
        position: 'relative',
      }}
    >
      {/* Follow heart — absolute top-right; only when the peer's uuid is known */}
      {peer?.id && <button
        onClick={() => !isDemoMode && onToggleFollow(peer.id)}
        aria-label={isFollowing ? t('follow.followingName', { name }) : t('follow.followName', { name })}
        title={isFollowing ? t('follow.following') : t('follow.follow')}
        aria-pressed={isFollowing}
        style={{
          position: 'absolute', top: 5, right: 5,
          width: 20, height: 20,
          border: 'none', background: 'transparent',
          cursor: isDemoMode ? 'default' : 'pointer',
          padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: isFollowing ? '#f43f5e' : (darkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.18)'),
        }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24"
          fill={isFollowing ? 'currentColor' : 'none'}
          stroke="currentColor" strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden
        >
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      </button>}

      {/* Avatar + name + status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        {/* Avatar with call-type badge */}
        <div style={{ position: 'relative', flexShrink: 0, width: 28, height: 28 }}>
          <SmartAvatar name={name} peer={peer} avatarUrl={avatarUrl} size={28} />
          {isOnline && <OnlineDot size={8} />}
          {/* call-type badge */}
          <div style={{
            position: 'absolute', bottom: -2, right: -2,
            width: 13, height: 13, borderRadius: '50%',
            background: missed ? '#ef4444' : color,
            border: `1.5px solid ${darkMode ? '#12121e' : '#fff'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff',
          }}>
            {missed
              ? <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              : <MediumIcon callType={callType} size={7} />}
          </div>
        </div>
        <div style={{ minWidth: 0, paddingRight: 20 }}>
          <div title={name} style={{
            fontSize: 10.5, fontWeight: 700, color: textPri,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            lineHeight: 1.2,
          }}>
            {name}
          </div>
          <div style={{ fontSize: 9, color: textMuted, marginTop: 1, whiteSpace: 'nowrap' }}>
            {missed ? 'Missed' : noAnswer ? 'No ans.' : durLabel}
          </div>
        </div>
      </div>

      {/* Action button */}
      {isOnline ? (
        <button
          onClick={() => !isDemoMode && onCallBack(peer, callType)}
          aria-label={`Call ${name}`}
          style={{
            width: '100%', padding: '4px 0', borderRadius: 6,
            border: `1px solid ${darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.7)'}`,
            background: 'transparent',
            color: textPri, fontSize: 10, fontWeight: 700,
            cursor: isDemoMode ? 'default' : 'pointer',
            fontFamily: 'inherit', opacity: isDemoMode ? 0.6 : 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3,
          }}
        >
          <MediumIcon callType={callType} size={9} /> Call
        </button>
      ) : (
        <button
          onClick={() => !isDemoMode && onInvite(id)}
          aria-label={`Invite ${name}`}
          style={{
            width: '100%', padding: '4px 0', borderRadius: 6,
            border: `1px solid ${darkMode ? 'rgba(251,191,36,0.4)' : '#d97706'}`,
            background: 'transparent',
            color: darkMode ? '#fbbf24' : '#d97706',
            fontSize: 10, fontWeight: 700,
            cursor: isDemoMode ? 'default' : 'pointer',
            fontFamily: 'inherit', opacity: isDemoMode ? 0.5 : 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3,
          }}
        >
          <Bell size={9} aria-hidden /> Invite
        </button>
      )}
    </article>
  );
}

/* — Chat Card (mirrors CallCard exactly) ——————————————— */
function ChatCard({ thread, darkMode, onSelect, isDemoMode }) {
  const {
    other_name, other_online, last_body, last_message_at, unread_count,
    other_picture,
  } = thread;

  const name      = other_name || 'Unknown';
  const color     = MEDIUM_COLOR.chat;
  const cardBg    = darkMode
    ? `linear-gradient(145deg, ${color}14 0%, rgba(18,18,30,0.82) 100%)`
    : `linear-gradient(145deg, ${color}0c 0%, #ffffff 100%)`;
  const cardBorder = darkMode ? `${color}26` : `${color}20`;
  const textPri    = darkMode ? '#fff' : '#0f0f0f';
  const textMuted  = darkMode ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.38)';

  const timeAgo = last_message_at ? (() => {
    const m = Math.floor((Date.now() - new Date(last_message_at).getTime()) / 60000);
    if (m < 1)  return 'now';
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h`;
    return `${Math.floor(h / 24)}d`;
  })() : '';

  return (
    <article
      aria-label={`Chat with ${name}`}
      style={{
        flexShrink: 0, width: 'max-content', minWidth: 90, maxWidth: 140, borderRadius: 10,
        padding: '8px 9px',
        background: cardBg,
        border: `1px solid ${cardBorder}`,
        display: 'flex', flexDirection: 'column', gap: 7,
        position: 'relative',
      }}
    >
      {/* Unread badge — top-right, mirrors the follow heart position */}
      {unread_count > 0 && (
        <span style={{
          position: 'absolute', top: 5, right: 5,
          minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999,
          background: color, color: '#fff',
          fontSize: 8.5, fontWeight: 800,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          lineHeight: 1,
        }}>
          {unread_count > 9 ? '9+' : unread_count}
        </span>
      )}

      {/* Chat avatar + name + time */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <div style={{ position: 'relative', flexShrink: 0, width: 28, height: 28 }}>
          <AvatarFallback name={other_name} size={28} />
          {other_online && (
            <span style={{
              position: 'absolute', bottom: 0, right: 0, width: 8, height: 8, borderRadius: '50%',
              background: '#22c55e', border: `1.5px solid ${darkMode ? '#12121e' : '#fff'}`, boxSizing: 'border-box' }} />
          )}
          <div style={{
            position: 'absolute', bottom: -2, right: -2,
            width: 13, height: 13, borderRadius: '50%',
            background: color,
            border: `1.5px solid ${darkMode ? '#12121e' : '#fff'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff',
          }}>
            <MessageCircle size={7} aria-hidden />
          </div>
        </div>
        <div style={{ minWidth: 0, paddingRight: unread_count > 0 ? 20 : 4 }}>
          <div title={name} style={{
            fontSize: 10.5, fontWeight: 700, color: textPri,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            lineHeight: 1.2,
          }}>
            {name}
          </div>
          <div style={{ fontSize: 9, color: textMuted, marginTop: 1, whiteSpace: 'nowrap' }}>
            {timeAgo || 'Chat'}
          </div>
        </div>
      </div>

      {/* Chat action button */}
      <button
        onClick={() => !isDemoMode && onSelect(thread)}
        aria-label={`Chat with ${name}`}
        style={{
          width: '100%', padding: '4px 0', borderRadius: 6,
          border: `1px solid ${other_online
            ? (darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.7)')
            : `${color}55`}`,
          background: 'transparent',
          color: other_online ? textPri : color,
          fontSize: 10, fontWeight: 700,
          cursor: isDemoMode ? 'default' : 'pointer',
          fontFamily: 'inherit', opacity: isDemoMode ? 0.6 : 1,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3,
        }}
      >
        <MessageCircle size={9} aria-hidden /> Chat
      </button>
    </article>
  );
}

/* — All card (used by both strips) ———————————————————— */
function AllCard({ darkMode, onPress, label = 'All' }) {
  const textMuted = darkMode ? 'rgba(255,255,255,0.38)' : 'rgba(0,0,0,0.32)';
  const borderC   = darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)';
  const bg        = darkMode ? 'rgba(255,255,255,0.03)' : '#fafafa';
  return (
    <button
      onClick={onPress}
      aria-label={`See ${label}`}
      style={{
        flexShrink: 0, width: 76, borderRadius: 10,
        padding: '8px 9px',
        background: bg,
        border: `1px solid ${borderC}`,
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 6,
        cursor: 'pointer', fontFamily: 'inherit',
        minHeight: 82,
      }}
    >
      <div style={{
        width: 28, height: 28, borderRadius: '50%',
        background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: textMuted,
      }}>
        <ChevronRight size={15} aria-hidden />
      </div>
      <span style={{ fontSize: 10.5, fontWeight: 700, color: textMuted, whiteSpace: 'nowrap' }}>
        {label}
      </span>
    </button>
  );
}

/* — Chat Strip ———————————————————————————————— */
export function RecentChatsStrip({ threads = [], loading = false, darkMode = true, isDemoMode = false,
  onSelect, onSeeAll, emptyHint, emptyCtaLabel, onEmptyCta }) {
  const scrollRef = useRef(null);

  return (
    <div style={{ position: 'relative' }}>
      <div
        ref={scrollRef}
        role="list"
        aria-label="Recent chats"
        tabIndex={0}
        style={{
          display: 'flex', gap: 10,
          overflowX: 'auto', padding: '4px 0 8px',
          scrollbarWidth: 'none', outline: 'none',
        }}
      >
        {loading
          ? [1,2,3].map(i => <div key={i} role="presentation"><SkeletonCard darkMode={darkMode} /></div>)
          : threads.length === 0
          ? <EmptyState darkMode={darkMode} Icon={MessageCircle} title="No recent chats" hint={emptyHint} ctaLabel={emptyCtaLabel} onCta={onEmptyCta} />
          : <>
            {threads.slice(0, 6).map((t, idx) => (
              <div key={t.id || t.earner_id || idx} role="listitem" style={{ flexShrink: 0 }}>
                <ChatCard thread={t} darkMode={darkMode} onSelect={onSelect} isDemoMode={isDemoMode} />
              </div>
            ))}
            {onSeeAll && <div role="listitem" style={{ flexShrink: 0 }}><AllCard darkMode={darkMode} onPress={onSeeAll} label="All" /></div>}
          </>
        }
      </div>
    </div>
  );
}

/* — Strip controls (rendered outside recentBody by the parent) — */
const CALL_TABS = [
  { key: 'all',   label: 'All' },
  { key: 'audio', label: 'Audio' },
  { key: 'video', label: 'Video' },
];

export function useRecentCallsControls() {
  const [callTab, setCallTab] = useState('all');
  const [onlineMap, setOnlineMap] = useState({ all: false, audio: false, video: false });
  const onlineOnly = onlineMap[callTab];
  const setOnlineOnly = (val) => setOnlineMap(m => ({ ...m, [callTab]: val }));
  return { callTab, setCallTab, onlineOnly, setOnlineOnly };
}

export function RecentCallsControls({ callTab, setCallTab, onlineOnly, setOnlineOnly, darkMode = true }) {
  const mutedText = darkMode ? 'rgba(255,255,255,0.38)' : 'rgba(0,0,0,0.32)';
  const toggleBg  = onlineOnly ? '#22c55e' : (darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)');
  const toggleText = onlineOnly ? '#fff' : mutedText;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {CALL_TABS.map(({ key, label }) => {
        const active = callTab === key;
        return (
          <button
            key={key}
            onClick={() => setCallTab(key)}
            aria-pressed={active}
            style={{
              padding: '3px 9px', borderRadius: 999,
              border: 'none', fontFamily: 'inherit',
              fontSize: 10, fontWeight: 700, cursor: 'pointer',
              background: active
                ? (darkMode ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.10)')
                : (darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'),
              color: active ? (darkMode ? '#fff' : '#0f0f0f') : mutedText,
              transition: 'background 0.15s',
            }}
          >
            {label}
          </button>
        );
      })}
      <div style={{ width: 1, height: 14, background: darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)' }} />
      <button
        onClick={() => setOnlineOnly(!onlineOnly)}
        aria-pressed={onlineOnly}
        aria-label={`Show ${callTab === 'all' ? '' : callTab + ' '}online only`}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          padding: '3px 9px', borderRadius: 999,
          border: 'none', background: toggleBg,
          color: toggleText, fontSize: 10, fontWeight: 700,
          cursor: 'pointer', fontFamily: 'inherit',
          transition: 'background 0.18s',
        }}
      >
        <span style={{
          width: 7, height: 7, borderRadius: '50%',
          background: onlineOnly ? '#fff' : '#22c55e',
          flexShrink: 0,
        }} />
        Online now
      </button>
    </div>
  );
}

/* — Strip ———————————————————————————————— */
export default function RecentCallsStrip({
  calls = [], loading = false, darkMode = true, isDemoMode = false,
  callTab = 'all', onlineOnly = false,
  onToggleFollow, onInvite, onCallBack, onSeeAll,
  emptyHint, emptyCtaLabel, onEmptyCta,
}) {
  const filtered = calls
    .filter(c => callTab === 'all' || c.callType === callTab)
    .filter(c => !onlineOnly || c.isOnline);

  const scrollRef = useRef(null);

  return (
    <div style={{ position: 'relative' }}>
      <div
        ref={scrollRef}
        role="list"
        aria-label="Recent calls"
        tabIndex={0}
        style={{
          display: 'flex', gap: 10,
          overflowX: 'auto', padding: '4px 0 8px',
          scrollbarWidth: 'none', outline: 'none',
        }}
      >
        {loading
          ? [1,2,3].map(i => <div key={i} role="presentation"><SkeletonCard darkMode={darkMode} /></div>)
          : filtered.length === 0
          ? <EmptyState darkMode={darkMode} Icon={Phone} title="No recent calls" hint={emptyHint} ctaLabel={emptyCtaLabel} onCta={onEmptyCta} />
          : <>
            {filtered.slice(0, 6).map(c => (
              <div key={c.id} role="listitem" style={{ flexShrink: 0 }}>
                <CallCard
                  call={c} darkMode={darkMode}
                  onToggleFollow={onToggleFollow}
                  onInvite={onInvite}
                  onCallBack={onCallBack}
                  isDemoMode={isDemoMode}
                />
              </div>
            ))}
            {onSeeAll && <div role="listitem" style={{ flexShrink: 0 }}><AllCard darkMode={darkMode} onPress={onSeeAll} label="All" /></div>}
          </>
        }
      </div>
    </div>
  );
}
