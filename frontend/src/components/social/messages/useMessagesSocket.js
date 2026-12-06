import { useState, useEffect, useRef } from 'react';
import { connectSocket } from '../../../utils/socketManager';

/* — Messages socket wiring ————————————————————————————————————————
   Connects the socket for the user and binds the chat events. Handlers are
   read from a ref so they always see fresh state without re-binding on every
   render (the listeners are registered once per userId). Uses specific-handler
   off() so we don't strip listeners owned by other components. */
// Complexity is 11.3 You must be kidding
export function useMessagesSocket({ userId, handlers }) {
  const [socket, setSocket] = useState(null);
  const handlersRef = useRef(handlers);
  useEffect(() => { handlersRef.current = handlers; }, [handlers]);

  // Complexity is 9.2 It's time to do something...
  useEffect(() => {
    if (!userId) return;
    const sock = connectSocket(userId);
    setSocket(sock);

    const onReceiveMessage = (data) => handlersRef.current.onReceiveMessage?.(data, sock);
    const onUserTyping     = (data) => handlersRef.current.onUserTyping?.(data);
    const onReadReceipt    = (data) => handlersRef.current.onReadReceipt?.(data);
    const onWiped          = (data) => handlersRef.current.onConversationWiped?.(data);
    const onReconnect      = () => handlersRef.current.onReconnect?.();
    const onDeleted        = (data) => handlersRef.current.onMessageDeleted?.(data);

    sock.on('receive_message',      onReceiveMessage);
    sock.on('user_typing',          onUserTyping);
    sock.on('message_read_receipt', onReadReceipt);
    sock.on('conversation_wiped',   onWiped);
    sock.on('connect',              onReconnect);
    sock.on('message_deleted',      onDeleted);

    return () => {
      sock.off('receive_message',      onReceiveMessage);
      sock.off('user_typing',          onUserTyping);
      sock.off('message_read_receipt', onReadReceipt);
      sock.off('conversation_wiped',   onWiped);
      sock.off('connect',              onReconnect);
      sock.off('message_deleted',      onDeleted);
    };
  }, [userId]);

  return socket;
}