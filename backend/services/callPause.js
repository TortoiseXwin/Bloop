'use strict';

// Billing pause while a participant is disconnected (reload / network drop). Hash call:pause:{callId}:
// start = ms when the current gap began, secs = gaps already closed. Settlement bills elapsed - pausedSecs.
let redis = null;
const key = (callId) => `call:pause:${callId}`;
const TTL = 7200;

function setClient(client) {
  redis = client;
}

async function markPaused(callId) {
  if (!redis || !callId) return;
  await redis.hSetNX(key(callId), 'start', String(Date.now()));
  await redis.expire(key(callId), TTL);
}

// Closes the open gap. Returns its length in seconds (0 if none was open).
async function resume(callId) {
  if (!redis || !callId) return 0;
  const start = Number(await redis.hGet(key(callId), 'start'));
  if (!start) return 0;
  if ((await redis.hDel(key(callId), 'start')) !== 1) return 0;
  const gap = Math.max(0, Math.round((Date.now() - start) / 1000));
  if (gap) await redis.hIncrBy(key(callId), 'secs', gap);
  return gap;
}

// Total unbillable seconds, counting a gap still open at settlement.
async function pausedSecs(callId) {
  if (!redis || !callId) return 0;
  try {
    const h = await redis.hGetAll(key(callId));
    const open = Number(h.start) ? Math.max(0, Math.round((Date.now() - Number(h.start)) / 1000)) : 0;
    return (Number(h.secs) || 0) + open;
  } catch {
    return 0;
  }
}

module.exports = { setClient, markPaused, resume, pausedSecs };