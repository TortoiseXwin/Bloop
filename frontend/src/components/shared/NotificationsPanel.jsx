import React, { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getSocket } from '../../utils/socketManager';
import { notificationsAPI } from '../../api';
import { useBadges } from '../../context/BadgeContext';
import UserAvatar from './UserAvatar';
import styles from './NotificationsPanel.module.css';
import { useIsMobile } from '../../hooks/useWindowWidth';
import { isEarnerGender } from '../../utils/genderAccent';

function getDateGroup(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((today - dateDay) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';
  return 'Earlier';
}

const GROUP_ORDER = ['Today', 'Yesterday', 'This week', 'Earlier'];

const TONE_COLOR = {
  social: 'var(--np-gold)',
  money: 'var(--np-gold)',
  alert: 'var(--np-alert)',
  danger: 'var(--np-danger)',
};

// Social notifications are held back until the person taps: the headline hints, the name and photo stay hidden.
// Money, tier and expiry notices are never teased; they always state the facts.
const SAME = (title, hint) => ({ earner: [title, hint], payer: [title, hint] });

const TEASE = {
  follow: {
    earner: ['Someone new is watching you', 'Tap to see who'],
    payer: ["Someone's curious about you", 'Tap to see who followed you'],
  },
  match: SAME('A new connection is waiting', 'Tap to meet your match'),
  like: SAME('Someone has their eye on you', 'Tap to find out who'),
  super_like: SAME('Someone really wants your attention', 'Tap to find out who'),
  call_invite: {
    earner: ['Someone is waiting to talk', 'Tap to see who'],
    payer: ["Someone's hoping to hear from you", 'Tap to see who'],
  },
  missed_call: SAME('Someone tried to reach you', 'Tap to see who called'),
};

// Third line of the reveal: what the person can do next.
const NEXT = {
  follow: 'See their profile and follow back',
  match: 'Say hello and start a conversation',
  call_invite: 'Call them back from Recents',
  missed_call: 'Call them back from Recents',
  referral_signup: 'See your referrals',
  commission_credit: 'View your referral earnings',
  referral_payer_waiting: 'Go online to take the call',
  tier_demotion_warning: 'See your tier progress',
  tier_demoted: 'See how to move back up',
  wallet_expiry_warning: 'Open your wallet',
  wallet_expired: 'Open your wallet',
  coins_expired: 'Buy more coins',
  photo_removed: 'Update your profile photo',
};

// Every type the backend emits, with the headline that states what happened.
const KIND = {
  follow: { title: 'New follower', tone: 'social' },
  call_invite: { title: 'Call request', tone: 'social' },
  missed_call: { title: 'Missed call', tone: 'danger' },
  match: { title: 'New match', tone: 'social' },
  like: { title: 'New like', tone: 'social' },
  super_like: { title: 'Super like', tone: 'social' },
  referral_signup: { title: 'Referral joined', tone: 'money' },
  referral_payer_waiting: { title: 'Referral waiting', tone: 'money' },
  commission_credit: { title: 'Commission earned', tone: 'money' },
  tier_demotion_warning: { title: 'Tier at risk', tone: 'alert' },
  tier_demoted: { title: 'Tier changed', tone: 'alert' },
  wallet_expiry_warning: { title: 'Wallet expiring soon', tone: 'alert' },
  wallet_expired: { title: 'Wallet expired', tone: 'alert' },
  coins_expired: { title: 'Coins expired', tone: 'alert' },
  photo_removed: { title: 'Photo removed', tone: 'alert' },
};

// Where a tap should take the user. null = nowhere to go, so the row expands in place instead.
function routeFor(type, fromUserId) {
  switch (type) {
    case 'follow':
    case 'match':
      return fromUserId ? `/profile/${fromUserId}` : null;
    case 'call_invite':
    case 'missed_call':
      return '/recents';
    case 'referral_signup':
    case 'commission_credit':
      return '/referrals';
    case 'referral_payer_waiting':
      return '/earner-standby';
    case 'tier_demotion_warning':
    case 'tier_demoted':
      return '/my-tier';
    case 'wallet_expiry_warning':
    case 'wallet_expired':
      return '/coins';
    case 'coins_expired':
      return '/buy-coins';
    case 'photo_removed':
      return '/edit-profile';
    default:
      return null;
  }
}

const ICON_PROPS = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const TYPE_SVGS = {
  follow: (
    <svg {...ICON_PROPS}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" y1="8" x2="19" y2="14" />
      <line x1="22" y1="11" x2="16" y2="11" />
    </svg>
  ),
  referral_signup: (
    <svg {...ICON_PROPS}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  referral_payer_waiting: (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  ),
  commission_credit: (
    <svg {...ICON_PROPS}>
      <line x1="12" y1="1" x2="12" y2="23" />
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
    </svg>
  ),
  like: (
    <svg {...ICON_PROPS}>
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  ),
  call_invite: (
    <svg {...ICON_PROPS}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  ),
  match: (
    <svg {...ICON_PROPS}>
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  ),
  missed_call: (
    <svg {...ICON_PROPS}>
      <line x1="23" y1="1" x2="17" y2="7" />
      <line x1="17" y1="1" x2="23" y2="7" />
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  ),
};
TYPE_SVGS.super_like = TYPE_SVGS.like;

const ALERT_SVG = (
  <svg {...ICON_PROPS}>
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const SPARKLE_SVG = (
  <svg {...ICON_PROPS}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    <path d="M19 15l.7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7L19 15z" />
  </svg>
);

const LOCK_SVG = (
  <svg
    width="11"
    height="11"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

const BELL_SVG = (
  <svg {...ICON_PROPS}>
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

function SkeletonRow({ delay = 0 }) {
  return (
    <div className={styles.skeletonRow} style={{ animationDelay: `${delay}ms` }}>
      <div className={styles.skeletonAvatar} />
      <div className={styles.skeletonContent}>
        <div className={styles.skeletonLine} style={{ width: '42%' }} />
        <div className={styles.skeletonLine} style={{ width: '78%', marginTop: 8 }} />
      </div>
    </div>
  );
}

// Live rows have no server id — never send those to the read/remove endpoints.
const hasServerId = (n) => n && n.id != null && !n._local;

export default function NotificationsPanel({ isOpen, onClose }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState('all');
  const [expandedId, setExpandedId] = useState(null);
  const isMobile = useIsMobile();
  const isEarner = useMemo(() => {
    try {
      return isEarnerGender(JSON.parse(localStorage.getItem('user') || '{}').gender);
    } catch {
      return false;
    }
  }, [isOpen]);
  const [atBottom, setAtBottom] = useState(false);
  const panelRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const check = () => setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 8);
    check();
    el.addEventListener('scroll', check, { passive: true });
    return () => el.removeEventListener('scroll', check);
  }, [loading]);

  const fetchNotifications = useCallback(async () => {
    if (!isOpen) return;
    setLoading(true);
    setError(false);
    try {
      const res = await notificationsAPI.getAll();
      setNotifications(res.data?.notifications || []);
      setUnreadCount(res.data?.unreadCount || 0);
    } catch {
      setError(true);
    }
    setLoading(false);
  }, [isOpen]);

  const { markNotifsSeen } = useBadges();

  useEffect(() => {
    if (isOpen) {
      setTab('all');
      markNotifsSeen();
    }
    fetchNotifications();
  }, [fetchNotifications, isOpen, markNotifsSeen]);

  useEffect(() => {
    const handler = (notif = {}) => {
      // Keep the server's id for mark-read; payloads without one get a local-only key.
      const row =
        notif.id != null
          ? { ...notif, is_read: false }
          : {
              ...notif,
              id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              _local: true,
              is_read: false,
            };
      if (!row.created_at) row.created_at = new Date().toISOString();
      setNotifications((prev) => [row, ...prev.filter((n) => n.id !== row.id).slice(0, 29)]);
      setUnreadCount((c) => c + 1);
    };
    // The socket may not exist at mount; (re)attach on every connect.
    let socket = null;
    const attach = () => {
      socket?.off('notification:new', handler);
      socket = getSocket();
      socket?.on('notification:new', handler);
    };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => {
      socket?.off('notification:new', handler);
      window.removeEventListener('bloop:socket-connected', attach);
    };
  }, []);

  const markRead = (notif) => {
    if (notif.is_read) return;
    if (hasServerId(notif)) notificationsAPI.read(notif.id).catch(() => {});
    setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const notifBody = (notif) => {
    const text = notif.text || notif.message;
    if (text) return text;
    if (notif.type === 'follow') {
      return notif.from_user_name
        ? t('notifications.followText', { name: notif.from_user_name })
        : t('notifications.followTextAnon');
    }
    return KIND[notif.type] ? '' : t('notifications.generic');
  };

  const markAllRead = async () => {
    try {
      await notificationsAPI.readAll();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {}
  };

  const filtered = useMemo(
    () => (tab === 'unread' ? notifications.filter((n) => !n.is_read) : notifications),
    [tab, notifications]
  );

  const grouped = useMemo(() => {
    const groups = {};
    filtered.forEach((n) => {
      const g = getDateGroup(n.created_at);
      if (!groups[g]) groups[g] = [];
      groups[g].push(n);
    });
    return groups;
  }, [filtered]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const el = panelRef.current;
    if (!el) return;
    const firstFocusable = el.querySelector('button, [tabindex="0"]');
    if (firstFocusable) firstFocusable.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const inner = (
    <div
      ref={panelRef}
      className={isMobile ? styles.panelDrawer : styles.panelPopover}
      role="dialog"
      aria-modal="true"
      aria-labelledby="notif-panel-title"
    >
      <div className={styles.header}>
        <div className={styles.headerTop}>
          <h2 id="notif-panel-title" className={styles.title}>
            Notifications
            {unreadCount > 0 && (
              <span className={styles.titleCount}>{unreadCount > 99 ? '99+' : unreadCount} new</span>
            )}
          </h2>
          <div className={styles.headerActions}>
            {unreadCount > 0 && (
              <button
                className={styles.readAllBtn}
                onClick={markAllRead}
                aria-label="Mark all as read"
                title="Mark all as read"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M2 12.5l4.5 4.5L15 8.5" />
                  <path d="M11 16l1 1 9-9" />
                </svg>
              </button>
            )}
            <button className={styles.closeBtn} onClick={onClose} aria-label="Close notifications">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        <div className={styles.tabs} role="tablist">
          <button
            role="tab"
            aria-selected={tab === 'all'}
            className={`${styles.tab} ${tab === 'all' ? styles.tabActive : ''}`}
            onClick={() => setTab('all')}
          >
            All
          </button>
          <button
            role="tab"
            aria-selected={tab === 'unread'}
            className={`${styles.tab} ${tab === 'unread' ? styles.tabActive : ''}`}
            onClick={() => setTab('unread')}
          >
            Unread
          </button>
        </div>
      </div>

      <div className={`${styles.listWrap}${atBottom ? ` ${styles.atBottom}` : ''}`}>
        <div ref={listRef} className={styles.list}>
          {loading && [0, 60, 120, 180].map((d) => <SkeletonRow key={d} delay={d} />)}

          {!loading && error && (
            <div className={styles.empty}>
              <div className={styles.emptyIconWrap}>{ALERT_SVG}</div>
              <p className={styles.emptyTitle}>Couldn&apos;t load notifications</p>
              <p className={styles.emptySub}>Check your connection and try again.</p>
              <button className={styles.retryBtn} onClick={fetchNotifications}>
                Try again
              </button>
            </div>
          )}

          {!loading && !error && filtered.length === 0 && (
            <div className={styles.empty}>
              <div className={styles.emptyIconWrap}>{BELL_SVG}</div>
              <p className={styles.emptyTitle}>
                {tab === 'unread' ? "You're all caught up" : 'No notifications yet'}
              </p>
              <p className={styles.emptySub}>
                {tab === 'unread'
                  ? 'You have no unread notifications.'
                  : 'Updates about your account, referrals and activity will appear here.'}
              </p>
            </div>
          )}

          {!loading &&
            !error &&
            GROUP_ORDER.filter((g) => grouped[g]).map((group) => (
              <div key={group} className={styles.group}>
                <div className={styles.groupLabel}>{group}</div>
                {grouped[group].map((notif) => {
                  const kind = KIND[notif.type];
                  const title = kind?.title || 'Notification';
                  const tone = TONE_COLOR[kind?.tone] || TONE_COLOR.social;
                  const icon = TYPE_SVGS[notif.type] || (kind?.tone === 'alert' ? ALERT_SVG : BELL_SVG);
                  const body = notifBody(notif);
                  const fromUserId = notif.from_user_uuid ?? notif.from_user_id;
                  const fromUser = fromUserId
                    ? { id: fromUserId, profile_picture: notif.from_user_picture, name: notif.from_user_name }
                    : null;
                  const route = routeFor(notif.type, fromUserId);
                  const teaser = !notif.is_read && !!TEASE[notif.type];
                  const tease = teaser ? TEASE[notif.type][isEarner ? 'earner' : 'payer'] : null;
                  const justRevealed = expandedId === notif.id;
                  const senderName = notif.from_user_name || '';
                  const named = !!senderName && body.startsWith(senderName);
                  const detail = (named ? body.slice(senderName.length) : body).trim();
                  const detailCap = detail.charAt(0).toUpperCase() + detail.slice(1);

                  return (
                    <div
                      key={notif.id}
                      className={`${styles.row} ${!notif.is_read ? styles.rowUnread : ''} ${
                        teaser ? styles.rowTease : ''
                      } ${justRevealed && !teaser ? styles.rowRevealed : ''}`}
                      style={{ '--tone': tone }}
                      tabIndex={0}
                      role="button"
                      aria-label={teaser ? `${tease[0]}. ${tease[1]}` : body ? `${title}, ${body}` : title}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.currentTarget.click();
                        }
                      }}
                      onClick={() => {
                        markRead(notif);
                        if (teaser) {
                          setExpandedId(notif.id);
                        } else if (route) {
                          onClose?.();
                          navigate(route);
                        }
                      }}
                    >
                      {!notif.is_read && <span className={styles.unreadMark} aria-label="Unread" />}

                      {fromUser ? (
                        <div className={`${styles.avatar} ${teaser ? styles.blurred : styles.avatarOpen}`}>
                          <UserAvatar user={fromUser} size={30} />
                          {teaser && <span className={styles.lock}>{LOCK_SVG}</span>}
                        </div>
                      ) : (
                        <div
                          className={`${styles.iconTile} ${teaser ? styles.mystery : ''} ${
                            justRevealed && !teaser ? styles.tileOpen : ''
                          }`}
                        >
                          {teaser ? SPARKLE_SVG : icon}
                        </div>
                      )}

                      <div className={styles.content}>
                        {teaser ? (
                          <>
                            <div className={styles.teaseTitle}>{tease[0]}</div>
                            <div className={styles.teaseHint}>{tease[1]}</div>
                          </>
                        ) : (
                          <div className={`${styles.unfold} ${justRevealed ? styles.unfoldAnim : ''}`}>
                            <div className={styles.unfoldInner}>
                              <div className={styles.revealName}>{named ? senderName : title}</div>
                              {detailCap && <p className={styles.revealSub}>{detailCap}</p>}
                              {route && NEXT[notif.type] && (
                                <div className={styles.revealNext}>
                                  <span>{NEXT[notif.type]}</span>
                                  <span className={styles.arrow} aria-hidden="true">
                                    ›
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
      </div>
    </div>
  );

  return createPortal(
    <>
      <div
        className={isMobile ? styles.backdropSolid : styles.backdropClear}
        onClick={onClose}
      />
      {inner}
    </>,
    document.body
  );
}

export { NotificationsPanel };
