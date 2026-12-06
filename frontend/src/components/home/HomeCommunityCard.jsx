import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { getSideTabsContainer } from '../../utils/sideTabsPortal';
import { Megaphone } from 'lucide-react';
import { announcementsAPI, profileAPI } from '../../api';
import { useProfileQuery, PROFILE_QUERY_KEY } from '../../hooks/useProfileQuery';
import { useQueryClient } from '@tanstack/react-query';
import ann from './HomeAnnouncements.module.css';

/* Notice categories */
const CAT = {
  announcement: { color: '#6366f1', label: 'Announcement' },
  festival: { color: '#f59e0b', label: 'Festival' },
  update: { color: '#10b981', label: 'Update' },
  maintenance: { color: '#ef4444', label: 'Maintenance' },
  milestone: { color: '#ec4899', label: 'Milestone' },
  nudge: { color: '#f59e0b', label: 'For you' },
};

function getIsEarner() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    return u?.gender === 'female' || u?.gender === 'woman';
  } catch {
    return false;
  }
}

/* Platform icons */
const WA_ICON = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
    <path d="M12 0C5.373 0 0 5.373 0 12c0 2.127.558 4.126 1.533 5.862L.057 23.5a.5.5 0 0 0 .613.613l5.638-1.476A11.95 11.95 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.924 0-3.72-.518-5.265-1.422l-.38-.225-3.904 1.022 1.021-3.903-.225-.38A9.953 9.953 0 0 1 2 12C2 6.477 6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z" />
  </svg>
);

const TG_ICON = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.244-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
  </svg>
);

const PLATFORM = {
  whatsapp: { color: '#25d366', Icon: WA_ICON },
  telegram: { color: '#229ED9', Icon: TG_ICON },
};

/* HomeAnnouncementBanner */
const SCROLL_INTERVAL = 4000;

