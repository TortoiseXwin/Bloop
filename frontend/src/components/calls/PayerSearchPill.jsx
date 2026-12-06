import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSocket } from '../../utils/socketManager';
import SearchStatusPill, { useSearchPillSlot } from './SearchStatusPill';
import { readMmState as readSearch, clearMmState as clearSearch } from '../../utils/mmState';

const HIDDEN_ROUTES = ['/call-connect', '/payer-chat-search', '/random-audio', '/random-video', '/chat-queue', '/chat-with-strangers/messages'];

const NOUN = { audio: 'Voice call', video: 'Video call', chat: 'Chat' };
const ICON = {
  audio: <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" />,
  video: <><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></>,
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
};

/* Global "search in progress" pill docked top-centre while the payer browses other pages. */
export default function PayerSearchPill({ left = 0, right = 0, placement = 'above-nav' }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hidden = HIDDEN_ROUTES.some(r => pathname.startsWith(r));

  const [search, setSearch] = useState(readSearch);
  const [phase, setPhase] = useState('searching'); // searching | matched | timeout
  const [lastSurface, setLastSurface] = useState(null);
  const [, tick] = useState(0);

  const user = useMemo(() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } }, []);

  useEffect(() => {
    const sync = () => setSearch(readSearch());
    window.addEventListener('bloop:mm-change', sync);
    return () => window.removeEventListener('bloop:mm-change', sync);
  }, []);

  useEffect(() => { setSearch(readSearch()); }, [pathname]);

  useEffect(() => {
    if (!search || hidden) return;
    const id = setInterval(() => {
      if (!readSearch()) { setSearch(null); return; }
      tick(n => n + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [search, hidden]);

  // While away from the connect page nobody else listens — this pill owns the outcome.
  useEffect(() => {
    if (hidden || !search) return;
    const s = getSocket();
    if (!s) return;
    const surface = search.surface;

    const onMatched = () => { setLastSurface(surface); setPhase('matched'); clearSearch(); };
    const onTimeout = () => { setLastSurface(surface); setPhase('timeout'); clearSearch(); };
    const onCancelled = () => clearSearch();

    s.on('matchmaking:matched', onMatched);
    s.on('matchmaking:timeout', onTimeout);
    s.on('matchmaking:cancelled', onCancelled);
    return () => {
      s.off('matchmaking:matched', onMatched);
      s.off('matchmaking:timeout', onTimeout);
      s.off('matchmaking:cancelled', onCancelled);
    };
  }, [hidden, search]);

  useEffect(() => {
    if (phase !== 'matched') return;
    const t = setTimeout(() => setPhase('searching'), 4000);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => { if (search) setPhase('searching'); }, [search]);

  const showResult = phase !== 'searching';
  const visible = !hidden && (!!search || showResult);
  useSearchPillSlot(visible);

  if (!visible) return null;

  const surface = search?.surface || lastSurface || 'audio';
  const elapsed = search ? Math.floor((Date.now() - search.ts) / 1000) : 0;
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  const goBack = () => navigate(`/call-connect?surface=${surface}`);
  const stop = () => {
    getSocket()?.emit('matchmaking:leave');
    clearSearch();
  };

  const retry = () => {
    setPhase('searching');
    navigate('/call-connect', { state: { autoConnect: surface } });
  };

  const title = phase === 'matched' ? "You're matched!"
    : phase === 'timeout' ? 'No one available right now'
    : `Finding a ${NOUN[surface].toLowerCase()}`;
  const sub = phase === 'matched' ? 'Connecting you now...'
    : phase === 'timeout' ? 'Try again in a moment'
    : <><span style={{ color: '#f43f5e', fontVariantNumeric: 'tabular-nums' }}>{clock}</span> · Tap to return</>;

  return (
    <SearchStatusPill
      left={left} right={right} placement={placement}
      tone={phase === 'matched' ? 'matched' : phase === 'timeout' ? 'idle' : 'searching'}
      user={user} icon={ICON[surface]} title={title} sub={sub}
      onClick={phase === 'timeout' ? undefined : goBack} ariaLabel="Return to search"
      action={phase === 'timeout' ? { label: 'Retry', onClick: retry, variant: 'primary' }
        : phase === 'searching' ? { label: 'Stop', onClick: stop, variant: 'outline', ariaLabel: 'Stop searching' }
        : null}
    />
  );
}
