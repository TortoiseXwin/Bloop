import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useFollow } from '../../context/FollowContext';
import { useCall } from '../../context/CallContext';
import { premiumChatAPI } from '../../api';
import UserAvatar from '../shared/UserAvatar';
import { statusColor } from './callConnectUtils';
import { leaveMmSearch } from './mmStorage';

function Avatar({ src, name, size = 44, gender }) {
  const user = { name, profile_picture: src, gender: gender || 'female' };
  return <UserAvatar user={user} size={size} style={{ flexShrink: 0 }} />;
}

export default function EarnerCard({ item, idx, section, onPick, onConnect, onInvite, darkMode, isLast, payerLang }) {
  const { isFollowing, toggleFollow } = useFollow();
  const { t: tr } = useTranslation();
  const navigate = useNavigate();
  const { initiateCall } = useCall();
  const [hovered, setHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tx, setTx] = useState(0);
  const isDragging = useRef(false);
  const wasCaptured = useRef(false);
  const startX = useRef(0);
  const startY = useRef(0);
  const txRef = useRef(0);
  const gestureDecided = useRef(false);
  const isScrolling = useRef(false);
  const THRESHOLD = 80;

  const border = darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
  const text = darkMode ? '#eeeef8' : '#17172e';

  const status = item.status || (item.expertIsOnline || item.isOnline ? 'online' : 'offline');
  const isOnline = status === 'online';
  const safeMode = item.safe_mode || item.safeMode || false;
  const name = item.expertName || item.name || 'Unknown';
  const avatar = item.expertAvatar || item.avatar || item.profile_picture || null;
  const city = item.city || item.location?.split(',')[0]?.trim() || null;
  const locality = item.locality || null;
  const earnerItemId = item.id || item.expertId;
  const audioEnabled = !!item.audio_available;
  const videoEnabled = !!item.video_available;

  const audioPct = isOnline && audioEnabled ? Math.min(1, Math.max(0, tx / THRESHOLD)) : 0;
  const videoPct = isOnline && videoEnabled ? Math.min(1, Math.max(0, -tx / THRESHOLD)) : 0;
  const invitePct = !isOnline ? Math.min(1, Math.max(0, Math.abs(tx) / THRESHOLD)) : 0;

  useEffect(() => {
    if (idx !== 0) return;
    if (sessionStorage.getItem('bloop:earnerSwipeHint')) return;
    const t1 = setTimeout(() => setTx(60), 700);
    const t2 = setTimeout(() => setTx(0), 1200);
    const t3 = setTimeout(() => setTx(-60), 1500);
    const t4 = setTimeout(() => { setTx(0); sessionStorage.setItem('bloop:earnerSwipeHint', '1'); }, 2000);
    return () => { [t1, t2, t3, t4].forEach(clearTimeout); };
  }, [idx]);

  const onPointerDown = (e) => {
    isDragging.current = true;
    startX.current = e.clientX;
    startY.current = e.clientY;
    gestureDecided.current = false;
    isScrolling.current = false;
  };

  const onPointerMove = (e) => {
    if (!isDragging.current) return;
    const dx = e.clientX - startX.current;
    const dy = e.clientY - startY.current;
    if (!gestureDecided.current && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) {
      gestureDecided.current = true;
      if (Math.abs(dy) > Math.abs(dx)) { isScrolling.current = true; isDragging.current = false; return; }
      e.currentTarget.setPointerCapture(e.pointerId);
      wasCaptured.current = true;
    }
    if (isScrolling.current) return;
    txRef.current = Math.max(-140, Math.min(140, e.clientX - startX.current));
    setTx(txRef.current);
  };

  const onPointerUp = () => {
    isDragging.current = false;
    if (isScrolling.current) { isScrolling.current = false; return; }
    const cur = txRef.current;
    txRef.current = 0;
    setTx(0);
    if (!wasCaptured.current && Math.abs(cur) < 8) {
      if (isOnline) {
        premiumChatAPI.ensureThread(earnerItemId)
          .then(r => navigate(`/chat/thread/${r.data.threadId}`))
          .catch(() => navigate('/premium-chat'));
      }
    } else if (!isOnline && Math.abs(cur) > THRESHOLD) {
      onInvite(item);
    } else if (cur >= THRESHOLD && isOnline && audioEnabled) {
      leaveMmSearch();
      initiateCall({ id: earnerItemId, name, profile_picture: avatar }, 'audio', 'normal', {});
    } else if (cur <= -THRESHOLD && isOnline && videoEnabled) {
      leaveMmSearch();
      initiateCall({ id: earnerItemId, name, profile_picture: avatar }, 'video', 'normal', {});
    }
    wasCaptured.current = false;
  };

  const heartBtn = (() => {
    const followed = !!earnerItemId && isFollowing(earnerItemId);
    return (
      <button
        onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); if (earnerItemId) toggleFollow(earnerItemId); }}
        aria-label={followed ? tr('follow.following') : tr('follow.follow')}
        aria-pressed={followed}
        title={followed ? tr('follow.following') : tr('follow.follow')}
        style={{
          width: 20, height: 20, borderRadius: '50%', border: 'none',
          background: 'transparent', cursor: 'pointer', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: followed ? '#f43f5e' : (darkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.22)'),
          padding: 0, transition: 'color 0.18s',
        }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill={followed ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      </button>
    );
  })();

  const cardBg = darkMode ? '#15152a' : '#ffffff';

  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderBottom: isLast ? 'none' : `1px solid ${border}` }}>
      {(isOnline ? audioEnabled : true) && (
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0, right: 0,
          display: 'flex', alignItems: 'center', paddingLeft: 20, gap: 8,
          background: isOnline ? 'rgba(34,197,94,0.12)' : 'rgba(251,191,36,0.12)',
        }}>
          {isOnline ? (
            <>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(34,197,94,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6.18 6.18l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
              </div>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#22c55e' }}>Audio Call</span>
            </>
          ) : (
            <>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(251,191,36,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
              </div>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#fbbf24' }}>Invite</span>
            </>
          )}
        </div>
      )}
      {(isOnline ? videoEnabled : true) && (
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0, right: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 20, gap: 8,
          background: isOnline ? 'rgba(124,110,247,0.12)' : 'rgba(251,191,36,0.12)'
        }}>
          {isOnline ? (
            <>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#7c6ef7' }}>Video Call</span>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(124,110,247,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7c6ef7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
              </div>
            </>
          ) : (
            <>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#fbbf24' }}>Invite</span>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(251,191,36,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
              </div>
            </>
          )}
        </div>
      )}
      <div
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        style={{
          position: 'relative', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px',
          background: hovered ? (darkMode ? '#1c1c30' : '#f5f5f5') : cardBg,
          transform: `translateX(${tx}px)`,
          transition: isDragging.current ? 'none' : 'transform 0.38s cubic-bezier(0.16,1,0.3,1)',
          touchAction: 'pan-y', userSelect: 'none', WebkitUserSelect: 'none',
          cursor: isDragging.current ? 'grabbing' : 'grab',
        }}
      >
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, pointerEvents: 'none',
          background: isOnline ? '#22c55e' : (status === 'busy' ? '#f59e0b' : (darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)')),
          borderRadius: '2px 0 0 2px',
        }} />
        <div style={{
          position: 'absolute', right: 0, top: 0, bottom: 0, width: 4, pointerEvents: 'none',
          background: isOnline ? '#22c55e' : (status === 'busy' ? '#f59e0b' : (darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)')),
          borderRadius: '0 2px 2px 0',
        }} />
        <div style={{ flexShrink: 0, position: 'relative' }}>
          <div style={{ borderRadius: '50%', overflow: 'hidden', border: `2px solid ${darkMode ? 'rgba(255,255,255,0.08)' : border}` }}>
            <Avatar src={avatar} name={name} size={38} gender={item.gender} />
          </div>
          <span style={{
            position: 'absolute', bottom: 0, right: 0,
            width: 10, height: 10, borderRadius: '50%',
            border: `2px solid ${darkMode ? '#15152a' : '#fff'}`,
            background: isOnline ? '#22c55e' : (status === 'busy' ? '#f59e0b' : (darkMode ? 'rgba(255,255,255,0.25)' : '#d1d5db')),
          }} />
          {safeMode && (
            <span title="Safe Mode" style={{
              position: 'absolute', top: -2, left: -2, width: 13, height: 13, borderRadius: '50%',
              background: darkMode ? '#1e3a5f' : '#dbeafe', border: `2px solid ${darkMode ? '#15152a' : '#fff'}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </span>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              {name}{item.age && <span style={{ fontWeight: 500, color: darkMode ? '#c4b5fd' : '#7c3aed', fontSize: 11.5 }}>, {item.age}</span>}
            </span>
            {heartBtn}
          </div>
          {(() => {
            const allLangs = Array.isArray(item.languages) && item.languages.length > 0 ? item.languages : (item.language ? [item.language] : []);
            const common = allLangs[0];
            const hasRow2 = common || !!city;
            if (!hasRow2) return null;
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, flexWrap: 'nowrap', overflow: 'hidden' }}>
                {common && (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 9.5, fontWeight: 600, lineHeight: 1, flexShrink: 0,
                    background: darkMode ? 'rgba(16,185,129,0.13)' : 'rgba(16,185,129,0.09)',
                    color: darkMode ? '#34d399' : '#047857', borderRadius: 5, padding: '2px 5px',
                    border: darkMode ? '1px solid rgba(16,185,129,0.28)' : '1px solid rgba(16,185,129,0.25)'
                  }}>
                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /><path d="M2 12h20" />
                    </svg>
                    {common}
                  </span>
                )}
                {city && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9.5, lineHeight: 1, flexShrink: 0 }}>
                    {locality && (
                      <span className="ec-locality" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#f472b6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" />
                        </svg>
                        <span style={{ fontWeight: 400, color: darkMode ? '#f9a8d4' : '#be185d' }}>{locality}</span>
                        <span style={{ color: darkMode ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.18)' }}>-</span>
                      </span>
                    )}
                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" />
                    </svg>
                    <span style={{ fontWeight: 600, color: darkMode ? '#60a5fa' : '#2563eb' }}>{city}</span>
                  </span>
                )}
              </div>
            );
          })()}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}
             onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
          {menuOpen && isOnline && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, animation: 'ecMenuIn 0.18s ease' }}>
              <style>{`@keyframes ecMenuIn{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:translateX(0)}}`}</style>
              {audioEnabled && (
                <button onClick={e => { e.stopPropagation(); setMenuOpen(false); onPick(item, 'audio'); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '4px 8px', borderRadius: 7, border: 'none',
                  cursor: 'pointer', background: 'rgba(99,102,241,0.15)', color: '#818cf8', fontSize: 9.5, fontWeight: 700 }}>
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1.1-.2 1.2.4 2.5.6 3.8.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.8.1.4 0 .8-.2 1.1l-2.2 2.2z"/></svg>
                  Audio
                </button>
              )}
              {videoEnabled && (
                <button onClick={e => { e.stopPropagation(); setMenuOpen(false); onPick(item, 'video'); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '4px 8px', borderRadius: 7, border: 'none',
                  cursor: 'pointer', background: 'rgba(139,92,246,0.15)', color: '#a78bfa', fontSize: 9.5, fontWeight: 700 }}>
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>
                  Video
                </button>
              )}
              <button onClick={e => { e.stopPropagation(); setMenuOpen(false); onPick(item, 'chat'); }}
                style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '4px 8px', borderRadius: 7, border: 'none',
                cursor: 'pointer', background: 'rgba(16,185,129,0.13)', color: '#34d399', fontSize: 9.5, fontWeight: 700 }}>
                <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg>
                Chat
              </button>
            </div>
          )}
          {isOnline ? (
            <button onClick={e => { e.stopPropagation(); setMenuOpen(v => !v); }}
              style={{
                width: 34, height: 34, borderRadius: '50%', cursor: 'pointer',
                border: `1.5px solid ${menuOpen ? 'rgba(34,197,94,0.6)' : 'rgba(34,197,94,0.35)'}`,
                background: menuOpen ? 'rgba(34,197,94,0.2)' : 'rgba(34,197,94,0.1)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#22c55e', flexShrink: 0,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6.18 6.18l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
              </svg>
            </button>
          ) : (
            <button onClick={e => { e.stopPropagation(); }}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
                padding: '5px 7px', borderRadius: 8,
                border: `1px solid ${darkMode ? 'rgba(251,191,36,0.35)' : 'rgba(217,119,6,0.35)'}`,
                background: darkMode ? 'rgba(251,191,36,0.10)' : 'rgba(251,191,36,0.08)',
                cursor: 'pointer', color: darkMode ? '#fbbf24' : '#d97706',
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              <span style={{ fontSize: 8, fontWeight: 700, whiteSpace: 'nowrap', letterSpacing: 0.2 }}>offline</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
