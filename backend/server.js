'use strict';

require('dotenv').config();

// Fail fast if required env vars are absent.
const REQUIRED_ENV = ['DATABASE_URL', 'REDIS_HOST', 'JWT_SECRET'];
const _MISSING_ENV = REQUIRED_ENV.filter(k => !process.env[k]);
if (_MISSING_ENV.length) {
    console.error(`[Startup] Missing required env vars: ${_MISSING_ENV.join(', ')} - exiting.`);
    process.exit(1);
}

if (!process.env.NODE_ENV) {
    console.warn('[Startup] WARNING: NODE_ENV is not set - treated as non-production (dev OTP echo, debug routes and verbose errors stay enabled). Set NODE_ENV=production on live servers.');
}

if (process.env.NODE_ENV === 'production') {
    const REQUIRED_PROD = ['ADMIN_USER', 'ADMIN_PASSWORD'];
    const _MISSING_PROD = REQUIRED_PROD.filter(k => !process.env[k]);
    if (_MISSING_PROD.length) {
        console.error(`[Startup] Missing required production env vars: ${_MISSING_PROD.join(', ')} - exiting.`);
        process.exit(1);
    }
    // A test key in production means real users pay into a sandbox (or fail silently). Set
    // ALLOW_TEST_PAYMENT_KEYS=1 only on a staging box that runs with NODE_ENV=production.
    if (/^rzp_test_/.test(process.env.RAZORPAY_KEY_ID || '') && process.env.ALLOW_TEST_PAYMENT_KEYS !== '1') {
        console.error('[Startup] RAZORPAY_KEY_ID is a rzp_test_ key but NODE_ENV=production - exiting.');
        process.exit(1);
    }
    if (process.env.RAZORPAY_KEY_ID) {
        const _PAYOUT = ['RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_ACCOUNT_NUMBER', 'RAZORPAY_PAYOUT_WEBHOOK_SECRET'].filter(k => !process.env[k]);
        if (_PAYOUT.length) console.warn(`[Startup] WARNING: payments/payouts incomplete, missing: ${_PAYOUT.join(', ')}`);
    }

    // Secrets whose absence silently weakens security or breaks money flows. Collected so one start
    // attempt lists every problem. Webhook handlers already reject unsigned calls; failing here makes
    // the misconfiguration visible at deploy time instead of as uncredited payments/payouts later.
    const _PROD_PROBLEMS = [];
    const _jwt = process.env.JWT_SECRET || '';
    if (_jwt.length < 32 || /change.?this|changeme|^test/i.test(_jwt)) {
        _PROD_PROBLEMS.push('JWT_SECRET must be a random value of at least 32 characters (not the .env.example placeholder)');
    }
    const _origins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!_origins.length) _PROD_PROBLEMS.push('ALLOWED_ORIGINS must list the real frontend origin(s)');
    if (_origins.some(o => o.includes('*'))) _PROD_PROBLEMS.push('ALLOWED_ORIGINS must not contain a wildcard');
    if (!process.env.FRONTEND_URL) _PROD_PROBLEMS.push('FRONTEND_URL is required (email links and OAuth redirects would point at localhost)');
    if (process.env.ALLOW_MISSING_SECRETS !== '1') {
        if (process.env.RAZORPAY_KEY_ID) {
            if (!process.env.RAZORPAY_KEY_SECRET) _PROD_PROBLEMS.push('RAZORPAY_KEY_SECRET is required when RAZORPAY_KEY_ID is set');
            for (const k of ['RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_PAYOUT_WEBHOOK_SECRET']) {
                if (!process.env[k]) _PROD_PROBLEMS.push(`${k} is required when RAZORPAY_KEY_ID is set`);
            }
        }
        if (process.env.PADDLE_VENDOR_ID) {
            for (const k of ['PADDLE_WEBHOOK_SECRET', 'PADDLE_PUBLIC_KEY']) {
                if (!process.env[k]) _PROD_PROBLEMS.push(`${k} is required when PADDLE_VENDOR_ID is set`);
            }
        }
    }
    // Bot protection on register/login/guest must not silently switch off in production.
    // ALLOW_MISSING_TURNSTILE=1 is an explicit, logged opt-out (e.g. a closed staging box).
    if (!process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY && process.env.ALLOW_MISSING_TURNSTILE !== '1') {
        _PROD_PROBLEMS.push('CLOUDFLARE_TURNSTILE_SECRET_KEY is required (set ALLOW_MISSING_TURNSTILE=1 to run without bot protection)');
    }
    if (process.env.PAYOUT_FIELD_ENCRYPTION === 'on') {
        try {
            const _fc = require('./utils/fieldCrypto');
            _fc.encryptField('startup-check');
            _fc.blindIndex('startup-check');
        } catch (e) {
            _PROD_PROBLEMS.push(`PAYOUT_FIELD_ENCRYPTION=on but its keys are unusable: ${e.message}`);
        }
    } else {
        console.warn('[Startup] WARNING: PAYOUT_FIELD_ENCRYPTION is not "on" - PAN / bank / UPI identifiers are stored in plaintext.');
    }
    if (_PROD_PROBLEMS.length) {
        console.error(`[Startup] Unsafe production configuration:\n - ${_PROD_PROBLEMS.join('\n - ')}\n[Startup] Exiting.`);
        process.exit(1);
    }
    if (!process.env.RESEND_API_KEY && !process.env.BREVO_API_KEY) {
        console.warn('[Startup] WARNING: no email provider configured - login OTP, password reset and email verification cannot be delivered (password login returns 503 unless ALLOW_LOGIN_WITHOUT_OTP=true).');
    }
    if (!process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY) {
        console.warn('[Startup] WARNING: CLOUDFLARE_TURNSTILE_SECRET_KEY not set - register/login/guest human verification is skipped.');
    }
    if (!process.env.ADMIN_SESSION_SECRET) {
        console.warn('[Startup] WARNING: ADMIN_SESSION_SECRET not set - admin session cookies are signed with JWT_SECRET.');
    }
    if (!process.env.TURN_URL || !process.env.TURN_SECRET) {
        console.warn('[Startup] WARNING: TURN_URL/TURN_SECRET not set - calls fall back to STUN only (~15-20% fail on CGNAT).');
    }
}

