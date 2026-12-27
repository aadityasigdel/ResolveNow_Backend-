const crypto = require('crypto');
const logger = require('../utils/logger');

const metrics = {
  requests: 0,
  errors: 0,
  totalDurationMs: 0,
  byRoute: Object.create(null),
};

const observability = (req, res, next) => {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  const startedAt = Date.now();
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  metrics.requests += 1;

  res.on('finish', () => {
    const duration = Date.now() - startedAt;
    const key = `${req.method} ${req.route?.path || req.path}`;
    metrics.totalDurationMs += duration;
    metrics.byRoute[key] = metrics.byRoute[key] || { count: 0, errors: 0, totalDurationMs: 0 };
    metrics.byRoute[key].count += 1;
    metrics.byRoute[key].totalDurationMs += duration;
    if (res.statusCode >= 500) {
      metrics.errors += 1;
      metrics.byRoute[key].errors += 1;
    }
    logger.api(req.method, req.originalUrl, res.statusCode, duration, { requestId });
  });
  next();
};

const getMetrics = () => ({
  ...metrics,
  averageDurationMs: metrics.requests ? Math.round(metrics.totalDurationMs / metrics.requests) : 0,
});

module.exports = { observability, getMetrics };
