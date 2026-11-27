'use strict';

const pino = require('pino');

const isDev = process.env.NODE_ENV !== 'production';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  ...(isDev && {
    transport: {
      target: 'pino/file',
      options: { destination: 1 }, // stdout, human-readable in dev via pino-pretty if installed
    },
  }),
  formatters: {
    level(label) { return { level: label }; },
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  base: { service: 'bloop-api' },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.password_hash', '*.token', '*.phone', '*.phone_number', '*.email', '*.otp', '*.pan', '*.account_number', '*.upi_id', '*.ifsc'],
    censor: '[REDACTED]',
  },
});

// Child logger bound to a specific request - call this inside middleware to get per-request logs.
logger.child = logger.child.bind(logger);

module.exports = logger;