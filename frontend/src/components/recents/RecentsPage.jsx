import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { useTheme } from '../../context/ThemeContext';
import { useCall } from '../../context/CallContext';
import { useBadges } from '../../context/BadgeContext';
import { callsAPI, friendsAPI } from '../../api';
import { useFollow } from '../../context/FollowContext';
import VoiceIntroPlayer from '../shared/VoiceIntroPlayer';
import { useTranslation } from 'react-i18next';
import UserAvatar from '../shared/UserAvatar';
import { useProfileQuery } from '../../hooks/useProfileQuery';
import { getSocket } from '../../utils/socketManager';
import useWindowWidth, { MOBILE_BREAKPOINT } from '../../hooks/useWindowWidth';
import { isEarnerGender } from '../../utils/genderAccent';

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return '—';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function formatDateHeader(dateStr) {
  const d = parseISO(dateStr);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'MMMM d, yyyy');
}

function groupByDate(calls) {
  const groups = {};
  calls.forEach(call => {
    const dateKey = call.endedAt ? call.endedAt.slice(0, 10) : call.startedAt?.slice(0, 10) || 'unknown';
    if (!groups[dateKey]) groups[dateKey] = [];
    groups[dateKey].push(call);
  });
  return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
}

function groupConsecutive(calls) {
  const result = [];
  for (const call of calls) {
    const last = result[result.length - 1];
    if (last && last.expertId === call.expertId) {
      last.callCount = (last.callCount || 1) + 1;
    } else {
      result.push({ ...call, callCount: 1 });
    }
  }
  return result;
}

/* ── Palette ──
   One colour per call type, used everywhere that type appears: pill, swipe
   reveal, action button, hint. Green is reserved exclusively for presence. */
const PALETTE = {
  audio:  { color: '#34d399', deep: '#059669', soft: 'rgba(52,211,153,0.14)',  line: 'rgba(52,211,153,0.38)',  label: 'Audio' },
  video:  { color: '#a78bfa', deep: '#7c3aed', soft: 'rgba(167,139,250,0.14)', line: 'rgba(167,139,250,0.38)', label: 'Video' },
  chat:   { color: '#38bdf8', deep: '#0284c7', soft: 'rgba(56,189,248,0.14)',  line: 'rgba(56,189,248,0.38)',  label: 'Chat' },
  missed: { color: '#fb923c', deep: '#c2410c', soft: 'rgba(251,146,60,0.14)',  line: 'rgba(251,146,60,0.38)',  label: 'Missed' },
};
function typeConfig(type) {
  return PALETTE[type] || PALETTE.audio;
}

/* ── Icons ──
   Single system, 24px grid, stroke 1.75, round caps/joins. Nothing filled.
   Every icon here is decorative — the button or span around it carries the
   accessible name, so the glyph itself is hidden from assistive tech. */
const ICON = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' };
// TODO: the HANDSET path data is very long and was only partly legible in the photo
// (starts "M15.8 13.3a1.6 1.6 0 0 1-1.9.35 10 10 0 0 1-2.3-.6 ..."). Replace with your original string.
const HANDSET = 'M15.8 13.3a1.6 1.6 0 0 1-1.9.35 10 10 0 0 1-2.3-.6 1.7 1.7 0 0 0-1.86 1.7 16.9 16.9 0 0 1-7.36-2.62 16.6 16.6 0 0 1-5-5.1A16.9 16.9 0 0 1 4.46 4.26 1.7 1.7 0 0 1 6.15 2.4h2.4a1.7 1.7 0 0 1 1.72 1.46c.1.7.27 1.38.52 2.03a1.4 1.4 0 0 1-.31 1.66l-1 .9a12.5 12.5 0 0 0 4.7 4.7l.9-1a1.4 1.4 0 0 1 1.66-.31c.65.25 1.33.42 2.03.52z';

function PhoneIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...ICON}>
      <path d={HANDSET} />
    </svg>
  );
}
function VideoIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...ICON}>
      <rect x="2" y="6" width="13.5" height="12" rx="3" />
      <path d="M15.5 10.6l4.6-2.65A1 1 0 0 1 21.6 8.8v6.4a1 1 0 0 1-1.5.86l-4.6-2.65z" />
    </svg>
  );
}
function ChatIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...ICON}>
      <path d="M20.5 13.4a2.6 2.6 0 0 1-2.6 2.6H8.4L4 19.7a.4.4 0 0 1-.65-.32V6.6A2.6 2.6 0 0 1 5.95 4h11.95a2.6 2.6 0 0 1 2.6 2.6z" />
    </svg>
  );
}

/* Missed / no answer — drawn from the reference: a handset resting on its
   cradle (an arch with flared ends) below, and above it an arrow that drops
   in, strikes and deflects back up and away. Unlike the rest of the set this
   one is filled, which is what the shape needs to hold together at pill size;
   it still takes its colour from `currentColor`. */
