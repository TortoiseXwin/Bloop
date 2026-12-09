import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { messagesAPI, friendsAPI, safetyAPI } from '../../api';
import BloopLoader from '../shared/BloopLoader';
import { trackConversation, untrackConversation, getSocket } from '../../utils/socketManager';
import { useTranslation } from 'react-i18next';
import { useBadges } from '../../context/BadgeContext';
import { useTheme } from '../../context/ThemeContext';
import { useCall } from '../../context/CallContext';
import { CALL_THRESHOLDS } from '../../config/callConfig';
import { usePaymentGate } from '../../hooks/usePaymentGate';
import styles from './Messages.module.css';
import { useToast } from '../../context/ToastContext';
import { sameConversationId, getGenderAccent } from './messages/helpers';
import { useE2EE } from './messages/useE2EE';
import { useMessagesSocket } from './messages/useMessagesSocket';
import ConversationList from './messages/ConversationList';
import ChatHeader from './messages/ChatHeader';
import MessageList from './messages/MessageList';
import Composer from './messages/Composer';
import CautionNotice from './messages/CautionNotice';
import E2EEKeyNotice from '../shared/E2EEKeyNotice';
import VipMessageSheet from './messages/VipMessageSheet';
import { useCoins } from '../../context/CoinsContext';
import { isEarnerGender } from '../../utils/genderAccent';

/*
 * Messages — chat-first orchestrator.
 * Everything but the chat (games, profile, security) is on-demand.
 * State + data + socket wiring; UI is composed from focused child components.
 */
