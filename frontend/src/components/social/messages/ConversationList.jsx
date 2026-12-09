import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import ConversationRow from './ConversationRow';
import styles from '../Messages.module.css';
import { getSocket } from '../../../utils/socketManager';
import { readMmState as readMM, clearMmState as clearMM } from '../../../utils/mmState';

const NOUN = { audio: 'Voice', video: 'Video', chat: 'Chat' };
const EMPTY_CONVERSATIONS = [];
const EMPTY_PINNED = new Set();

// Complexity is 22.6 You must be kidding
function SearchStatusBar() {
  const navigate = useNavigate();
  const [search, setSearch] = useState(readMM);
  const [, tick] = useState(0);

  useEffect(() => {
    const sync = () => setSearch(readMM());
    window.addEventListener('bloop:mm-change', sync);
    return () => window.removeEventListener('bloop:mm-change', sync);
  }, []);

  // Complexity is 6.3 It's time to do something...
  useEffect(() => {
    if (!search) return;
    const id = setInterval(() => { if (!readMM()) { setSearch(null); return; } tick(n => n + 1); }, 1000);
    return () => clearInterval(id);
  }, [search]);

  // Complexity is 6.3 It's time to do something...
  useEffect(() => {
    if (!search) return;
    const s = getSocket();
    if (!s) return;
    const onMatch = () => { clearMM(); navigate(`/call-connect?surface=${search.surface}`); };
    const onTimeout = () => clearMM();
    s.on('matchmaking:matched', onMatch);
    s.on('matchmaking:timeout', onTimeout);
    s.on('matchmaking:cancelled', clearMM);
    return () => { s.off('matchmaking:matched', onMatch); s.off('matchmaking:timeout', onTimeout); s.off('matchmaking:cancelled', clearMM); };
  }, [search, navigate]);

  if (!search) return null;

  const elapsed = Math.floor((Date.now() - search.ts) / 1000);
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const stop = (e) => { e.stopPropagation(); getSocket()?.emit('matchmaking:leave'); clearMM(); };

  return (
    <div
      onClick={() => navigate(`/call-connect?surface=${search.surface}`)}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px',
        background: 'linear-gradient(90deg, rgba(16,185,129,0.10), rgba(99,102,241,0.08))',
        borderBottom: '1px solid rgba(16,185,129,0.18)', cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      {/* spinner dot */}
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981', flexShrink: 0, boxShadow: '0 0 6px rgba(16,185,129,0.6)', animation: 'ssBarPulse 1.6s ease-in-out infinite' }} />
      <style>{`@keyframes ssBarPulse{0%,100%{opacity:1}50%{opacity:0.4}}`}</style>
      <span style={{ flex: 1, minWidth: 0, fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        Searching for {NOUN[search.surface] || 'call'}
      </span>
      <span style={{ marginLeft: 6, fontVariantNumeric: 'tabular-nums', opacity: 0.55, fontWeight: 500 }}>{clock}</span>
      <span style={{ fontSize: 10, color: '#10b981', fontWeight: 600, flexShrink: 0 }}>tap to return</span>
      <button
        onClick={stop}
        aria-label="Stop searching"
        style={{ flexShrink: 0, width: 20, height: 20, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.07)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}
      >
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>
  );
}

/* — Inbox: filter chips + earner banner + conversation rows — */
// Complexity is 46.4 Bloody hell...
export default function ConversationList({
  conversations = EMPTY_CONVERSATIONS, sortedConversations = EMPTY_CONVERSATIONS, pinnedSet = EMPTY_PINNED,
  selectedConversation, search, setSearch,
  onSelect, onTogglePin, hasPinned,
  isEarner = false, isPremium = false,
  onAddFriend, onRandomChat, randomBusy=false,
}) {
  const navigate = useNavigate();
  const [filterUnread, setFilterUnread] = useState(false);

  const totalUnread = conversations.filter(c => (c.unread_count || 0) > 0).length;
  // Complexity is 4.1 Everything is cool!
  const visible = sortedConversations.filter(c => {
    const query = search?.toLowerCase() || '';
    const matchesSearch = !query
      || (c.other_user_name || '').toLowerCase().includes(query)
      || (c.last_message || '').toLowerCase().includes(query);
    const matchesFilter = !filterUnread || c.unread_count > 0;
    return matchesSearch && matchesFilter;
  });

  return (
    <div className={styles.inbox}>

      {/* Payer search-in-progress strip */}
      <SearchStatusBar />

      {/* {onRandomChat && (
        <div style={{ padding: '10px 12px 0', background: 'var(--bg-card)' }}>
          <button
            onClick={onRandomChat}
            disabled={randomBusy}
            style={{
              width: '100%', padding: '10px 14px', borderRadius: 12, border: 'none',
              fontSize: 13, fontWeight: 800, fontFamily: 'inherit', letterSpacing: '0.01em',
              cursor: randomBusy ? 'default' : 'pointer', opacity: randomBusy ? 0.7 : 1,
              background: 'linear-gradient(135deg,#1f6feb,#388bfd)', color: '#fff',
              boxShadow: '0 2px 10px rgba(56,139,253,0.35)',
            }}
          >
            {randomBusy ? 'Finding someone…' : 'Random Chat'}
          </button>
        </div>
      )} */}

      {/* Filter chips */}
      <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-card)' }}>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <button
            onClick={() => setFilterUnread(false)}
            style={{
              padding: '4px 12px', borderRadius: 20,
              border: !filterUnread ? 'none' : '1px solid var(--border-color)',
              fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              background: !filterUnread ? 'linear-gradient(135deg,#1f6feb,#388bfd)' : 'var(--bg-input)',
              color: !filterUnread ? '#fff' : 'var(--text-muted)',
              transition: 'all 0.15s',
              boxShadow: !filterUnread ? '0 2px 10px rgba(56,139,253,0.35)' : 'none',
              letterSpacing: '0.01em',
            }}
          >
            All
          </button>
          <button
            onClick={() => setFilterUnread(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '4px 12px', borderRadius: 20,
              border: filterUnread ? 'none' : '1px solid var(--border-color)',
              fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              background: filterUnread ? 'linear-gradient(135deg,#1f6feb,#388bfd)' : 'var(--bg-input)',
              color: filterUnread ? '#fff' : 'var(--text-muted)',
              transition: 'all 0.15s',
              boxShadow: filterUnread ? '0 2px 10px rgba(56,139,253,0.35)' : 'none',
              letterSpacing: '0.01em',
            }}
          >
            Unread
            {totalUnread > 0 && (
              <span style={{
                minWidth: 16, height: 16, borderRadius: 8, padding: '0 4px',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 9.5, fontWeight: 800,
                background: filterUnread ? 'rgba(255,255,255,0.25)' : '#ec4899', color: '#fff',
              }}>
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </button>
          <button
            onClick={() => { () => (onRandomChat ? onRandomChat() : navigate('/chat-with-strangers')) }}
            disabled={randomBusy}
            aria-label="Start a new chat"
            style={{
              marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5,
              height: 26, padding: '0 10px', borderRadius: 14,
              border: '1px solid rgba(139,92,246,0.35)', background: 'rgba(139,92,246,0.12)',
              color: '#a78bfa', cursor: 'pointer', fontSize: 11, fontWeight: 600,
              fontFamily: 'inherit', whiteSpace: 'nowrap',
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            {randomBusy ? 'Finding.....' : 'New Chat'}
          </button>
        </div>
      </div>

      {/* Meet Companions CTA */}
      {isPremium && !isEarner && (
        <button
          onClick={() => navigate('/chat-queue')}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            width: 'calc(100% - 24px)', margin: '8px 12px 0',
            padding: '10px 14px', borderRadius: 12, border: 'none',
            background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(139,92,246,0.12))',
            borderTop: '1px solid rgba(99,102,241,0.18)',
            cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
            boxShadow: '0 2px 12px rgba(99,102,241,0.08)',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="10" fill="rgba(245,158,11,0.15)" stroke="#f59e0b" strokeWidth="1.5"/>
            <path d="M8 8h8M8 12h8M13 12 17 8M13 12 4 0 0 8 0" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round"/>
          </svg>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Meet Companions</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>Paid chat with verified female companions</div>
          </div>
          <svg style={{ marginLeft: 'auto', flexShrink: 0, opacity: 0.4 }} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6"/>
          </svg>
        </button>
      )}

      {/* List */}
      <div className={styles.inboxScroll}>
        {sortedConversations.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '52px 24px', gap: 8, textAlign: 'center' }}>
            <div style={{ width: 44, height: 44, borderRadius: 14, background: 'rgba(139,92,246,0.10)', border: '1px solid rgba(139,92,246,0.20)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 4 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.2px' }}>No messages yet</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6, maxWidth: 190 }}>Find someone and start a conversation.</div>
            <button onClick={() => navigate('/friends/discover')} style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 5, height: 30, padding: '0 12px', borderRadius: 14, border: '1px solid rgba(139,92,246,0.35)', background: 'rgba(139,92,246,0.10)', color: '#a78bfa', cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit' }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
              Discover People
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div style={{ padding: '36px 20px', textAlign: 'center' }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', margin: 0 }}>
              {filterUnread ? 'No unread messages.' : 'No results found.'}
            </p>
          </div>
        ) : (
          <>
            {hasPinned && visible.some(c => pinnedSet.has(c.id)) && (
              <div style={{
                padding: '8px 14px 3px', fontSize: 10, fontWeight: 800,
                color: '#10b981', letterSpacing: '0.08em', textTransform: 'uppercase',
                display: 'flex', alignItems: 'center', gap: 6,
              }}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M17 1c-1 0-1.74 5-2.31 6.061 9.93 6.831-3.16 16A2.07 2.07 0 0 0 15 10.121l 3.4-5.35.35a1 1 0 1 0 1.41 1.415-6.35 3.4 3.4a2.07 2.07 0 0 0 3.44-1.77L-16-3.15 4.77-4.77C21.77 7.4 22 6.22 22 5c0-2.21-2.69-4.5-5-4.5z"/>
                </svg>
                Pinned
              </div>
            )}
            {/* Complexity is 4.6 Everything is cool! */}
            {visible.map((conv, idx) => {
              const isPinned = pinnedSet.has(conv.id);
              const showRecentLabel = hasPinned && !isPinned && pinnedSet.has(visible[idx - 1]?.id);
              return (
                <React.Fragment key={conv.id}>
                  {showRecentLabel && (
                    <div style={{
                      padding: '8px 14px 3px', fontSize: 10, fontWeight: 800,
                      color: 'var(--text-muted)', letterSpacing: '0.08em', textTransform: 'uppercase',
                    }}>
                      Recent
                    </div>
                  )}
                  <ConversationRow
                    conv={conv}
                    isSelected={selectedConversation?.id === conv.id}
                    isPinned={isPinned}
                    onSelect={onSelect}
                    onTogglePin={onTogglePin}
                    onAddFriend={onAddFriend}
                  />
                </React.Fragment>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}