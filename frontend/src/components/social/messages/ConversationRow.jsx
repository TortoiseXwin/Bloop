import React from 'react';
import { countryToFlag, getGenderAccent } from './helpers';
import UserAvatar from '../../shared/UserAvatar';
import styles from '../Messages.module.css';
import { isEarnerGender, genderKey } from '../../../utils/genderAccent';

const IcoUserPlus = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
    <circle cx="9" cy="7" r="4"/>
    <line x1="19" y1="8" x2="19" y2="14"/>
    <line x1="22" y1="11" x2="16" y2="11"/>
  </svg>
);

const IcoPin = ({ active }) => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="12" y1="17" x2="12" y2="22"/>
    <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z"/>
  </svg>
);

const IcoEarnerStar = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-label="Companion" role="img" style={{ flexShrink: 0, display: 'block' }}>
    <path d="M12 1.5C.6 4.9 2.6 8.9 10.5 10.5-7.9 1.6-9.9 5.6-10.5 10.5C11.4 17.6 9.4 13.6 1.5 12 9.4 10.4 11.4 6.4 12 1.52" fill="#f472b6"/>
  </svg>
);

const IcoPayerTick = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-label="Payer" role="img" style={{ flexShrink: 0, display: 'block' }}>
    <circle cx="12" cy="12" r="10.5" fill="#3b82f6"/>
    <path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

// Each side must have sent this many messages before "Add friend" appears (20+ back and forth).
const ADD_FRIEND_MIN_PER_SIDE = 10;