export default function Messages({ user = null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { darkMode } = useTheme();
  const { initiateCall } = useCall();
  const { PaymentModalSlot } = usePaymentGate();
  const toast = useToast();
  const { t } = useTranslation();

  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [typingUsers, setTypingUsers] = useState({});
  const [search, setSearch] = useState('');
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [vipGate, setVipGate] = useState(null); // { code, price, messages, balance, convId, text }
  const [randomBusy, setRandomBusy] = useState(false);
  const { refreshBalance } = useCoins();
  const [blocking, setBlocking] = useState(false);

  const currentUser = user || JSON.parse(localStorage.getItem('user') || '{}');
  const isEarner = isEarnerGender(currentUser?.gender);
  const isPremium = !!currentUser?.subscription_plan && currentUser.subscription_plan !== 'free';

  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const selectedConvRef = useRef(selectedConversation);
  const latestMessagesRequestRef = useRef(0);
  const fetchMessagesRef = useRef(null);
  const handledNavConversationIdRef = useRef(null);

  useEffect(() => { selectedConvRef.current = selectedConversation; }, [selectedConversation]);

  const { syncStrangerConversations, markStrangerRead, setActiveConversation } = useBadges();
  const selectedConvId = selectedConversation?.id ?? null;

  useEffect(() => {
    setActiveConversation(selectedConvId);
    return () => setActiveConversation(null);
  }, [selectedConvId, setActiveConversation]);

  // E2EE shared key + helpers for the open conversation
  const { encrypt, decrypt } = useE2EE(selectedConversation?.other_user_id);

  useEffect(() => {
    setNewMessage('');
    setVipGate(null);
  }, [selectedConversation?.other_user_id, location.pathname]);

  // Mobile detection
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const handler = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Pinned conversations
  const [pinnedIds, setPinnedIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('pinnedConversations') || '[]'); }
    catch { return []; }
  });

  const internalNavRef = useRef(false);
  const clearConversationNavigationState = () => {
    if (!location.state) return;
    const nextState = { ...location.state };
    delete nextState.conversationId;
    delete nextState.userName;
    delete nextState.userProfile;
    internalNavRef.current = true;
    navigate(location.pathname, {
      replace: true,
      state: Object.keys(nextState).length > 0 ? nextState : null,
    });
  };

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });

  const fetchConversations = async () => {
    try {
      const response = await messagesAPI.getConversations();
      const next = response.data.conversations || [];
      setConversations(next);
      syncStrangerConversations(next);
      setSelectedConversation(prev => prev ? (next.find(c => sameConversationId(c.id, prev.id)) || prev) : prev);
      setLoading(false);
      return next;
    } catch {
      setError('Failed to load conversations');
      setLoading(false);
      return null;
    }
  };

  const fetchMessages = async (conversationId) => {
    const requestId = latestMessagesRequestRef.current + 1;
    latestMessagesRequestRef.current = requestId;
    try {
      const response = await messagesAPI.getMessages(conversationId);
      if (latestMessagesRequestRef.current !== requestId) return;
      if (!sameConversationId(selectedConvRef.current?.id, conversationId)) return;
      setMessages(response.data.messages);

      const myId = currentUser.uuid || currentUser.id;
      const unreadMessageIds = response.data.messages
        .filter(msg => !msg.is_read && (
          (msg.receiver_uuid && String(msg.receiver_uuid) === String(myId)) ||
          (!msg.receiver_uuid && Number(msg.receiver_id) === Number(currentUser.id))
        ))
        .map(msg => msg.id);

      if (unreadMessageIds.length > 0) {
        await Promise.allSettled(unreadMessageIds.map(id => messagesAPI.markAsRead(id)));
        markStrangerRead(conversationId);
        fetchConversations();
      }
    } catch (err) {
      if (latestMessagesRequestRef.current !== requestId
        || !sameConversationId(selectedConvRef.current?.id, conversationId)) return;
      if (err.response?.status === 403 || err.response?.status === 404) {
        setConversations(prev => prev.filter(c => !sameConversationId(c.id, conversationId)));
        setSelectedConversation(null);
        setMessages([]);
        setNewMessage('');
        setVipGate(null);
        toast.info('This chat is no longer available.');
        return;
      }
      console.error('Failed to load messages:', err);
      toast.error('Could not load messages. Please try again.');
    }
  };
  fetchMessagesRef.current = fetchMessages;

  // Drop every conversation with a blocked user and close it if open.
  const dropBlockedUser = (userId) => {
    const id = String(userId);
    setConversations(prev => prev.filter(c => String(c.other_user_id ?? '') !== id));
    if (String(selectedConvRef.current?.other_user_id ?? '') === id) setSelectedConversation(null);
  };
  const dropBlockedUserRef = useRef(dropBlockedUser);
  dropBlockedUserRef.current = dropBlockedUser;

  // Blocks made in another tab/surface arrive on the blocker's own sockets.
  useEffect(() => {
    const onBlock = ({ userId, blocked }) => {
      if (blocked && userId) dropBlockedUserRef.current(userId);
    };
    let sock = null;
    const attach = () => { sock?.off('block:changed', onBlock); sock = getSocket(); sock?.on('block:changed', onBlock); };
    attach();
    window.addEventListener('bloop:socket-connected', attach);
    return () => { sock?.off('block:changed', onBlock); window.removeEventListener('bloop:socket-connected', attach); };
  }, []);

  const handleBlock = async () => {
    const uid = selectedConversation?.other_user_id;
    const name = selectedConversation?.other_user_name;
    if (!uid) return;
    setBlocking(true);
    try {
      await safetyAPI.block(uid);
      setBlockConfirmOpen(false);
      dropBlockedUser(uid);
      toast.success(t('block.blocked', { name: name || t('block.thisUser') }));
    } catch {
      toast.error(t('block.failed'));
    } finally {
      setBlocking(false);
    }
  };

  // ---- Socket handlers (recreated each render — always fresh state) ----
  const socketHandlers = {
    onMessageDeleted: ({ conversationId, messageId }) => {
      if (sameConversationId(selectedConvRef.current?.id, conversationId)) {
        setMessages(prev => prev.map(message => String(message.id) === String(messageId)
          ? { ...message, message_type: 'deleted', is_deleted: true, message_text: 'Message deleted',
              ciphertext: null, nonce: null, is_encrypted: false, decryptedText: undefined }
          : message));
      }
      fetchConversations();
    },
    onReconnect: () => {
      fetchConversations();
      const conversationId = selectedConvRef.current?.id;
      if (conversationId) fetchMessagesRef.current?.(conversationId);
    },
    onNewMessage: (message) => {
      if (sameConversationId(selectedConvRef.current?.id, message.conversation_id)) {
        setMessages(prev => prev.some(m => String(m.id) === String(message.id)) ? prev : [...prev, message]);
        const myId = currentUser.uuid || currentUser.id;
        const isIncoming = (message.sender_uuid && String(message.sender_uuid) !== String(myId)) ||
                           (!message.sender_uuid && Number(message.sender_id) !== Number(currentUser.id));
        if (isIncoming) {
          messagesAPI.markAsRead(message.id).then(() => {
            markStrangerRead(message.conversation_id);
            fetchConversations();
          }).catch(() => {});
        } else {
          fetchConversations();
        }
      } else {
        fetchConversations();
      }
    },
    onMessageNotification: () => fetchConversations(),
    onMessageUpdated: (updated) => {
      if (sameConversationId(selectedConvRef.current?.id, updated.conversation_id)) {
        setMessages(prev => prev.map(m => String(m.id) === String(updated.id) ? { ...m, ...updated } : m));
      }
      fetchConversations();
    },
    onMessageRead: ({ messageId }) => {
      setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, is_read: true } : m));
    },
    onUserTyping: ({ userId, isTyping, conversationId }) => {
      if (!selectedConvRef.current) return;
      if (conversationId && !sameConversationId(conversationId, selectedConvRef.current.id)) return;
      if (String(userId) !== String(selectedConvRef.current.other_user_id)) return;
      setTypingUsers(prev => ({ ...prev, [userId]: isTyping }));
    },
    onPresence: ({ userId, status }) => {
      const online = status === 'online';
      setConversations(prev => prev.map(c => String(c.other_user_id) === String(userId) ? { ...c, is_online: online } : c));
      setSelectedConversation(prev => prev && String(prev.other_user_id) === String(userId) ? { ...prev, is_online: online } : prev);
    },
    onMessageReaction: ({ messageId, reactions }) => {
      setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, reactions } : m));
    },
  };
  const handlersRef = useRef(socketHandlers);
  handlersRef.current = socketHandlers;
  useMessagesSocket(handlersRef);

  // ---- Initial load + navigation state opening ----
  useEffect(() => { fetchConversations(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const incomingConversationId = location.state?.conversationId;
    if (!incomingConversationId) {
      handledNavConversationIdRef.current = null;
      if (internalNavRef.current) {
        internalNavRef.current = false;
        return;
      }
      handledNavConversationIdRef.current = null;
      return;
    }
    if (sameConversationId(handledNavConversationIdRef.current, incomingConversationId)) return;

    const targetId = incomingConversationId;
    const targetName = location.state?.userName;
    const targetProfile = location.state?.userProfile;
    let cancelled = false;

    const openConversation = async () => {
      const match = conversations.find(c => sameConversationId(c.id, targetId));
      if (match) {
        handledNavConversationIdRef.current = targetId;
        clearConversationNavigationState();
        setSelectedConversation(match);
        fetchMessages(match.id);
        return;
      }
      try {
        const res = await messagesAPI.getConversations();
        if (cancelled) return;
        const fresh = res.data.conversations || [];
        setConversations(fresh);
        const found = fresh.find(c => sameConversationId(c.id, targetId));
        if (found) {
          handledNavConversationIdRef.current = targetId;
          clearConversationNavigationState();
          setSelectedConversation(found);
          fetchMessages(found.id);
        } else if (targetName) {
          handledNavConversationIdRef.current = targetId;
          clearConversationNavigationState();
          setSelectedConversation({
            id: targetId,
            other_user_name: targetName,
            other_user_id: targetProfile?.id,
            other_user_avatar: targetProfile?.profile_picture,
          });
          fetchMessages(targetId);
        }
      } catch {
        if (!cancelled && targetName) {
          handledNavConversationIdRef.current = targetId;
          clearConversationNavigationState();
          setSelectedConversation({ id: targetId, other_user_name: targetName });
          fetchMessages(targetId);
        }
      }
    };
    openConversation();
    return () => { cancelled = true; };
  }, [location.state?.conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Track active conversation room for socket presence
  useEffect(() => {
    if (!selectedConversation) return;
    const convId = selectedConversation.id;
    trackConversation(convId);
    return () => untrackConversation(convId);
  }, [selectedConversation]);

  // Decrypt incoming encrypted messages when key/list changes
  useEffect(() => {
    if (!messages.length) return;
    let cancelled = false;
    (async () => {
      const updates = await Promise.all(messages.map(async (m) => {
        if (!m.is_encrypted || m.decryptedText !== undefined || !m.ciphertext || !m.nonce) return m;
        const plain = await decrypt(m.ciphertext, m.nonce);
        return plain !== null ? { ...m, decryptedText: plain } : m;
      }));
      if (!cancelled && updates.some((u, i) => u !== messages[i])) setMessages(updates);
    })();
    return () => { cancelled = true; };
  }, [messages, decrypt]);

  useEffect(() => { scrollToBottom(); }, [messages]);

  // ---- Handlers ----
  const handleSelectConversation = (conv) => {
    setSelectedConversation(conv);
    fetchMessages(conv.id);
  };

  const handleBack = () => {
    latestMessagesRequestRef.current += 1;
    setSelectedConversation(null);
    setMessages([]);
  };

  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;
  useEffect(() => {
    const onHome = () => handleBackRef.current();
    window.addEventListener('bloop:messages-home', onHome);
    return () => window.removeEventListener('bloop:messages-home', onHome);
  }, []);

  const handleTogglePin = (convId, e) => {
    e.stopPropagation();
    setPinnedIds(prev => {
      const next = prev.includes(convId) ? prev.filter(id => id !== convId) : [...prev, convId];
      localStorage.setItem('pinnedConversations', JSON.stringify(next));
      return next;
    });
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim() || !selectedConversation) return;
    const text = newMessage.trim();
    setNewMessage('');
    const convId = selectedConversation.id;
    try {
      const enc = await encrypt(text);
      const response = enc
        ? await messagesAPI.sendMessage(convId, '', { ciphertext: enc.ciphertext, nonce: enc.nonce, is_encrypted: true })
        : await messagesAPI.sendMessage(convId, text);
      const saved = enc ? { ...response.data.message, decryptedText: text } : response.data.message;
      setMessages(prev => prev.some(m => String(m.id) === String(saved.id)) ? prev : [...prev, saved]);
      const socket = getSocket();
      if (socket) socket.emit('typing', { conversationId: convId, receiverId: selectedConversation.other_user_id, isTyping: false });
      fetchConversations();
    } catch (err) {
      const code = err?.response?.data?.code;
      if (err?.response?.status === 402 && (code === 'VIP_MESSAGE_REQUIRED' || code === 'VIP_INSUFFICIENT_COINS')) {
        const d = err.response.data;
        setVipGate({ code, price: d.price, messages: d.messages, balance: d.balance, convId, text });
        return;
      }
      setError('Failed to send message');
      setNewMessage(text);
    }
  };

  const handleUnlockVip = async () => {
    if (!vipGate) return;
    const { convId, text } = vipGate;
    const res = await messagesAPI.purchaseVipPack(convId);
    refreshBalance?.();
    setVipGate(null);
    const enc = await encrypt(text);
    const sent = enc
      ? await messagesAPI.sendMessage(convId, '', { ciphertext: enc.ciphertext, nonce: enc.nonce, is_encrypted: true })
      : await messagesAPI.sendMessage(convId, text);
    const saved = enc ? { ...sent.data.message, decryptedText: text } : sent.data.message;
    setMessages(prev => prev.some(m => String(m.id) === String(saved.id)) ? prev : [...prev, saved]);
    setConversations(prev => prev.map(c => sameConversationId(c.id, convId)
      ? { ...c, vip_remaining: res.data.remaining } : c));
    setSelectedConversation(prev => prev && sameConversationId(prev.id, convId)
      ? { ...prev, vip_remaining: res.data.remaining } : prev);
    fetchConversations();
  };

  const handleTyping = (e) => {
    setNewMessage(e.target.value);
    const socket = getSocket();
    if (!socket || !selectedConversation) return;
    socket.emit('typing', { conversationId: selectedConversation.id, receiverId: selectedConversation.other_user_id, isTyping: true });
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing', { conversationId: selectedConversation.id, receiverId: selectedConversation.other_user_id, isTyping: false });
    }, 2000);
  };

  const handleReact = async (messageId, emoji) => {
    try {
      const res = await messagesAPI.reactToMessage(messageId, emoji);
      setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, reactions: res.data.reactions } : m));
    } catch { toast.error('Could not react to message'); }
  };

  const handleDeleteMessage = async (messageId) => {
    if (!selectedConversation) return;
    try {
      await messagesAPI.deleteMessage(selectedConversation.id, messageId);
      setMessages(prev => prev.map(m => String(m.id) === String(messageId)
        ? { ...m, message_type: 'deleted', is_deleted: true, message_text: 'Message deleted',
            ciphertext: null, nonce: null, is_encrypted: false, decryptedText: undefined }
        : m));
      fetchConversations();
      toast.success('Message deleted');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not delete message');
    }
  };

  const handleCall = (callType) => {
    if (!selectedConversation) return;
    initiateCall(
      selectedConversation.other_user_id,
      selectedConversation.other_user_name,
      selectedConversation.other_user_avatar,
      callType
    );
  };

  // ---- Derived view state ----
  const effectiveConversations = conversations;

  const sortedConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? effectiveConversations.filter(c => (c.other_user_name || '').toLowerCase().includes(q)
          || (c.last_message || '').toLowerCase().includes(q))
      : effectiveConversations;
    return [...list].sort((a, b) => {
      const ap = pinnedIds.includes(a.id) ? 0 : 1;
      const bp = pinnedIds.includes(b.id) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return new Date(b.last_message_time || 0) - new Date(a.last_message_time || 0);
    });
  }, [effectiveConversations, pinnedIds, search]);
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const isOtherTyping = selectedConversation && typingUsers[selectedConversation.other_user_id];
  const partnerAccent = selectedConversation ? getGenderAccent(selectedConversation.other_user_gender) : null;

  const handleFindRandomMatch = async () => {
    if (randomBusy) return;
    setRandomBusy(true);
    try {
      const res = await randomChatAPI.start();
      const convId = res.data?.conversationId;
      const list = convId ? await fetchConversations() : null;
      const conversation = list ?.find( c => sameConversationId(c.id, convId));
      if (conversation) {
        setSelectedConversation(conversation);
        fetchMessages(conversation.id);
      } else {
        toast.info('No one is available right now — try again in a moment');
      }
    } catch (err) {
      if(err?.response?.data?.code === 'NOT_PAYER') {
        navigate('/chat-with-strangers');
        return;
      }
      toast.error(err?.response?.data?.error || 'Could not find a match right now');
    } finally {
      setRandomBusy(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return (
      <div className={styles.container} style={darkMode ? { background: '#0b0e14' } : {}}>
        <BloopLoader label="Loading messages…" />
      </div>
    );
  }

  const showList = !isMobile || !selectedConversation;
  const showChat = !isMobile || !!selectedConversation;

  return (
    <div className={styles.container} style={darkMode ? { background: '#0b0e14' } : {}}>
      {PaymentModalSlot}

      {error && (
        <div role="alert" style={{ padding: '10px 14px', borderRadius: 12, marginBottom: 10,
          background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 13, fontWeight: 600 }}>
          {error}
        </div>
      )}

      <div className={styles.layout}>
        {showList && (
          <ConversationList
            conversations={conversations}
            sortedConversations={sortedConversations}
            pinnedSet={pinnedSet}
            selectedConversation={selectedConversation}
            search={search}
            setSearch={setSearch}
            onSelect={handleSelectConversation}
            onTogglePin={handleTogglePin}
            hasPinned={pinnedIds.length > 0}
            isEarner={isEarner}
            isPremium={isPremium}
            onRandomChat={handleFindRandomMatch}
            randomBusy={randomBusy}
          />
        )}

        {showChat && (
          <div className={styles.chatArea} style={darkMode ? { background: '#0d111a' } : {}}>
            {!selectedConversation ? (
              <div className={styles.noSelection}>
                <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.35" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                <p>Select a conversation</p>
              </div>
            ) : (
              <>
                <ChatHeader
                  conversation={selectedConversation}
                  isMobile={isMobile}
                  typing={!!isOtherTyping}
                  accent={partnerAccent}
                  onBack={handleBack}
                  onBlock={() => setBlockConfirmOpen(true)}
                  // isTyping={!!isOtherTyping}
                  // accent={partnerAccent}
                  // darkMode={darkMode}
                  // onBack={handleBack}
                  // onViewProfile={() => navigate(`/profile/${selectedConversation.other_user_id}`)}
                  // onCall={handleCall}
                  // onBlock={() => setBlockConfirmOpen(true)}
                  // audioMinCoins={CALL_THRESHOLDS.AUDIO_MIN}
                  // videoMinCoins={CALL_THRESHOLDS.VIDEO_MIN}
                  // isEarner={isEarner}
                  // isPremium={isPremium}
                />

                <CautionNotice darkMode={darkMode} />

                <MessageList
                  messages={messages}
                  currentUserId={currentUser.uuid || currentUser.id}
                  selectedConversation={selectedConversation}
                  accent={partnerAccent}
                  decrypt={decrypt}
                  endRef={messagesEndRef}
                  // currentUser={currentUser}
                  // otherUser={{ name: selectedConversation.other_user_name, avatar: selectedConversation.other_user_avatar }}
                  // accent={partnerAccent}
                  // isTyping={!!isOtherTyping}
                  // darkMode={darkMode}
                  // onReact={handleReact}
                  // onDelete={handleDeleteMessage}
                  // messagesEndRef={messagesEndRef}
                  // topNotice={<E2EEKeyNotice darkMode={darkMode} />}
                />

                {!isEarner && selectedConversation.vip_required && !selectedConversation.vip_unlocked && (
                  <div className={styles.vipBar}>
                    <span>
                      {(selectedConversation.vip_free_remaining ?? 0) > 0
                        ? t('vip.freeLeft', { count: selectedConversation.vip_free_remaining })
                        : t('vip.gateHint')}
                    </span>
                    <button
                      type="button"
                      className={styles.vipBarBtn}
                      onClick={() => setVipGate({
                        code: 'VIP_MESSAGE_REQUIRED',
                        price: selectedConversation.vip_price,
                        messages: selectedConversation.vip_pack_size,
                        balance: null,
                        convId: selectedConversation.id,
                        text: newMessage.trim(),
                      })}
                    >
                      {t('vip.unlockCta')}
                    </button>
                  </div>
                )}

                <Composer
                  value={newMessage}
                  onChange={(v) => handleTyping({ target: { value: v } })}
                  onTyping={() => {}}
                  onSend={handleSendMessage}
                  onAudioCall={() => handlecall('audio')}
                  onVideoCall={() => handleCall('video')}
                  darkMode={darkMode}
                  msgCount={messages.length}
                  accent={partnerAccent}
                  // onChange={handleTyping}
                  // onSubmit={handleSendMessage}
                  // darkMode={darkMode}
                  // accent={partnerAccent}
                  // placeholder={`Message ${selectedConversation.other_user_name || ''}...`}
                />
              </>
            )}
          </div>
        )}
      </div>

      {vipGate && (
        <VipMessageSheet
          open
          gate={vipGate}
          otherName={selectedConversation?.other_user_name}
          onClose={() => setVipGate(null)}
          onConfirm={handleUnlockVip}
          onBuyCoins={() => { setVipGate(null); navigate('/wallet'); }}
        />
      )}

      {blockConfirmOpen && selectedConversation && (
        <div
          className={styles.confirmBackdrop}
          onClick={() => !blocking && setBlockConfirmOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="msg-block-title"
        >
          <div className={styles.confirmCard} onClick={(e) => e.stopPropagation()}>
            <h3 id="msg-block-title" className={styles.confirmTitle}>
              Block {selectedConversation.other_user_name || 'this user'}?
            </h3>
            <p className={styles.confirmBody}>
              They won't be able to message, call, or see your profile, and you won't see theirs.
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.confirmCancel}
                onClick={() => setBlockConfirmOpen(false)}
                disabled={blocking}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className={styles.confirmDanger}
                onClick={handleBlock}
                disabled={blocking}
              >
                {blocking ? t('block.blocking') : t('block.block')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
