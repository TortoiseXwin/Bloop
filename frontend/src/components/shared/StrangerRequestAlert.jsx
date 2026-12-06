import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSocket } from '../../utils/socketManager';
import { useBadges } from '../../context/BadgeContext';

/* Everyone with Bloop open is listed on Discover, so chat requests must reach them on any page.
   On the Discover page itself, Discover handles requests. Requests queue in BadgeContext. */
export default function StrangerRequestAlert() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const onDiscover = pathname.startsWith('/chat-with-strangers') && !pathname.startsWith('/chat-with-strangers/messages');
  const { strangerRequests, resolveStrangerRequest } = useBadges();
  const req = strangerRequests[0];
  const more = strangerRequests.length - 1;

  if (!req || onDiscover) return null;

  const accept = () => {
    const { fromId } = req;
    resolveStrangerRequest(fromId);
    navigate('/chat-with-strangers', { state: { acceptChatFrom: fromId } });
  };

  const decline = () => {
    getSocket()?.emit('stranger:chat_decline', { fromId: req.fromId });
    resolveStrangerRequest(req.fromId);
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 'calc(var(--nav-top-offset, 64px) + env(safe-area-inset-top, 0px) + 10px)',
        left: 0,
        right: 0,
        zIndex: 970,
        display: 'flex',
        justifyContent: 'center',
        padding: '0 16px',
        pointerEvents: 'none',
      }}
    >
      <style>{'@keyframes sraIn{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}'}</style>
      <div
        role="alertdialog"
        aria-label={`${req.fromName} wants to chat`}
        style={{
          pointerEvents: 'auto',
          width: '100%',
          maxWidth: 380,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '10px 10px 10px 14px',
          borderRadius: 16,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          boxShadow: '0 12px 32px rgba(15,23,42,0.18)',
          animation: 'sraIn .25s ease-out both',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 700,
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {req.fromName} wants to chat
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {more > 0 ? `+${more} more waiting · ` : ''}Stranger chat disappears when either of you leaves
          </div>
        </div>
        <button
          type="button"
          onClick={decline}
          style={{
            height: 32,
            padding: '0 12px',
            borderRadius: 16,
            border: '1px solid var(--border-color)',
            background: 'transparent',
            color: 'var(--text-muted)',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          Decline
        </button>
        <button
          type="button"
          onClick={accept}
          style={{
            height: 32,
            padding: '0 14px',
            borderRadius: 16,
            border: 'none',
            background: 'var(--accent, #6366f1)',
            color: '#fff',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          Accept
        </button>
      </div>
    </div>
  );
}
