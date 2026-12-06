import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { friendsAPI, messagesAPI, followAPI } from '../../api';
import { useTranslation } from 'react-i18next';
import { useFollow } from '../../context/FollowContext';
import VoiceIntroPlayer from '../shared/VoiceIntroPlayer';
import { getSocket } from '../../utils/socketManager';
import UserAvatar from '../shared/UserAvatar';
import styles from './Friends.module.css';

import { useTheme } from '../../context/ThemeContext';
import { useBadges } from '../../context/BadgeContext';

const ACCENT = '#6366f1';
const DISCOVER_PATH = '/chat-with-strangers';

function myId() {
  try { return String(JSON.parse(localStorage.getItem('user') || '{}').id || ''); } catch { return ''; }
}

// Activate a row with Enter/Space like a button.
const onKeyActivate = fn => e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export default function Friends() {
  const { darkMode } = useTheme();
  const { refreshFriendRequests } = useBadges();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  const { isFollowing, toggleFollow } = useFollow();

  const [friends, setFriends] = useState([]);
  const [receivedRequests, setReceivedRequests] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [following, setFollowing] = useState([]);
  const [followingLoading, setFollowingLoading] = useState(true);
  const [followers, setFollowers] = useState([]);
  const [followersLoading, setFollowersLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [busyIds, setBusyIds] = useState(() => new Set()); // request/friend ids with an action in flight
  const [menuFor, setMenuFor] = useState(null); // friend_id whose menu is open
  const [tab, setTab] = useState(() => location.state?.followTab || 'friends');

  // ---- Toast ----
  const toastTimer = useRef(null);
  const showToast = useCallback((msg, type = 'success') => {
    clearTimeout(toastTimer.current);
    setToast({ msg, type });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // ---- Data ----
  // silent=true refreshes in the background without flashing skeletons.
  const fetchAllData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const [recvRes, friendRes, sentRes] = await Promise.allSettled([
      friendsAPI.getReceivedRequests(),
      friendsAPI.getFriends(),
      friendsAPI.getSentRequests(),
    ]);
    if (recvRes.status === 'fulfilled') setReceivedRequests(recvRes.value.data.requests || []);
    if (friendRes.status === 'fulfilled') setFriends(friendRes.value.data.friends || []);
    if (sentRes.status === 'fulfilled') setSentRequests(sentRes.value.data.requests || []);
    // Only treat it as an error when the main list failed - otherwise we'd show "No friends yet".
    setLoadError(friendRes.status !== 'fulfilled');
    setLoading(false);
  }, []);

  const fetchFollowing = useCallback(async (silent = false) => {
    if (!silent) setFollowingLoading(true);
    try { const res = await followAPI.getFollowing(); setFollowing(res.data?.following || []); }
    catch { /* keep current list */ }
    finally { setFollowingLoading(false); }
  }, []);

  const fetchFollowers = useCallback(async (silent = false) => {
    if (!silent) setFollowersLoading(true);
    try { const res = await followAPI.getFollowers(); setFollowers(res.data?.followers || []); }
    catch { /* keep current list */ }
    finally { setFollowersLoading(false); }
  }, []);

  useEffect(() => { fetchAllData(); fetchFollowing(); fetchFollowers(); }, [fetchAllData, fetchFollowing, fetchFollowers]);

  // Deep links from profile stats ({ followTab }) switch tabs.
  useEffect(() => {
    const ft = location.state?.followTab;
    if (ft === 'followers' || ft === 'following') setTab(ft);
  }, [location.state]);

  // ---- Realtime: friend events, presence, blocks. Re-attached on every socket (re)connect. ----
  useEffect(() => {
    const onFriendRequest = () => {
      friendsAPI.getReceivedRequests().then(r => setReceivedRequests(r.data.requests || [])).catch(() => {});
    };
    const onFriendAccepted = () => fetchAllData(true);
    const onFriendRemoved = ({ userIdA, userIdB }) => {
      const me = myId();
      const removedId = String(userIdA) === me ? userIdB : userIdA;
      setFriends(prev => prev.filter(f => String(f.id) !== String(removedId) && String(f.friend_id) !== String(removedId)));
    };
    const onStatusChange = ({ userId, status }) => {
      const online = status === 'online';
      const match = x => String(x.id) === String(userId) || String(x.friend_id) === String(userId);
      setFriends(prev => prev.map(f => (match(f) ? { ...f, is_online: online } : f)));
      setFollowers(prev => prev.map(f => (match(f) ? { ...f, is_online: online } : f)));
    };
    const onBlock = ({ userId, blocked }) => {
      if (!blocked || !userId) return;
      const id = String(userId);
      const keep = x => ![x.id, x.uuid, x.friend_id, x.sender_id, x.receiver_id, x.sender_uuid, x.receiver_uuid]
        .some(v => v != null && String(v) === id);
      setFriends(prev => prev.filter(keep));
      setReceivedRequests(prev => prev.filter(keep));
      setSentRequests(prev => prev.filter(keep));
      setFollowing(prev => prev.filter(f => String(f.id) !== id));
      setFollowers(prev => prev.filter(f => String(f.id) !== id));
    };

    const handlers = [
      ['friend:request', onFriendRequest],
      ['friend:accepted', onFriendAccepted],
      ['friend:removed', onFriendRemoved],
      ['user_status_change', onStatusChange],
      ['block:changed', onBlock],
    ];
    let sock = null;
    const detach = () => handlers.forEach(([ev, fn]) => sock?.off(ev, fn));
    const attach = () => {
      detach();
      sock = getSocket();
      handlers.forEach(([ev, fn]) => sock?.on(ev, fn));
      if (sock) fetchAllData(true); // catch up on anything missed while disconnected
    };
    sock = getSocket();
    handlers.forEach(([ev, fn]) => sock?.on(ev, fn));
    window.addEventListener('bloop:socket-connected', attach);
    return () => { detach(); window.removeEventListener('bloop:socket-connected', attach); };
  }, [fetchAllData]);

  // Close the ... menu on outside click / Escape; Escape also closes the confirm dialog.
  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return;
      setMenuFor(null);
      if (!confirmBusy) setConfirmAction(null);
    };
    const onDown = e => { if (!e.target.closest?.('[data-friend-menu]')) setMenuFor(null); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [confirmBusy]);

  // ---- Action helpers ----
  const withBusy = async (id, fn) => {
    if (busyIds.has(id)) return;
    setBusyIds(prev => new Set(prev).add(id));
    try { await fn(); }
    finally { setBusyIds(prev => { const n = new Set(prev); n.delete(id); return n; }); }
  };

  const handleAcceptRequest = req => withBusy(req.id, async () => {
    try {
      await friendsAPI.acceptRequest(req.id);
      setReceivedRequests(prev => prev.filter(r => r.id !== req.id));
      showToast(`You and ${req.name || 'they'} are now friends`);
      refreshFriendRequests();
      fetchAllData(true);
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to accept request', 'error');
    }
  });

  const handleRejectRequest = req => withBusy(req.id, async () => {
    try {
      await friendsAPI.rejectRequest(req.id);
      setReceivedRequests(prev => prev.filter(r => r.id !== req.id));
      showToast('Request declined');
      refreshFriendRequests();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to decline request', 'error');
    }
  });

  const handleCancelRequest = req => withBusy(req.id, async () => {
    try {
      await friendsAPI.cancelRequest(req.id);
      setSentRequests(prev => prev.filter(r => r.id !== req.id));
      showToast('Request withdrawn');
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to withdraw request', 'error');
    }
  });

  const handleRemoveFriend = friend => {
    setMenuFor(null);
    setConfirmAction({
      msg: `Remove ${friend.name || 'this person'} from your friends?`,
      confirmLabel: 'Remove',
      onConfirm: async () => {
        setConfirmBusy(true);
        try {
          await friendsAPI.removeFriend(friend.friend_id);
          setFriends(prev => prev.filter(f => String(f.friend_id) !== String(friend.friend_id)));
          showToast(`${friend.name || 'Friend'} removed`);
          setConfirmAction(null);
        } catch (err) {
          showToast(err.response?.data?.error || 'Failed to remove friend', 'error');
        } finally { setConfirmBusy(false); }
      },
    });
  };

  const handleMessageFriend = friend => withBusy(`msg-${friend.friend_id}`, async () => {
    setMenuFor(null);
    try {
      const response = await messagesAPI.getOrCreateConversation(friend.friend_id);
      if (!friend.is_online) showToast(`${friend.name || 'They'}'ll see your message when they're back`, 'info');
      navigate('/chat-with-strangers/messages', { state: { conversationId: response.data.conversation?.id || response.data.conversation_id } });
    } catch (err) {
      showToast(`Couldn't open the chat: ${err.response?.data?.error || err.message}`, 'error');
    }
  });

  // Keep the Following tab in sync when following/unfollowing from Followers.
  const handleToggleFollow = async user => {
    const before = isFollowing(user.id);
    const nowFollowing = await toggleFollow(user.id);
    if (nowFollowing === before) { showToast(t('follow.error'), 'error'); return; }
    if (nowFollowing) fetchFollowing(true);
    else setFollowing(prev => prev.filter(f => String(f.id) !== String(user.id)));
  };

  const handleUnfollow = async user => {
    const stillFollowing = await toggleFollow(user.id);
    if (stillFollowing) { showToast(t('follow.error'), 'error'); return; }
    setFollowing(prev => prev.filter(f => String(f.id) !== String(user.id)));
  };

  // ---- Derived lists ----
  const filterBySearch = items => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(i => (i.name || '').toLowerCase().includes(q) || (i.location || '').toLowerCase().includes(q));
  };

  const filteredReceived = filterBySearch(receivedRequests);
  const filteredSent = filterBySearch(sentRequests);
  const filteredFriends = filterBySearch([...friends].sort((a, b) => (b.is_online ? 1 : 0) - (a.is_online ? 1 : 0)));
  const filteredFollowing = filterBySearch(following);
  const filteredFollowers = filterBySearch(followers);

  // ---- Theme (sub text bumped for readable contrast) ----
  const text = darkMode ? '#f0f0fa' : '#0d0d1a';
  const sub = darkMode ? 'rgba(240,240,250,0.6)' : 'rgba(13,13,26,0.62)';
  const bdr = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.09)';
  const surface = darkMode ? 'rgba(255,255,255,0.04)' : '#fafafa';
  const hover = darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)';
  const pageBg = darkMode ? '#0d0d1a' : '#fff';
  const menuBg = darkMode ? '#1a1a2a' : '#fff';

  const rowStyle = { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 4px', cursor: 'pointer',
    borderRadius: 12, transition: 'background 0.12s', outlineOffset: 2 };
  const hoverProps = {
    onMouseEnter: e => { e.currentTarget.style.background = hover; },
    onMouseLeave: e => { e.currentTarget.style.background = 'transparent'; },
  };
  const iconBtn = { width: 34, height: 34, borderRadius: 9, border: `1px solid ${bdr}`, background: 'transparent', color: sub,
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 };

  const Avatar = ({ user, online }) => (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ borderRadius: '50%', overflow: 'hidden' }}><UserAvatar user={user} size={42} /></div>
      {online && <span style={{ position: 'absolute', bottom: 1, right: 1, width: 9, height: 9, borderRadius: '50%', background: '#22c55e', border: `2px solid ${pageBg}` }} />}
    </div>
  );

  const NameLine = ({ name, age }) => (
    <div style={{ fontSize: 13.5, fontWeight: 600, color: text, marginBottom: 2, display: 'flex', alignItems: 'baseline', gap: 5, minWidth: 0 }}>
      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
      {age && <span style={{ fontSize: 11.5, color: sub, fontWeight: 400, flexShrink: 0 }}>{age}</span>}
    </div>
  );

  const SectionLabel = ({ label, count }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '14px 4px 6px' }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: sub, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{label}</span>
      {count > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: sub }}>{count}</span>}
    </div>
  );

  const Skeletons = ({ n = 4 }) => Array.from({ length: n }, (_, i) => (
    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 4px', animation: 'fPulse 1.4s ease-in-out infinite' }}>
      <div style={{ width: 42, height: 42, borderRadius: '50%', background: darkMode ? 'rgba(255,255,255,0.07)' : '#eaeaea', flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        <div style={{ width: '38%', height: 11, background: darkMode ? 'rgba(255,255,255,0.07)' : '#eaeaea', borderRadius: 6, marginBottom: 6 }} />
        <div style={{ width: '25%', height: 9, background: darkMode ? 'rgba(255,255,255,0.04)' : '#f0f0f0', borderRadius: 6 }} />
      </div>
    </div>
  ));

  const Empty = ({ title, hint, cta }) => (
    <div style={{ padding: '32px 8px', textAlign: 'center' }}>
      <div style={{ fontWeight: 700, color: text, fontSize: 14.5, marginBottom: 4 }}>{title}</div>
      {hint && <div style={{ fontSize: 12.5, color: sub, marginBottom: cta ? 14 : 0 }}>{hint}</div>}
      {cta && (
        <button onClick={() => navigate(DISCOVER_PATH)}
          style={{ padding: '9px 18px', borderRadius: 10, border: 'none', background: ACCENT, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
          Find people
        </button>
      )}
    </div>
  );

  const Divider = () => <div style={{ height: 1, background: bdr, margin: '2px 0' }} />;

  const TABS = [
    { key: 'friends', label: 'Friends', count: friends.length },
    { key: 'requests', label: 'Requests', count: receivedRequests.length, badge: true },
    { key: 'following', label: t('follow.followingTitle'), count: following.length },
    { key: 'followers', label: t('follow.followersTitle'), count: followers.length },
  ];

  // ---- Tab bodies ----
  const renderFriends = () => {
    if (loading) return <Skeletons />;
    if (loadError) return (
      <div style={{ padding: '32px 8px', textAlign: 'center' }}>
        <div style={{ fontWeight: 700, color: text, marginBottom: 4 }}>Couldn't load your friends</div>
        <div style={{ fontSize: 12.5, color: sub, marginBottom: 14 }}>Check your connection and try again.</div>
        <button onClick={() => fetchAllData()} style={{ padding: '9px 18px', borderRadius: 10, border: `1px solid ${bdr}`,
          background: 'transparent', color: text, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Retry</button>
      </div>
    );
    if (filteredFriends.length === 0) return searchQuery
      ? <Empty title="No friends match your search" />
      : <Empty title="No friends yet" hint="Meet people on Discover and send a friend request." cta />;
    return filteredFriends.map((friend, i) => {
      const open = () => navigate(`/profile/${friend.friend_id}`);
      return (
        <div key={friend.friend_id}>
          <div role="button" tabIndex={0} style={rowStyle} onClick={open} onKeyDown={onKeyActivate(open)} {...hoverProps}>
            <Avatar user={friend} online={friend.is_online} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <NameLine name={friend.name} age={friend.age} />
              <div style={{ fontSize: 11.5, color: friend.is_online ? '#16a34a' : sub, fontWeight: friend.is_online ? 600 : 400 }}>
                {friend.is_online ? 'Online' : (friend.location || 'Offline')}
              </div>
            </div>
            <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} style={{ display: 'flex', gap: 6, position: 'relative' }} data-friend-menu>
              <button aria-label={`Message ${friend.name}`} disabled={busyIds.has(`msg-${friend.friend_id}`)} onClick={() => handleMessageFriend(friend)} style={iconBtn}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              </button>
              <button aria-label={`More options for ${friend.name}`} aria-haspopup="menu" aria-expanded={menuFor === friend.friend_id}
                onClick={() => setMenuFor(m => (m === friend.friend_id ? null : friend.friend_id))} style={iconBtn}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/>
                  <circle cx="19" cy="12" r="1.8"/></svg>
              </button>
              {menuFor === friend.friend_id && (
                <div role="menu" style={{ position: 'absolute', top: 40, right: 0, zIndex: 20, minWidth: 178, background: menuBg, border: `1px solid ${bdr}`,
                  borderRadius: 12, boxShadow: '0 10px 30px rgba(0,0,0,0.2)', overflow: 'hidden' }}>
                  {[
                    { label: 'Message', onClick: () => handleMessageFriend(friend) },
                    { label: 'View profile', onClick: () => { setMenuFor(null); open(); } },
                    { label: 'Remove friend', onClick: () => handleRemoveFriend(friend), danger: true },
                  ].map(item => (
                    <button key={item.label} role="menuitem" onClick={item.onClick}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '11px 14px', border: 'none', background: 'transparent',
                        color: item.danger ? '#ef4444' : text, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                      onMouseEnter={e => { e.currentTarget.style.background = hover; }} onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {i < filteredFriends.length - 1 && <Divider />}
        </div>
      );
    });
  };

  const renderRequests = () => {
    if (loading) return <Skeletons n={3} />;
    if (!filteredReceived.length && !filteredSent.length) return searchQuery
      ? <Empty title="No requests match your search" />
      : <Empty title="No pending requests" hint="Requests you send or receive show up here." />;
    return (
      <>
        {filteredReceived.length > 0 && <SectionLabel label="Received" count={filteredReceived.length} />}
        {filteredReceived.map((req, i) => {
          const busy = busyIds.has(req.id);
          const open = () => req.sender_uuid && navigate(`/profile/${req.sender_uuid}`);
          return (
            <div key={`recv-${req.id}`}>
              <div role="button" tabIndex={0} style={rowStyle} onClick={open} onKeyDown={onKeyActivate(open)} {...hoverProps}>
                <Avatar user={req} online={req.is_online} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <NameLine name={req.name} age={req.age} />
                  <div style={{ fontSize: 11.5, color: sub, fontStyle: req.message ? 'italic' : 'normal',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {req.message ? `"${req.message}"` : (req.location || 'Wants to be friends')}
                  </div>
                </div>
                <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button disabled={busy} onClick={() => handleAcceptRequest(req)}
                    style={{ padding: '7px 14px', fontSize: 12, fontWeight: 700, borderRadius: 9, border: 'none',
                      background: '#10b981', color: '#fff', cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit' }}>
                    Accept
                  </button>
                  <button disabled={busy} aria-label={`Decline request from ${req.name}`} onClick={() => handleRejectRequest(req)} style={{ ...iconBtn, opacity: busy ? 0.6 : 1 }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </div>
              </div>
              {i < filteredReceived.length - 1 && <Divider />}
            </div>
          );
        })}

        {filteredSent.length > 0 && <SectionLabel label="Sent" count={filteredSent.length} />}
        {filteredSent.map((req, i) => {
          const busy = busyIds.has(req.id);
          const open = () => req.receiver_uuid && navigate(`/profile/${req.receiver_uuid}`);
          return (
            <div key={`sent-${req.id}`}>
              <div role="button" tabIndex={0} style={rowStyle} onClick={open} onKeyDown={onKeyActivate(open)} {...hoverProps}>
                <Avatar user={req} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <NameLine name={req.name} age={req.age} />
                  <div style={{ fontSize: 11.5, color: sub, display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#f59e0b', flexShrink: 0 }} />
                    Pending
                  </div>
                </div>
                <button disabled={busy} onClick={e => { e.stopPropagation(); handleCancelRequest(req); }} onKeyDown={e => e.stopPropagation()}
                  style={{ fontSize: 12, fontWeight: 700, color: text, background: 'transparent', border: `1px solid ${bdr}`,
                    cursor: busy ? 'default' : 'pointer', padding: '6px 12px', borderRadius: 9, flexShrink: 0, opacity: busy ? 0.6 : 1, fontFamily: 'inherit' }}>
                  Withdraw
                </button>
              </div>
              {i < filteredSent.length - 1 && <Divider />}
            </div>
          );
        })}
      </>
    );
  };

  const renderFollowers = () => {
    if (followersLoading) return <Skeletons n={3} />;
    if (filteredFollowers.length === 0) return searchQuery
      ? <Empty title={t('follow.noMatch')} />
      : <Empty title={t('follow.emptyFollowers')} hint={t('follow.emptyFollowersHint')} />;
    return filteredFollowers.map((u, i) => {
      const followed = isFollowing(u.id);
      const open = () => navigate(`/profile/${u.id}`);
      return (
        <div key={u.id}>
          <div role="button" tabIndex={0} style={rowStyle} onClick={open} onKeyDown={onKeyActivate(open)} {...hoverProps}>
            <Avatar user={u} online={u.is_online} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <NameLine name={u.name} />
              <div style={{ fontSize: 11.5, color: u.is_online ? '#16a34a' : sub, fontWeight: u.is_online ? 600 : 400 }}>
                {u.is_online ? t('follow.online') : t('follow.offline')}
              </div>
            </div>
            <button
              aria-label={followed ? t('follow.followingName', { name: u.name }) : t('follow.followName', { name: u.name })}
              aria-pressed={followed}
              onClick={e => { e.stopPropagation(); handleToggleFollow(u); }} onKeyDown={e => e.stopPropagation()}
              style={{ padding: '6px 12px', borderRadius: 9, border: `1px solid ${followed ? bdr : ACCENT}`,
                background: followed ? 'transparent' : 'rgba(99,102,241,0.12)', color: followed ? sub : ACCENT, fontSize: 12,
                fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, fontFamily: 'inherit', flexShrink: 0 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill={followed ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
              {followed ? t('follow.following') : t('follow.follow')}
            </button>
          </div>
          {i < filteredFollowers.length - 1 && <Divider />}
        </div>
      );
    });
  };

  const renderFollowing = () => {
    if (followingLoading) return <Skeletons n={3} />;
    if (filteredFollowing.length === 0) return searchQuery
      ? <Empty title={t('follow.noMatch')} />
      : <Empty title={t('follow.emptyFollowing')} hint={t('follow.emptyFollowingHint')} cta />;
    return filteredFollowing.map((earner, i) => {
      const hasModes = earner.audio_available != null || earner.video_available != null || earner.chat_available != null;
      const isAvailable = hasModes ? !!(earner.audio_available || earner.video_available || earner.chat_available) : !!earner.is_online;
      const modes = [earner.audio_available && t('follow.modeAudio'), earner.video_available && t('follow.modeVideo'),
        earner.chat_available && t('follow.modeChat')].filter(Boolean).join(' · ');
      const open = () => navigate(`/profile/${earner.id}`);
      return (
        <div key={earner.id}>
          <div role="button" tabIndex={0} style={rowStyle} onClick={open} onKeyDown={onKeyActivate(open)} {...hoverProps}>
            <Avatar user={earner} online={isAvailable} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <NameLine name={earner.name} />
              <div style={{ fontSize: 11.5, color: isAvailable ? '#16a34a' : sub, fontWeight: isAvailable ? 600 : 400 }}>
                {isAvailable ? (modes || t('follow.online')) : t('follow.offline')}
              </div>
            </div>
            {earner.voice_intro_url && (
              <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} style={{ flexShrink: 0 }}>
                <VoiceIntroPlayer src={earner.voice_intro_url} durationSec={earner.voice_intro_duration_sec} compact />
              </div>
            )}
            <button aria-label={t('follow.unfollowName', { name: earner.name })} title={t('follow.unfollow')}
              onClick={e => { e.stopPropagation(); handleUnfollow(earner); }} onKeyDown={e => e.stopPropagation()} style={iconBtn}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
          </div>
          {i < filteredFollowing.length - 1 && <Divider />}
        </div>
      );
    });
  };

  const body = { friends: renderFriends, requests: renderRequests, following: renderFollowing, followers: renderFollowers }[tab] || renderFriends;

  return (
    <div className={styles.container} style={darkMode ? { background: pageBg } : {}}>
      {toast && (
        <div role="status" aria-live="polite" style={{
          position: 'fixed', top: 76, left: '50%', transform: 'translateX(-50%)',
          padding: '10px 22px', borderRadius: 12, zIndex: 10001,
          background: toast.type === 'error' ? '#ef4444' : toast.type === 'info' ? ACCENT : '#10b981',
          color: '#fff', fontSize: 13.5, fontWeight: 600, boxShadow: '0 4px 20px rgba(0,0,0,0.18)',
          animation: 'fSlide 0.22s ease', maxWidth: '90vw', textAlign: 'center',
        }}>{toast.msg}</div>
      )}

      {confirmAction && (
        <div onClick={() => !confirmBusy && setConfirmAction(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10002, backdropFilter: 'blur(6px)' }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="friends-confirm-msg" onClick={e => e.stopPropagation()}
            style={{ background: darkMode ? '#13131f' : '#fff', borderRadius: 20, padding: '24px 24px 20px', maxWidth: 320, width: '90%', textAlign: 'center', border: `1px solid ${bdr}` }}>
            <p id="friends-confirm-msg" style={{ fontSize: 15, fontWeight: 600, color: text, margin: '0 0 18px', lineHeight: 1.4 }}>{confirmAction.msg}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button onClick={() => setConfirmAction(null)} disabled={confirmBusy} style={{ padding: '9px 20px', borderRadius: 10, border: `1px solid ${bdr}`,
                background: 'transparent', color: text, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
              <button onClick={confirmAction.onConfirm} disabled={confirmBusy} autoFocus style={{ padding: '9px 20px', borderRadius: 10, border: 'none',
                background: '#ef4444', color: '#fff', fontSize: 13, fontWeight: 700, cursor: confirmBusy ? 'default' : 'pointer', opacity: confirmBusy ? 0.7 : 1, fontFamily: 'inherit' }}>
                {confirmBusy ? 'Removing...' : confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search */}
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <svg style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} width="13" height="13" viewBox="0 0 24 24"
          fill="none" stroke={sub} strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="search" aria-label="Search people" placeholder="Search by name or location"
          value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
          style={{ width: '100%', padding: '9px 14px 9px 34px', borderRadius: 10, border: `1px solid ${bdr}`, background: surface, color: text, fontSize: 13.5,
            outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }} />
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="People" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 6, scrollbarWidth: 'none' }}>
        {TABS.map(tb => {
          const active = tab === tb.key;
          return (
            <button key={tb.key} role="tab" aria-selected={active} onClick={() => { setTab(tb.key); setMenuFor(null); }}
              style={{ padding: '7px 13px', borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
                border: `1px solid ${active ? ACCENT : bdr}`, background: active ? 'rgba(99,102,241,0.12)' : 'transparent', color: active ? ACCENT : sub,
                display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {tb.label}
              {tb.badge && tb.count > 0
                ? <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: '#ef4444', color: '#fff',
                    fontSize: 10.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{tb.count}</span>
                : tb.count > 0 && <span style={{ opacity: 0.8 }}>{tb.count}</span>}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" style={{ paddingTop: 4 }}>{body()}</div>

      <style>{`
        @keyframes fSlide { from { opacity:0; transform: translateX(-50%) translateY(-8px); } to { opacity:1; transform: translateX(-50%) translateY(0); } }
        @keyframes fPulse { 0%,100% { opacity:1; } 50% { opacity:0.45; } }
      `}</style>
    </div>
  );
}
