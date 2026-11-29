'use strict';

// Debug Dashboard — live observability for the Bloop backend.
// Mount at /debug in server.js.
//
// Endpoints:
//   GET /debug             -> HTML dashboard (browser)
//   GET /debug/stream      -> SSE live event stream
//   GET /debug/snapshot    -> JSON ring-buffer snapshot (DB/Redis/HTTP/Socket history)
//   GET /debug/metrics     -> rolling counters + DB pool stats
//   GET /debug/redis-state -> live Redis key inspection (queues, presence, etc.)
//   GET /debug/slow-queries -> slow query log (same data as /api/admin/slow-queries)
//
// Auth: In production (NODE_ENV=production) requires ADMIN_SECRET via
//   X-Admin-Secret header OR ?secret=<val> query param.
//   In development: open access.

const express = require('express');
const obs = require('../middleware/observability');
const presence = require('../services/presence');

const router = express.Router();

let pgPool, redisClient, _metrics, _slowLog;

router.setDependencies = (pool, redis, metricsRef, slowLog) => {
    pgPool = pool;
    redisClient = redis;
    _metrics = metricsRef;
    _slowLog = slowLog;
};

// — Auth
const { requireAdmin } = require('../middleware/adminAuth');

// Defence in depth: app.js only mounts this router outside production (or with ENABLE_DEBUG_ROUTES=1),
// but if it is ever mounted elsewhere it still answers 404 in production unless that flag is set.
router.use((req, res, next) => {
    if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEBUG_ROUTES !== '1') {
        return res.status(404).json({ error: 'Not found' });
    }
    next();
});

// — SSE helpers

function sseSetup(res) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // disable nginx buffering
    res.flushHeaders();
}

function sseSend(res, data) {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
}

// — Routes

// SSE live event stream
router.get('/stream', requireAdmin, (req, res) => {
    sseSetup(res);

    // Send buffered history on connect (last 100 events per category)
    const snap = obs.snapshot();
    const history = [
        ...snap.db.slice(0, 50).map(e => ({ cat: 'db', ...e })),
        ...snap.redis.slice(0, 50).map(e => ({ cat: 'redis', ...e })),
        ...snap.http.slice(0, 50).map(e => ({ cat: 'http', ...e })),
        ...snap.socket.slice(0, 50).map(e => ({ cat: 'socket', ...e })),
    ].sort((a, b) => b.ts - a.ts).slice(0, 150);

    sseSend(res, { type: 'history', events: history });

    // Stream new events
    const handler = (event) => sseSend(res, { type: 'event', event });
    obs.bus.on('event', handler);

    // Heartbeat every 15s to keep connection alive
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000);

    req.on('close', () => {
        obs.bus.off('event', handler);
        clearInterval(heartbeat);
    });
});

// JSON snapshot of all ring buffers
router.get('/snapshot', requireAdmin, (req, res) => {
    res.json(obs.snapshot());
});

// Rolling metrics + DB pool stats
router.get('/metrics', requireAdmin, (req, res) => {
    const pool = pgPool ? {
        total: pgPool.totalCount,
        idle: pgPool.idleCount,
        waiting: pgPool.waitingCount,
    } : null;

    const snap = obs.snapshot();
    const since60 = Date.now() - 60_000;

    res.json({
        pool,
        rolling: _metrics ? { ..._metrics } : null,
        counts60s: {
            db: snap.db.filter(e => e.ts > since60).length,
            redis: snap.redis.filter(e => e.ts > since60).length,
            http: snap.http.filter(e => e.ts > since60).length,
            socket: snap.socket.filter(e => e.ts > since60).length,
        },
        ts: Date.now(),
    });
});

