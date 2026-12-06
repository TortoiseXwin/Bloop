import React, { useRef } from 'react';
import { CALL_THRESHOLDS } from '../../../config/callConfig';

/* — Composer: inline action pills · pill input · gradient send — */
// Complexity is 50.8 Bloody hell...
export default function Composer({
  value, onChange, onSend, onTyping,
  onAudioCall, onVideoCall, onStartGame,
  isPinned, onTogglePin,
  msgCount = 0, darkMode = false, accent,
}) {
  const audioUnlocked = msgCount >= CALL_THRESHOLDS.audio;
  const videoUnlocked = msgCount >= CALL_THRESHOLDS.video;

  const typingTimer = useRef(null);
  const handleChange = (e) => {
    onChange(e.target.value);
    onTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => onTyping(false), 1500);
  };
  const hasText = value.trim().length > 0;

  const pillBase = {
    flexShrink: 0, height: 26, borderRadius: 8, padding: '0 9px',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
    cursor: 'pointer', fontSize: 11, fontWeight: 600, letterSpacing: 0.1,
    whiteSpace: 'nowrap', border: 'none', fontFamily: 'inherit',
    transition: 'background 0.15s, color 0.15s',
  };

  const dimBg = 'var(--chip-bg)';
  const dimBorder = 'var(--chip-border)';
  const dimColor = 'var(--chip-text)';
  const tint = (hex, a) => `color-mix(in srgb, ${hex} ${a}%, transparent)`;

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSend(e); }}
      style={{ padding: '8px 12px 12px', borderTop: '1px solid var(--border-color)', background: 'var(--bg-card)', flexShrink: 0 }}
    >
      {/* Action pills row */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>

        {/* Audio */}
        {/* Complexity is 10.1 You must be kidding */}
        {(() => {
          const pct = audioUnlocked ? 100 : Math.round((msgCount / CALL_THRESHOLDS.audio) * 100);
          return (
            <button type="button" onClick={() => onAudioCall?.()}
              title={audioUnlocked ? 'Audio call' : `${msgCount}/${CALL_THRESHOLDS.audio} messages to unlock`}
              style={{ ...pillBase, position: 'relative', overflow: 'hidden',
                background: audioUnlocked ? tint('var(--chip-audio)', 14) : dimBg,
                border: `1px solid ${audioUnlocked ? tint('var(--chip-audio)', 45) : dimBorder}`,
                color: audioUnlocked ? 'var(--chip-audio)' : dimColor,
              }}
            >
              {!audioUnlocked && (
                <span style={{
                  position: 'absolute', inset: 0, borderRadius: 8,
                  background: `linear-gradient(to right, ${tint('var(--chip-audio)', 18)} ${pct}%, transparent ${pct}%)`,
                  pointerEvents: 'none',
                }} />
              )}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ position: 'relative' }}>
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.38 2 2 0 0 1 3.64 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 5.71 5.71l.97-1.37A2 2 0 0 1 15.18 13.5a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>
              </svg>
              <span style={{ position: 'relative' }}>Audio</span>
              {!audioUnlocked && <span style={{ position: 'relative', fontSize: 9, fontWeight: 700, color: 'var(--chip-audio)' }}>{msgCount}/{CALL_THRESHOLDS.audio}</span>}
            </button>
          );
        })()}

        {/* Video */}
        {/* Complexity is 10.2 You must be kidding */}
        {(() => {
          const pct = videoUnlocked ? 100 : Math.round((msgCount / CALL_THRESHOLDS.video) * 100);
          return (
            <button type="button" onClick={() => onVideoCall?.()}
              title={videoUnlocked ? 'Video call' : `${msgCount}/${CALL_THRESHOLDS.video} messages to unlock`}
              style={{ ...pillBase, position: 'relative', overflow: 'hidden',
                background: videoUnlocked ? tint('var(--chip-video)', 14) : dimBg,
                border: `1px solid ${videoUnlocked ? tint('var(--chip-video)', 45) : dimBorder}`,
                color: videoUnlocked ? 'var(--chip-video)' : dimColor,
              }}
            >
              {!videoUnlocked && (
                <span style={{
                  position: 'absolute', inset: 0, borderRadius: 8,
                  background: `linear-gradient(to right, ${tint('var(--chip-video)', 18)} ${pct}%, transparent ${pct}%)`,
                  pointerEvents: 'none',
                }} />
              )}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'relative' }}>
                <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>
              </svg>
              <span style={{ position: 'relative' }}>Video</span>
              {!videoUnlocked && <span style={{ position: 'relative', fontSize: 9, fontWeight: 700, color: 'var(--chip-video)' }}>{msgCount}/{CALL_THRESHOLDS.video}</span>}
            </button>
          );
        })()}

        {/* Game - only render when feature available */}
        {onStartGame && (
          <button type="button" onClick={() => onStartGame()} title="Play a game"
            style={{ ...pillBase,
              background: tint('var(--chip-game)', 12),
              border: `1px solid ${tint('var(--chip-game)', 35)}`, color: 'var(--chip-game)',
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h4M10 4M15 13h.01M18 11h.01"/>
            </svg>
            Game
          </button>
        )}

        {/* Pin - only render when feature available */}
        {onTogglePin && (
          <button type="button" onClick={() => onTogglePin()}
            title={isPinned ? 'Unpin chat' : 'Pin chat'}
            style={{ ...pillBase,
              background: isPinned ? tint('var(--chip-game)', 14) : dimBg,
              border: `1px solid ${isPinned ? tint('var(--chip-game)', 40) : dimBorder}`,
              color: isPinned ? 'var(--chip-game)' : dimColor,
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill={isPinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="17" x2="12" y2="22"/>
              <path d="M5 17h14V-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 0 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 0-1.11 1.79L-1.78 9A2 2 0 0 0 0 5 15.24z"/>
            </svg>
            {isPinned ? 'Pinned' : 'Pin'}
          </button>
        )}

      </div>

      {/* Input + send row */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>

        {/* Text input */}
        <textarea
          rows={1}
          placeholder="Write a message..."
          value={value}
          onChange={handleChange}
          // Complexity is 4 Everything is cool!
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && hasText) { e.preventDefault(); onSend(e); } }}
          style={{
            flex: 1, padding: '10px 16px',
            border: `1.5px solid ${hasText ? 'var(--color-primary)' : 'var(--border-color)'}`,
            borderRadius: 24, fontSize: 14, fontWeight: 500,
            background: 'var(--bg-input)', color: 'var(--text-primary)', outline: 'none',
            boxSizing: 'border-box', fontFamily: 'inherit',
            transition: 'border-color 0.18s, box-shadow 0.18s',
            boxShadow: hasText ? '0 0 0 3px rgba(79,70,229,0.18)' : 'none',
            resize: 'none', overflowY: 'hidden', lineHeight: '1.5',
            maxHeight: 120,
          }}
          onInput={e => {
            e.target.style.height = 'auto';
            e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
            e.target.style.overflowY = e.target.scrollHeight > 120 ? 'auto' : 'hidden';
          }}
        />

        {/* Send */}
        <button
          type="submit"
          disabled={!hasText}
          style={{
            width: 40, height: 40, borderRadius: '50%', border: 'none', flexShrink: 0,
            background: hasText ? 'var(--bubble-out)' : 'var(--bg-input)',
            color: hasText ? '#fff' : 'var(--text-muted)',
            cursor: hasText ? 'pointer' : 'default',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.2s',
            boxShadow: hasText ? 'var(--bubble-out-glow)' : 'none',
            transform: hasText ? 'scale(1)' : 'scale(0.95)',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: 1, marginBottom: 1 }}>
            <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
          </svg>
        </button>

      </div>
    </form>
  );
}