// TODO: the path data for this icon was too small/blurry to read exactly; the paths below are approximations.
function MissedCallIcon({ size = 16, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden focusable="false">
      <path
        d="M3.6 17.2A12 12 0 0 1 12 14c3.3 0 6.2 1.2 8.4 3.2.6.6.6 1.6 0 2.2l-1.6 1.6a1.6 1.6 0 0 1-2 .2l-1.9-1.3a1.6 1.6 0 0 1-.7-1.3v-1.2a10 10 0 0 0-4.4 0v1.2c0 .5-.3 1-.7 1.3l-1.9 1.3a1.6 1.6 0 0 1-2-.2L3.6 19.4a1.6 1.6 0 0 1 0-2.2z"
        fill={color}
      />
      <path
        d="M3.7 2.9L12 10.9 18.3 5.7"
        stroke={color}
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.82"
      />
    </svg>
  );
}

/* Direction glyphs: the handset is tilted and the arrow is given real room
   so the pair still reads at 12px. Incoming tilts down-left, outgoing up-right. */
// TODO: the handset path data in both direction icons was only partly legible; approximations below.
function IncomingCallDirectionIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...ICON} strokeWidth="2">
      <path d={HANDSET} />
      <path d="M20.4 3.6L15.2 8.8" />
      <polyline points="15.8 3.6 15.8 8.2 20.4 8.2" />
    </svg>
  );
}
function OutgoingCallDirectionIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...ICON} strokeWidth="2">
      <path d={HANDSET} />
      <path d="M15.5 8.2L21 3" />
      <polyline points="21.7 7.6 21 3 16.4 3" />
    </svg>
  );
}
function BellIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...ICON}>
      <path d="M18 8.6a6 6 0 0 0-12 0c0 6.4-2.4 8.4-2.4 8.4h16.8S18 15 18 8.6" />
      <path d="M13.7 20.4a2 2 0 0 1-3.4 0" />
    </svg>
  );
}

function CallTypeIcon({ type, size = 14, missed = false }) {
  if (missed) return <MissedCallIcon size={size} color="#ef4444" />;
  if (type === 'video') return <VideoIcon size={size} />;
  if (type === 'chat') return <ChatIcon size={size} />;
  return <PhoneIcon size={size} />;
}

/* ── Skeleton ── */
function SkeletonRow({ darkMode, isLast }) {
  const s1 = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
  const s2 = darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)';
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px',
      borderBottom: isLast ? 'none' : `1px solid ${darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'}`,
    }}>
      {/* backgroundColor (not the `background` shorthand) — the shorthand would
          wipe out the shimmer gradient set by .rc-shimmer */}
      <div className="rc-shimmer" style={{ width: 50, height: 50, borderRadius: '50%', backgroundColor: s1, flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        <div className="rc-shimmer" style={{ height: 13, width: '42%', borderRadius: 6, backgroundColor: s1, marginBottom: 8 }} />
        <div className="rc-shimmer" style={{ height: 10, width: '28%', borderRadius: 5, backgroundColor: s2 }} />
      </div>
      <div className="rc-shimmer" style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: s2, flexShrink: 0 }} />
    </div>
  );
}

