/**
 * Singleton Socket.IO manager with:
 * - Automatic reconnection (exponential backoff, max 30s)
 * - Room state recovery on reconnect (rejoins conversations)
 * - Custom ping/pong latency tracking
 * - Single shared connection for the whole app
 */

import io from 'socket.io-client';

// In dev, connect to the same origin so vite proxies the WebSocket - works on any IP/device.
// In prod, set VITE_API_URL to the backend URL explicitly.
const SERVER_URL = import.meta.env.VITE_API_URL || window.location.origin;

let socket = null;
let activeUserId = null;
let activeConversationIds = new Set();
let pingInterval = null;
let authRetryTimer = null;

// Handshake errors from the server's auth middleware that mean the session itself is gone.
// Any other middleware error ('Socket authentication failed') is a transient server fault.
const AUTH_REJECTIONS = new Set(['Authentication required', 'Session expired or invalid', 'Account unavailable']);

function normalizeId(value) {
    if (value == null) return null;
    return String(value);
}

// --- Unread stranger-conversation counter ---------------------------------
// Mirror of BadgeContext's count for components that read it outside React context.
let unreadCount = 0;

export function getUnreadCount() { return unreadCount; }

export function setUnreadCount(count) {
    unreadCount = Math.max(0, Number(count) || 0);
    window.dispatchEvent(new CustomEvent('unread:update', { detail: unreadCount }));
}

/** Connect (or return existing connection) for a given user */
export function connectSocket(userId) {
    const normalizedUserId = normalizeId(userId);

    if (!normalizedUserId) {
        return socket;
    }

    if (socket && activeUserId === normalizedUserId) {
        // Reuse the same socket instance even while it's still connecting or
        // recovering. Recreating it here strands listeners on dead sockets.
        if (!socket.connected && socket.disconnected) {
            socket.connect();
        }
        return socket;
    }

    // Disconnect stale connection if switching users
    if (socket) {
        stopPing();
        socket.disconnect();
    }

    activeUserId = normalizedUserId;

    socket = io(SERVER_URL, {
        withCredentials: true,
        // WebSocket first: the default polling-first handshake needs sticky sessions on every
        // load balancer (multi-instance), otherwise it fails with "Session ID unknown".
        // Polling stays as a fallback for networks that block WebSocket.
        transports: ['websocket', 'polling'],
        // Socket.IO built-in reconnection with exponential backoff
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,       // start at 1s
        reconnectionDelayMax: 30000,   // cap at 30s
        randomizationFactor: 0.3,      // jitter to avoid thundering herd
        timeout: 20000,
    });

    socket.on('connect', () => {
        console.log('[socket] connected:', socket.id);
        // Announce presence and set up friend status-watcher rooms.
        // Must fire on every connect/reconnect so the earner is added to
        // strangers:available and friends receive user_status_change events.
        socket.emit('user_online');
        // Rejoin DM conversation rooms
        socket.emit('rejoin_rooms', {
            userId: normalizedUserId,
            conversationIds: [...activeConversationIds],
        });
        startPing();
        window.dispatchEvent(new CustomEvent('bloop:socket-connected'));
    });

    socket.on('disconnect', (reason) => {
        console.warn('[socket] Disconnected:', reason);
        stopPing();
        window.dispatchEvent(new CustomEvent('bloop:socket-disconnected', { detail: reason }));
    });

    const s = socket;
    s.on('connect_error', (err) => {
        console.warn('[socket] Connection error:', err.message);
        // Rejected by the server's auth middleware: socket.io-client stops retrying (active=false).
        // Network errors keep the socket active and the built-in reconnection carries on.
        if (s.active || s !== socket) return;
        if (AUTH_REJECTIONS.has(err.message)) { handleAuthRevoked(); return; }
        // Server-side fault during auth: retry the handshake ourselves rather than strand the user.
        clearTimeout(authRetryTimer);
        authRetryTimer = setTimeout(() => { authRetryTimer = null; if (socket === s && !s.connected) s.connect(); }, 5000);
    });

    socket.on('pong', ({ ts }) => {
        const latency = Date.now() - ts;
        window.dispatchEvent(new CustomEvent('socket:latency', { detail: latency }));
    });

    // Server revoked this session (password changed elsewhere, ban, account deleted).
    socket.on('auth:revoked', handleAuthRevoked);

    return socket;
}

