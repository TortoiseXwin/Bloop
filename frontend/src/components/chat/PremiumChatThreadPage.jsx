import React, { useState, useEffect, useCallback, useRef, useMemo, Fragment } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { usePaymentGate } from '../../hooks/usePaymentGate';
import { useTheme } from '../../context/ThemeContext';
import { useCoins } from '../../context/CoinsContext';
import { useCall } from '../../context/CallContext';
import { premiumChatAPI, safetyAPI } from '../../api';
import { useTranslation } from 'react-i18next';
import { useToast } from '../../context/ToastContext';
import UserAvatar from '../shared/UserAvatar';
import { getSocket } from '../../utils/socketManager';
import { useBadges } from '../../context/BadgeContext';
import { useE2EE } from '../social/messages/useE2EE';
import E2EEKeyNotice from '../shared/E2EEKeyNotice';

function getCurrentUser() {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
}

// User ids are UUID strings; Number() on them is NaN, so always compare as strings.
const sameUser = (a, b) => a != null && b != null && String(a) === String(b);

/* ── Avatar ──────────────────────────────────────────────────────────────── */
function Avatar({ src, name, size = 40 }) {
  const initials = (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  // Photos, illustrated and picker avatars (with broken-photo fallback) go through UserAvatar
  if (src) return <UserAvatar user={{ profile_picture: src, name }} size={size} />;
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: '#fff', fontSize: size * 0.33, fontWeight: 700,
    }}>{initials}</div>
  );
}

/* ── Countdown ───────────────────────────────────────────────────────────── */
function useCountdown(expiresAt) {
  const [secsLeft, setSecsLeft] = useState(() => {
    if (!expiresAt) return null;
    return Math.max(0, Math.round((new Date(expiresAt) - Date.now()) / 1000));
  });

  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => setSecsLeft(Math.max(0, Math.round((new Date(expiresAt) - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [expiresAt]);

  if (secsLeft === null) return null;
  if (secsLeft <= 0) return 'Expired';
  const h = Math.floor(secsLeft / 3600);
  const m = Math.floor((secsLeft % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/* ── BundleMeter ─────────────────────────────────────────────────────────── */
function BundleMeter({ billing, darkMode }) {
  if (!billing) return null;
  const { free_messages_remaining, bundle_messages_used } = billing;

  if (free_messages_remaining > 0) {
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        padding: '3px 10px', borderRadius: 99,
        background: darkMode ? 'rgba(34,197,94,0.15)' : 'rgba(34,197,94,0.12)',
        color: '#16a34a', fontSize: 11, fontWeight: 700, flexShrink: 0,
      }}>
        {free_messages_remaining} free
      </span>
    );
  }

  if (bundle_messages_used > 0) {
    const BUNDLE_SIZE = 2;
    const remaining = BUNDLE_SIZE - bundle_messages_used;
    const dots = Array.from({ length: BUNDLE_SIZE }, (_, i) => (
      <span key={i} style={{
        width: 7, height: 7, borderRadius: '50%',
        background: i < bundle_messages_used ? '#6366f1' : (darkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)'),
        display: 'inline-block',
      }} />
    ));
    return (
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 3,
        padding: '3px 10px', borderRadius: 99,
        background: darkMode ? 'rgba(99,102,241,0.15)' : 'rgba(99,102,241,0.1)',
        color: '#6366f1', fontSize: 11, fontWeight: 700, flexShrink: 0,
      }}>
        {dots}
        <span style={{ marginLeft: 4 }}>{remaining} left</span>
      </span>
    );
  }

  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '3px 10px', borderRadius: 99,
      background: darkMode ? 'rgba(245,158,11,0.15)' : 'rgba(245,158,11,0.1)',
      color: '#d97706', fontSize: 11, fontWeight: 700, flexShrink: 0,
    }}>
      5 coins next
    </span>
  );
}

