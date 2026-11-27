'use strict';

const obs = require('./observability');
const logger = require('../logger');

module.exports = function requestLogger(req, res, next) {
  const t0 = Date.now();
  req.log = logger.child({ requestId: req.requestId });

  res.on('finish', () => {
    const ms = Date.now() - t0;
    const status = res.statusCode;

    obs.http(req.method, req.path, status, ms, req.requestId);

    req.log[status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info']({
      method: req.method,
      path: req.path,
      status,
      ms,
    }, 'http');
  });

  next();
};
