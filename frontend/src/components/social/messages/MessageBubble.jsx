import React from 'react';
import { motion } from 'framer-motion';
import { formatTime } from './helpers';

/* — A single chat bubble (sent / received) with read ticks — */
// Complexity is 20.8 You must be kidding
export default function MessageBubble({ msg, isSender, accent, text, isHistory = false }) {
  const sentGradient = 'var(--bubble-out)';
  const sentGlow = 'var(--bubble-out-glow)';
  const isDeleted = msg.is_deleted || msg.message_type === 'deleted';

  return (
    <motion.div
      initial={isHistory ? false : { opacity: 0, x: isSender ? 24 : -24, scale: 0.96 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      style={{
        display: 'flex',
        justifyContent: isSender ? 'flex-end' : 'flex-start',
        marginBottom: 4,
        paddingLeft: isSender ? 48 : 0,
        paddingRight: isSender ? 0 : 48,
      }}
    >
      <div style={{
        padding: '7px 11px',
        borderRadius: isSender ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
        background: isSender ? sentGradient : 'var(--bubble-in-bg)',
        color: isSender ? '#fff' : 'var(--text-primary)',
        boxShadow: isSender ? sentGlow : '0 2px 10px rgba(0,0,0,0.18)',
        border: isSender ? 'none' : '1px solid var(--bubble-in-border)',
        maxWidth: '75%',
        position: 'relative',
      }}>
        <p style={{ margin: 0, wordBreak: 'break-word', overflowWrap: 'anywhere', lineHeight: 1.45, fontSize: 13, fontWeight: 500, fontStyle: isDeleted ? 'italic' : 'normal', opacity: isDeleted ? 0.65 : 1 }}>
          {text ?? ''}
        </p>
        
        <div style={{
          display: 'flex', justifyContent: 'flex-end', alignItems: 'center',
          gap: 4, marginTop: 4,
        }}>
          {msg.is_vip && (
            <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.06em', color: '#f59e0b', padding: '1px 5px', borderRadius: 4, background: 'rgba(245,158,11,0.16)' }}>VIP</span>
          )}
          <span style={{
            fontSize: 10, fontWeight: 600,
            color: isSender ? 'var(--bubble-out-meta)' : 'var(--text-muted)',
            letterSpacing: '0.1px',
          }}>
            {formatTime(msg.created_at)}
          </span>
          {isSender && (
            <svg width="16" height="10" viewBox="0 0 18 10" fill="none" aria-label={msg.is_read ? 'Read' : 'Sent'}>
              {msg.is_read ? (
                <>
                  <path d="M1 5l3 3 4-5" stroke="var(--tick-read)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  <path d="M7 5l3 3 4-5" stroke="var(--tick-read)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                </>
              ) : (
                <path d="M2 5l4 4 7-7" stroke="rgba(255,255,255,0.55)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              )}
            </svg>
          )}
        </div>
      </div>
    </motion.div>
  );
}