export function HomeAnnouncementBanner() {
  const { darkMode: dm } = useTheme();
  const [notices, setNotices] = useState([]);
  const [noticeIdx, setNoticeIdx] = useState(0);
  const [status, setStatus] = useState('loading');
  const [retry, setRetry] = useState(0);
  const [paused, setPaused] = useState(false);
  const timerRef = useRef(null);
  const touchRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    announcementsAPI.getAll()
      .then(r => {
        const live = r.data?.announcements;
        if (!Array.isArray(live)) throw new Error('bad response');
        if (!cancelled) {
          setNotices([...live].sort((a, b) => (b.priority || 0) - (a.priority || 0)));
          setNoticeIdx(0);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [retry]);

  /* Auto-advance */
  useEffect(() => {
    clearInterval(timerRef.current);
    if (notices.length <= 1 || paused) return;
    timerRef.current = setInterval(
      () => setNoticeIdx(i => (i + 1) % notices.length),
      SCROLL_INTERVAL
    );
    return () => clearInterval(timerRef.current);
  }, [notices.length, paused]);

  const goTo = useCallback(i => {
    setNoticeIdx(i);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(
      () => setNoticeIdx(x => (x + 1) % notices.length),
      SCROLL_INTERVAL
    );
  }, [notices.length]);

  const onTouchStart = useCallback(e => {
    touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, []);

  const onTouchEnd = useCallback(e => {
    const dx = e.changedTouches[0].clientX - touchRef.current.x;
    const dy = Math.abs(e.changedTouches[0].clientY - touchRef.current.y);
    if (notices.length <= 1 || Math.abs(dx) < 40 || dy > 30) return;
    goTo(dx < 0 ? (noticeIdx + 1) % notices.length : (noticeIdx - 1 + notices.length) % notices.length);
  }, [noticeIdx, notices.length, goTo]);

  const notice = notices[noticeIdx];
  const cat = CAT[notice?.category] ?? CAT.announcement;

  return (
    <section
      aria-label="Announcements"
      className={`${ann.card} ${dm ? ann.dark : ''}`}
      style={{ '--announcement-accent': cat.color }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {status === 'loading' ? (
        <div className={ann.skeleton} aria-hidden="true">
          <div className={ann.skelIcon} />
          <div className={ann.skelLines}>
            <div className={ann.skelTitle} />
            <div className={ann.skelBody} />
          </div>
        </div>
      ) : (status === 'error' || !notice) ? null : (
        <>
          <div className={ann.row} aria-live="polite" aria-atomic="true">
            <span className={ann.icon}><Megaphone size={14} aria-hidden="true" /></span>
            <div className={ann.textBlock} key={noticeIdx}>
              <div className={ann.titleRow}>
                <p className={ann.title}>{notice.title}</p>
              </div>
              {notice.body && (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                  <p className={ann.body}>{notice.body}</p>
                  <Link className={ann.readMore} to="/announcements">Read more</Link>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/* HomeCommunityRulesCard */
const HeartIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
  </svg>
);

const LockIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const SparkleIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l1.912 5.813a2 2 0 0 0 1.272 1.272L21 12l-5.816 1.916a2 2 0 0 0-1.272 1.272L12 21l-1.912-5.812a2 2 0 0 0-1.272-1.272L3 12l5.816-1.915a2 2 0 0 0 1.272-1.272L12 3z" />
  </svg>
);

const BanIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
  </svg>
);

const FlagIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
    <line x1="4" y1="22" x2="4" y2="15" />
  </svg>
);

const ShieldCheckIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <polyline points="9 12 11 14 15 10" />
  </svg>
);

const AlertIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const COMMUNITY_RULES = [
  { Icon: HeartIcon, color: '#e879a0', title: 'Stay respectful', body: 'Treat everyone with respect. Harassment, threats, hate speech, and discriminatory language are not allowed and may result in suspension or a permanent ban.' },
  { Icon: LockIcon, color: '#38bdf8', title: 'Protect personal information', body: 'Keep personal contact details private. Do not request or share passwords, OTPs, payment credentials, identity documents, or private addresses during a session.' },
  { Icon: SparkleIcon, color: '#fbbf24', title: 'Be present, respect boundaries', body: 'Take part honestly. Either person can decline a topic or end a call. Payment does not entitle anyone to affection, personal details, or agreement to a particular request.' },
  { Icon: BanIcon, color: '#f87171', title: 'No explicit or sexual content', body: 'Explicit or sexual content is prohibited in every mode. A playful or romantic preference does not override this rule or anyone\'s boundaries. Safe Mode does not unlock prohibited content.' },
  { Icon: FlagIcon, color: '#fb923c', title: 'End, block, or report', body: 'You can end an uncomfortable call without explanation. Block unwanted contact or report suspected misconduct from the person\'s profile. Reports help the team assess what happened.' },
  { Icon: ShieldCheckIcon, color: '#34d399', title: 'Represent yourself honestly', body: 'Do not impersonate another person, use someone else\'s identity, or mislead people about the service you offer. A verification badge is not a guarantee of identity or safety.' },
  { Icon: AlertIcon, color: '#a78bfa', title: 'Recognize scams', body: 'Use Bloop\'s official payment and payout screens. Do not send money directly to another member, share payment credentials, or move private conversations off Bloop. End and report suspicious interactions.' },
];

export function HomeCommunityRulesCard() {
  const { darkMode: dm } = useTheme();
  const navigate = useNavigate();
  const [idx, setIdx] = useState(0);
  const touchRef = useRef({ x: 0, dragging: false, moved: false });
  const timerRef = useRef(null);

  const INTERVAL = 4500;
  const total = COMMUNITY_RULES.length;
  const rule = COMMUNITY_RULES[idx];

  const goTo = useCallback(i => {
    setIdx((i + total) % total);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setIdx(x => (x + 1) % total), INTERVAL);
  }, [total]);

  useEffect(() => {
    timerRef.current = setInterval(() => setIdx(x => (x + 1) % total), INTERVAL);
    return () => clearInterval(timerRef.current);
  }, [total]);

  const onTouchStart = e => {
    touchRef.current = { x: e.touches[0].clientX, dragging: true, moved: false };
    clearInterval(timerRef.current);
  };

  const onTouchEnd = e => {
    if (!touchRef.current.dragging) return;
    const dx = e.changedTouches[0].clientX - touchRef.current.x;
    touchRef.current.dragging = false;
    if (Math.abs(dx) > 36) goTo(dx < 0 ? idx + 1 : idx - 1);
  };

  return (
    <div
      style={{
        borderRadius: 18,
        overflow: 'hidden',
        position: 'relative',
        fontFamily: '"Inter", "SF Pro Text", sans-serif',
        background: dm ? '#0d0c1e' : '#ffffff',
        border: `1px solid ${dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'}`,
        boxShadow: dm ? `0 4px 24px rgba(0,0,0,0.4), 0 0 0 1px ${rule.color}12` : '0 2px 16px rgba(0,0,0,0.06)',
        userSelect: 'none',
        transition: 'box-shadow 0.5s ease',
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 14px',
          background: dm
            ? `linear-gradient(90deg, ${rule.color}18 0%, transparent 60%)`
            : `linear-gradient(90deg, ${rule.color}0e 0%, transparent 60%)`,
          transition: 'background 0.5s ease',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: -20,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 80,
            height: 80,
            borderRadius: '50%',
            background: `${rule.color}25`,
            filter: 'blur(28px)',
            pointerEvents: 'none',
            transition: 'background 0.5s ease',
          }}
        />

        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            flexShrink: 0,
            background: dm ? `${rule.color}20` : `${rule.color}16`,
            border: `1px solid ${dm ? `${rule.color}35` : `${rule.color}28`}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: `0 3px 12px ${rule.color}28`,
            transition: 'all 0.45s ease',
            position: 'relative',
            color: rule.color,
          }}
        >
          <rule.Icon />
        </div>

        <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: rule.color, opacity: 0.8 }}>
              Community Rules
            </span>
            <span style={{ fontSize: 9, color: dm ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.25)', fontWeight: 600 }}>
              {idx + 1}/{total}
            </span>
          </div>
          <div
            key={`title-${idx}`}
            style={{
              fontSize: 13.5,
              fontWeight: 800,
              letterSpacing: '-0.02em',
              lineHeight: 1.25,
              color: dm ? '#ffffff' : '#0a0820',
              fontFamily: '"Poppins", "SF Pro Display", sans-serif',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              animation: 'rcSlide 0.28s cubic-bezier(0.22,1,0.36,1) both',
            }}
          >
            {rule.title}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
          <button
            onClick={() => navigate('/community-rules')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 99,
              border: `1px solid ${rule.color}35`,
              background: `${rule.color}12`,
              color: rule.color,
              cursor: 'pointer',
              fontFamily: 'inherit',
              transition: 'background 0.2s',
            }}
            aria-label="View all community rules"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          <div style={{ display: 'flex', gap: 3 }}>
            {COMMUNITY_RULES.map((_, i) => (
              <button
                key={i}
                onClick={e => {
                  e.stopPropagation();
                  goTo(i);
                }}
                aria-label={`Rule ${i + 1}`}
                style={{
                  width: i === idx ? 14 : 5,
                  height: 5,
                  borderRadius: 99,
                  border: 'none',
                  cursor: 'pointer',
                  padding: 0,
                  background: i === idx ? rule.color : (dm ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)'),
                  transition: 'all 0.3s cubic-bezier(0.34,1.56,0.64,1)',
                }}
              />
            ))}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes rcSlide {
          from { opacity: 0; transform: translateX(8px); }
          to { opacity: 1; transform: none; }
        }
      `}</style>
    </div>
  );
}

/* HomeCommunityCard */
export default function HomeCommunityCard({ isEarner = false }) {
  const { darkMode: dm } = useTheme();
  const navigate = useNavigate();

  return (
    <>
      {isEarner && createPortal(
        <button
          onClick={() => navigate('/join-community')}
          aria-label="Open Community"
          style={{
            order: 3,
            zIndex: 1,
            padding: '14px 9px',
            borderRadius: '12px 0 0 12px',
            background: dm
              ? 'linear-gradient(160deg, #14532d 0%, #0a2e18 100%)'
              : 'linear-gradient(160deg, #16a34a 0%, #14532d 100%)',
            color: '#fff',
            border: '1px solid rgba(74,222,128,0.2)',
            borderRight: 'none',
            cursor: 'pointer',
            pointerEvents: 'auto',
            boxShadow: '-4px 0 20px rgba(22,163,74,0.45), inset 0 1px 0 rgba(255,255,255,0.1), 0 4px 10px rgba(0,0,0,0.22)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
          <span
            style={{
              writingMode: 'vertical-rl',
              textOrientation: 'mixed',
              fontSize: 9,
              fontWeight: 900,
              fontFamily: '"Poppins", "SF Pro Display", sans-serif',
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
            }}
          >
            Join Community
          </span>
        </button>,
        getSideTabsContainer()
      )}
    </>
  );
}

export function OnboardingSheet() {
  return null;
}

/* CommunityReminderSheet */
const REMINDERS_BEHAVIOUR = [
  {
    color: '#f43f5e',
    grad: 'linear-gradient(160deg,#2d0a14 0%, #0a0a14 100%)',
    label: 'Community standards',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
    title: 'Respect goes both ways.',
    body: 'Harassment, threats, and hate speech are not allowed. Serious or repeated violations may result in suspension or a permanent ban.',
  },
  {
    color: '#f97316',
    grad: 'linear-gradient(160deg, #2d1200 0%, #0a0a14 100%)',
    label: 'Reporting',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
      </svg>
    ),
    title: 'Reports help identify concerns.',
    body: 'Reports can flag an account for review and affect access to matching. A report is not, by itself, a finding that a rule was broken.',
  },
  {
    color: '#a78bfa',
    grad: 'linear-gradient(160deg, #1a0d3d 0%, #0a0a14 100%)',
    label: 'Stay Respectful',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    ),
    title: 'Help us understand what happened.',
    body: 'When reporting, describe the incident clearly. You can also block unwanted contact. Blocking and reporting are separate actions.',
  },
  {
    color: '#10b981',
    grad: 'linear-gradient(160deg, #052e1c 0%, #0a0a14 100%)',
    label: 'Respect',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
    ),
    title: 'Your boundaries matter.',
    body: 'Either person can decline a topic or end a call. Payment and conversation preferences do not override anyone\'s boundaries.',
  },
];

const REMINDERS_HOW_PAYER = [
  {
    color: '#6366f1',
    grad: 'linear-gradient(160deg, #1e1b4b 0%, #0a0a14 100%)',
    label: 'Calls',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
    ),
    title: 'Check the rate before connecting.',
    body: 'Choose audio or video on the Calls tab and review the coin rate. Availability varies, and either person can end the call.',
  },
  {
    color: '#06b6d4',
    grad: 'linear-gradient(160deg, #0c1a2e 0%, #0a0a14 100%)',
    label: 'Discover',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    ),
    title: 'Find someone to talk to.',
    body: 'Browse people available in Discover. Free-message limits apply; additional messages may require coins. A message or purchase does not guarantee a reply.',
  },
];

