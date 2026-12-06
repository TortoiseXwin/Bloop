import React, { useCallback } from 'react';
import MessageBubble from './MessageBubble';
import { formatDateLabel, msgDateKey, getDefaultProfilePicture } from './helpers';
import styles from '../Messages.module.css';

const DateSeparator = ({ ts }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '10px 0 6px' }}>
    <div style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap', padding: '2px 10px', borderRadius: 20, background: 'var(--bg-card-alt)' }}>
      {formatDateLabel(ts)}
    </span>
    <div style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
  </div>
);

// Complexity is 4.7 Everything is cool!
function EmptyState({ conversation, accent }) {
  const ac = accent;
  const ringGradient = ac?.gradient ?? 'linear-gradient(135deg, #1e40af, #3b82f6)';
  const accentColor = ac?.color ?? '#3b82f6';

  return (
    <div style={{
      flex: 1,
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 8, padding: '24px 20px',
      textAlign: 'center', position: 'relative', overflow: 'hidden',
    }}>
      {/* Decorative blobs */}
      <div style={{ position: 'absolute', top: '8%', left: '-5%', width: 180, height: 180, borderRadius: '50%',
        background: `radial-gradient(circle, ${ac?.softBg ?? 'rgba(59,130,246,0.07)'} 0%, transparent 70%)`, pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', bottom: '10%', right: '-8%', width: 160, height: 160, borderRadius: '50%',
        background: `radial-gradient(circle, ${ac?.softBg ?? 'rgba(59,130,246,0.06)'} 0%, transparent 70%)`, pointerEvents: 'none' }} />

      {/* Name with gender color */}
      <span style={{
        fontSize: 18, fontWeight: 800, letterSpacing: '-0.3px',
        background: ringGradient, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
      }}>
        {conversation.other_user_name}
      </span>

      <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
        {conversation.other_user_is_online ? '🟢 Online now' : 'Send the first message'}
      </span>

      {/* E2EE pill */}
      {conversation.other_user_public_key && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 4, padding: '5px 12px',
          borderRadius: 20, background: ac?.softBg ?? 'rgba(59,130,246,0.08)', border: `1px solid ${ac?.border ?? 'rgba(59,130,246,0.2)'}` }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={accentColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          </svg>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: accentColor, letterSpacing: '0.3px' }}>End-to-end encrypted</span>
        </div>
      )}
    </div>
  );
}

/* — Scrolling message list — */
// Complexity is 21.3 You must be kidding
export default function MessageList({
  messages, currentUserId, selectedConversation, accent,
  decrypt, endRef,
}) {
  return (
    <div className={styles.thread}>
      {messages.length === 0 && (
        <EmptyState conversation={selectedConversation} accent={accent} />
      )}

      {/* Complexity is 18.8 You must be kidding */}
      {messages.map((msg, idx) => {
        const isSender = msg.sender_uuid
          ? String(msg.sender_uuid) === String(currentUserId)
          : Number(msg.sender_id) === Number(currentUserId);
        const prevMsg = messages[idx - 1];
        const showDateSep = msg.created_at && (!prevMsg || msgDateKey(prevMsg.created_at) !== msgDateKey(msg.created_at));

        if (msg.message_type === 'system' || msg.synthetic) {
          return (
            <div key={msg.id ?? `sys-${idx}`} style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', background: 'var(--bg-card-alt)', padding: '3px 14px', borderRadius: 20 }}>
                {msg.content}
              </span>
            </div>
          );
        }

        if (msg.message_type === 'game_invite') {
          let gameData = null;
          try { gameData = JSON.parse(msg.game_data || msg.ciphertext || '{}'); } catch {}
          const gameName = gameData?.gameName || 'a game';
          const label = isSender
            ? `🎮 You invited ${selectedConversation?.other_user_name} to ${gameName}`
            : `🎮 ${selectedConversation?.other_user_name} invited you to ${gameName}`;
          return (
            <React.Fragment key={msg.id ?? `game-${idx}`}>
              {showDateSep && <DateSeparator ts={msg.created_at} />}
              <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', background: 'var(--bg-card-alt)', padding: '3px 14px', borderRadius: 20 }}>
                  {label}
                </span>
              </div>
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={msg.id ?? `msg-${idx}`}>
            {showDateSep && <DateSeparator ts={msg.created_at} />}
            <MessageBubble
              msg={msg}
              isSender={isSender}
              accent={accent}
              text={msg.is_deleted || msg.message_type === 'deleted' ? 'Message deleted' : (msg._decryptedText ?? decrypt(msg))}
            />
          </React.Fragment>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}