// Error tracking: only when SENTRY_DSN is set and `npm i @sentry/node` has been run.
let Sentry = null;
if (process.env.SENTRY_DSN) {
    try {
        Sentry = require('@sentry/node');
        Sentry.init({ dsn: process.env.SENTRY_DSN, environment: process.env.NODE_ENV, tracesSampleRate: 0 });
    } catch { console.warn('[Startup] SENTRY_DSN set but @sentry/node is not installed.'); }
}

const express = require('express');
const os = require('os');
const http = require('http');
const { Server } = require('socket.io');
const { Pool } = require('pg');
const { createClient } = require('redis');
const { createAdapter } = require('@socket.io/redis-adapter');
const { nanoid } = require('nanoid');
const obs = require('./middleware/observability');
const { initCleanupService } = require('./services/cleanupService');
const { runLocked } = require('./services/redisLock');
const { initCommissionService } = require('./services/commissionService');
const { startChurnDetection } = require('./services/churnService');
const mm = require('./services/matchmakingService');
const runtimeConfig = require('./services/runtimeConfig');
const presence = require('./services/presence');
const mmPresence = require('./services/mmPresence');
const featureFlags = require('./config/featureFlags');
const notifWorker = require('./workers/notificationWorker');
const eqsService = require('./services/eqsService');
const pssService = require('./services/pssService');
const { expirePromoCoins } = require('./services/promoExpiryService');

const LEGACY_GUEST_NAME_RE = /^Guest[A-Za-z0-9]{7}$/;

// -- PostgreSQL --

const pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: parseInt(process.env.PG_POOL_MAX || '25', 10),
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    // Kill runaway queries and transactions that hold row locks while idle (0 disables).
    statement_timeout: parseInt(process.env.PG_STATEMENT_TIMEOUT_MS || '15000', 10),
    idle_in_transaction_session_timeout: parseInt(process.env.PG_IDLE_TXN_TIMEOUT_MS || '30000', 10),
});

pgPool.on('error', (err) => console.error('[pg-pool-error]', err.message));

// -- Metrics --

const metrics = {
    dbCalls: 0, redisCalls: 0,
    broadcasts: 0, broadcastRecipients: 0,
    windowStart: Date.now(),
    socketsConnects: 0,
    socketsDisconnects: {},
};