// Complexity is 67.5 Bloody hell...
export default function ConversationRow({ conv, isSelected, isPinned, onSelect, onTogglePin, onAddFriend }) {
  // India-only launch: show the city. Flip to true to show flag + country again.
  const SHOW_COUNTRY = false;
  const flag = countryToFlag(conv.other_user_country);
  const city = conv.other_user_city?.trim() || null;
  const country = SHOW_COUNTRY
    ? (conv.other_user_country && conv.other_user_country !== 'Unknown'
        ? (flag ? `${flag} ${conv.other_user_country}` : conv.other_user_country)
        : null)
    : (city ? `📍 ${city}` : null);

  const isGuest = conv.other_user_is_guest || (conv.other_user_name || '').startsWith('guest_');
  const accent = getGenderAccent(conv.other_user_gender);
  const hasUnread = (conv.unread_count || 0) > 0;

  const isOtherEarner = conv.other_user_is_earner || isEarnerGender(conv.other_user_gender);
  const isOtherPayer = !isOtherEarner && genderKey(conv.other_user_gender) === 'male';

  const canAddFriend = !conv.is_friend && !isGuest &&
    Math.min(conv.my_message_count || 0, conv.their_message_count || 0) >= ADD_FRIEND_MIN_PER_SIDE;

  const preview = conv.last_message
    ? (typeof conv.last_message === 'string' ? conv.last_message : '')
    : country;

  const rowClass = [
    styles.row,
    isSelected ? styles.rowActive : '',
    hasUnread && !isSelected ? styles.rowUnread : '',
  ].filter(Boolean).join(' ');

  return (
    <div
      role="button"
      tabIndex={0}
      className={rowClass}
      onClick={() => onSelect(conv)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(conv); } }}
      style={{
        '--unread-accent': accent.gradient,
        ...(isPinned && !isSelected ? {
          borderColor: 'rgba(16,185,129,0.22)',
          background: 'rgba(16,185,129,0.04)',
        } : {}),
      }}
    >
      {/* Avatar */}
      <div style={{ position: 'relative', flexShrink: 0 }}>
        {/* Online pulse ring */}
        {conv.other_user_is_online && (
          <span style={{
            position: 'absolute', inset: -3, borderRadius: '50%',
            border: `1.5px solid ${accent.color}`,
            opacity: 0.4,
            animation: 'onlinePing 2.2s ease-in-out infinite',
            pointerEvents: 'none',
          }} />
        )}

        <div style={{
          width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
          background: isSelected ? accent.gradient : accent.softBg,
          padding: isSelected ? 2 : 0,
          boxShadow: isSelected ? `0 0 0 2px ${accent.color}40` : 'none',
          transition: 'all 0.2s',
        }}>
          {conv.other_user_picture ? (
            <UserAvatar
              user={{ profile_picture: conv.other_user_picture, name: conv.other_user_name }}
              size={isSelected ? 28 : 32}
            />
          ) : (
            <div style={{
              width: isSelected ? 28 : 32, height: isSelected ? 28 : 32,
              borderRadius: '50%',
              background: accent.gradient,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 800, color: '#fff',
              userSelect: 'none',
            }}>
              {(conv.other_user_name || '?')[0].toUpperCase()}
            </div>
          )}
        </div>

        {/* Online dot */}
        <span style={{
          position: 'absolute', bottom: -1, right: -1,
          width: 9, height: 9, borderRadius: '50%',
          background: conv.other_user_is_online ? '#22c55e' : 'rgba(255,255,255,0.18)',
          border: '2px solid var(--bg-card)',
          boxShadow: conv.other_user_is_online ? '0 0 6px rgba(34,197,94,0.5)' : 'none',
          transition: 'background 0.3s',
        }} />
      </div>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        
        {/* Row 1: name + age + badges + unread */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 }}>
            <span style={{
              fontSize: 12, fontWeight: hasUnread ? 700 : 600,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              color: hasUnread ? 'var(--text-primary)' : 'var(--text-secondary)',
              letterSpacing: '-0.1px',
            }}>
              {conv.other_user_name}
            </span>
            {isOtherEarner ? <IcoEarnerStar /> : isOtherPayer ? <IcoPayerTick /> : null}
            {conv.other_user_age && (
              <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--text-muted)', flexShrink: 0 }}>
                {conv.other_user_age}
              </span>
            )}
          </div>

          {conv.has_unread_vip && (
            <span title="VIP message" style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.06em', color: '#f59e0b', padding: '2px 6px', borderRadius: 5, background: 'rgba(245,158,11,0.16)', flexShrink: 0 }}>VIP</span>
          )}

          {/* Unread badge */}
          {hasUnread && (
            <span style={{
              background: accent.gradient,
              color: '#fff', borderRadius: 10, minWidth: 18, height: 18,
              fontSize: 9.5, fontWeight: 800, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px',
              boxShadow: `0 2px 8px ${accent.shadow}`,
            }}>
              {conv.unread_count > 99 ? '99+' : conv.unread_count}
            </span>
          )}
        </div>

        {/* Row 2: preview */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {conv.other_user_is_online && !conv.last_message && (
            <span style={{
              width: 5, height: 5, borderRadius: '50%', flexShrink: 0,
              background: '#22c55e', boxShadow: '0 0 4px rgba(34,197,94,0.6)',
            }} />
          )}
          {preview ? (
            <span style={{
              fontSize: 10,
              color: hasUnread ? 'rgba(220,232,255,0.7)' : 'var(--text-muted)',
              fontWeight: hasUnread ? 500 : 400,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              flex: 1, lineHeight: 1.3,
            }}>
              {preview}
            </span>
          ) : conv.other_user_is_online ? (
            <span style={{ fontSize: 11, color: '#22c55e', fontWeight: 500 }}>Online now</span>
          ) : null}

          {/* Pinned indicator */}
          {isPinned && !isSelected && (
            <span style={{ fontSize: 9, color: '#10b981', flexShrink: 0, opacity: 0.7 }}>★</span>
          )}
        </div>
      </div>

      {/* Right actions - hover only */}
      <div className={styles.rowActions}>
        {canAddFriend && onAddFriend && (
          <button
            onClick={e => { e.stopPropagation(); onAddFriend(conv.other_user_id); }}
            title="Add friend"
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: '3px',
              color: 'var(--text-muted)', display: 'flex', alignItems: 'center',
              borderRadius: 6, transition: 'background 0.1s',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-input)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'none'; }}
          >
            <IcoUserPlus />
          </button>
        )}
        <button
          onClick={e => onTogglePin(e, conv.id)}
          title={isPinned ? 'Unpin' : 'Pin'}
          aria-label={isPinned ? 'Unpin conversation' : 'Pin conversation'}
          className={`${styles.pinBtn} ${isPinned ? styles.pinned : ''}`}
        >
          <IcoPin active={isPinned} />
        </button>
      </div>
    </div>
  );
}