import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import styles from './ExpertConnectPage.module.css';
import { getAvatarUrl } from '../../utils/avatar';
import VoicePlayButton from '../shared/VoicePlayButton';

function noticedKey(id) { return `sm_noticed_${id}`; }
function hasNoticed(id) { try { return !!localStorage.getItem(noticedKey(id)); } catch { return false; } }
function markNoticed(id) { try { localStorage.setItem(noticedKey(id), '1'); } catch {} }

const AVATARS = [
  { key: 'rabbit', emoji: '🐰', bg: '#FEE2E2' },
  { key: 'fox', emoji: '🦊', bg: '#EDE9FE' },
  { key: 'cat', emoji: '🐱', bg: '#FEF3C7' },
  { key: 'wolf', emoji: '🐺', bg: '#DBEAFE' },
  { key: 'owl', emoji: '🦉', bg: '#D1FAE5' },
  { key: 'bear', emoji: '🐻', bg: '#FCE7F3' },
  { key: 'panda', emoji: '🐼', bg: '#FEF9C3' },
  { key: 'lion', emoji: '🦁', bg: '#ECFDF5' },
];

function getCityName(location) {
  if (!location) return null;
  return location.split(',')[0].trim() || null;
}

function OnlineDot() {
  return (
    <span style={{
      width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
      background: '#22c55e',
      boxShadow: '0 0 2px rgba(34,197,94,0.2)',
      animation: 'expertDotPulse 2.4s ease-in-out infinite',
      display: 'inline-block',
    }} />
  );
}

function SafeModeIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label="Romantic Mode">
      <path d="M12 3L4.5 6.5v4.8C4.5 15.6 7.7 19.4 12 21c4.3-1.6 7.5-5.4 7.5-9.7V6.5L12 3z" fill="currentColor" fillOpacity="0.13" />
      <polyline points="8.5 12 10.8 14.3 15.5 9.5" />
    </svg>
  );
}

const GENDER_COLORS = {
  female: { bg: 'rgba(236,72,153,0.15)', text: '#ec4899' },
  male: { bg: 'rgba(99,102,241,0.15)', text: '#818cf8' },
  other: { bg: 'rgba(109,89,214,0.15)', text: '#a78bfa' },
};

function AvatarOrEmoji({ expert }) {
  const av = AVATARS.find(a => a.key === expert.avatar_key);
  if (av) {
    return (
      <div style={{
        width: '100%', height: '100%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 26, background: av.bg, borderRadius: '50%',
      }}>
        {av.emoji}
      </div>
    );
  }

  const expertPhotoUrl = getAvatarUrl(expert);
  if (expertPhotoUrl) {
    return <img src={expertPhotoUrl} alt={expert.name} loading="lazy" decoding="async" />;
  }

  const g = (expert.gender || '').toLowerCase();
  const colors = GENDER_COLORS[g] || GENDER_COLORS.other;
  return (
    <div className={styles.avatarInitial} style={{ background: colors.bg, color: colors.text }}>
      {(expert.name || '?')[0].toUpperCase()}
    </div>
  );
}