// Event-loop delay: sustained p99 above ~100ms means sync work (bcrypt, JSON, image processing) is starving requests
const _loopHist = require('perf_hooks').monitorEventLoopDelay({ resolution: 20 });
_loopHist.enable();
metrics.loopLag = () => {
    const out = { p50: +(_loopHist.percentile(50) / 1e6).toFixed(1), p99: +(_loopHist.percentile(99) / 1e6).toFixed(1), max: +(_loopHist.max / 1e6).toFixed(1) };
    _loopHist.reset();
    return out;
};

const SLOW_THRESHOLD_MS = 200;
const SLOW_LOG_MAX = 200;
const slowQueryLog = [];

function recordSlowQuery(tag, ms, sql, err) {
    if (ms <= SLOW_THRESHOLD_MS && !err) return;
    slowQueryLog.unshift({ tag, ms, sql: sql.slice(0, 200), err: err?.message ?? null, ts: new Date().toISOString() });
    if (slowQueryLog.length > SLOW_LOG_MAX) slowQueryLog.length = SLOW_LOG_MAX;
}

const DB_LOG = process.env.DB_LOG === '1';

function makeLoggedQuery(queryFn, tag) {
    return function loggedQuery(text, params) {
        metrics.dbCalls++;
        const sql = typeof text === 'object' ? text.text : text;
        const t0 = Date.now();
        const result = queryFn(text, params);
        Promise.resolve(result).then(
            () => {
                const ms = Date.now() - t0;
                recordSlowQuery(tag, ms, sql, null);
                if (DB_LOG) console.log(`[db:${tag}] ${ms}ms ${sql.replace(/\s+/g, ' ').slice(0, 120)}`);
            },
            (err) => {
                const ms = Date.now() - t0;
                recordSlowQuery(tag, ms, sql, err);
                if (DB_LOG) console.error(`[db:${tag}:err] ${ms}ms ${sql.replace(/\s+/g, ' ').slice(0, 120)} - ${err.message}`);
            }
        );
        return result;
    };
}

const _pgQuery = pgPool.query.bind(pgPool);
pgPool.query = makeLoggedQuery(_pgQuery, 'pg');

if (DB_LOG) {
    const _pgConnect = pgPool.connect.bind(pgPool);
    pgPool.connect = function loggedConnect(callback) {
        if (typeof callback === 'function') {
            return _pgConnect((err, client, release) => {
                if (!err) {
                    const _clientQuery = client.query.bind(client);
                    client.query = makeLoggedQuery(_clientQuery, 'tx');
                }
                callback(err, client, release);
            });
        }
        return _pgConnect().then((client) => {
            const _clientQuery = client.query.bind(client);
            client.query = makeLoggedQuery(_clientQuery, 'tx');
            return client;
        });
    };
}

// -- Redis --

const redisClient = createClient({
    url: `redis://${process.env.REDIS_HOST}:6379`,
    ...(process.env.REDIS_PASSWORD ? { password: process.env.REDIS_PASSWORD } : {}),
});

const REDIS_LOG = process.env.REDIS_LOG === '1';
function wrapRedisMethod(client, method) {
    const original = client[method].bind(client);
    client[method] = function loggedRedis(...args) {
        metrics.redisCalls++;
        const key = typeof args[0] === 'string' ? args[0] : '(no-key)';
        const t0 = Date.now();
        const result = original(...args);
        Promise.resolve(result).then(
            () => {
                const ms = Date.now() - t0;
                if (REDIS_LOG) console.log(`[redis] ${method} ${key} - ${ms}ms`);
            },
            (err) => {
                const ms = Date.now() - t0;
                if (REDIS_LOG) console.error(`[redis-err] ${method} ${key} - ${err.message}`);
            }
        );
        return result;
    };
}
// eval is deliberately not wrapped: args[0] is the script body, not a key.
['get', 'set', 'del', 'ttl', 'hSetAll', 'hGet', 'expire', 'lPush', 'lRange', 'sAdd', 'sMembers', 'sRem', 'incr', 'decr', 'exists', 'keys', 'getEx',
    'mGet', 'hGetAll', 'hDel', 'hIncrBy', 'hIncrByFloat', 'sCard', 'sIsMember', 'zAdd', 'zRem', 'zScore', 'zCard',
    'zRange', 'zRangeByScore', 'lPop', 'rPush', 'rPop', 'lLen', 'lTrim', 'getDel', 'setNX'].forEach(m => {
        if (typeof redisClient[m] === 'function') wrapRedisMethod(redisClient, m);
    });