/* ── Main row ── */
const SwipeableCallRow = React.memo(function SwipeableCallRow({
  call, idx, last, darkMode, isEarner,
  friendedIds, cancelledFriendIds, setFriendedIds, setCancelledFriendIds, setInviteToast, initiateCall,
}) {
  const callCount = call.callCount || 1;
  const [tx, setTx] = useState(0);
  const [swipeHint, setSwipeHint] = useState(() => idx === 0 && !localStorage.getItem('bloop_swipe_hint_seen'));
  const isDragging = useRef(false);
  const startX = useRef(0);
  const txRef = useRef(0);
  const THRESHOLD = 80;

  useEffect(() => {
    if (idx !== 0) return;
    if (localStorage.getItem('bloop_swipe_hint_seen')) return;
    let cancelled = false;
    const run = async () => {
      await new Promise(r => setTimeout(r, 600)); if (cancelled) return;
      setTx(65);
      await new Promise(r => setTimeout(r, 500)); if (cancelled) return;
      setTx(0);
      await new Promise(r => setTimeout(r, 300)); if (cancelled) return;
      setTx(-65);
      await new Promise(r => setTimeout(r, 500)); if (cancelled) return;
      setTx(0);
      await new Promise(r => setTimeout(r, 400)); if (cancelled) return;
      setSwipeHint(false);
      localStorage.setItem('bloop_swipe_hint_seen', '1');
    };
    run();
    return () => { cancelled = true; setTx(0); };
  }, [idx]);

  const callType = (call.callType || 'audio').toLowerCase();
  const tc = typeConfig(callType);
  const peerId = call.expertId;
  const peerAvatar = call.expertAvatar;
  const canCall = !!call.expertIsOnline;
  const isBusy = call.expertStatus === 'busy';
  const answered = (call.durationSeconds || 0) > 0;
  const timeLabel = call.startedAt || call.endedAt ? format(parseISO(call.startedAt || call.endedAt), 'h:mm a') : '';
  const isDemo = String(peerId).startsWith('demo-');

  const placeCall = useCallback((kind) => {
    if (isDemo || !peerId) return;
    initiateCall(
      { id: peerId, name: call.expertName, profile_picture: peerAvatar },
      kind,
      isEarner ? 'earner_free' : 'normal',
      isEarner ? { maxDurationSecs: 300 } : undefined,
    );
  }, [isDemo, peerId, call.expertName, peerAvatar, isEarner, initiateCall]);

  const canInvite = !canCall && isEarner && !isDemo && !!peerId;
  const sendInvite = useCallback(async () => {
    if (!canInvite) return;
    try { await callsAPI.invitePayer(peerId); setInviteToast(`Invite sent to ${call.expertName}!`); }
    catch { setInviteToast('Could not send invite'); }
    setTimeout(() => setInviteToast(null), 3000);
  }, [canInvite, peerId, call.expertName, setInviteToast]);

  const onPointerDown = e => { isDragging.current = true; startX.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); };
  const onPointerMove = e => {
    if (!isDragging.current) return;
    const c = Math.max(-140, Math.min(140, e.clientX - startX.current));
    txRef.current = c; setTx(c);
  };
  const onPointerUp = () => {
    isDragging.current = false;
    const cur = txRef.current; txRef.current = 0; setTx(0);
    if (Math.abs(cur) < 8) return;                 // tap, handled by the strip below
    if (Math.abs(cur) < THRESHOLD) return;         // not far enough to commit
    if (!canCall) {
      // Offline: there is nothing to connect to, so either direction invites.
      sendInvite();
    } else if (cur >= THRESHOLD) {
      placeCall('audio');
    } else {
      placeCall('video');
    }
  };
  const onPointerCancel = () => { isDragging.current = false; txRef.current = 0; setTx(0); };

  // audioPct: positive when swiping RIGHT (tx > 0) → reveals phone on left
  // videoPct: positive when swiping LEFT (tx < 0) → reveals camera on right
  const audioPct = Math.min(1, Math.max(0, tx / THRESHOLD));
  const videoPct = Math.min(1, Math.max(0, -tx / THRESHOLD));

  const border = darkMode ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.06)';
  const text = darkMode ? '#f4f4ff' : '#0d0d16';
  const sub = darkMode ? 'rgba(236,236,252,0.62)' : 'rgba(15,15,26,0.6)';
  const faint = darkMode ? 'rgba(236,236,252,0.44)' : 'rgba(15,15,26,0.46)';
  const { isFollowing, toggleFollow } = useFollow();
  const { t } = useTranslation();
  const isFav = !!peerId && isFollowing(peerId);

  // Offline rows have nothing to connect to, so both directions reveal Invite.
  const reveals = canCall
    ? [
        { side: 'left',  pct: audioPct, p: PALETTE.audio, Icon: PhoneIcon, label: 'Audio' },
        { side: 'right', pct: videoPct, p: PALETTE.video, Icon: VideoIcon, label: 'Video' },
      ]
    : [
        { side: 'left',  pct: audioPct, p: PALETTE.missed, Icon: BellIcon, label: 'Invite' },
        { side: 'right', pct: videoPct, p: PALETTE.missed, Icon: BellIcon, label: 'Invite' },
      ];

  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderBottom: last ? 'none' : `1px solid ${border}` }}>
      {reveals.map(({ side, pct, p, Icon, label }) => {
        const isLeft = side === 'left';
        return (
          <div
            key={side}
            style={{
              position: 'absolute', top: 0, bottom: 0, width: '50%',
              display: 'flex', alignItems: 'center', gap: 10,
              justifyContent: isLeft ? 'flex-start' : 'flex-end',
              paddingLeft: isLeft ? 22 : 0, paddingRight: isLeft ? 0 : 22,
              flexDirection: isLeft ? 'row' : 'row-reverse',
              background: `linear-gradient(${isLeft ? '90deg' : '270deg'}, ${p.soft} 0%, transparent 100%)`,
              opacity: pct, pointerEvents: 'none',
              [isLeft ? 'left' : 'right']: 0,
            }}
          >
            <div style={{
              width: 42, height: 42, borderRadius: '50%', flexShrink: 0,
              background: p.soft, border: `1.5px solid ${p.line}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: p.color, transform: `scale(${0.65 + pct * 0.35})`,
              transition: 'transform 0.05s',
            }}>
              <Icon size={18} />
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 650, color: p.color, letterSpacing: '-0.01em' }}>
              {label}
            </span>
          </div>
        );
      })}

      {/* Row content */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        style={{
          display: 'flex', alignItems: 'center', gap: 14, padding: '13px 16px',
          transform: `translateX(${tx}px)`,
          transition: isDragging.current ? 'none' : 'transform 0.38s cubic-bezier(0.16,1,0.3,1)',
          touchAction: 'pan-y', cursor: 'grab', userSelect: 'none',
          position: 'relative', zIndex: 1,
          background: 'transparent',
        }}
      >
        {/* Avatar stack */}
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <div style={{
            width: 50, height: 50, borderRadius: '50%', overflow: 'hidden',
            border: `2px solid ${isBusy ? 'rgba(245,158,11,0.6)' : canCall ? 'rgba(34,197,94,0.6)' : (darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.11)')}`,
            boxShadow: isBusy ? '0 0 0 3px rgba(245,158,11,0.15)' : canCall ? '0 0 0 3px rgba(34,197,94,0.15)' : 'none',
            transition: 'border-color 0.25s, box-shadow 0.25s',
            flexShrink: 0,
          }}>
            <UserAvatar
              user={{ name: call.expertName, profile_picture: call.expertAvatar, gender: call.expertGender || 'female' }}
              size={46}
            />
          </div>
          {/* Status dot bottom-right */}
          <span
            title={isBusy ? 'On a call' : canCall ? 'Online' : 'Offline'}
            style={{
              position: 'absolute', bottom: 1, right: 1,
              width: 12, height: 12, borderRadius: '50%',
              border: `2px solid ${darkMode ? '#1c1c3a' : '#ffffff'}`,
              background: isBusy ? '#f59e0b' : canCall ? '#22c55e' : (darkMode ? 'rgba(255,255,255,0.2)' : '#cbd0da'),
              boxShadow: isBusy ? '0 0 6px rgba(245,158,11,0.65)' : canCall ? '0 0 6px rgba(34,197,94,0.65)' : 'none',
              transition: 'background 0.25s',
            }}
          />
        </div>

        {/* Name + meta */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* gap 2 keeps the heart and friend glyphs reading as one pair; the
              buttons' own horizontal padding supplies the optical spacing. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginBottom: 3 }}>
            <span style={{
              fontSize: 15, fontWeight: 650, color: text,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              letterSpacing: '-0.015em', marginRight: 5,
            }}>
              {call.expertName || 'Unknown'}
            </span>
            {/* Heart inline with name */}
            {!isDemo && peerId && (
              <button
                onClick={e => { e.stopPropagation(); toggleFollow(peerId); }}
                aria-label={isFav ? t('follow.following') : t('follow.follow')}
                aria-pressed={isFav}
                title={isFav ? t('follow.following') : t('follow.follow')}
                onPointerDown={e => e.stopPropagation()}
                style={{
                  background: 'none', border: 'none', padding: '8px 4px',
                  cursor: 'pointer', flexShrink: 0, lineHeight: 0,
                  color: isFav ? '#fb7185' : (darkMode ? 'rgba(244,244,255,0.5)' : 'rgba(13,13,22,0.42)'),
                  transition: 'color 0.18s',
                }}
                onMouseEnter={e => { e.currentTarget.style.color = '#fb7185'; }}
                onMouseLeave={e => { e.currentTarget.style.color = isFav ? '#fb7185' : (darkMode ? 'rgba(244,244,255,0.5)' : 'rgba(13,13,22,0.42)'); }}
              >
                <svg width={15} height={15} viewBox="0 0 24 24" {...ICON} fill={isFav ? 'currentColor' : 'none'}>
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
              </button>
            )}
            {!isDemo && call.expertVoiceIntroUrl && (
              <span onPointerDown={e => e.stopPropagation()} style={{ flexShrink: 0, margin: '0 2px' }}>
                <VoiceIntroPlayer src={call.expertVoiceIntroUrl} durationSec={call.expertVoiceIntroDurationSec} compact />
              </span>
            )}
            {/* Add friend / friend status inline */}
            {!isDemo && (() => {
              // Sets are keyed by String(id) everywhere — API ids arrive as both
              // numbers and strings depending on endpoint.
              const pid = String(peerId);
              const effectiveStatus = friendedIds.has(pid) ? 'accepted' : cancelledFriendIds.has(pid) ? null : call.friendStatus;
              if (effectiveStatus === 'accepted') return (
                <span title="Friends" aria-label="Friends" role="img" style={{ flexShrink: 0, lineHeight: 0, color: darkMode ? '#67e8a4' : '#059669' }}>
                  <svg width={15} height={15} viewBox="0 0 24 24" {...ICON}>
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <polyline points="16 11 18 13 22 9" />
                  </svg>
                </span>
              );
              if (effectiveStatus === 'pending') return (
                <button
                  aria-label="Cancel friend request"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={async e => {
                    e.stopPropagation();
                    try {
                      const res = await friendsAPI.getSentRequests();
                      const req = res.data?.find?.(r => String(r.receiverId) === String(peerId) || String(r.receiver?.id) === String(peerId));
                      if (req) await friendsAPI.cancelRequest(req.id || req.requestId);
                      setCancelledFriendIds(prev => new Set([...prev, pid]));
                      setInviteToast('Friend request cancelled');
                    } catch { setInviteToast('Could not cancel request'); }
                    setTimeout(() => setInviteToast(null), 3000);
                  }}
                  style={{
                    background: 'none', border: 'none', padding: '8px 4px',
                    cursor: 'pointer', flexShrink: 0, lineHeight: 0,
                    color: darkMode ? '#fbbf24' : '#b45309', transition: 'color 0.18s',
                  }}
                >
                  <svg width={15} height={15} viewBox="0 0 24 24" {...ICON}>
                    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                  </svg>
                </button>
              );
              return (
                <button
                  onClick={async e => {
                    e.stopPropagation();
                    try {
                      await friendsAPI.sendRequest(peerId);
                      setFriendedIds(prev => new Set([...prev, pid]));
                      setInviteToast(`Friend request sent to ${call.expertName}!`);
                    } catch { setInviteToast('Could not send friend request'); }
                    setTimeout(() => setInviteToast(null), 3000);
                  }}
                  aria-label={`Add ${call.expertName} as friend`}
                  title="Add friend"
                  onPointerDown={e => e.stopPropagation()}
                  style={{
                    background: 'none', border: 'none', padding: '8px 4px',
                    cursor: 'pointer', flexShrink: 0, lineHeight: 0,
                    // Matches the heart's resting weight so the two read as a
                    // pair; colour is reserved for the resulting *state*
                    // (pending = amber, friends = emerald).
                    color: darkMode ? 'rgba(244,244,255,0.5)' : 'rgba(13,13,22,0.42)',
                    transition: 'color 0.18s',
                  }}
                  onMouseEnter={e => { e.currentTarget.style.color = darkMode ? '#818cf8' : '#4f46e5'; }}
                  onMouseLeave={e => { e.currentTarget.style.color = darkMode ? 'rgba(244,244,255,0.5)' : 'rgba(13,13,22,0.42)'; }}
                >
                  <svg width={15} height={15} viewBox="0 0 24 24" {...ICON}>
                    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="8.5" cy="7" r="4" />
                    <line x1="20" y1="8" x2="20" y2="14" />
                    <line x1="23" y1="11" x2="17" y2="11" />
                  </svg>
                </button>
              );
            })()}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            {/* Direction is metadata, not an action — kept neutral so colour
                stays reserved for call type and presence. */}
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              fontSize: 11.5, fontWeight: 600, color: sub, letterSpacing: '-0.005em',
            }}>
              <span style={{ lineHeight: 0, color: answered ? tc.color : PALETTE.missed.color }}>
                {isEarner ? <IncomingCallDirectionIcon size={13} /> : <OutgoingCallDirectionIcon size={13} />}
              </span>
              {isEarner ? 'Incoming' : 'Outgoing'}
            </span>
            {callCount > 1 && (
              <span style={{
                fontSize: 10.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                color: darkMode ? tc.color : tc.deep,
              }}>×{callCount}</span>
            )}
            <span style={{ width: 2.5, height: 2.5, borderRadius: '50%', background: faint, flexShrink: 0 }} />
            <span style={{ fontSize: 11.5, color: faint, fontVariantNumeric: 'tabular-nums' }}>{timeLabel}</span>
          </div>
        </div>

        {/* Actions — one labelled primary per row.
            Online → Connect. Offline → Invite. The outcome of the *last* call
            (duration / no answer) is history, not an action, so it no longer
            competes here. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
          {isBusy ? (
            <span
              title={`${call.expertName} is on a call`}
              style={{
                width: 26, height: 26, borderRadius: '50%',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                background: darkMode ? 'rgba(245,158,11,0.15)' : 'rgba(245,158,11,0.09)',
                border: `1px solid ${darkMode ? 'rgba(245,158,11,0.35)' : 'rgba(245,158,11,0.3)'}`,
                color: darkMode ? '#fbbf24' : '#b45309',
                flexShrink: 0,
              }}
            >
              <PhoneIcon size={12} />
            </span>
          ) : canCall ? (() => {
            const kind = callType === 'video' ? 'video' : 'audio';
            const pal = PALETTE[kind];
            return (
              <button
                onClick={e => { e.stopPropagation(); placeCall(kind); }}
                onPointerDown={e => e.stopPropagation()}
                aria-label={`${kind === 'video' ? 'Video' : 'Audio'} call ${call.expertName}`}
                title={kind === 'video' ? 'Video call' : 'Audio call'}
                style={{
                  width: 40, height: 40, borderRadius: '50%', border: 'none', padding: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: `linear-gradient(135deg, ${pal.deep}, ${pal.color})`,
                  color: '#fff', cursor: 'pointer', flexShrink: 0,
                  boxShadow: `0 4px 14px ${pal.soft.replace('0.14', '0.4')}`,
                  transition: 'transform 0.16s cubic-bezier(0.34,1.56,0.64,1)',
                }}
                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; }}
              >
                {kind === 'video' ? <VideoIcon size={17} /> : <PhoneIcon size={16} />}
              </button>
            );
          })() : (
            /* Offline: state first, action second. The bell is the affordance —
               tapping (or swiping either way) sends the invite. Earners can't
               invite, so for them this is a plain status chip. */
            <button
              onClick={e => { e.stopPropagation(); sendInvite(); }}
              onPointerDown={e => e.stopPropagation()}
              disabled={!canInvite}
              aria-label={canInvite ? `${call.expertName} is offline — invite them to call` : `${call.expertName} is offline`}
              style={{
                height: 26, display: 'inline-flex', alignItems: 'center', gap: 4,
                background: darkMode ? 'rgba(251,146,60,0.15)' : 'rgba(194,65,12,0.09)',
                border: `1px solid ${darkMode ? 'rgba(251,146,60,0.35)' : 'rgba(194,65,12,0.22)'}`,
                color: darkMode ? PALETTE.missed.color : PALETTE.missed.deep,
                cursor: canInvite ? 'pointer' : 'default',
                fontFamily: 'inherit', fontSize: 11, fontWeight: 650, letterSpacing: '-0.005em',
                borderRadius: 99, padding: '0 9px 0 7px', flexShrink: 0,
                transition: 'transform 0.165s cubic-bezier(0.34,1.56,0.64,1), background 0.165s',
              }}
              onMouseEnter={e => {
                if (!canInvite) return;
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.background = PALETTE.missed.soft;
              }}
              onMouseLeave={e => {
                if (!canInvite) return;
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.background = darkMode ? 'rgba(251,146,60,0.15)' : 'rgba(194,65,12,0.09)';
              }}
            >
              <BellIcon size={12} />
              Offline
            </button>
          )}
        </div>
      </div>

      {/* One-time swipe hint */}
      {swipeHint && (
        <div style={{
          position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          pointerEvents: 'none', zIndex: 10,
          animation: 'rc-fadein 0.4s ease',
        }}>
          <span style={{
            fontSize: 11.5, fontWeight: 600, letterSpacing: '0.02em',
            color: 'rgba(255,255,255,0.92)',
            background: 'rgba(8,8,20,0.72)',
            borderRadius: 20, padding: '6px 16px',
            backdropFilter: 'blur(14px) saturate(180%)',
            border: '1px solid rgba(255,255,255,0.12)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
            display: 'flex', alignItems: 'center', gap: 9,
          }}>
            <span style={{ color: PALETTE.video.color, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              ← <VideoIcon size={13} /> Video
            </span>
            <span style={{ width: 3, height: 3, borderRadius: '50%', background: 'rgba(255,255,255,0.3)' }} />
            <span style={{ color: PALETTE.audio.color, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Audio <PhoneIcon size={13} /> →
            </span>
          </span>
        </div>
      )}
    </div>
  );
});

export default function RecentsPage() {
  const { darkMode } = useTheme();
  const { initiateCall } = useCall();
  const navigate = useNavigate();

  const { data: profile } = useProfileQuery();
  const isEarner = isEarnerGender(profile?.gender);

  const [calls, setCalls]                     = useState([]);
  const [loading, setLoading]                 = useState(true);
  const [onlineOnly, setOnlineOnly]           = useState(false);
  const [callMode, setCallMode]               = useState('all');
  const [error, setError]                     = useState('');
  const [inviteToast, setInviteToast]         = useState(null);
  const [friendedIds, setFriendedIds]         = useState(new Set());
  const [cancelledFriendIds, setCancelledFriendIds] = useState(new Set());
  const windowWidth = useWindowWidth();

  const { markRecentsSeen } = useBadges();

  const fetchHistory = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await callsAPI.getHistory(50);
      setCalls(res.data?.calls || []);
    } catch { setError('Could not load call history.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);
  useEffect(() => { markRecentsSeen(); }, [markRecentsSeen]);

  // Blocking (here or in another tab) hides that user's rows immediately.
  useEffect(() => {
    const onBlock = ({ userId, blocked } = {}) => {
      if (!blocked || !userId) return;
      const id = String(userId);
      setCalls(prev => prev.filter(c => String(c.expertId ?? '') !== id && String(c.other_user?.id ?? '') !== id));
    };
    let sock = null;
    const attach = () => { sock?.off('block:changed', onBlock); sock = getSocket(); sock?.on('block:changed', onBlock); };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => { sock?.off('block:changed', onBlock); window.removeEventListener('bloop:socket-connected', attach); };
  }, []);

  useEffect(() => {
    const onEnded = () => { fetchHistory({ silent: true }); markRecentsSeen(); };
    window.addEventListener('bloop:call-ended', onEnded);
    return () => window.removeEventListener('bloop:call-ended', onEnded);
  }, [fetchHistory, markRecentsSeen]);

  useEffect(() => {
    const handler = ({ userId, status }) => {
      setCalls(prev => prev.map(c =>
        c.expertId === userId ? { ...c, expertIsOnline: status === 'online' || status === 'busy', expertStatus: status } : c
      ));
    };
    let sock = getSocket();
    const attach = () => {
      sock?.off('user_status_change', handler);
      sock = getSocket();
      sock?.on('user_status_change', handler);
    };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => { sock?.off('user_status_change', handler); window.removeEventListener('bloop:socket-connected', attach); };
  }, []);

  const isDesktop = windowWidth >= MOBILE_BREAKPOINT;

  const filtered = useMemo(() => calls.filter(call => {
    const matchesOnline = onlineOnly ? (!!call.expertIsOnline && call.expertStatus !== 'busy') : true;
    const type = (call.callType || 'audio').toLowerCase();
    const matchesMode = callMode === 'all' ? true : type === callMode;
    return matchesOnline && matchesMode;
  }), [calls, onlineOnly, callMode]);

  const groups = useMemo(() => groupByDate(filtered), [filtered]);

  // Card is opaque and a clear step lighter than the page. The old translucent
  // card let the near-black page bleed through, which is what read as "dim".
  const bg     = darkMode ? '#0a0a16' : '#eef1f6';
  const card   = darkMode ? '#1c1c3a' : '#ffffff';
  const text   = darkMode ? '#f4f4ff' : '#0d0d16';
  const sub    = darkMode ? 'rgba(236,236,252,0.62)' : 'rgba(15,15,26,0.6)';
  const border = darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';

  const TABS = [
    { key: 'all',   label: 'All',   Icon: null },
    { key: 'audio', label: 'Audio', Icon: PhoneIcon },
    { key: 'video', label: 'Video', Icon: VideoIcon },
  ];

  return (
    <>
      <style>{`
        @keyframes rc-shimmer { 100% { background-position: 200% 0; } }
        @keyframes rc-fadein { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
        .rc-shimmer {
          background-image: linear-gradient(90deg,
            transparent 0%,
            ${darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.75)'} 50%,
            transparent 100%);
          background-size: 200% 100%;
          background-repeat: no-repeat;
          animation: rc-shimmer 1.4s linear infinite;
        }
        .rc-row { animation: rc-fadein 0.28s ease both; }
        @media (prefers-reduced-motion: reduce) {
          .rc-shimmer, .rc-row { animation: none; }
        }
      `}</style>

      <div style={{ minHeight: isDesktop ? '100vh' : 'calc(100vh - 64px)', background: bg, fontFamily: 'var(--font-body)' }}>

        {/* ── Header ── */}
        <div style={{
          background: darkMode ? 'rgba(10,10,22,0.86)' : 'rgba(238,241,246,0.86)',
          borderBottom: `1px solid ${border}`,
          backdropFilter: 'blur(28px)', WebkitBackdropFilter: 'blur(28px)',
          position: 'sticky', top: 0, zIndex: 20,
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '10px 14px',
            maxWidth: isDesktop ? 980 : 680, margin: '0 auto',
          }}>
            {/* Segmented control */}
            <div style={{
              flex: 1, display: 'flex',
              background: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
              borderRadius: 10, padding: 2, gap: 1,
            }}>
              {TABS.map(({ key, label, Icon }) => {
                const active = callMode === key;
                const accent = key === 'all' ? null : PALETTE[key];
                return (
                  <button
                    key={key}
                    aria-pressed={active}
                    onClick={() => setCallMode(key)}
                    style={{
                      flex: 1, padding: '7px 0', borderRadius: 8, border: 'none',
                      cursor: 'pointer', outline: 'none', userSelect: 'none',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                      fontFamily: 'inherit', fontSize: 12, fontWeight: active ? 650 : 500,
                      transition: 'all 0.165s',
                      color: active
                        ? (accent ? (darkMode ? accent.color : accent.deep) : text)
                        : sub,
                      background: active
                        ? (darkMode ? 'rgba(255,255,255,0.1)' : '#ffffff')
                        : 'transparent',
                      boxShadow: active
                        ? (darkMode ? '0 1px 4px rgba(0,0,0,0.45)' : '0 1px 4px rgba(0,0,0,0.1)')
                        : 'none',
                    }}
                  >
                    {Icon && <Icon size={13} />}
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Online toggle — independent of type tabs */}
            <button
              role="switch"
              aria-checked={onlineOnly}
              onClick={() => setOnlineOnly(v => !v)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                padding: '7px 11px 7px 9px', borderRadius: 10,
                border: `1px solid ${onlineOnly ? 'rgba(34,197,94,0.4)' : 'transparent'}`,
                cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 600,
                background: onlineOnly
                  ? (darkMode ? 'rgba(34,197,94,0.16)' : 'rgba(34,197,94,0.1)')
                  : (darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                color: onlineOnly ? (darkMode ? '#4ade80' : '#047857') : sub,
                transition: 'all 0.185s',
              }}
            >
              <span style={{
                width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
                background: onlineOnly ? '#22c55e' : (darkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.26)'),
                boxShadow: onlineOnly ? '0 0 6px rgba(34,197,94,0.7)' : 'none',
                transition: 'all 0.185s',
              }} />
              Online
            </button>

            <button
              onClick={() => navigate(-1)}
              aria-label="Close call history"
              style={{
                width: 34, height: 34, borderRadius: 10, flexShrink: 0,
                background: darkMode ? 'rgba(239,68,68,0.12)' : 'rgba(239,68,68,0.08)',
                border: `1px solid ${darkMode ? 'rgba(239,68,68,0.3)' : 'rgba(239,68,68,0.2)'}`,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#ef4444',
                transition: 'background 0.14s',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = darkMode ? 'rgba(239,68,68,0.22)' : 'rgba(239,68,68,0.15)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = darkMode ? 'rgba(239,68,68,0.12)' : 'rgba(239,68,68,0.08)'; }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" {...ICON} strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          {/* Swipe instruction line */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
            padding: '5px 16px 6px',
            borderBottom: `1px solid ${border}`,
          }}>
            <span style={{ fontSize: 10.5, fontWeight: 600, color: PALETTE.video.color, letterSpacing: '0.01em', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              ← <VideoIcon size={12} /> Video
            </span>
            <span style={{ width: 2.5, height: 2.5, borderRadius: '50%', background: sub, opacity: 0.4 }} />
            <span style={{ fontSize: 10.5, fontWeight: 500, color: sub, letterSpacing: '0.01em', opacity: 0.4 }}>swipe to call</span>
            <span style={{ width: 2.5, height: 2.5, borderRadius: '50%', background: sub, opacity: 0.4 }} />
            <span style={{ fontSize: 10.5, fontWeight: 600, color: PALETTE.audio.color, letterSpacing: '0.01em', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Audio <PhoneIcon size={12} /> →
            </span>
          </div>
        </div>

        {/* ── Content ── */}
        <div style={{ padding: '8px 0 96px', maxWidth: isDesktop ? 980 : 680, margin: '0 auto' }}>

          {/* Loading */}
          {loading && (
            <div style={{
              margin: '16px 16px 0', borderRadius: 20, overflow: 'hidden', background: card,
              border: `1px solid ${darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.06)'}`,
              boxShadow: darkMode ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 10px 32px rgba(0,0,0,0.5)' : '0 4px 18px rgba(15,23,42,0.08)',
            }}>
              {[0, 1, 2, 3].map(i => <SkeletonRow key={i} darkMode={darkMode} isLast={i === 3} />)}
            </div>
          )}

          {/* Error */}
          {!loading && error && (
            <div style={{ textAlign: 'center', padding: '80px 24px' }}>
              <div style={{
                width: 64, height: 64, borderRadius: 20, margin: '0 auto 18px',
                background: 'rgba(239,68,68,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: '1px solid rgba(239,68,68,0.2)',
              }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden focusable="false" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </div>
              <p style={{ color: '#ef4444', fontWeight: 700, fontSize: 15, marginBottom: 6 }}>Something went wrong</p>
              <p style={{ color: sub, fontSize: 13, marginBottom: 22 }}>{error}</p>
              <button onClick={fetchHistory} style={{
                padding: '10px 24px', borderRadius: 12,
                background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                color: '#fff', border: 'none', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(99,102,241,0.4)',
              }}>
                Try again
              </button>
            </div>
          )}

          {/* Empty */}
          {!loading && !error && groups.length === 0 && (
            <div style={{ textAlign: 'center', padding: '88px 32px' }}>
              <div style={{
                width: 80, height: 80, borderRadius: 28, margin: '0 auto 24px',
                background: darkMode ? 'rgba(99,102,241,0.1)' : 'rgba(99,102,241,0.07)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: `1px solid ${darkMode ? 'rgba(99,102,241,0.2)' : 'rgba(99,102,241,0.13)'}`,
              }}>
                <PhoneIcon size={34} />
              </div>
              <p style={{ color: text, fontWeight: 800, fontSize: 16, marginBottom: 8, fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>
                {onlineOnly ? 'No online contacts' : callMode === 'video' ? 'No video calls yet' : callMode === 'audio' ? 'No audio calls yet' : 'No recent calls'}
              </p>
              <p style={{ color: sub, fontSize: 13, lineHeight: 1.6, maxWidth: 240, margin: '0 auto' }}>
                {onlineOnly ? 'Turn off Online to see your full history' : 'Your calls will appear here after your first conversation'}
              </p>
            </div>
          )}

          {/* Groups */}
          {groups.map(([dateKey, groupCalls], gi) => (
            <div key={dateKey} style={{ marginBottom: 6 }}>
              {/* Date header */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 8px',
                position: 'sticky', top: 48, zIndex: 5,
                background: `linear-gradient(to bottom, ${bg} 70%, transparent)`,
              }}>
                <span style={{
                  fontSize: 10.5, fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase',
                  whiteSpace: 'nowrap', flexShrink: 0, color: sub,
                }}>
                  {formatDateHeader(dateKey)}
                </span>
                <div style={{ flex: 1, height: 1, background: border }} />
              </div>

              {/* Card container */}
              <div style={{
                margin: '0 14px',
                borderRadius: 20,
                overflow: 'hidden',
                background: card,
                border: `1px solid ${darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.06)'}`,
                boxShadow: darkMode
                  // Top inner highlight gives the card a lit edge instead of
                  // letting it dissolve into the page.
                  ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 10px 32px rgba(0,0,0,0.5)'
                  : '0 4px 18px rgba(15,23,42,0.08), 0 1px 3px rgba(15,23,42,0.05)',
              }}>
                {groupConsecutive(groupCalls).map((call, idx, arr) => (
                  <div key={call.callId || idx} className="rc-row" style={{ animationDelay: `${idx * 40}ms` }}>
                    <SwipeableCallRow
                      call={call}
                      idx={gi === 0 ? idx : 99}
                      last={idx === arr.length - 1}
                      darkMode={darkMode}
                      isEarner={isEarner}
                      friendedIds={friendedIds}
                      cancelledFriendIds={cancelledFriendIds}
                      setFriendedIds={setFriendedIds}
                      setCancelledFriendIds={setCancelledFriendIds}
                      setInviteToast={setInviteToast}
                      initiateCall={initiateCall}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Toast */}
      {inviteToast && (
        <>
          <style>{`@keyframes bloop-toast-in{from{opacity:0;transform:translateX(-50%) translateY(12px) scale(0.92)}to{opacity:1;transform:translateX(-50%) translateY(0) scale(1)}}`}</style>
          <div style={{
            position: 'fixed', bottom: 92, left: '50%', transform: 'translateX(-50%)',
            background: 'rgba(10,12,20,0.88)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 18, padding: '12px 18px 12px 14px', zIndex: 300, whiteSpace: 'nowrap',
            color: 'rgba(255,255,255,0.93)', letterSpacing: '0.015em',
            fontSize: 13.5, fontWeight: 500,
            boxShadow: '0 24px 64px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.04), 0 6px 20px rgba(16,185,129,0.18)',
            backdropFilter: 'blur(28px) saturate(200%)', WebkitBackdropFilter: 'blur(28px) saturate(200%)',
            pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 11,
            animation: 'bloop-toast-in 0.28s cubic-bezier(0.34,1.56,0.64,1)',
          }}>
            <div style={{
              width: 30, height: 30, borderRadius: 9, flexShrink: 0,
              background: 'linear-gradient(135deg, rgba(5,150,105,0.22), rgba(16,185,129,0.12))',
              border: '1px solid rgba(16,185,129,0.32)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 0 12px rgba(16,185,129,0.2)',
            }}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden>
                <path d="M4 10.5l4.5 4.5 7.5-9" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            {inviteToast}
          </div>
        </>
        
      )}
    </>
  );
}