export default function ExpertCard({ expert, mode, onConnect, isGuest = false, onGuestGate }) {
  const expertStatus = expert.chat_status === 'busy' ? 'busy' : (expert.status || (expert.is_online ? 'online' : 'offline'));
  const isOnline = expertStatus === 'online';
  const isBusy = expertStatus === 'busy';
  const audioEnabled = expert.audio_available !== false;
  const videoEnabled = expert.video_available !== false;
  const cityName = getCityName(expert.location);

  const [showNotice, setShowNotice] = useState(false);
  const noticeTimer = useRef(null);

  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  const handleConnect = () => {
    if (expert.safe_mode && !hasNoticed(expert.id)) {
      markNoticed(expert.id);
      setShowNotice(true);
      noticeTimer.current = setTimeout(() => {
        setShowNotice(false);
        onConnect(expert);
      }, 2000);
    } else {
      onConnect(expert);
    }
  };

  const renderCTA = () => {
    if (isBusy) {
      return null;
    }
    if (!isOnline) {
      return (
        <button disabled className={styles.ctaDisabled} aria-label={`${expert.name} is offline`}>
          Offline
        </button>
      );
    }
    if (mode === 'video') {
      if (!videoEnabled) {
        return (
          <button disabled className={styles.ctaDisabled} aria-label={`${expert.name} has video off`}>
            Video off
          </button>
        );
      }
      return (
        <button
          className={styles.ctaVideo}
          onClick={handleConnect}
          aria-label={`Video call ${expert.name}`}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polygon points="23 7 16 12 23 17 23 7" />
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
          </svg>
          Video Call
        </button>
      );
    }
    if (mode === 'audio') {
      if (!audioEnabled) {
        return (
          <button disabled className={styles.ctaDisabled} aria-label={`${expert.name} has audio off`}>
            Audio off
          </button>
        );
      }
      return (
        <button
          className={styles.cta}
          onClick={handleConnect}
          aria-label={`Call ${expert.name}`}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11l-1.91 1.6a16 16 0 0 0 5.7 5.71l1.6-1.91a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 15.18z" />
          </svg>
          Call Now
        </button>
      );
    }
    // mode === 'chat'
    return (
      <button
        className={styles.cta}
        onClick={handleConnect}
        aria-label={`Chat with ${expert.name}`}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        Chat Now
      </button>
    );
  };

  return (
    <motion.div
      className={styles.card}
      style={{ position: 'relative', overflow: 'hidden' }}
      whileHover={{ scale: 1.025, boxShadow: '0 12px 36px rgba(99,102,241,0.18)' }}
      whileTap={{ scale: 0.99 }}
      transition={{ type: 'spring', stiffness: 380, damping: 22 }}
    >
      {/* One-time Safe Mode notice auto-dismisses and proceeds with connect */}
      {showNotice && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 10,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(10,12,28,0.88)',
          backdropFilter: 'blur(6px)',
          borderRadius: 'inherit',
          animation: 'fadeIn 0.18s ease',
          gap: 8,
          padding: '0 16px',
        }}>
          <span style={{ color: '#6366f1', display: 'flex', flexShrink: 0 }}>
            <SafeModeIcon />
          </span>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#c7d2fe', lineHeight: 1.4, textAlign: 'center' }}>
            This host is in Romantic Mode keep it sweet
          </span>
        </div>
      )}

      {/* Avatar */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        <div className={styles.avatar} style={{
          border: isOnline ? '1.5px solid #22c55e' : isBusy ? '1.5px solid #c4580a' : '1.5px solid var(--border-color)',
          boxShadow: isOnline ? '0 0 0 2px rgba(34,197,94,0.11)' : 'none',
          transition: 'border-color 0.25s, box-shadow 0.2s',
        }}>
          <AvatarOrEmoji expert={expert} />
          {isOnline && <div className={styles.onlineRing} />}
        </div>

        <div style={{ fontSize: 9, fontWeight: 700, whiteSpace: 'nowrap', lineHeight: 1, color: isBusy ? '#c4580a' : isOnline ? '#d97706' : '#94a3b8' }}>
          {isBusy ? 'On a call' : isOnline ? 'Online' : 'Offline'}
        </div>
      </div>

      {/* Info */}
      <div className={styles.info}>
        {/* Row 1: name + age + badges */}
        <div className={styles.nameRow}>
          <span className={styles.name}>
            {expert.name}{expert.age ? `, ${expert.age}` : ''}
          </span>
          <VoicePlayButton url={expert.voice_intro_url} duration={expert.voice_intro_duration_sec} label={`${expert.name}'s voice intro`} guestLimit={isGuest} onGuestLimit={onGuestGate} />
          {expert.safe_mode && (
            <span title="Romantic Mode sweet conversations" style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 14, height: 14, flexShrink: 0,
              color: '#6366f1',
            }}>
              <SafeModeIcon />
            </span>
          )}
          {expert.is_paying_payer && (
            <span style={{
              fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 999, marginLeft: 1,
              background: 'rgba(234,179,8,0.12)', color: '#d97706',
              border: '1px solid rgba(234,179,8,0.22)', whiteSpace: 'nowrap',
              fontFamily: 'var(--font-heading)', letterSpacing: '0.02em',
            }}>
              Member
            </span>
          )}
        </div>

        {/* Row 2: online indicator + city */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
          {isOnline ? (
            <OnlineDot />
          ) : isBusy ? (
            <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: '#c4580a', display: 'inline-block' }} />
          ) : (
            <span style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: '#94a3b8', opacity: 0.5, display: 'inline-block' }} />
          )}
          {cityName && (
            <span className={styles.metaText}>{cityName}</span>
          )}
        </div>

        {/* Row 3: vibe + language + photo count tags */}
        {(expert.vibe || expert.language || expert.photo_count > 0) && (
          <div className={styles.tagRow}>
            {expert.vibe && <span className={styles.vibeTag}>{expert.vibe}</span>}
            {expert.language && <span className={styles.langTag}>{expert.language}</span>}
            {expert.photo_count > 0 && (
              <span style={{
                fontSize: 10, fontWeight: 600, padding: '2px 6px', borderRadius: 999,
                background: 'rgba(99,102,241,0.12)', color: '#6366f1',
                border: '1px solid rgba(99,102,241,0.2)', display: 'inline-flex', alignItems: 'center', gap: 3,
              }}>
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />
                </svg>
                {expert.photo_count}
              </span>
            )}
          </div>
        )}
      </div>

      {/* CTA */}
      <div style={{ flexShrink: 0 }}>
        {renderCTA()}
      </div>
    </motion.div>
  );
}