// Live Redis key inspection
router.get('/redis-state', requireAdmin, async (req, res) => {
    if (!redisClient) return res.status(503).json({ error: 'Redis not connected' });

    try {
        const [onlineCount, guestCount] = await Promise.all([
            presence.getOnlineCount(redisClient).catch(() => 0), // global:online ZSET (fresh scores)
            redisClient.hLen('presence:guests').catch(() => 0), // a HASH - SCARD always hit WRONGTYPE -> 0
        ]);

        // Matchmaking queues — collect all language buckets for each surface
        const surfaces = ['audio', 'video', 'chat'];
        const langSets = await Promise.all(
            surfaces.map(s => redisClient.sMembers(`matchmaking:languages:${s}`).catch(() => []))
        );

        const queues = {};
        await Promise.all(
            surfaces.flatMap((s, i) =>
                langSets[i].map(lang =>
                    redisClient.zCard(`matchmaking:${s}:${lang}`)
                        .then(n => { queues[`${s}:${lang}`] = n; })
                        .catch(() => {})
                )
            )
        );

        // BullMQ notification queue depth — LLEN of the wait list (O(1)).
        // The old KEYS scan walked the whole keyspace and counted matching keys,
        // so it could only ever report 0 or 1.
        const bullWaiting = await redisClient.lLen('bull:notifications:wait').catch(() => 0);

        res.json({ onlineCount, guestCount, queues, bullWaiting, ts: Date.now() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Slow query log
router.get('/slow-queries', requireAdmin, (req, res) => {
    const minMs = Math.max(0, parseInt(req.query.min_ms ?? '200', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit ?? '50', 10)));
    const rows = (_slowLog || []).filter(r => r.ms >= minMs).slice(0, limit);
    res.json({ threshold_ms: minMs, count: rows.length, queries: rows });
});

// — HTML Dashboard

router.get('/', requireAdmin, (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(DASHBOARD_HTML);
});

// DASHBOARD_HTML (fully self-contained)
const DASHBOARD_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Bloop Debug Console</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Consolas, 'Courier New', monospace; background: #0d1117; color: #c9d1d9; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }

    /* Top bar */
    #topbar { display: flex; align-items: center; gap: 12px; padding: 8px 14px; background: #161b22; border-bottom: 1px solid #30363d; flex-shrink: 0; }
    #topbar-title { font-size: 13px; font-weight: bold; color: #f0f6fc; letter-spacing: .5px; }
    #sse-badge { display: flex; align-items: center; gap: 6px; font-size: 11px; padding: 2px 8px; border-radius: 12px; background: #21262d; border: 1px solid #30363d; }
    .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .dot-live { background: #3fb950; box-shadow: 0 0 6px #3fb950; }
    .dot-dead { background: #f85149; animation: blink 1.2s infinite; }
    @keyframes blink { 50% { opacity: .35; } }
    #clock { margin-left: auto; color: #8b949e; font-size: 11px; }

    /* Stat tiles */
    #tiles { display: flex; gap: 8px; padding: 8px 14px; background: #0d1117; border-bottom: 1px solid #21262d; flex-shrink: 0; overflow-x: auto; }
    .tile { background: #161b22; border: 1px solid #30363d; border-radius: 6px; padding: 6px 12px; min-width: 140px; flex-shrink: 0; }
    .tile-label { font-size: 10px; color: #8b949e; text-transform: uppercase; letter-spacing: .5px; }
    .tile-value { font-size: 16px; font-weight: bold; color: #f0f6fc; margin-top: 2px; }
    .tile-sub { font-size: 10px; color: #6e7681; margin-top: 2px; }

    /* Main grid */
    #main { display: grid; grid-template-columns: 1.35fr 1fr; grid-template-rows: 1fr 1fr; gap: 8px; padding: 8px 14px; flex: 1; min-height: 0; overflow: hidden; }

    /* Panels */
    .panel { background: #161b22; border: 1px solid #30363d; border-radius: 6px; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
    .panel-hdr { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: #1c2128; border-bottom: 1px solid #30363d; font-size: 11px; font-weight: bold; color: #e6edf3; flex-shrink: 0; }
    .filt { background: transparent; border: 1px solid #30363d; color: #8b949e; border-radius: 4px; padding: 1px 7px; font-size: 10px; cursor: pointer; font-family: inherit; }
    .filt:hover { color: #e6edf3; border-color: #8b949e; }
    .filt.on { background: #1f6feb; border-color: #388bfd; color: #fff; }
    #evt-count { margin-left: auto; color: #8b949e; font-size: 10px; }

    /* Live event stream */
    #stream { flex: 1; overflow-y: auto; padding: 4px 6px; font-size: 11px; line-height: 1.45; scroll-behavior: smooth; }
    .ev { display: grid; grid-template-columns: 56px 60px 46px 1fr; gap: 6px; padding: 2px 4px; border-radius: 3px; border-bottom: 1px solid rgba(48,54,61,.35); white-space: nowrap; overflow: hidden; }
    .ev:hover { background: #1c2128; }
    .ev-ts { color: #6e7681; font-size: 10px; }
    .ev-cat { font-weight: bold; text-align: center; border-radius: 3px; padding: 0 4px; font-size: 10px; }
    .c-db { color: #79c0ff; background: rgba(56,139,253,.12); }
    .c-redis { color: #ffa657; background: rgba(240,136,62,.12); }
    .c-http { color: #7ee787; background: rgba(63,185,80,.12); }
    .c-http-warn { color: #d29922; background: rgba(210,153,34,.15); }
    .c-http-err { color: #f85149; background: rgba(248,81,73,.18); }
    .c-socket { color: #d2a8ff; background: rgba(188,140,255,.12); }
    .ev-ms { color: #8b949e; font-size: 10px; text-align: right; }
    .ev-msg { overflow: hidden; text-overflow: ellipsis; color: #c9d1d9; }
    .err-text { color: #f85149; }

    /* Right columns */
    #right-col { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
    .scroll-panel { flex: 1; overflow-y: auto; padding: 6px 10px; font-size: 11px; display: flex; flex-direction: column; gap: 6px; }
    .rs-section { font-size: 10px; font-weight: bold; color: #8b949e; text-transform: uppercase; letter-spacing: .6px; margin-top: 4px; padding-bottom: 2px; border-bottom: 1px solid #21262d; }
    .rs-row { display: flex; justify-content: space-between; align-items: center; padding: 1px 0; }
    .rs-key { color: #8b949e; }
    .rs-val { font-weight: bold; }
    .rs-0 { color: #6e7681; }
    .rs-low { color: #3fb950; }
    .rs-mid { color: #d29922; }
    .rs-high { color: #f85149; }

    /* HTTP log (bottom left) */
    #http-panel { grid-column: 1; grid-row: 2; }
    #http-body { flex: 1; overflow-y: auto; padding: 4px 6px; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th { position: sticky; top: 0; background: #1c2128; color: #8b949e; font-size: 10px; text-align: left; padding: 4px 6px; border-bottom: 1px solid #30363d; }
    td { padding: 3px 6px; border-bottom: 1px solid rgba(48,54,61,.4); white-space: nowrap; }
    .s2 { color: #3fb950; }
    .s4 { color: #d29922; }
    .s5 { color: #f85149; font-weight: bold; }

    /* Slow queries (bottom right) */
    #slow-panel { grid-column: 2; grid-row: 2; }
    #slow-body { flex: 1; overflow-y: auto; }
    .sql-col { max-width: 260px; overflow: hidden; text-overflow: ellipsis; color: #c9d1d9; }

    /* Scrollbars */
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: #30363d; border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: #484f58; }
  </style>
</head>
<body>
  <div id="topbar">
    <span id="topbar-title">&#9889; Bloop Debug Console</span>
    <span id="sse-badge"><span class="dot dot-dead" id="dot"></span><span id="sse-txt">Connecting</span></span>
    <span id="clock"></span>
  </div>

  <div id="tiles">
    <div class="tile"><div class="tile-label">Online Users</div><div class="tile-value" id="t-online">&#8212;</div><div class="tile-sub">global:online</div></div>
    <div class="tile"><div class="tile-label">DB / 60s</div><div class="tile-value" id="t-db">&#8212;</div><div class="tile-sub">query calls</div></div>
    <div class="tile"><div class="tile-label">Redis / 60s</div><div class="tile-value" id="t-redis">&#8212;</div><div class="tile-sub">command calls</div></div>
    <div class="tile"><div class="tile-label">HTTP / 60s</div><div class="tile-value" id="t-http">&#8212;</div><div class="tile-sub">requests</div></div>
    <div class="tile"><div class="tile-label">DB Pool</div><div class="tile-value" id="t-pool">&#8212;</div><div class="tile-sub">total / idle / wait</div></div>
  </div>

  <div id="main">
    <!-- Live stream (left, spans both rows) -->
    <div class="panel" style="grid-row:1/3">
      <div class="panel-hdr">
        &#9889; LIVE EVENT STREAM
        <button class="filt on" onclick="setFilter('all')">ALL</button>
        <button class="filt" onclick="setFilter('db')">DB</button>
        <button class="filt" onclick="setFilter('redis')">REDIS</button>
        <button class="filt" onclick="setFilter('http')">HTTP</button>
        <button class="filt" onclick="setFilter('socket')">SOCKET</button>
        <span id="evt-count">0 events</span>
      </div>
      <div id="stream"></div>
    </div>

    <!-- Redis state (top-right) -->
    <div class="panel" id="redis-panel">
      <div class="panel-hdr">&#9889; REDIS STATE <span style="margin-left:auto;color:#8b949e" id="redis-age"></span></div>
      <div id="redis-body" class="scroll-panel">Loading&hellip;</div>
    </div>

    <!-- HTTP log (bottom-left, via grid placement)
    <div class="panel" id="http-panel" style="grid-column:1;grid-row:2">
      This won't work with the current grid - handled via JS tab or separate styling
    </div> -->

    <!-- Slow queries (bottom-right) -->
    <div class="panel" id="slow-panel">
      <div class="panel-hdr">&#9888; SLOW QUERIES (&ge;200ms)</div>
      <div id="slow-body">
        <table>
          <thead><tr><th>Time</th><th>ms</th><th style="width:99%">SQL / Error</th></tr></thead>
          <tbody id="slow-tbody"></tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- HTTP log lives outside the grid as an overlay-style bottom bar would be complex;
       instead we embed it inside the stream panel via a tab switcher. -->

  <script>
    // State
    const MAX_EVENTS = 500;
    const events = []; // { cat, ts, ... }
    let filter = 'all';
    let autoScroll = true;
    const streamEl = document.getElementById('stream');

    // Clock
    function tick() {
      const now = new Date();
      document.getElementById('clock').textContent =
        now.toLocaleTimeString('en-GB', { hour12: false }) + ' UTC' +
        (now.getTimezoneOffset() <= 0 ? '+' : '') +
        (-now.getTimezoneOffset() / 60);
    }
    tick();
    setInterval(tick, 1000);

    // Helpers
    function fmtTime(ts) {
      return new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
    }

    function fmtMs(ms) {
      if (ms == null) return '';
      if (ms < 10) return ms + 'ms';
      if (ms < 100) return '<span style="color:#d29922">' + ms + 'ms</span>';
      return '<span style="color:#f85149">' + ms + 'ms</span>';
    }

    function catClass(ev) {
      if (ev.cat === 'db') return ev.err ? 'c-http-err' : 'c-db';
      if (ev.cat === 'redis') return ev.err ? 'c-http-err' : 'c-redis';
      if (ev.cat === 'socket') return 'c-socket';
      if (ev.cat === 'http') {
        if (ev.status >= 500) return 'c-http-err';
        if (ev.status >= 400) return 'c-http-warn';
        return 'c-http';
      }
      return 'c-http';
    }

    function evMsg(ev) {
      if (ev.cat === 'db') {
        const tag = ev.tag === ':tx' ? '<span style="color:#ce93d8">[tx]</span> ' : '';
        const sql = (ev.sql || '').replace(/</g, '&lt;');
        return tag + (ev.err ? '<span class="err-text">' + ev.err + '</span> | ' : '') + sql;
      }
      if (ev.cat === 'redis') {
        const key = (ev.key || '').replace(/</g, '&lt;');
        return (ev.err ? '<span class="err-text">' + ev.err + '</span> | ' : '') +
          '<span style="color:#ffb74d">' + (ev.method || '') + '</span> ' + key;
      }
      if (ev.cat === 'http') {
        const mCls = { GET: 'm-get', POST: 'm-post', PUT: 'm-put', PATCH: 'm-patch', DELETE: 'm-delete' }[ev.method] || '';
        const sCls = ev.status >= 500 ? 's5' : ev.status >= 400 ? 's4' : ev.status >= 300 ? 's3' : 's2';
        return '<span class="' + mCls + '">' + (ev.method || '') + '</span> ' +
          '<span class="' + sCls + '">' + (ev.status || '') + '</span> ' +
          (ev.path || '').replace(/</g, '&lt;');
      }
      if (ev.cat === 'socket') {
        return '<span style="color:#ce93d8">' + (ev.event || '').replace(/</g, '&lt;') + '</span>' +
          (ev.userId ? ' <span style="color:#848f58">@uid:' + ev.userId + '</span>' : '');
      }
      return '';
    }

    function evMs(ev) {
      if (ev.ms != null) return fmtMs(ev.ms);
      return '';
    }

    function renderRow(ev) {
      const div = document.createElement('div');
      div.className = 'ev';
      div.dataset.cat = ev.cat;
      div.innerHTML =
        '<span class="ev-ts">' + fmtTime(ev.ts) + '</span>' +
        '<span class="ev-cat ' + catClass(ev) + '">' + ev.cat.toUpperCase() + '</span>' +
        '<span class="ev-ms">' + evMs(ev) + '</span>' +
        '<span class="ev-msg">' + evMsg(ev) + '</span>';
      return div;
    }

    function applyFilter() {
      streamEl.querySelectorAll('.ev').forEach(el => {
        el.style.display = (filter === 'all' || el.dataset.cat === filter) ? '' : 'none';
      });
    }

    function setFilter(cat) {
      filter = cat;
      document.querySelectorAll('.filt').forEach(b => b.classList.remove('on'));
      document.querySelectorAll('.filt').forEach(b => {
        if (b.textContent.toLowerCase() === cat ||
            (cat === 'all' && b.textContent === 'ALL')) {
          b.classList.add('on');
        }
      });
      applyFilter();
    }

    function pushEvent(ev) {
      events.unshift(ev);
      if (events.length > MAX_EVENTS) {
        events.length = MAX_EVENTS;
        // Remove oldest DOM node
        const kids = streamEl.children;
        if (kids.length > MAX_EVENTS) streamEl.removeChild(kids[kids.length - 1]);
      }

      const row = renderRow(ev);
      if (filter !== 'all' && ev.cat !== filter) row.style.display = 'none';
      streamEl.prepend(row);

      document.getElementById('evt-count').textContent = events.length + ' events';
    }

    // SSE
    let sseRetry = 1000;
    function connectSSE() {
      const secret = localStorage.getItem('bloop_debug_secret') || '';
      const url = '/debug/stream' + (secret ? '?secret=' + encodeURIComponent(secret) : '');
      const es = new EventSource(url);

      es.onopen = () => {
        document.getElementById('dot').className = 'dot dot-live';
        document.getElementById('sse-txt').textContent = 'LIVE';
        sseRetry = 1000;
      };

      es.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'history') {
          msg.events.forEach(ev => pushEvent(ev));
        } else if (msg.type === 'event') {
          pushEvent(msg.event);
        }
      };

      es.onerror = () => {
        document.getElementById('dot').className = 'dot dot-dead';
        document.getElementById('sse-txt').textContent = 'Reconnecting';
        es.close();
        setTimeout(connectSSE, sseRetry);
        sseRetry = Math.min(sseRetry * 2, 15000);
      };
    }

    // Prompt for secret if in production (403 response will show in SSE error)
    (function checkSecret() {
      const stored = localStorage.getItem('bloop_debug_secret');
      if (!stored && window.location.search.includes('prompt')) {
        const s = prompt('Enter ADMIN_SECRET:');
        if (s) localStorage.setItem('bloop_debug_secret', s);
      }
    })();

    connectSSE();

    // Metrics polling
    function authHeader() {
      const s = localStorage.getItem('bloop_debug_secret') || '';
      return s ? { 'X-Admin-Secret': s } : {};
    }

    async function pollMetrics() {
      try {
        const r = await fetch('/debug/metrics', { headers: authHeader() });
        if (!r.ok) return;
        const d = await r.json();
        document.getElementById('t-db').textContent = d.counts60s.db;
        document.getElementById('t-redis').textContent = d.counts60s.redis;
        document.getElementById('t-http').textContent = d.counts60s.http;
        if (d.pool) {
          document.getElementById('t-pool').textContent =
            d.pool.total + ' / ' + d.pool.idle + ' / ' + d.pool.waiting;
        }
      } catch {}
    }

    // Redis state polling
    async function pollRedis() {
      try {
        const r = await fetch('/debug/redis-state', { headers: authHeader() });
        if (!r.ok) return;
        const d = await r.json();

        document.getElementById('t-online').textContent = d.onlineCount;
        document.getElementById('redis-age').textContent = 'now';

        const body = document.getElementById('redis-body');
        let html = '';

        // Presence
        html += '<div class="rs-section">Presence</div>';
        html += rsRow('global:online', d.onlineCount);
        html += rsRow('presence:guests', d.guestCount);

        // Matchmaking queues
        const surfaces = ['audio', 'video', 'chat'];
        surfaces.forEach(s => {
          const keys = Object.keys(d.queues).filter(k => k.startsWith(s + ':'));
          if (keys.length) {
            html += '<div class="rs-section">Matchmaking &rsaquo; ' + s + '</div>';
            keys.forEach(k => html += rsRow(k, d.queues[k]));
          }
        });

        body.innerHTML = html;
      } catch {}
    }

    function rsRow(key, val) {
      const cls = val === 0 ? 'rs-0' : val < 5 ? 'rs-low' : val < 20 ? 'rs-mid' : 'rs-high';
      return '<div class="rs-row"><span class="rs-key">' + key + '</span>' +
        '<span class="rs-val ' + cls + '">' + val + '</span></div>';
    }

    // Slow queries polling
    async function pollSlowQueries() {
      try {
        const r = await fetch('/debug/slow-queries?limit=20', { headers: authHeader() });
        if (!r.ok) return;
        const d = await r.json();
        const tbody = document.getElementById('slow-tbody');
        tbody.innerHTML = d.queries.map(q => {
          const errCol = q.err ? '<span class="err-text">' + esc(q.err) + '</span> | ' : '';
          const msCls = q.ms >= 500 ? 's5' : q.ms >= 300 ? 's4' : 's3';
          return '<tr>' +
            '<td>' + (q.ts ? new Date(q.ts).toLocaleTimeString('en-GB', { hour12: false }) : '') + '</td>' +
            '<td class="' + msCls + '">' + q.ms + '</td>' +
            '<td class="sql-col" title="' + esc(q.sql || '') + '">' +
              errCol + esc((q.sql || '').slice(0, 80)) + '</td>' +
            '</tr>';
        }).join('');
      } catch {}
    }

    function esc(s) {
      return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // HTTP log (shown in the stream panel when HTTP filter is active)
    // Separately poll and render into a floating table that overlays when needed.
    // For simplicity we leverage the SSE ring - the stream already shows HTTP events.
    // Users can click the HTTP filter button to isolate them.

    // Start polling
    pollMetrics();
    pollRedis();
    pollSlowQueries();

    setInterval(pollMetrics, 5000);
    setInterval(pollRedis, 3000);
    setInterval(pollSlowQueries, 10000);
  </script>
</body>
</html>`;

module.exports = router;
