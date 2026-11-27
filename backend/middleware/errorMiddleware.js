/**
 * Global Express error-handling middleware.
 * Must be registered LAST (after all routes) in server.js with:
 *   app.use(errorMiddleware);
 *
 * Usage in routes:
 *   next(err)                 - passes any error here
 *   next(Object.assign(new Error('msg'), { status: 400, code: 'INVALID_INPUT' }))
 */

const isDev = process.env.NODE_ENV !== 'production';
const logger = require('../logger');

function errorMiddleware(err, req, res, next) { // eslint-disable-line no-unused-vars
  const status = err.status || err.statusCode || 500;
  const code = err.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  const message = err.message || 'An unexpected error occurred';

  const log = req.log || logger;
  if (status >= 500) {
    log.error({ err, status, code, requestId: req.requestId }, 'unhandled error');
  } else {
    log.warn({ status, code, message, requestId: req.requestId }, 'client error');
  }

  // In production a 5xx never echoes the raw message or driver code (SQL text, hostnames, pg error
  // codes); the full error is in the log under the request id.
  const hide = !isDev && status >= 500;
  const body = hide
    ? { error: 'Internal server error', code: 'INTERNAL_ERROR', requestId: req.requestId }
    : { error: message, code };
  if (isDev && err.stack && status >= 500) body.stack = err.stack;

  res.status(status).json(body);
}

module.exports = errorMiddleware;
