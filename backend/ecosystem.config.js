module.exports = {
  apps: [
    {
      name: 'bloop',
      script: './server.js',

      // Cluster mode: one worker per CPU core.
      // Each worker gets its own pg-pool (max:25), so total DB connections
      // = 25 * instances. On a 2-core VPS that's 50; on 4-core it's 100.
      // PostgreSQL's default max_connections is 100 - size accordingly.
      // On a 2-core VPS set instances to 2; on 4-core set to 4.
      instances: process.env.PM2_INSTANCES || 2,
      exec_mode: 'cluster',

      // Env passed to every worker
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
        // Override pool size per-instance to stay within Postgres max_connections.
        // 2 instances * 10 = 20 connections; leaves headroom for admin tools.
        PG_POOL_MAX: 10,
        // PM2 cluster mode round-robins connections across workers, so Socket.IO
        // long-polling (which needs the same worker per request) cannot work; WebSocket only.
        SOCKET_TRANSPORTS: 'websocket',
      },

      // Keep V8's heap limit well below max_memory_restart. PM2 measures RSS, which also counts
      // socket buffers and native memory, so a thin gap restarts workers whose heap is fine.
      node_args: '--max-old-space-size=460',
      // Give server.js shutdown() time to drain HTTP and settle before SIGKILL.
      kill_timeout: 10000,

      // Restart policy
      autorestart: true,
      watch: false,
      max_memory_restart: '640M',
      restart_delay: 2000,
      max_restarts: 10,
      min_uptime: '10s',

      // Logging
      out_file: './logs/out.log',
      error_file: './logs/error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      merge_logs: true,
    },
  ],
};