// Reset rolling metrics window every 60 s
setInterval(() => {
    metrics.dbCalls = 0;
    metrics.redisCalls = 0;
    metrics.broadcasts = 0;
    metrics.broadcastRecipients = 0;
    metrics.windowStart = Date.now();
}, 60_000);

redisClient.on('error', (err) => {
    console.error('[Redis error]:', err.message);
});

redisClient.on('reconnecting', () => {
    console.warn('[Redis] Reconnecting to Redis...');
});

// -- CORS --

// A wildcard entry is never honoured (it would match nothing here anyway); trailing slashes are
// dropped because browsers send Origin without one. Production refuses to start without a real list.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:5173')
    .split(',')
    .map(o => o.trim().replace(/\/+$/, ''))
    .filter(o => o && !o.includes('*'));

function isCorsAllowed(origin) {
    if (!origin) return true;
    if (process.env.NODE_ENV !== 'production') return true;
    if (ALLOWED_ORIGINS.includes(origin)) return true;
    // if (process.env.NODE_ENV !== 'production') {
    //     console.log('[cors] blocked origin:', origin);
    //     if (/^https?:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(origin)) {
    //         return true;
    //     }
    // }
    return false;
}

// -- App + HTTP server --

// trust proxy accepts a hop count ('2' for Cloudflare+nginx), 'true'/'false', or a
// comma-separated IP/subnet allowlist. Default 1 = a single reverse proxy. Must match the real
// topology; otherwise req.ip - and every IP-based rate limit - is wrong.
function parseTrustProxy(v) {
    if (v === undefined || v === '') return 1;
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (/^\d+$/.test(v.trim())) return Number(v.trim());
    return v.split(',').map(s => s.trim()).filter(Boolean);
}

const app = express();
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 5000;
// Slow-client protection (Slowloris); upgraded WebSocket connections are not subject to these.
httpServer.headersTimeout = 20_000;
httpServer.requestTimeout = 60_000;
httpServer.keepAliveTimeout = 65_000;
const MESSAGE_TRACE = process.env.MESSAGE_TRACE === '1';

// -- Socket.IO server --

const io = new Server(httpServer, {
    cors: {
        origin: function (origin, callback) {
            if (isCorsAllowed(origin)) return callback(null, true);
            return callback(new Error(`CORS: origin ${origin} not allowed`), false);
        },
        credentials: true,
    },
    pingInterval: 25000,
    pingTimeout: 10000,
    // 'websocket' only when polling cannot be pinned to one worker (PM2 cluster, no sticky LB).
    transports: (process.env.SOCKET_TRANSPORTS || 'websocket,polling').split(',').map(t => t.trim()).filter(Boolean),
});

io.on('connection', (socket) => {
    metrics.socketsConnects++;
    socket.on('disconnect', (reason) => {
        metrics.socketsDisconnects[reason] = (metrics.socketsDisconnects[reason] || 0) + 1;
    });
});

// -- Wire services + setup sockets/app --

const { setupSockets } = require('./sockets/index');
const { setupApp } = require('./app');

// Temporarily disabled because matchmakingService.js is empty in this checkout.
// mm.setDependencies(pgPool, redisClient, io);
eqsService.setDependencies(pgPool, redisClient);
pssService.setDependencies(pgPool, redisClient);
// setInterval(() => runLocked(redisClient, 'lock:sweep:stale-earners', 25, () =>
//     mm.sweepStaleEarners().catch(err => console.error('[stale-earner-sweep]:', err.message))
// ), 30_000);

const socketTicks = setupSockets(io, { pgPool, redisClient, metrics, LEGACY_GUEST_NAME_RE, nanoid, MESSAGE_TRACE });

// -- Process error handlers --

process.on('unhandledRejection', (reason) => {
    console.error('[Process] Unhandled Promise Rejection:', reason);
    if (Sentry) Sentry.captureException(reason);
});

