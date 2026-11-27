'use strict';

// Central observability bus.
// All backend layers (DB, Redis, HTTP, Socket.IO) push events here.
// The debug dashboard subscribes via SSE; ring buffers hold the last 300 per category.

const { EventEmitter } = require('events');

const bus = new EventEmitter();
bus.setMaxListeners(200); // one listener per SSE client

const RING_SIZE = 300;
const rings = { db: [], redis: [], http: [], socket: [] };

function push(cat, obj) {
  rings[cat].unshift(obj);
  if (rings[cat].length > RING_SIZE) rings[cat].length = RING_SIZE;
  bus.emit('event', { cat, ...obj });
}

const obs = {
  bus,

  db(tag, ms, sql, err) {
    push('db', {
      ts: Date.now(),
      tag: tag || '',
      ms,
      sql: (sql || '').replace(/\s+/g, ' ').slice(0, 200),
      err: err?.message ?? null,
    });
  },

  redis(method, key, ms, err) {
    push('redis', {
      ts: Date.now(),
      method,
      key: (key || '(no-key)').slice(0, 100),
      ms,
      err: err?.message ?? null,
    });
  },

  http(method, path, status, ms, reqId) {
    push('http', {
      ts: Date.now(),
      method,
      path: (path || '/').slice(0, 200),
      status,
      ms,
      reqId: reqId ?? null,
    });
  },

  socket(event, userId) {
    push('socket', {
      ts: Date.now(),
      event: event || '',
      userId: userId ?? null,
    });
  },

  snapshot() {
    return {
      db: rings.db.slice(),
      redis: rings.redis.slice(),
      http: rings.http.slice(),
      socket: rings.socket.slice(),
    };
  },
};

module.exports = obs;