/* ── Ticks ───────────────────────────────────────────────────────────────── */
function Ticks({ read, darkMode, onOutgoing }) {
  const color = onOutgoing
    ? (read ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)')
    : (read ? (darkMode ? '#f4f4f4' : '#111') : 'rgba(128,128,128,0.5)');
  return (
    <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden style={{ flexShrink: 0, marginLeft: 2 }}>
      <polyline points="1 5 4 8 9 1" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {read && <polyline points="5 5 8 8 13 1" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

const QUICK_EMOJIS_T = ['❤️', '😂', '😮', '😢', '🙏', '👍'];
const COMPOSER_EMOJIS_T = ['😀', '😂', '🥰', '😍', '😘', '😊', '😉', '😎', '🤩', '🥳', '😭', '😅', '🙏', '❤️', '🔥', '✨', '👍', '👏', '🎉', '💯', '🌹', '💋', '🥂', '💫'];

/* ── MessageBubble ───────────────────────────────────────────────────────── */
function MessageBubble({ msg, isMine, partnerLastReadAt, partnerName, partnerPicture, darkMode, msgReactions, onReact, decrypt }) {
  const [showPicker, setShowPicker] = useState(false);
  const [hovered, setHovered] = useState(false);
  const isDeleted = Boolean(msg.is_deleted || msg.deleted_at);

  const isRead = isMine && partnerLastReadAt && new Date(msg.created_at) <= new Date(partnerLastReadAt);
  const time = msg.created_at
    ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';
  const bubbleBg = isMine ? (darkMode ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'linear-gradient(135deg, #1a1a2e, #312e81)') : (darkMode ? '#1e1e32' : '#ffffff');
  const bubbleBdr = isMine ? 'transparent' : (darkMode ? 'rgba(255,255,255,0.08)' : '#e5e5e5');
  const textColor = isMine ? '#ffffff' : (darkMode ? '#fefefe' : '#111111');
  const metaColor = isMine ? 'rgba(255,255,255,0.55)' : (darkMode ? '#888' : '#777');
  const bubbleShadow = isMine ? '0 3px 12px rgba(99,102,241,0.35)' : '0 1px 4px rgba(0,0,0,0.06)';
  const reactionEntries = Object.entries(msgReactions || {}).filter(([, v]) => v.count > 0);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setShowPicker(false); }}
      style={{ display: 'flex', alignItems: 'flex-end', gap: 5, justifyContent: isMine ? 'flex-end' : 'flex-start' }}>
      {!isMine && <Avatar src={partnerPicture} name={partnerName} size={18} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxWidth: '82%', alignItems: isMine ? 'flex-end' : 'flex-start', position: 'relative' }}>
        {showPicker && onReact && (
          <div style={{
            position: 'absolute', [isMine ? 'right' : 'left']: 0, bottom: 'calc(100% + 6px)', zIndex: 10,
            background: darkMode ? '#1e1e30' : '#fff', border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : '#e5e5e5'}`,
            borderRadius: 24, padding: '5px 8px', display: 'flex', gap: 2, boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
            animation: 'fadeUp 0.15s ease both', whiteSpace: 'nowrap'
          }}>
            {QUICK_EMOJIS_T.map(e => (
              <button key={e} onClick={() => { onReact(msg.id, e); setShowPicker(false); }}
                style={{ fontSize: 20, background: 'none', border: 'none', cursor: 'pointer', padding: '2px 3px', borderRadius: 8, lineHeight: 1 }}>
                {e}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexDirection: isMine ? 'row' : 'row-reverse' }}>
          {!msg.pending && onReact && (hovered || showPicker) && (
            <button onClick={() => setShowPicker(v => !v)} style={{
              width: 22, height: 22, borderRadius: '50%',
              border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : '#e5e5e5'}`, background: 'none',
              color: darkMode ? '#aaa' : '#777', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0, fontSize: 14, lineHeight: 1
            }}>+</button>
          )}
          <div style={{
            padding: '8px 11px 6px', borderRadius: isMine ? '16px 16px 3px 16px' : '16px 16px 16px 3px',
            background: bubbleBg, border: `1px solid ${bubbleBdr}`, color: textColor,
            fontSize: 13.5, lineHeight: 1.4, boxShadow: bubbleShadow,
            opacity: msg.pending ? 0.6 : 1, transition: 'opacity 0.2s', overflowWrap: 'anywhere'
          }}>
            <div style={isDeleted ? { fontStyle: 'italic', opacity: 0.65 } : undefined}>
              {isDeleted ? 'Message deleted' : (msg.pending ? msg.body : decrypt(msg))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2, marginTop: 3, color: metaColor, fontSize: 9, lineHeight: '9px' }}>
              <span>{time}</span>
              {isMine && <Ticks read={isRead} darkMode={darkMode} onOutgoing />}
            </div>
          </div>
        </div>
        {reactionEntries.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, justifyContent: isMine ? 'flex-end' : 'flex-start' }}>
            {reactionEntries.map(([emoji, { count, mine }]) => (
              <button key={emoji} onClick={() => onReact && onReact(msg.id, emoji)}
                style={{
                  padding: '2px 7px', borderRadius: 999, border: `1px solid ${mine ? '#6366f1' : (darkMode ? 'rgba(255,255,255,0.15)' : '#e5e5e5')}`,
                  background: mine ? 'rgba(99,102,241,0.15)' : (darkMode ? 'rgba(255,255,255,0.05)' : '#f7f7f7'), fontSize: 12, cursor: 'pointer',
                  color: darkMode ? '#fefefe' : '#111', display: 'flex', alignItems: 'center', gap: 3, fontFamily: 'inherit'
                }}>
                {emoji} {count > 1 && <span style={{ fontSize: 9, fontWeight: 700 }}>{count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {isMine && <div style={{ width: 18, flexShrink: 0 }} />}
    </div>
  );
}

/* ── Main ────────────────────────────────────────────────────────────────── */
export default function PremiumChatThreadPage() {
  const { threadId } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const globalToast = useToast();
  const { setActivePremiumThread } = useBadges();

  useEffect(() => {
    setActivePremiumThread(threadId);
    return () => setActivePremiumThread(null);
  }, [threadId, setActivePremiumThread]);

  const { darkMode, toggleDarkMode } = useTheme();
  const { balance: coinBalance } = useCoins();
  const { initiateCall } = useCall();
  const { charge, PaymentModalSlot } = usePaymentGate();
  const sendRef = useRef(null);
  const retryIdRef = useRef(null);
  const currentUser = useMemo(getCurrentUser, []);

  const [threadMeta, setThreadMeta] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partnerLastReadAt, setPartnerLastReadAt] = useState(null);
  const [expired, setExpired] = useState(false);
  const [toast, setToast] = useState('');
  const [showBlockMenu, setShowBlockMenu] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [newMsgBanner, setNewMsgBanner] = useState(false);
  const [reactions, setReactions] = useState({});
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const bottomRef = useRef(null);
  const msgsRef = useRef(null);
  const atBottomRef = useRef(true);
  const typingTimer = useRef(null);
  const isTypingRef = useRef(false);

  const iAmPayer = threadMeta ? sameUser(threadMeta.payer_uuid ?? threadMeta.payer_id, currentUser.id) : null;
  const partnerId = threadMeta
    ? (iAmPayer ? (threadMeta.earner_uuid ?? threadMeta.earner_id) : (threadMeta.payer_uuid ?? threadMeta.payer_id))
    : null;

  const { encrypt, decrypt } = useE2EE(partnerId);
  const partner = threadMeta
    ? (iAmPayer ? { name: threadMeta.earner_name, avatar: threadMeta.earner_avatar }
      : { name: threadMeta.payer_name, avatar: threadMeta.payer_avatar })
    : null;

  // GET /threads/:threadId returns free_remaining (not free_messages_remaining)
  const billing = threadMeta ? {
    free_messages_remaining: threadMeta.free_messages_remaining ?? threadMeta.free_remaining,
    bundle_messages_used: threadMeta.bundle_messages_used,
  } : null;

  const countdown = useCountdown(threadMeta?.expires_at);
  const countdownAmber = countdown && countdown !== 'Expired'
    && (new Date(threadMeta?.expires_at) - Date.now()) < 3600000;

  /* ── Load thread + messages ────────────────────────────────────────────── */
  useEffect(() => {
    let cancelled = false;
    setInputText('');
    setMessages([]);
    setThreadMeta(null);
    setLoading(true);
    setError('');
    setExpired(false);
    retryIdRef.current = null;

    async function load() {
      try {
        const [metaRes, msgRes] = await Promise.all([
          premiumChatAPI.getThread(threadId),
          premiumChatAPI.getMessages(threadId),
        ]);
        if (cancelled) return;
        const meta = metaRes.data;
        setThreadMeta(meta);
        setMessages(msgRes.data.messages || []);
        const isPayerRole = sameUser(meta.payer_uuid ?? meta.payer_id, currentUser.id);
        setPartnerLastReadAt(isPayerRole ? meta.earner_last_read_at : meta.payer_last_read_at);
        if (meta.expires_at && new Date(meta.expires_at) <= new Date()) setExpired(true);
      } catch (e) {
        if (!cancelled) setError(e?.response?.data?.error || 'Failed to load thread');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [threadId, currentUser.id]);

  /* ── Scroll to bottom on new messages ──────────────────────────────────── */
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, partnerTyping]);

  /* ── Emit read receipt on mount and when messages change ───────────────── */
  useEffect(() => {
    if (!messages.length) return;
    const sock = getSocket();
    if (!sock) return;
    const last = messages[messages.length - 1];
    if (last?.id) sock.emit('premium_chat:read', { threadId, lastMessageId: last.id });
  }, [messages, threadId]);

  /* ── Socket listeners ──────────────────────────────────────────────────── */
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;

    const onMessage = (data) => {
      if (Number(data.threadId) !== parseInt(threadId)) return;
      // Normalize camelCase socket payload to snake_case
      const msg = {
        id: data.id ?? data.messageId,
        sender_id: data.sender_id ?? data.senderId,
        body: data.body,
        ciphertext: data.ciphertext,
        nonce: data.nonce,
        is_encrypted: data.is_encrypted,
        created_at: data.created_at ?? data.createdAt,
        client_message_id: data.client_message_id ?? data.clientMessageId,
        coins_charged: data.coins_charged ?? data.coinsCharged ?? 0,
      };
      setMessages(prev => {
        if (msg.client_message_id && prev.some(m => m.client_message_id === msg.client_message_id)) return prev;
        if (msg.id && prev.some(m => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      if (!sameUser(msg.sender_id, currentUser.id) && !atBottomRef.current) setNewMsgBanner(true);
      if (msg.id) sock.emit('premium_chat:read', { threadId, lastMessageId: msg.id });
    };

    const onReaction = ({ messageId, emoji, senderId }) => {
      if (sameUser(senderId, currentUser.id)) return;
      setReactions(prev => {
        const cur = { ...(prev[messageId] || {}) };
        const ex = cur[emoji] || { count: 0, mine: false };
        cur[emoji] = { ...ex, count: ex.count + 1 };
        return { ...prev, [messageId]: cur };
      });
    };

    const onPartnerTyping = ({ threadId: tid, isTyping }) => {
      if (String(tid) !== String(threadId)) return;
      setPartnerTyping(isTyping);
    };

    const onReadReceipt = ({ threadId: tid, readAt }) => {
      if (String(tid) !== String(threadId)) return;
      setPartnerLastReadAt(readAt);
    };

    const onThreadExpired = ({ threadId: tid }) => {
      if (String(tid) !== String(threadId)) return;
      setExpired(true);
      setMessages([]);
      setInputText('');
    };

    const onMessageDeleted = ({ threadId: tid, messageId }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages(prev => prev.map(msg => String(msg.id) === String(messageId)
        ? { ...msg, body: null, ciphertext: null, nonce: null, is_encrypted: false, is_deleted: true }
        : msg));
      setReactions(prev => { const next = { ...prev }; delete next[messageId]; return next; });
    };

    const onMessageEdited = ({ threadId: tid, messageId, body, ciphertext, nonce, is_encrypted, editedAt }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages(prev => prev.map(msg => String(msg.id) === String(messageId) && !msg.is_deleted
        ? { ...msg, body, ciphertext, nonce, is_encrypted, edited_at: editedAt } : msg));
    };

    const onThreadDeleted = ({ threadId: tid }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages([]);
      setInputText('');
      retryIdRef.current = null;
      navigate('/premium-chat', { replace: true });
    };

    const onThreadCleared = ({ threadId: tid }) => {
      if (String(tid) !== String(threadId)) return;
      setMessages(prev => prev.map(msg => ({
        ...msg, body: null, ciphertext: null, nonce: null, is_encrypted: false, is_deleted: true,
      })));
      setReactions({});
      setInputText('');
    };

    const onSendRejected = ({ code }) => {
      if (code === 'INSUFFICIENT_COINS') showToast('Not enough coins - top up to continue chatting');
    };

    const onReconnect = () => {
      premiumChatAPI.getMessages(threadId)
        .then(r => setMessages(r.data.messages || []))
        .catch(err => {
          setMessages([]);
          if (err.response?.status === 403 || err.response?.status === 404) navigate('/premium-chat', { replace: true });
          else setError('Could not refresh chat history. Reopen this chat.');
        });
    };

    sock.on('premium_chat:message', onMessage);
    sock.on('premium_chat:partner_typing', onPartnerTyping);
    sock.on('premium_chat:read_receipt', onReadReceipt);
    sock.on('premium_chat:thread_expired', onThreadExpired);
    sock.on('chat:premium_send_rejected', onSendRejected);
    sock.on('premium_chat:reaction', onReaction);
    sock.on('premium_chat:message_deleted', onMessageDeleted);
    sock.on('premium_chat:message_edited', onMessageEdited);
    sock.on('premium_chat:thread_deleted', onThreadDeleted);
    sock.on('premium_chat:thread_cleared', onThreadCleared);
    sock.on('connect', onReconnect);

    return () => {
      sock.off('premium_chat:message', onMessage);
      sock.off('premium_chat:partner_typing', onPartnerTyping);
      sock.off('premium_chat:read_receipt', onReadReceipt);
      sock.off('premium_chat:thread_expired', onThreadExpired);
      sock.off('chat:premium_send_rejected', onSendRejected);
      sock.off('premium_chat:reaction', onReaction);
      sock.off('premium_chat:message_deleted', onMessageDeleted);
      sock.off('premium_chat:message_edited', onMessageEdited);
      sock.off('premium_chat:thread_deleted', onThreadDeleted);
      sock.off('premium_chat:thread_cleared', onThreadCleared);
      sock.off('connect', onReconnect);
    };
  }, [threadId, currentUser.id, navigate]);

  /* ── Typing indicator ──────────────────────────────────────────────────── */
  const emitTyping = useCallback((isTyping) => {
    const sock = getSocket();
    if (!sock) return;
    sock.emit('premium_chat:typing', { threadId, isTyping });
    isTypingRef.current = isTyping;
  }, [threadId]);

  const handleInputChange = (e) => {
    setInputText(e.target.value);
    if (!isTypingRef.current) emitTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => emitTyping(false), 3000);
  };

  /* ── Send ──────────────────────────────────────────────────────────────── */
  const handleSend = useCallback(async () => {
    const text = inputText.trim();
    if (!text || sending || expired || !threadMeta) return;
    let encryptedMessage;
    try { encryptedMessage = encrypt(text); }
    catch (err) { showToast(err.message); return; }
    const { messageText, ciphertext, nonce } = encryptedMessage;

    clearTimeout(typingTimer.current);
    emitTyping(false);
    setInputText('');
    setSending(true);

    const _rnd = () => typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() :
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });
    const tempId = _rnd();
    // A timeout/5xx leaves the outcome unknown (the server may have charged and stored the message).
    // Resending the same text reuses its client_message_id so the server's idempotency check dedups it.
    const clientMsgId = retryIdRef.current?.text === text ? retryIdRef.current.id : _rnd();
    const optimistic = {
      tempId, body: text, created_at: new Date().toISOString(),
      sender_id: currentUser.id, pending: true,
      client_message_id: clientMsgId,
    };

    try {
      setMessages(prev => [...prev, optimistic]);
      let res;
      if (iAmPayer) {
        res = await premiumChatAPI.sendMessage(threadMeta.earner_uuid ?? threadMeta.earner_id, messageText, undefined, clientMsgId, ciphertext, nonce);
      } else {
        res = await premiumChatAPI.sendReplyById(threadId, messageText, clientMsgId, ciphertext, nonce);
      }
      retryIdRef.current = null;
      const { message: raw, billing: newBilling } = res.data;
      // POST response uses camelCase; normalize to snake_case for MessageBubble
      const message = {
        id: raw.id ?? raw.messageId,
        sender_id: raw.sender_id ?? raw.senderId,
        body: raw.body,
        ciphertext: raw.ciphertext ?? ciphertext,
        nonce: raw.nonce ?? nonce,
        is_encrypted: raw.is_encrypted ?? true,
        created_at: raw.created_at ?? raw.createdAt,
        client_message_id: raw.client_message_id ?? raw.clientMessageId,
        coins_charged: raw.coins_charged ?? raw.coinsCharged ?? 0,
      };
      setMessages(prev => prev.map(m =>
        m.tempId === tempId ? { ...message, pending: false } : m
      ));
      if (newBilling) {
        setThreadMeta(prev => ({
          ...prev,
          free_messages_remaining: newBilling.free_messages_remaining,
          bundle_messages_used: newBilling.bundle_messages_used,
          expires_at: message?.thread_expires_at || prev.expires_at,
        }));
      }
    } catch (e) {
      setMessages(prev => prev.filter(m => m.tempId !== tempId));
      const unknownOutcome = !e?.response || e.response.status >= 500;
      retryIdRef.current = unknownOutcome ? { text, id: clientMsgId } : null;
      if (unknownOutcome) {
        setInputText(text);
        showToast('Could not confirm your message was sent. Tap send to retry you will not be charged twice.');
      } else if (e?.response?.status === 402) {
        // Keep what they typed, ask for the real bundle price, and resend with the latest
        // handleSend (the one in this closure captured an empty input)
        setInputText(text);
        const need = e.response.data?.required_coins || 10;
        charge({ cost: need, label: 'Premium chat messages', onSuccess: () => setTimeout(() => sendRef.current?.(), 0) });
      } else {
        showToast(e?.response?.data?.error || 'Send failed');
      }
    } finally {
      setSending(false);
    }
  }, [inputText, sending, expired, threadMeta, iAmPayer, currentUser.id, threadId, emitTyping, encrypt]);

  sendRef.current = handleSend;

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleDeleteChat = async () => {
    if (!window.confirm('Delete this chat for everyone? This cannot be undone.')) return;
    try {
      await premiumChatAPI.deleteThread(threadId);
      setMessages([]);
      setInputText('');
      navigate('/premium-chat', { replace: true });
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to delete chat');
    }
  };

  const handleBlock = useCallback(async () => {
    // Real block (mutual invisibility) not a report, so no ban strike. Either participant may block.
    setShowBlockMenu(false);
    if (!partnerId) return;
    try {
      await safetyAPI.block(partnerId);
      setBlocked(true);
      globalToast.success(t('block.blockedChat', { name: partner?.name || t('block.thisUser') }));
      navigate(-1);
    } catch {
      showToast(t('block.failed'));
    }
  }, [partnerId, partner, globalToast, t, navigate]);

  // Blocked from another tab/surface leave this thread.
  useEffect(() => {
    if (!partnerId) return;
    const onBlock = ({ userId, blocked: isBlocked } = {}) => {
      if (isBlocked && userId && String(userId) === String(partnerId)) { setBlocked(true); navigate(-1); }
    };
    let sock = null;
    const attach = () => { sock?.off('block:changed', onBlock); sock = getSocket(); sock?.on('block:changed', onBlock); };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => { sock?.off('block:changed', onBlock); window.removeEventListener('bloop:socket-connected', attach); };
  }, [partnerId, navigate]);

  const handleReact = useCallback((msgId, emoji) => {
    setReactions(prev => {
      const cur = { ...(prev[msgId] || {}) };
      const wasMine = cur[emoji]?.mine;
      Object.keys(cur).forEach(e => { if (cur[e]?.mine) cur[e] = { ...cur[e], mine: false, count: Math.max(0, cur[e].count - 1) }; });
      if (!wasMine) cur[emoji] = { count: (cur[emoji]?.count || 0) + 1, mine: true };
      return { ...prev, [msgId]: cur };
    });
    getSocket()?.emit('premium_chat:reaction', { threadId, messageId: msgId, emoji });
  }, [threadId]);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  /* ── Render states ─────────────────────────────────────────────────────── */
  if (loading) return (
    <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{
        width: 36, height: 36, borderRadius: '50%',
        border: '3px solid rgba(99,102,241,0.2)', borderTopColor: '#6366f1',
        animation: 'spin 0.7s linear infinite',
      }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );

  if (error) return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}>
      <p style={{ color: 'var(--text-muted)', fontSize: 15 }}>{error}</p>
      <button onClick={() => navigate(-1)} style={{
        padding: '10px 24px', borderRadius: 99, border: 'none',
        background: '#6366f1', color: '#fff', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
      }}>Go back</button>
    </div>
  );

  const bg = darkMode ? '#0f0f1a' : '#dcdcdc';
  const cardBg = darkMode ? '#171726' : '#ffffff';
  const msgBg = darkMode ? '#111122' : '#f7f7f7';
  const line = darkMode ? 'rgba(255,255,255,0.1)' : '#e5e5e5';
  const black = darkMode ? '#f4f4f4' : '#111111';

  return (
    <div style={{
      height: '100dvh', display: 'flex', flexDirection: 'column',
      background: bg, position: 'relative', overflow: 'hidden',
    }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity:0; transform: translateY(8px); } to { opacity:1; transform: translateY(0); } }
        @keyframes typingDot {
          0%, 80%, 100% { transform: translateY(0); opacity:0.4; }
          40% { transform: translateY(-4px); opacity:1; }
        }
        @keyframes onlinePing {
          0% { box-shadow: 0 0 0 0 rgba(34,197,94,0.55); }
          70% { box-shadow: 0 0 0 5px rgba(34,197,94,0); }
          100% { box-shadow: 0 0 0 0 rgba(34,197,94,0); }
        }
        .online-dot-pulse { animation: onlinePing 2.2s ease-in-out infinite; }
      `}</style>

      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 4,
        padding: '8px 6px 8px 2px', background: cardBg,
        borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'}`,
        zIndex: 10, flexShrink: 0,
      }}>
        <button onClick={() => navigate(-1)} aria-label="Back" style={{
          background: 'none', border: 'none', cursor: 'pointer', width: 36, height: 36, borderRadius: '50%',
          color: black, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <div style={{ position: 'relative', flexShrink: 0, marginLeft: 4, marginRight: 8 }}>
          <Avatar src={partner?.avatar} name={partner?.name} size={38} />
          {threadMeta?.partner_online && (
            <span style={{
              position: 'absolute', bottom: 1, right: -1,
              width: 11, height: 11, borderRadius: '50%',
              background: '#22c55e', border: `2px solid ${cardBg}`,
            }} />
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15.5, letterSpacing: '-0.2px', color: black, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {partner?.name || ''}
          </div>
          <div style={{ fontSize: 11.5, minHeight: 15, marginTop: 1, display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', overflow: 'hidden', fontWeight: 500, color: darkMode ? '#9ca3af' : '#667280' }}>
            <span style={{ color: threadMeta?.partner_online ? '#16a34a' : undefined, fontWeight: 600 }}>
              {threadMeta?.partner_online && <span aria-hidden style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: '#22c55e', marginRight: 5, verticalAlign: 'middle' }} />}
              {threadMeta?.partner_online ? 'Online' : (threadMeta?.partner_last_seen
                ? `Last seen ${new Date(threadMeta.partner_last_seen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Offline')}
            </span>
            {countdown && (countdown === 'Expired' || countdownAmber) && (
              <>
                <span aria-hidden style={{ opacity: 0.5 }}>·</span>
                <span style={{ color: countdown === 'Expired' || countdownAmber ? '#d97706' : undefined, fontWeight: 600 }}>
                  {countdown === 'Expired' ? 'Expired' : `${countdown} left`}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Coin balance payer only */}
        {/* Audio + video call: one split pill */}
        <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          {[
            {
              type: 'audio', label: 'Start audio call',
              d: 'M7.2 4.5 4.8 6.9c-.7.7-.8 1.8-.3 2.7 2.7 4.9 6.7 8.9 11.6 11.6.9.5 2 .4 2.7-.3l2.4-2.4c.6-.6.6-1.6-.1-2.1l-3.4-2.2c-.5-.4-1.2-.3-1.6.1l-1.3 1.3a16.2 16.2 0 0 1-7.5-7.5l1.3-1.3c.4-.4.5-1.1.1-1.6L9.3 4.6c-.5-.7-1.5-.7-2.1-.1Z'
            },
            { type: 'video', label: 'Start video call', d: 'M23 7l-7 5 7 5V7zM1 5h15v14H1z' },
          ].map(({ type, label, d }) => {
            const disabled = !threadMeta || blocked;
            return (
              <button
                key={type}
                disabled={disabled}
                aria-disabled={disabled}
                onClick={() => initiateCall({ id: partnerId, name: partner?.name, profile_picture: partner?.avatar }, type, 'normal')}
                style={{
                  width: 40, height: 40, border: 'none', background: 'none', borderRadius: '50%',
                  color: black, cursor: disabled ? 'not-allowed' : 'pointer',
                  opacity: disabled ? 0.3 : 0.85,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
                aria-label={label}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d={d} />
                </svg>
              </button>
            );
          })}
        </div>

        {/* Kebab menu: theme (always) + block (either participant) */}
        {partnerId && (
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <button
              onClick={() => setShowBlockMenu(v => !v)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer', width: 36, height: 40, borderRadius: '50%',
                color: black, opacity: 0.85, display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
              aria-label={t('block.moreOptions')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <circle cx="12" cy="5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="19" r="1.5" />
              </svg>
            </button>
            {showBlockMenu && (
              <div
                onClick={() => setShowBlockMenu(false)}
                style={{
                  position: 'fixed', inset: 0, zIndex: 100,
                }}
              >
                <div
                  onClick={e => e.stopPropagation()}
                  style={{
                    position: 'absolute', top: 56, right: 10,
                    background: darkMode ? '#1e1e30' : '#fff',
                    border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)'}`,
                    borderRadius: 14, overflow: 'hidden', padding: 4,
                    boxShadow: '0 12px 32px rgba(0,0,0,0.22)',
                    minWidth: 190,
                  }}
                >
                  {iAmPayer && (
                    <button
                      onClick={() => navigate('/buy-coins')}
                      style={{
                        width: '100%', padding: '12px 16px', border: 'none',
                        background: 'none', cursor: 'pointer', textAlign: 'left',
                        fontSize: 14, fontWeight: 600, color: darkMode ? '#fbbf24' : '#8a5a00',
                        fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                      }}
                    >
                      <span>{coinBalance.toLocaleString()} coins</span>
                      <span style={{ fontSize: 12, opacity: 0.7 }}>Add</span>
                    </button>
                  )}
                  <button
                    onClick={() => { setShowBlockMenu(false); handleDeleteChat(); }}
                    style={{ width: '100%', padding: '12px 16px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', color: '#ef4444', fontSize: 14, fontFamily: 'inherit' }}
                  >
                    Delete chat for everyone
                  </button>
                  <button
                    onClick={() => { toggleDarkMode(); setShowBlockMenu(false); }}
                    style={{
                      width: '100%', padding: '12px 16px', border: 'none',
                      background: 'none', cursor: 'pointer', textAlign: 'left',
                      fontSize: 14, fontWeight: 600, color: black,
                      fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8,
                    }}
                  >
                    {darkMode ? 'Light mode' : 'Dark mode'}
                  </button>
                  {iAmPayer !== null && !blocked && (
                    <button
                      onClick={handleBlock}
                      style={{
                        width: '100%', padding: '12px 16px', border: 'none',
                        background: 'none', cursor: 'pointer', textAlign: 'left',
                        fontSize: 14, fontWeight: 600, color: '#ef4444',
                        fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8,
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                        <circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                      </svg>
                      {t('block.blockUser', { name: partner?.name || t('block.thisUser') })}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {blocked && (
          <span style={{ fontSize: 11, fontWeight: 700, color: '#ef4444', padding: '3px 10px', borderRadius: 99, background: 'rgba(239,68,68,0.1)', flexShrink: 0 }}>
            {t('block.blockedBadge')}
          </span>
        )}
      </div>

      {/* Free messages strip */}
      {iAmPayer && billing?.free_messages_remaining > 0 && (
        <div style={{
          display: 'flex', justifyContent: 'center', padding: '5px 12px 6px',
          background: darkMode ? '#0f0f1a' : '#f9f8ff',
          borderBottom: `1px solid ${line}`,
          flexShrink: 0,
        }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            padding: '5px 14px', borderRadius: 99,
            background: darkMode
              ? 'linear-gradient(90deg, rgba(245,158,11,0.18), rgba(251,191,36,0.10))'
              : 'linear-gradient(90deg, #fff7e0, #fef3c7)',
            border: `1px solid ${darkMode ? 'rgba(251,191,36,0.3)' : '#f0c74a'}`,
            boxShadow: darkMode ? '0 0 16px rgba(245,158,11,0.1)' : '0 1px 6px rgba(245,158,11,0.15)',
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            <span style={{ fontSize: 11, fontWeight: 700, color: darkMode ? '#fbbf24' : '#92400e', letterSpacing: '0.1px' }}>
              {billing.free_messages_remaining} free {billing.free_messages_remaining === 1 ? 'message' : 'messages'} left
            </span>
            <span style={{ fontSize: 10, color: darkMode ? 'rgba(251,191,36,0.55)' : '#b45309', fontWeight: 500 }}>
              coins apply after
            </span>
          </div>
        </div>
      )}

      <E2EEKeyNotice />

      {/* Message list */}
      <div ref={msgsRef} onScroll={e => { const el = e.currentTarget; const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100; atBottomRef.current = atBottom; setShowScrollBtn(!atBottom); if (atBottom) setNewMsgBanner(false); }} style={{
        flex: 1, overflowY: 'auto', padding: '9px 9px 12px',
        display: 'flex', flexDirection: 'column',
        background: darkMode
          ? `radial-gradient(120% 60% at 50% 0%, rgba(99,102,241,0.10), transparent 70%), ${msgBg}`
          : `radial-gradient(120% 60% at 50% 0%, rgba(99,102,241,0.08), transparent 70%), ${msgBg}`,
        position: 'relative',
      }}>
        {messages.length === 0 && !loading && iAmPayer && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '32px 24px' }}>
            <div style={{
              position: 'relative', padding: 3, borderRadius: '50%',
              background: threadMeta?.partner_online ? 'linear-gradient(135deg, #667eea, #8b5cf6)' : (darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'),
              boxShadow: threadMeta?.partner_online ? '0 8px 28px rgba(99,102,241,0.35)' : 'none',
            }}>
              <div style={{ borderRadius: '50%', padding: 3, background: msgBg }}>
                <Avatar src={partner?.avatar} name={partner?.name} size={82} />
              </div>
              {threadMeta?.partner_online && <span className="online-dot-pulse" style={{
                position: 'absolute', bottom: 6, right: 6, width: 16, height: 16,
                borderRadius: '50%', background: '#22c55e', border: `3px solid ${msgBg}`
              }} />}
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.3px', color: black }}>{partner?.name}</div>
              {threadMeta?.partner_online
                ? <div style={{ fontSize: 12, color: '#22c55e', marginTop: 3, fontWeight: 600 }}>Online now</div>
                : <div style={{ fontSize: 12, color: darkMode ? '#9ca3af' : '#667280', marginTop: 3 }}>They'll see your message when they're back</div>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, width: '100%', maxWidth: 300 }}>
              <div style={{
                alignSelf: 'center', fontSize: 11, fontWeight: 600, letterSpacing: '0.4px', textTransform: 'uppercase',
                color: darkMode ? '#6b7280' : '#9ca3af'
              }}>Break the ice</div>
              {['Hey', "How's your day going?", 'What are you up to?'].map(s => (
                <button key={s} onClick={() => setInputText(s)} style={{
                  padding: '9px 16px', borderRadius: '18px 18px 4px 18px', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 13.5, fontWeight: 500, color: darkMode ? '#c7d2fe' : '#4338ca',
                  background: darkMode ? 'rgba(129,140,248,0.14)' : 'rgba(99,102,241,0.09)',
                  border: `1px solid ${darkMode ? 'rgba(129,140,248,0.28)' : 'rgba(99,102,241,0.2)'}`,
                }}>{s}</button>
              ))}
            </div>
            {billing?.free_messages_remaining > 0 && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 6, padding: '9px 20px', borderRadius: 999, background: darkMode ?
                  'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(251,191,36,0.10))' : 'linear-gradient(135deg, #fff3cf, #ffe9a8)',
                boxShadow: darkMode ? 'inset 0 0 0 1px rgba(251,191,36,0.28)' : 'inset 0 0 0 1px rgba(226,169,40,0.5)', color: darkMode ?
                  '#fbbf24' : '#8a5a00', fontSize: 12.5, fontWeight: 700
              }}>
                First {billing.free_messages_remaining} message{billing.free_messages_remaining === 1 ? '' : 's'} free
              </div>
            )}
            <div style={{ fontSize: 11, color: darkMode ? '#667280' : '#9ca3af' }}>Private conversation</div>
          </div>
        )}

        {messages.length === 0 && !loading && !iAmPayer && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '0 32px', textAlign: 'center' }}>
            <div style={{
              width: 44, height: 44, borderRadius: 14, background: darkMode ? 'rgba(139,92,246,0.12)' : 'rgba(139,92,246,0.08)',
              border: `1px solid ${darkMode ? 'rgba(139,92,246,0.25)' : 'rgba(139,92,246,0.18)'}`, display: 'flex',
              alignItems: 'center', justifyContent: 'center', marginBottom: 4
            }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="1.8" strokeLinecap="round"
                strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: darkMode ? '#e2e8f0' : '#1e293b', letterSpacing: '-0.2px' }}>
              Say hello to {partner?.name || 'them'}
            </div>
            <div style={{ fontSize: 12, color: darkMode ? '#64748b' : '#94a3b8', lineHeight: 1.6, maxWidth: 200 }}>
              Be the first to break the ice.
            </div>
          </div>
        )}

        {messages.map((msg, idx) => {
          const isMine = sameUser(msg.sender_id, currentUser.id);
          const msgDate = msg.created_at?.slice(0, 10);
          const prevDate = idx > 0 ? messages[idx - 1].created_at?.slice(0, 10) : null;
          const showDate = msgDate && (idx === 0 || msgDate !== prevDate);
          const nextSame = idx < messages.length - 1 && sameUser(messages[idx + 1].sender_id, msg.sender_id);
          const today = new Date().toISOString().slice(0, 10);
          const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
          const dateLabel = msgDate === today ? 'Today' : msgDate === yesterday ? 'Yesterday'
            : msgDate ? new Date(msgDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

          return (
            <React.Fragment key={msg.id || msg.tempId || idx}>
              {showDate && (
                <div style={{ textAlign: 'center', margin: '12px 0 6px' }}>
                  <span style={{
                    fontSize: 10, fontWeight: 600, color: darkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)',
                    background: msgBg, padding: '3px 12px', borderRadius: 999, border: `1px solid ${line}`
                  }}>{dateLabel}</span>
                </div>
              )}
              <div style={{ marginBottom: nextSame ? 2 : 8 }}>
                <MessageBubble
                  msg={msg}
                  isMine={isMine}
                  partnerLastReadAt={partnerLastReadAt}
                  partnerName={partner?.name}
                  partnerPicture={partner?.avatar}
                  darkMode={darkMode}
                  msgReactions={reactions[msg.id]}
                  onReact={msg.is_deleted || msg.deleted_at ? undefined : handleReact}
                  decrypt={decrypt}
                />
              </div>
            </React.Fragment>
          );
        })}

        {/* Typing indicator */}
        {partnerTyping && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6, animation: 'fadeUp 0.2s ease' }}>
            <Avatar src={partner?.avatar} name={partner?.name} size={18} />
            <div style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '7px 9px 6px', borderRadius: '12px 12px 12px 3px',
              background: darkMode ? '#1e1e32' : '#ffffff',
              border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : '#e5e5e5'}`,
              boxShadow: '0 2px 5px rgba(0,0,0,0.06)',
            }}>
              {[0, 1, 2].map(i => (
                <span key={i} style={{
                  width: 6, height: 6, borderRadius: '50%',
                  background: darkMode ? '#aaa' : '#777',
                  animation: `typingDot 1.2s ease-in-out ${i * 0.2}s infinite`,
                  display: 'inline-block',
                }} />
              ))}
            </div>
          </div>
        )}

        <div ref={bottomRef} />

        {showScrollBtn && (
          <button onClick={() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); setNewMsgBanner(false); }}
            style={{
              position: 'sticky', bottom: 8, alignSelf: 'flex-end', width: 32, height: 32, borderRadius: '50%',
              border: `1px solid ${line}`, background: cardBg, color: darkMode ? '#aaa' : '#555', cursor: 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', zIndex: 1
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
              strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
        )}
      </div>

      {/* New message banner */}
      {newMsgBanner && (
        <button onClick={() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); setNewMsgBanner(false); }}
          style={{
            position: 'absolute', bottom: 76, left: '50%', transform: 'translateX(-50%)', zIndex: 10, padding: '7px 16px',
            borderRadius: 999, border: 'none', background: '#6366f1', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer',
            boxShadow: '0 4px 16px rgba(99,102,241,0.4)', display: 'flex', alignItems: 'center', gap: 5, animation: 'fadeUp 0.2s ease', whiteSpace: 'nowrap'
          }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
            strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
          New message
        </button>
      )}

      {/* Coin error strip */}
      {/* Composer */}
      <div style={{ background: cardBg, borderTop: `1px solid ${line}`, flexShrink: 0, position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, padding: '8px 10px 9px' }}>
          {/* Input pill */}
          <div style={{
            flex: 1, display: 'flex', alignItems: 'flex-end',
            border: `1px solid ${line}`,
            borderRadius: 20, padding: '0 12px',
            background: darkMode ? 'rgba(255,255,255,0.04)' : '#f7f7f7',
            transition: 'border-color .15s, box-shadow .15s',
            minWidth: 0,
          }}>
            <textarea
              value={inputText}
              onChange={e => {
                handleInputChange(e);
                const el = e.target;
                el.style.height = '38px';
                const next = Math.min(el.scrollHeight, 100);
                el.style.height = next + 'px';
                el.style.overflowY = next >= 100 ? 'auto' : 'hidden';
              }}
              onKeyDown={handleKeyDown}
              placeholder={blocked ? t('block.youBlocked') : expired ? 'This chat has ended' : 'Type a message...'}
              disabled={expired || sending || blocked}
              rows={1}
              style={{
                flex: 1, resize: 'none', border: 'none', padding: '8px 0', fontSize: 13, lineHeight: 1.45, background: 'transparent',
                color: black, outline: 'none', fontFamily: 'inherit', height: 38, maxHeight: 100, overflowY: 'hidden', opacity: expired ? 0.5 : 1
              }}
            />
          </div>

          {/* Send button */}
          <button
            onClick={handleSend}
            disabled={!inputText.trim() || sending || expired || blocked}
            aria-label="Send message"
            style={{
              width: 34, height: 34, borderRadius: '50%', flexShrink: 0, border: 'none',
              background: inputText.trim() && !expired && !blocked ? 'linear-gradient(135deg, #6366f1, #9b8ff7)' : (darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'),
              color: inputText.trim() && !expired && !blocked ? '#fff' : (darkMode ? '#555' : '#bbb'),
              cursor: inputText.trim() && !expired && !blocked ? 'pointer' : 'default',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: inputText.trim() && !expired && !blocked ? '0 3px 12px rgba(99,102,241,0.4)' : 'none',
              transition: 'background .2s, box-shadow .2s, color .2s',
            }}
          >
            {sending
              ? <div style={{ width: 11, height: 11, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', animation: 'spin 0.7s linear infinite' }} />
              : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                <defs>
                  <linearGradient id="sg2" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#fff" stopOpacity="1" />
                    <stop offset="100%" stopColor="rgba(255,255,255,0.75)" />
                  </linearGradient>
                </defs>
                <path d="M3.4 2.1L21.6 10.8C22.5 11.2 22.5 12.8 21.6 13.2L3.4 21.9C2.4 22.4 1.3 21.4 1.7 20.4L4.5 13.5C4.7 13 5.2 12.7 5.7 12.7H12C12.6 12.7 13 12.3 13 11.7V11.7C13 11.1 12.6 10.7 12 10.7H5.7C5.2 10.7 4.7 10.4 4.5 9.9L1.7 3C1.3 2 2.4 1 3.4 2.1Z" fill="url(#sg2)" />
              </svg>
            }
          </button>
        </div>
      </div>

      {expired && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 50,
          background: darkMode ? 'rgba(0,0,0,0.82)' : 'rgba(255,255,255,0.88)',
          backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 16, padding: 32, animation: 'fadeUp 0.3s ease',
        }}>
          <div style={{ fontSize: 48 }}>⏳</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', textAlign: 'center' }}>
            This chat has ended
          </div>
          <div style={{ fontSize: 14, color: 'var(--text-muted)', textAlign: 'center', maxWidth: 260 }}>
            Threads expire 24 hours after the last message.
          </div>
          <button
            onClick={() => navigate('/call-connect')}
            style={{
              padding: '13px 32px', borderRadius: 99, border: 'none',
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer',
              fontFamily: 'inherit', boxShadow: '0 4px 16px rgba(99,102,241,0.4)',
            }}
          >
            Start a new chat
          </button>
        </div>
      )}

      {PaymentModalSlot}

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: 90, left: '50%', transform: 'translateX(-50%)',
          background: darkMode ? '#1e1e2e' : '#fff',
          border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
          borderRadius: 12, padding: '10px 18px',
          fontSize: 13, fontWeight: 600, color: 'var(--text-primary)',
          boxShadow: '0 4px 20px rgba(0,0,0,0.2)', zIndex: 100,
          maxWidth: 320, textAlign: 'center', animation: 'fadeUp 0.2s ease',
          whiteSpace: 'nowrap',
        }}>
          {toast}
        </div>
      )}
    </div>
  );
}
