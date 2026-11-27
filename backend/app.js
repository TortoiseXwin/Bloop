'use strict';

const express = require('express');
const os = require('os');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const { nanoid } = require('nanoid');
const featureSwitches = require('./services/featureSwitches');

function setupApp(app, { pgPool, redisClient, io, metrics, slowQueryLog, isCorsAllowed }) {

  // -- Express middleware --

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"], // 'unsafe-eval' is scoped to /api-docs only
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
  }));

  app.use(cors({
    origin: function (origin, callback) {
      if (isCorsAllowed(origin)) return callback(null, true);
      return callback(Object.assign(new Error('CORS: origin not allowed'), { status: 403, code: 'CORS_FORBIDDEN' }), false);
    },
    credentials: true,
  }));

  // Optional gzip: active once `npm i compression` is run (nginx already compresses in front).
  try { app.use(require('compression')()); } catch (e) { /* not installed */ }

  app.use('/api/payments/razorpay/webhook', express.raw({ type: 'application/json' }));
  app.use('/api/payments/razorpay/payout-webhook', express.raw({ type: 'application/json' }));

  // Uploads go through multer (own size caps); JSON/form bodies here are small.
  const BODY_LIMIT = process.env.JSON_BODY_LIMIT || '512kb';
  app.use(express.json({ limit: BODY_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: BODY_LIMIT }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    req.requestId = req.headers['x-request-id'] || nanoid(12);
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });

  app.use(require('./middleware/requestLogger'));

  // -- Rate limiters --

  const isTest = process.env.NODE_ENV === 'test';
  const _noop = (_req, _res, next) => next();

  function makeRedisLimiter({ prefix, ...opts }) {
    if (isTest) return _noop;
    return rateLimit({
      standardHeaders: true,
      legacyHeaders: false,
      store: new RedisStore({
        sendCommand: (...args) => redisClient.sendCommand(args),
        prefix: `rl:${prefix}:`,
      }),
      keyGenerator: opts.keyGenerator || ((req) => ipKeyGenerator(req.ip || '')),
      message: opts.message || { error: 'Too many requests - please slow down.' },
      ...opts,
    });
  }

  const authLimiter = makeRedisLimiter({
    prefix: 'auth',
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { error: 'Too many attempts. Please wait 15 minutes.' },
  });

  const coinEarnLimiter = makeRedisLimiter({
    prefix: 'coin-earn',
    windowMs: 60 * 1000,
    max: 10,
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '')}`),
    message: { error: 'Too many earn requests.' },
  });

  const coinSpendLimiter = makeRedisLimiter({
    prefix: 'coin-spend',
    windowMs: 60 * 1000,
    max: 20,
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '')}`),
    message: { error: 'Too many spend requests.' },
  });

  // Limiters mounted before a route's authenticate() can't see req.user, so key on the session
  // cookie (hashed) and fall back to IP. Per-IP alone would punish users sharing a mobile CGNAT address.
  const sessionKey = (req) => {
    const t = req.cookies?.authToken;
    return t
      ? `s:${crypto.createHash('sha1').update(t).digest('hex').slice(0, 20)}`
      : `ip:${ipKeyGenerator(req.ip || '')}`;
  };

  const messageSendLimiter = makeRedisLimiter({
    prefix: 'msg-send',
    windowMs: 60 * 1000,
    max: 40,
    skip: (req) => req.method !== 'POST',
    keyGenerator: sessionKey,
    message: { error: 'You are sending messages too fast. Please slow down.' },
  });

  const paymentWriteLimiter = makeRedisLimiter({
    prefix: 'pay-write',
    windowMs: 10 * 60 * 1000,
    max: 20,
    skip: (req) => req.method !== 'POST' || /^\/webhook(\/cancel)?\.test(req.path)/.test(req.path),
    keyGenerator: sessionKey,
    message: { error: 'Too many payment attempts. Please wait a few minutes.' },
  });

  // Backstop for every other API route: generous, so only scripts trip it.
  const apiLimiter = makeRedisLimiter({
    prefix: 'api',
    windowMs: 60 * 1000,
    max: 600,
    skip: (req) => /^\/webhook\.test(req.path)/.test(req.path),
    keyGenerator: sessionKey,
    message: { error: 'Too many requests - please slow down.' },
  });

  // Read-mostly config GETs: let browsers/CDN reuse them briefly (Express adds the ETag).
  const SHORT_CACHE_PATHS = new Set(['/api/payments/coins/packs', '/api/payments/plans', '/api/premium-chat/config']);
  app.use((req, res, next) => {
    if (req.method === 'GET' && SHORT_CACHE_PATHS.has(req.path)) {
      res.setHeader('Cache-Control', 'private, max-age=30, stale-while-revalidate=60');
    }
    next();
  });

  const requireSwitch = featureSwitches.gate;
  const adminSwitches = express.Router();
  adminSwitches.get('/', async (_req, res) => res.json(await featureSwitches.snapshot()));
  adminSwitches.put('/:name', async (req, res) => {
    // These mount before adminRoutes, so its role gate does not cover them: turning off calls or
    // withdrawals is a super-admin decision.
    const role = req.admin?.role || 'super';
    if (role !== 'super') return res.status(403).json({ error: `The '${role}' admin role cannot change feature switches` });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) is required' });
    try {
      await featureSwitches.setSwitch(req.params.name, req.body.enabled);
      console.warn(`[feature-switch] ${req.params.name} -> ${req.body.enabled ? 'on' : 'off'} by ${req.admin?.user || 'admin'}`);
      // The switch is already applied, so an audit failure is logged loudly rather than reported as a failed change.
      await adminRoutes.recordAdminAction(pgPool, req, {
        action: 'feature_switch', targetType: 'config', targetId: req.params.name, details: { enabled: req.body.enabled },
      }).catch(err => console.error('[audit] feature switch change NOT recorded:', req.params.name, err.message));
      res.json(await featureSwitches.snapshot());
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Injected into walletRoutes so it runs after authenticate: keyed per user (IP only as a
  // fallback), and rejected attempts (4xx/5xx - KYC gate, validation, 409) don't burn the slot.
  const withdrawalLimiter = makeRedisLimiter({
    prefix: 'withdrawal',
    windowMs: 60 * 60 * 1000,
    max: 1,
    skipFailedRequests: true,
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '')}`),
    message: { error: 'Withdrawal already initiated. Please wait before requesting again.' },
  });

  // Follow/unfollow toggles (GET lists are not limited).
  const followLimiter = makeRedisLimiter({
    prefix: 'follow',
    windowMs: 60 * 1000,
    max: 30,
    skip: (req) => req.method === 'GET',
    keyGenerator: sessionKey,
    message: { error: 'Too many follow requests. Please slow down.' },
  });

  // Admin: throttle failed attempts to blunt Basic-auth brute force (2xx/3xx don't count).
  const adminLimiter = makeRedisLimiter({
    prefix: 'admin',
    windowMs: 15 * 60 * 1000,
    max: 20,
    skipSuccessfulRequests: true,
    message: { error: 'Too many admin attempts. Please wait 15 minutes.' },
  });

  // Optional admin IP allowlist. Set ADMIN_IP_ALLOWLIST (comma-separated IPs) to restrict admin
  // routes to known networks; unset = any IP (Basic auth still required).
  const ADMIN_IPS = (process.env.ADMIN_IP_ALLOWLIST || '').split(',').map(s => s.trim()).filter(Boolean);
  const adminIpAllowlist = (req, res, next) => {
    if (ADMIN_IPS.length === 0) return next();
    const ip = (req.ip || '').replace(/^::ffff:/, '');
    if (ADMIN_IPS.includes(ip)) return next();
    return res.status(403).json({ error: 'Forbidden' });
  };

  // -- Route modules --

  const authRoutes = require('./routes/authRoutes');
  const profileRoutes = require('./routes/profileRoutes');
  const safetyRoutes = require('./routes/safetyRoutes');
  const friendRoutes = require('./routes/friendRoutes');
  const messageRoutes = require('./routes/messageRoutes');
  const randomChatRoutes = require('./routes/randomChatRoutes');
  const confessionRoutes = require('./routes/confessionRoutes');
  const paymentRoutes = require('./routes/paymentRoutes');
  const geolocationRoutes = require('./routes/geolocationRoutes');
  const localityRoutes = require('./routes/localityRoutes')(pgPool);
  const coinsRoutes = require('./routes/coinsRoutes');
  const walletRoutes = require('./routes/walletRoutes');
  const callRoutes = require('./routes/callRoutes');
  const premiumChatRoutes = require('./routes/premiumChatRoutes');
  const followRoutes = require('./routes/followRoutes');
  const notificationsRoutes = require('./routes/notificationsRoutes');
  const referralRoutes = require('./routes/referralRoutes');
  const ratingRoutes = require('./routes/ratingRoutes');
  const adminRoutes = require('./routes/adminRoutes');
  const adminUIRoutes = require('./routes/adminUIRoutes');
  const configRoutes = require('./routes/configRoutes');
  const matchmakingRoutes = require('./routes/matchmakingRoutes');
  const debugRoutes = require('./routes/debugRoutes');
  const earnerRoutes = require('./routes/earnerRoutes');
  const socialRoutes = require('./routes/socialRoutes');
  const announcementsRoutes = require('./routes/announcementsRoutes');
  const errorMiddleware = require('./middleware/errorMiddleware');
  const { requireAdmin } = require('./middleware/adminAuth');
  const { swaggerUi, swaggerSpec } = require('./swagger');

  // Wire shared auth middleware with the Redis client
  require('./middleware/authMiddleware').setRedis(redisClient);
  featureSwitches.init(redisClient);

  // Wire emitter with the io instance
  require('./emitter').setIo(io);

  // Inject dependencies into routes
  authRoutes.setDependencies(pgPool, redisClient, io);
  profileRoutes.setDependencies(pgPool, redisClient, io);
  safetyRoutes.setDependencies(pgPool, redisClient, io);
  friendRoutes.setDependencies(pgPool, redisClient, io);
  messageRoutes.setDependencies(pgPool, redisClient, io);
  randomChatRoutes.setDependencies(pgPool, redisClient, io);
  confessionRoutes.setDependencies(pgPool, redisClient, io);
  paymentRoutes.setDependencies(pgPool, redisClient, io);
  coinsRoutes.setDependencies(pgPool, redisClient, io);
  walletRoutes.setDependencies(pgPool, redisClient, { withdrawalLimiter });
  callRoutes.setDependencies(pgPool, redisClient, io);
  premiumChatRoutes.setDependencies(pgPool, redisClient, io);
  followRoutes.setDependencies(pgPool, redisClient, io);
  notificationsRoutes.setDependencies(pgPool, redisClient, io);
  referralRoutes.setDependencies(pgPool, redisClient);
  ratingRoutes.setDependencies(pgPool, redisClient);
  adminRoutes.setDependencies(pgPool, redisClient, slowQueryLog, io);
  matchmakingRoutes.setDependencies(pgPool, redisClient);
  debugRoutes.setDependencies(pgPool, redisClient, metrics, slowQueryLog);
  earnerRoutes.setDependencies(pgPool, redisClient);
  socialRoutes.setDependencies(pgPool, redisClient, io);
  announcementsRoutes.setDependencies(pgPool, redisClient);

  const withdrawalService = require('./services/withdrawalService');
  withdrawalService.setDependencies(pgPool);

  // -- Inline routes --

  app.get('/', (_req, res) => {
    res.status(200).json({ message: 'Server is running', status: 'OK', database: 'connected' });
  });

  app.get('/healthz', async (req, res) => {
    try {
      await Promise.all([
        pgPool.query('SELECT 1'),
        redisClient.ping(),
      ]);
      res.json({ status: 'ok', uptime: process.uptime() });
    } catch (err) {
      res.status(503).json({ status: 'degraded', error: err.message });
    }
  });

  app.get('/api/admin/metrics', adminIpAllowlist, adminLimiter, requireAdmin, (_req, res) => {
    const windowSec = Math.max(1, Math.floor((Date.now() - metrics.windowStart) / 1000));
    const mem = process.memoryUsage();
    const toMB = (bytes) => +(bytes / 1024 / 1024).toFixed(1);

    const cpusBefore = os.cpus();
    const cpuUsagePct = (() => {
      let totalIdle = 0, totalTick = 0;
      for (const c of Object.values(cpusBefore.times)) totalTick += c;
      totalIdle = cpusBefore.times.idle;
      return totalTick > 0 ? +((1 - totalIdle / totalTick) * 100).toFixed(1) : 0;
    })();

    res.json({
      windowSec,
      db_calls: metrics.dbCalls,
      db_per_sec: +(metrics.dbCalls / windowSec).toFixed(1),
      redis_calls: metrics.redisCalls,
      redis_per_sec: +(metrics.redisCalls / windowSec).toFixed(1),
      status: metrics.broadcasts,
      broadcast_recipients: metrics.broadcastRecipients,
      recipients_per_broadcast: +(metrics.broadcastRecipients / Math.max(1, metrics.broadcasts)).toFixed(1),
      connected_sockets: io.sockets.sockets.size,
      sockets_connects_total: metrics.socketsConnects,
      sockets_disconnects_by_reason: metrics.socketsDisconnects,
      socket_guard: io.socketGuard ? { handler_errors: metrics.socketGuardErrors, rate_limits: metrics.socketGuardRateLimits, reconnects: metrics.socketGuardReconnects, unknown_events: metrics.socketGuardUnknownEvents } : null,
      event_loop_lag_ms: metrics.loopLagMs,
      uptime_sec: Math.floor(process.uptime()),
      memory: {
        rss_mb: toMB(mem.rss),
        heap_used_mb: toMB(mem.heapUsed),
        heap_total_mb: toMB(mem.heapTotal),
        external_mb: toMB(mem.external),
      },
      cpu: {
        count: os.cpus().length,
        usage_pct: cpuUsagePct,
        load_avg: os.loadavg().map(n => +n.toFixed(2)),
      },
    });
  });

  // Prometheus text exposition. Protect with METRICS_TOKEN (Authorization: Bearer) or the admin IP list.
  app.get('/metrics', (req, res) => {
    const token = process.env.METRICS_TOKEN;
    const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest();
    const ok = token
      ? crypto.timingSafeEqual(sha256(req.headers.authorization || ''), sha256(`Bearer ${token}`))
      : (ADMIN_IPS.length > 0 && ADMIN_IPS.includes((req.ip || '').replace(/^::ffff:/, '')));
    if (!ok) return res.status(404).end();
    const mem = process.memoryUsage();
    const lag = metrics.loopLag || { p99: 0, max: 0 };
    const lines = [
      `# TYPE bloop_connected_sockets gauge`,
      `bloop_connected_sockets ${io.sockets.sockets.size}`,
      `# TYPE bloop_socket_connects_total counter`,
      `bloop_socket_connects_total ${metrics.socketsConnects || 0}`,
      `# TYPE bloop_socket_disconnects_total counter`,
      `bloop_socket_disconnects_total ${Object.entries(metrics.socketsDisconnects || {}).map(([r, c]) => `bloop_socket_disconnects_total{reason="${String(r).replace(/"/g, '')}"} ${c}`).join('\n') || '0'}`,
      `# TYPE bloop_pg_pool_total gauge`,
      `bloop_pg_pool_total ${pgPool.totalCount}`,
      `# TYPE bloop_pg_pool_idle gauge`,
      `bloop_pg_pool_idle ${pgPool.idleCount}`,
      `# TYPE bloop_pg_pool_waiting gauge`,
      `bloop_pg_pool_waiting ${pgPool.waitingCount}`,
      `# TYPE bloop_event_loop_lag_ms gauge`,
      `bloop_event_loop_lag_ms{quantile="0.99"} ${lag.p99}`,
      `bloop_event_loop_lag_ms{quantile="1"} ${lag.max}`,
      `# TYPE bloop_heap_used_bytes gauge`,
      `bloop_heap_used_bytes ${mem.heapUsed}`,
      `# TYPE bloop_rss_bytes gauge`,
      `bloop_rss_bytes ${mem.rss}`,
      `# TYPE bloop_turn_configured gauge`,
      `bloop_turn_configured ${process.env.TURN_URL && process.env.TURN_SECRET ? 1 : 0}`,
    ];
    res.type('text/plain; version=0.0.4').send(lines.join('\n') + '\n');
  });

  // -- Swagger --
  // swagger-ui requires 'unsafe-eval'; scope that relaxation to /api-docs instead of the global CSP.
  const swaggerCsp = helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
    },
  });

  // The full API surface map is admin-only in production (Basic-auth prompt); open in dev.
  const docsGate = process.env.NODE_ENV === 'production' ? [adminIpAllowlist, requireAdmin] : [];
  app.use('/api-docs', ...docsGate, swaggerCsp, swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: 'Bloop API Docs',
    swaggerOptions: { persistAuthorization: true },
  }));

  // -- Route mounts --

  app.use('/api', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', requireSwitch('signup'), authLimiter);
  app.use('/api/auth/guest', requireSwitch('signup'), authLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/safety', safetyRoutes);
  app.use('/api/friends', friendRoutes);
  app.use('/api/messages/send', messageSendLimiter);
  app.use('/api/messages', messageRoutes);
  app.use('/api/chat/random', randomChatRoutes);
  app.use('/api/confessions', confessionRoutes);
  app.use('/api/payments', paymentWriteLimiter, paymentRoutes);
  app.use('/api/coins/earn', coinEarnLimiter);
  app.use('/api/coins/spend', coinSpendLimiter);
  app.use('/api/coins', coinsRoutes);
  app.use('/api/wallet/withdraw', requireSwitch('withdrawals'));
  app.use('/api/calls/create', requireSwitch('calls'));
  app.use('/api/wallet', walletRoutes); // withdrawalLimiter is applied inside, after authenticate
  app.use('/api/calls', callRoutes);
  app.use('/api/premium-chat', (req, res, next) => {
    (req.method === 'POST' && /^\/(messages|reply)$/.test(req.path)) ? requireSwitch('premium_chat')(req, res, next) : next();
  });
  app.use('/api/premium-chat', premiumChatRoutes);
  app.use('/api/follow', followLimiter, followRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/referral', referralRoutes);
  app.use('/api/config', configRoutes);
  app.use('/api/admin/switches', adminIpAllowlist, adminLimiter, requireAdmin, adminSwitches);
  app.use('/api/admin', adminIpAllowlist, adminLimiter, adminRoutes);
  const adminPageCsp = helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: null,
    },
  });
  app.use('/admin', adminIpAllowlist, adminLimiter, adminPageCsp, adminUIRoutes);
  app.use('/api/matchmaking', matchmakingRoutes);
  app.use('/api/ratings', ratingRoutes);
  app.use('/api', geolocationRoutes);
  app.use('/api/localities', localityRoutes);
  app.use('/api/earner', earnerRoutes);
  app.use('/api/social', socialRoutes);
  app.use('/api/announcements', announcementsRoutes);

  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEBUG_ROUTES === '1') {
    app.use('/api/debug', adminIpAllowlist, debugRoutes);
  } else {
    app.use('/api/debug', (_req, res) => res.status(404).json({ error: 'Not found' }));
  }

  if (process.env.NODE_ENV !== 'production') {
    app.get('/api/debug/pool-stats', (_req, res) => {
      res.json({
        db: {
          total: pgPool.totalCount,
          idle: pgPool.idleCount,
          waiting: pgPool.waitingCount,
        },
      });
    });
  }

  // Global error handler - must be last
  app.use(errorMiddleware);
}

module.exports = { setupApp };