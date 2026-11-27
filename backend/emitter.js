'use strict';

let _io = null;

function setIo(io) { _io = io; }

// Every emit is best-effort: a socket-layer failure must never turn an already-committed request into a 500.
function safeEmit(userId, event, payload) {
  if (!_io) return;
  try {
    _io.to(`user:${userId}`).emit(event, payload);
  } catch (err) {
    console.error(`[emitter] ${event} to user:${userId} failed:`, err.message);
  }
}

function emitPremiumStatusUpdated(earnerId, payerIds, payload) {
  (payerIds || []).forEach(pid => safeEmit(pid, 'chat:premium_status_updated', payload));
  safeEmit(earnerId, 'chat:premium_status_updated', payload);
}

function emitFriendRequest(receiverId, payload) {
  safeEmit(receiverId, 'friend:request', payload);
}

function emitFriendRequestResponse(senderId, payload) {
  safeEmit(senderId, 'friend:request_response', payload);
}

function emitFriendAccepted(userIdA, userIdB, payload) {
  safeEmit(userIdA, 'friend:accepted', payload);
  safeEmit(userIdB, 'friend:accepted', payload);
}

function emitFriendRemoved(userIdA, userIdB, payload) {
  safeEmit(userIdA, 'friend:removed', payload);
  safeEmit(userIdB, 'friend:removed', payload);
}

function emitToUser(userId, event, payload) {
  safeEmit(userId, event, payload);
}

module.exports = {
  setIo,
  emitPremiumStatusUpdated,
  emitFriendRequest,
  emitFriendRequestResponse,
  emitFriendAccepted,
  emitFriendRemoved,
  emitToUser,
};