// Same cleanup as the 401 handler in api.js; stop reconnecting with a dead cookie and send the
// user to sign in. Used for auth:revoked and for a handshake the auth middleware rejected.
function handleAuthRevoked() {
    stopPing();
    clearTimeout(authRetryTimer);
    authRetryTimer = null;
    if (socket) {
        socket.io.reconnection(false);
        socket.disconnect();
    }
    socket = null;
    activeUserId = null;
    activeConversationIds.clear();
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('loginTime');
    localStorage.removeItem('bloop:liveStart');
    localStorage.removeItem('earner_online');
    sessionStorage.setItem('authMsg', 'You were signed out. Please sign in again.');
    window.location.href = '/';
}

/** Return the current socket instance (may be null if not yet connected) */
export function getSocket() { return socket; }

/** Track a conversation room so it gets rejoined on reconnect */
export function trackConversation(conversationId) {
    const normalizedConversationId = normalizeId(conversationId);
    if (!normalizedConversationId) return;
    activeConversationIds.add(normalizedConversationId);
    if (activeConversationIds.size > 20) {
        activeConversationIds.delete(activeConversationIds.values().next().value);
    }
    if (socket?.connected) {
        socket.emit('join_conversation', { conversationId: normalizedConversationId });
    }
}

/** Stop tracking a conversation room */
export function untrackConversation(conversationId) {
    const normalizedConversationId = normalizeId(conversationId);
    if (!normalizedConversationId) return;
    activeConversationIds.delete(normalizedConversationId);
    if (socket?.connected) {
        socket.emit('leave_conversation', { conversationId: normalizedConversationId });
    }
}

/** Disconnect and clean up */
export function disconnectSocket() {
    stopPing();
    clearTimeout(authRetryTimer);
    authRetryTimer = null;
    if (socket) {
        // Notify server before disconnecting so it can immediately broadcast offline
        // and kick any other open sockets for this user (multi-tab logout).
        if (socket.connected) socket.emit('user_logout');
        socket.disconnect();
        socket = null;
    }
    activeUserId = null;
    activeConversationIds.clear();
}

// --- Wake / network-change recovery ---------------------------------------
// Mobile browsers freeze timers and silently kill (or half-open) sockets while the tab is
// backgrounded or the network switches, so the built-in backoff may still be waiting up to
// 30s when the user comes back. On resume: reconnect immediately if down, and if the socket
// still claims to be connected, prove it with a ping/pong round-trip before trusting it.
const WAKE_COOLDOWN_MS = 3000;
const PROBE_TIMEOUT_MS = 4000;
let lastWakeAt = 0;
let probeTimer = null;

function forceReconnect() {
    if (!socket || !activeUserId) return;
    socket.disconnect();
    socket.connect();
}

function recoverSocket() {
    if (!socket || !activeUserId) return;
    const now = Date.now();
    if (now - lastWakeAt < WAKE_COOLDOWN_MS) return;
    lastWakeAt = now;

    if (!socket.connected) { forceReconnect(); return; }

    const s = socket;
    clearTimeout(probeTimer);
    const onPong = () => { clearTimeout(probeTimer); probeTimer = null; };
    s.once('pong', onPong);
    probeTimer = setTimeout(() => {
        probeTimer = null;
        s.off('pong', onPong);
        if (s === socket) forceReconnect(); // half-open: server never answered
    }, PROBE_TIMEOUT_MS);
    s.emit('ping');
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recoverSocket(); });
window.addEventListener('online', recoverSocket);
window.addEventListener('pageshow', (e) => { if (e.persisted) recoverSocket(); });

// Clear earner live-session keys when the tab is closed so the timer resets on next login.
// The socket disconnect event handles server-side cleanup (DB availability + Redis pools).
window.addEventListener('beforeunload', () => {
    localStorage.removeItem('bloop:liveStart');
    localStorage.removeItem('earner_online');
});

function startPing() {
    stopPing();
    const schedulePing = () => {
        const delay = 10000 + Math.random() * 4000;
        pingInterval = setTimeout(() => {
            if (socket?.connected) socket.emit('ping');
            if (pingInterval !== null) schedulePing();
        }, delay);
    };
    schedulePing();
}

function stopPing() {
    if (pingInterval !== null) {
        clearTimeout(pingInterval);
        pingInterval = null;
    }
}