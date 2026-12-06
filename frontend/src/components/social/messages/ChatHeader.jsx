import React from 'react';
import { getDefaultProfilePicture } from './helpers';
import UserAvatar from '../../shared/UserAvatar';
import { useTranslation } from 'react-i18next';

const PULSE_STYLE = `
@keyframes msgOnlinePulse{0%,100%{opacity:0.15;transform:scale(1)}50%{opacity:0.3;transform:scale(1.12)}}
@keyframes msgNameScroll{0%,20%{transform:translateX(0)}80%,100%{transform:translateX(var(--scroll-dist,0))}}
`;

/* — helpers — */

function TypingDots() {
  return (
    <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
      {[1, 2, 3].map(i => (
        <span key={i} style={{
          width: 5, height: 5, background: 'var(--color-primary)',
          borderRadius: '50%', display: 'inline-block',
          animation: `msgTyping${i} 1.4s ease-in-out infinite`,
        }} />
      ))}
    </div>
  );
}

// Complexity is 5.6 It's time to do something...
function StatusLine({ typing, isOnline, e2eeFingerprint, accentColor }) {
  
  const e2eeIcon = e2eeFingerprint ? (
    <span title={`E2EE - ${e2eeFingerprint}`} style={{ display: 'inline-flex', alignItems: 'center', opacity: 0.45, flexShrink: 0 }}>
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
      </svg>
    </span>
  ) : null;

  if (typing) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <TypingDots />
        <span style={{ fontSize: 11, color: accentColor, fontStyle: 'italic', fontWeight: 600 }}>typing...</span>
        {e2eeIcon}
      </div>
    );
  }

  if (!e2eeIcon) return null;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      {e2eeIcon}
    </div>
  );
}

// Complexity is 6.6 It's time to do something...
function NameScroll({ name, color }) {
  const containerRef = React.useRef(null);
  const textRef = React.useRef(null);
  const [shouldScroll, setShouldScroll] = React.useState(false);
  const [scrollDist, setScrollDist] = React.useState(0);

  // Complexity is 4.1 Everything is cool!
  React.useEffect(() => {
    const container = containerRef.current;
    const text = textRef.current;
    if (!container || !text) return;
    const overflow = text.scrollWidth - container.clientWidth;
    if (overflow > 4) {
      setShouldScroll(true);
      setScrollDist(-overflow - 12);
    } else {
      setShouldScroll(false);
    }
  }, [name]);

  return (
    <div ref={containerRef} style={{ overflow: 'hidden', minWidth: 0, maxWidth: '100%', flexShrink: 1 }}>
      <span
        ref={textRef}
        style={{
          fontSize: 13, fontWeight: 700, color,
          whiteSpace: 'nowrap', letterSpacing: '-0.15px',
          display: 'inline-block',
          ...(shouldScroll ? {
            animation: 'msgNameScroll 6s ease-in-out infinite',
            '--scroll-dist': `${scrollDist}px`,
          } : {}),
        }}
      >
        {name}
      </span>
    </div>
  );
}

/* — main component — */

// Complexity is 25.4 Bloody hell...
export default function ChatHeader({
  conversation, isMobile, typing, accent,
  onBack, onBlock, onDelete,
}) {
  const { t } = useTranslation();

  const accentGradient = accent?.gradient ?? 'linear-gradient(135deg, #1e40af, #3b82f6)';
  const accentGlow = accent?.glow ?? 'rgba(59,130,246,0.45)';
  const isOnline = conversation.other_user_is_online;
  const [e2eeFingerprint, setE2eeFingerprint] = React.useState(undefined);
  // Complexity is 5.1 It's time to do something...
  React.useEffect(() => {
    const key = conversation?.other_user_public_key;
    if (!key) { setE2eeFingerprint(undefined); return; }
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
      .then(buf => {
        const hex = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        setE2eeFingerprint(hex.slice(0, 16));
      })
      .catch(() => setE2eeFingerprint(undefined));
  }, [conversation?.other_user_public_key]);

  return (
    <>
      <style>{PULSE_STYLE}</style>
      <div
        onClick={onBack}
        style={{
          padding: '6px 12px',
          borderBottom: '1px solid var(--border-color)',
          background: 'var(--bg-card)',
          display: 'flex', alignItems: 'center', gap: 10,
          flexShrink: 0, position: 'relative',
          cursor: 'pointer',
        }}
      >
        {/* Avatar - 36px */}
        <div style={{ position: 'relative', flexShrink: 0 }}>
          {isOnline && (
            <span style={{
              position: 'absolute', inset: -3, borderRadius: '50%',
              background: accentGradient, opacity: 0.18,
              animation: 'msgOnlinePulse 2.4s ease-in-out infinite',
              pointerEvents: 'none',
            }} />
          )}
          <div style={{
            width: 36, height: 36, borderRadius: '50%',
            background: isOnline ? accentGradient : 'var(--border-color)',
            padding: 2,
            boxShadow: isOnline ? `0 0 0 2px var(--bg-card), 0 3px 12px ${accentGlow}` : '0 0 0 2px var(--bg-card)',
            transition: 'box-shadow 0.3s',
          }}>
            {conversation.other_user_picture ? (
              <UserAvatar
                user={{ profile_picture: conversation.other_user_picture, name: conversation.other_user_name }}
                size={32}
                style={{ border: '2px solid var(--bg-card)' }}
              />
            ) : (
              <img
                src={getDefaultProfilePicture()}
                alt={conversation.other_user_name}
                style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block', border: '2px solid var(--bg-card)' }}
              />
            )}
          </div>
          <span style={{
            position: 'absolute', bottom: 0, right: 0, width: 9, height: 9, borderRadius: '50%',
            background: isOnline ? '#22c55e' : '#9ca3af',
            border: '2px solid var(--bg-card)',
            boxShadow: isOnline ? '0 0 5px rgba(34,197,94,0.55)' : 'none',
            transition: 'background 0.3s',
          }} />
        </div>

        {/* Name + status */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            <NameScroll
              name={conversation.other_user_name}
              color={accent?.color ?? '#3b82f6'}
            />
            {conversation.other_user_age && (
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500, flexShrink: 0 }}>
                {conversation.other_user_age}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 1 }}>
            <StatusLine typing={typing} isOnline={isOnline} e2eeFingerprint={e2eeFingerprint} accentColor={accent?.color ?? '#3b82f6'} />
            {conversation.other_user_city?.trim() && (
              <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 500 }}>
                {conversation.other_user_city.trim() || conversation.other_user_country?.trim()}
              </span>
            )}
          </div>
        </div>

        {/* More options */}
        {onDelete && (
          <button
            onClick={e => { e.stopPropagation(); onDelete(); }}
            title="Delete chat for everyone"
            aria-label="Delete chat for everyone"
            style={{ height: 28, padding: '0 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: '#ef4444', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11 }}
          >
            Delete chat
          </button>
        )}
        <button
          onClick={e => { e.stopPropagation(); onBlock(); }}
          title={t('block.blockUser', { name: conversation.other_user_name || t('block.thisUser') })}
          aria-label={t('block.blockUser', { name: conversation.other_user_name || t('block.thisUser') })}
          style={{
            height: 28, padding: '0 10px', borderRadius: 8,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-input)', color: 'var(--text-muted)', flexShrink: 0,
            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5,
            fontSize: 11, fontWeight: 600, fontFamily: 'inherit',
            transition: 'background 0.15s, color 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-input)'; e.currentTarget.style.color = 'var(--text-muted)'; }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
          </svg>
          {t('block.block')}
        </button>
      </div>
    </>
  );
}