// State after an uncaught exception is undefined: log, then restart cleanly (PM2/k8s bring it back).
// EXIT_ON_UNCAUGHT=0 keeps the old keep-running behaviour.
process.on('uncaughtException', (err) => {
    console.error('[Process] Uncaught Exception:', err.message);
    console.error(err.stack);
    if (Sentry) Sentry.captureException(err);
    if (process.env.EXIT_ON_UNCAUGHT !== '0') shutdown('uncaughtException', 1);
});

// Graceful shutdown: clean own presence index before exit so rolling deploys
// don't wait for the dead-server sweep (~45s) to recover earner state.
let _shuttingDown = false;
let _adapterPubClient = null;
let _adapterSubClient = null;
async function shutdown(signal, exitCode = 0) {
    if (_shuttingDown) return;
    _shuttingDown = true;
    console.log(`[Shutdown] ${signal} received - cleaning presence index...`);
    const force = setTimeout(() => process.exit(exitCode), 8000);
    force.unref();
    // Stop accepting new connections first so the load balancer's last requests drain.
    try { httpServer.close(); } catch { /* not listening */ }
    try {
        await mmPresence.gracefulShutdown(redisClient);
        console.log('[Shutdown] Presence index cleaned.');
    } catch (err) {
        console.error('[Shutdown] Presence cleanup error (non-fatal):', err.message);
    }
    // Stop socket-layer intervals so they don't fire Redis/DB calls during drain.
    if (socketTicks) {
        for (const tick of Object.values(socketTicks)) clearInterval(tick);
    }
    try { io.close(); } catch { /* non-fatal */ }
    try { await pgPool.end(); } catch { /* non-fatal */ }
    try { if (_adapterPubClient) await _adapterPubClient.disconnect(); } catch { /* non-fatal */ }
    try { if (_adapterSubClient) await _adapterSubClient.disconnect(); } catch { /* non-fatal */ }
    try { await redisClient.disconnect(); } catch { /* non-fatal */ }
    process.exit(exitCode);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// -- Startup --

function withTimeout(promise, ms, label) {
    const timer = new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Timed out after ${ms}ms: ${label}`)), ms)
    );
    return Promise.race([promise, timer]);
}

async function connectDatabaseAndCache() {
    console.log('[Startup] Connecting to PostgreSQL...');
    console.log('[Startup] DATABASE_URL:', process.env.DATABASE_URL
        ? process.env.DATABASE_URL.replace(/:([^:@]+)@/, ':***@')
        : '(NOT SET)');
    try {
        await withTimeout(pgPool.query('SELECT 1 + 1 AS result'), 8000, 'PostgreSQL SELECT 1');
        console.log('[Startup] PostgreSQL connected OK');
    } catch (err) {
        console.error('[Startup] FAILED to connect to PostgreSQL:', err.message);
        process.exit(1);
    }

    console.log('[Startup] Connecting to Redis...');
    console.log('[Startup] REDIS_HOST:', process.env.REDIS_HOST || '(NOT SET)');
    try {
        await withTimeout(redisClient.connect(), 8000, 'Redis connect');
        console.log('[Startup] Redis connected OK');
    } catch (err) {
        console.error('[Startup] FAILED to connect to Redis:', err.message);
        process.exit(1);
    }

    console.log('[Startup] Attaching Socket.IO Redis adapter...');
    try {
        // REDIS_ADAPTER_URL points the socket pub/sub at its own Redis so its traffic can't starve sessions/queues.
        const adapterUrl = process.env.REDIS_ADAPTER_URL;
        const pubClient = adapterUrl ? createClient({ url: adapterUrl }) : redisClient.duplicate();
        // Always use a dedicated sub client - the main redisClient must NOT enter subscribe mode
        // because that blocks all subsequent GET/SET/ZADD commands on the same connection.
        const subClient = adapterUrl ? createClient({ url: adapterUrl }) : redisClient.duplicate();
        _adapterPubClient = pubClient;
        _adapterSubClient = subClient;
        pubClient.on('error', (err) => console.error('[redis-adapter-error]:', err.message));
        subClient.on('error', (err) => console.error('[redis-adapter-sub-error]:', err.message));
        pubClient.on('reconnecting', () => {
            console.warn('[redis-adapter] Reconnecting...');
        });
        await withTimeout(pubClient.connect(), 8000, 'Redis pubClient connect');
        await withTimeout(subClient.connect(), 8000, 'Redis subClient connect');
        io.adapter(createAdapter(pubClient, subClient));
        console.log('[Startup] Socket.IO Redis adapter attached (multi-instance ready)');
    } catch (err) {
        console.error('[Startup] FAILED to attach Socket.IO Redis adapter:', err.message);
        process.exit(1);
    }
}

if (require.main === module) connectDatabaseAndCache().then(async () => {
    setupApp(app, { pgPool, redisClient, io, metrics, slowQueryLog, isCorsAllowed });
    httpServer.listen(PORT, () => {
        console.log(`[Startup] Server is running on port ${PORT}`);
        // Legacy presence set - no longer written or read anywhere.
        redisClient.del('presence:online').catch(() => { });
        // host:notify:waitlist changed SET -> ZSET; drop an old-format key (would be WRONGTYPE).
        redisClient.type('host:notify:waitlist')
            .then(t => t === 'set' ? redisClient.del('host:notify:waitlist') : null)
            .catch(() => { });

        // Shared presence keys are only wiped when no other instance is alive; otherwise a
        // rolling restart would erase the live state of every other server. global:online
        // still self-heals via sweepStale() + client pings either way.
        (async () => {
            const servers = await redisClient.sMembers('presence:servers').catch(() => []);
            const others = servers.filter(s => s !== mmPresence.SERVER_ID);
            const alive = await Promise.all(others.map(s => redisClient.exists(`server:alive:${s}`).catch(() => 1)));
            if (alive.some(Boolean)) {
                console.log('[Startup] Other instances alive - keeping shared presence state');
                return;
            }
            await Promise.all([
                presence.resetOnStartup(redisClient),
                redisClient.del('presence:guests', 'strangers:available'),
            ]);
        })().catch(() => { });


        setInterval(() => {
            presence.sweepStale(redisClient).catch(() => { });
        }, 30_000);

        // presence:last_active has no per-member TTL; drop users not seen for 30 days.
        const LAST_ACTIVE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
        const pruneLastActive = () => redisClient
            .zRemRangeByScore('presence:last_active', '-inf', Date.now() - LAST_ACTIVE_RETENTION_MS)
            .catch(() => { });
        pruneLastActive();
        setInterval(pruneLastActive, 60 * 60 * 1000);

        // MM global queue: server-alive heartbeat + dead-server sweep
        mmPresence.refreshServerAlive(redisClient).catch(() => { });
        redisClient.sAdd('presence:servers', mmPresence.SERVER_ID).catch(() => { });
        setInterval(() => mmPresence.refreshServerAlive(redisClient).catch(() => { }), 10_000);
        setInterval(() => runLocked(redisClient, 'lock:sweep:dead_servers', 10, () =>
            mmPresence.sweepDeadServers(redisClient).catch(err =>
                console.error('[mm:sweep-servers]', err.message)
            )
        ), 12_000);

        // Refresh go_live TTL every 60s for earners currently in queue, reserved, or in-call.
        // Earners who went offline keep their go_live key as-is (expiry -> dequeue trigger).
        /* Temporarily disabled because matchmakingService.js is empty in this checkout.
        if (featureFlags.MM_GLOBAL_QUEUE) {
            setInterval(() => runLocked(redisClient, 'lock:mm:go_live_refresh', 55, async () => {
                try {
                    const surfaces = ['audio', 'video', 'chat'];
                    const seen = new Set();
                    for (const surface of surfaces) {
                        // Collect earnerIds from all language queues for this surface
                        // (languages index instead of a full-keyspace SCAN)
                        const keys = await mm.getEarnerQueueKeys(surface);
                        const memberLists = await Promise.all(keys.map(key => redisClient.zRange(key, 0, -1).catch(() => [])));
                        memberLists.forEach(members => members.forEach(id => seen.add(id)));
                    }
                    // Also include in-call earners (dequeuedfor='in_call')
                    // We don't have a dedicated set, but reserved earners have matchmaking:earner:active
                    // key set; just refresh go_live for all seen + active earners.
                    // EXPIRE is a no-op on missing keys, so no EXISTS check; one pipelined batch.
                    const expires = [];
                    for (const userId of seen) {
                        for (const surface of surfaces) {
                            expires.push(redisClient.expire(`earner:go_live:${surface}:${userId}`, mm.GO_LIVE_EXPIRY_SECS).catch(() => { }));
                        }
                    }
                    await Promise.all(expires);
                } catch (err) {
                    console.error('[mm:go_live-refresh]', err.message);
                }
            }), 60_000);
        }
        */

        initCleanupService(pgPool, redisClient, io);
        initCommissionService(pgPool, io, redisClient);
        startChurnDetection(pgPool);

        // One instance per hour runs the expiry; the lock outlives clock skew between instances.
        const runPromoExpiry = async () => {
            const got = await redisClient.set('lock:promo_expiry', '1', { NX: true, EX: 3600 }).catch(() => null);
            if (got) await expirePromoCoins(pgPool).catch(err => console.error('[promo-expiry] failed:', err.message));
        };
        runPromoExpiry();
        setInterval(runPromoExpiry, 60 * 60 * 1000);
        runtimeConfig.init(redisClient);
        runtimeConfig.loadOverrides().catch(err => console.error('[runtimeConfig]', err.message));
        require('./config/earnerTiers').loadTiersFromDb(pgPool).catch(err => console.error('[earnerTiers] loadTiersFromDb failed:', err.message));
        runtimeConfig.onReload(() => require('./config/earnerTiers').loadTiersFromDb(pgPool));
        // Dedicated subscriber so other instances' admin changes propagate without a restart.
        const configSubClient = redisClient.duplicate();
        configSubClient.on('error', err => console.error('[runtimeConfig-sub]', err.message));
        configSubClient.connect()
            .then(() => runtimeConfig.subscribeReload(configSubClient))
            .catch(err => console.error('[runtimeConfig-sub] connect failed:', err.message));

        const runHourlyNotifScheduler = () => {
            notifWorker.scheduleCoinExpiryJobs(pgPool).catch(err =>
                console.error('[notif-scheduler] coins-expiry error:', err.message)
            );
        };
        runHourlyNotifScheduler();
        const nowHour = new Date();
        const nextHour = new Date(nowHour);
        nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);
        setTimeout(() => {
            runHourlyNotifScheduler();
            setInterval(runHourlyNotifScheduler, 60 * 60 * 1000);
        }, nextHour - nowHour);

        setInterval(() => {
            console.log('[pool] Total:', pgPool.totalCount,
                'Idle:', pgPool.idleCount,
                'Waiting:', pgPool.waitingCount);
        }, 30000);

        setInterval(() => runLocked(redisClient, 'lock:photo_expiry', 25, async () => {
            try {
                // Expire + refund + ledger in one statement so a refund can't be lost between steps.
                // (Previously refunded by row.payer_uuid, which was never returned = no refunds.)
                const expired = await pgPool.query(`
        WITH expired AS (
          UPDATE photo_requests SET status='expired', responded_at=NOW()
          WHERE status='pending' AND requested_at < NOW() - INTERVAL '60 seconds'
            AND payer_uuid IS NOT NULL
          RETURNING id, payer_uuid, coins_spent
        ), refunded AS (
          UPDATE users u SET coin_balance = u.coin_balance + t.total
          FROM (SELECT payer_uuid, SUM(coins_spent) AS total FROM expired GROUP BY payer_uuid) t
          WHERE u.uuid = t.payer_uuid
          RETURNING u.uuid, u.coin_balance
        ), ledger AS (
          INSERT INTO coin_ledger(user_uuid, change, reason, balance_after, reference_id)
          SELECT r.uuid, e.coins_spent, 'live_photo_refund', r.coin_balance,
                 'photo_request:' || e.id
          FROM expired e JOIN refunded r ON r.uuid = e.payer_uuid
        )
        SELECT payer_uuid, coins_spent FROM expired
      `);
                for (const row of expired.rows) {
                    io.to(`user:${row.payer_uuid}`).emit('photo:expired', {
                        refundedCoins: row.coins_spent,
                    });
                }
            } catch (err) {
                console.error('[photo-expiry] refund sweep failed:', err.message);
            }
        }), 30_000);
    });
    httpServer.on('error', (err) => {
        console.error('[Startup] HTTP server failed to start:', err.message);
        process.exit(1);
    });
}).catch((err) => {
    console.error('[Startup] Fatal error during startup:', err.message);
    console.error(err.stack);
    process.exit(1);
});

module.exports = {
    app,
    getPool: () => pgPool,
    getRedis: () => redisClient,
    ...require('./emitter'),
};