const REMINDERS_HOW_EARNER = [
  {
    color: '#10b981',
    grad: 'linear-gradient(160deg, #052e1c 0%, #0a0a14 100%)',
    label: 'Earning',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    ),
    title: 'Understand your matching and tier.',
    body: 'Ratings are one matching factor, alongside preferences and availability. Check My Tier for qualification progress and the earning rates that apply to you.',
  },
  {
    color: '#818cf8',
    grad: 'linear-gradient(160deg, #1e1b4b 0%, #0a0a14 100%)',
    label: 'Payouts',
    icon: (
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="2" y1="10" x2="22" y2="10" />
      </svg>
    ),
    title: 'Review your payout options.',
    body: 'Open Earnings to check eligible earnings, payout minimums, fees, tax deductions, and estimated arrival times. Verified KYC and account eligibility are required; holds may apply.',
  },
];

export function CommunityReminderSheet() {
  const isEarner = getIsEarner();
  const pool = [...REMINDERS_BEHAVIOUR, ...(isEarner ? REMINDERS_HOW_EARNER : REMINDERS_HOW_PAYER)];
  const [slide] = useState(() => pool[Math.floor(Math.random() * pool.length)]);
  const [visible, setVisible] = useState(false);
  const { data: profileData } = useProfileQuery();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!profileData) return;
    const today = new Date().toISOString().slice(0, 10);
    const last = profileData.last_reminded_at
      ? new Date(profileData.last_reminded_at).toISOString().slice(0, 10)
      : null;
    if (last !== today) setVisible(true);
  }, [profileData]);

  useEffect(() => {
    document.documentElement.dataset.reminderSheet = visible ? '1' : '0';
    return () => {
      document.documentElement.dataset.reminderSheet = '0';
    };
  }, [visible]);

  const dismiss = () => {
    setVisible(false);
    const today = new Date().toISOString().slice(0, 10);
    profileAPI.updateProfile({ last_reminded_at: today })
      .then(() => queryClient.setQueryData(PROFILE_QUERY_KEY, old => (old ? { ...old, last_reminded_at: today } : old)))
      .catch(() => {});
  };

  if (!visible) return null;

  return (
    <div
      onClick={dismiss}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10001,
        background: 'rgba(0,0,0,0.6)',
        backdropFilter: 'blur(12px) saturate(150%)',
        WebkitBackdropFilter: 'blur(12px) saturate(150%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px 16px',
        fontFamily: 'var(--font-body, "Inter", system-ui, sans-serif)',
      }}
    >
      <style>{`
        @keyframes crCardIn { from { opacity: 0; transform: scale(0.93) translateY(16px); } to { opacity: 1; transform: none; } }
        @keyframes crGlow2 { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }
      `}</style>

      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 400,
          borderRadius: 28,
          overflow: 'hidden',
          background: 'var(--bg-modal, var(--bg-card))',
          border: `1.5px solid ${slide.color}28`,
          boxShadow: `0 20px 56px rgba(0,0,0,0.4), 0 0 0 1px ${slide.color}14, 0 0 60px ${slide.color}0a`,
          animation: 'crCardIn 0.32s cubic-bezier(0.22,1,0.36,1) both',
          position: 'relative',
        }}
      >
        <div style={{ height: 3, background: `linear-gradient(90deg, ${slide.color}44, ${slide.color}, ${slide.color}44)` }} />

        <div style={{ padding: '28px 24px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', position: 'relative' }}>
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 200,
              height: 140,
              borderRadius: '50%',
              background: `radial-gradient(closest-side, ${slide.color}18, transparent)`,
              pointerEvents: 'none',
              animation: 'crGlow2 3.5s ease-in-out infinite',
            }}
          />

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              width: 68,
              height: 68,
              borderRadius: '50%',
              background: `${slide.color}10`,
              border: `1.5px solid ${slide.color}28`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: slide.color,
              boxShadow: `0 0 24px ${slide.color}20`,
              marginBottom: 14,
              flexShrink: 0,
            }}
          >
            {React.cloneElement(slide.icon, { width: 32, height: 32 })}
          </div>

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              fontSize: 10,
              fontWeight: 800,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: slide.color,
              background: `${slide.color}12`,
              border: `1px solid ${slide.color}24`,
              padding: '3px 11px',
              borderRadius: 99,
              marginBottom: 10,
            }}
          >
            {slide.label}
          </div>

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              fontSize: 19,
              fontWeight: 800,
              color: 'var(--text-primary)',
              letterSpacing: '-0.025em',
              lineHeight: 1.3,
              marginBottom: 10,
              maxWidth: 310,
            }}
          >
            {slide.title}
          </div>

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              fontSize: 13.5,
              lineHeight: 1.65,
              fontWeight: 400,
              color: 'var(--text-secondary)',
              maxWidth: 320,
              marginBottom: 24,
            }}
          >
            {slide.body}
          </div>

          <button
            type="button"
            onClick={dismiss}
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              padding: '14px',
              borderRadius: 14,
              border: 'none',
              background: `linear-gradient(135deg, ${slide.color} 0%, ${slide.color}cc 100%)`,
              color: '#fff',
              fontSize: 15,
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: `0 6px 20px ${slide.color}30`,
              letterSpacing: '-0.01em',
              fontFamily: 'inherit',
              transition: 'transform 0.12s ease, box-shadow 0.12s ease',
            }}
            onMouseDown={e => {
              e.currentTarget.style.transform = 'scale(0.97)';
              e.currentTarget.style.boxShadow = `0 2px 10px ${slide.color}20`;
            }}
            onMouseUp={e => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = `0 6px 20px ${slide.color}30`;
            }}
            onTouchEnd={e => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = `0 6px 20px ${slide.color}30`;
            }}
          >
            Got it
          </button>

          <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted, var(--text-secondary))', opacity: 0.6 }}>
            Tap outside to dismiss
          </div>
        </div>
      </div>
    </div>
  );
}
