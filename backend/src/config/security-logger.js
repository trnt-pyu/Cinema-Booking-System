import pino from 'pino';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

// Allowlist the HTTP metadata. Redaction is defense in depth, not permission to log bodies.
export function createSecurityLogger(stream) {
  const options = {
    level: process.env.NODE_ENV === 'test' && !stream ? 'silent' : 'info',
    base: { service: 'cinema-core' },
    redact: {
      paths: ['password', 'password_hash', 'token', 'accessToken', 'refreshToken', 'apiKey', 'secret', 'otp', 'code', 'email', 'qrCode', 'qrCodePayload', 'authorization', 'cookie', 'headers', 'body', 'query', 'req.headers', 'req.body', 'req.query', 'res.headers', 'res.body', '*.password', '*.password_hash', '*.accessToken', '*.refreshToken', '*.apiKey', '*.secret', '*.otp', '*.email', '*.qrCode', '*.qrCodePayload'],
      remove: true,
    },
    serializers: { err: () => ({ type: 'Error' }) },
  };
  return stream ? pino(options, stream) : pino(options);
}

export const logger = createSecurityLogger();
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

export function requestLogging(parent = logger) {
  const bind = pinoHttp({
    logger: parent, autoLogging: false, quietReqLogger: true, quietResLogger: true,
    genReqId: (_req, res) => {
      const id = randomUUID(); // never trust a caller-supplied request ID
      res.setHeader('X-Request-Id', id);
      return id;
    },
    wrapSerializers: false,
    serializers: { req: () => ({}), res: () => ({}), err: () => ({ type: 'Error' }) },
  });
  return (req, res, next) => {
    const start = performance.now();
    bind(req, res);
    let logged = false;
    const finish = () => {
      if (logged) return;
      logged = true;
      const status = res.statusCode;
      const method = methods.has(req.method) ? req.method : 'OTHER';
      // Only an Express route template, never req.url, originalUrl, query, params or headers.
      const route = typeof req.route?.path === 'string' ? req.route.path : 'unmatched-or-middleware';
      const aborted = !res.writableFinished;
      const fields = { event: 'http_request', method, route, statusCode: status, durationMs: Math.round(performance.now() - start), aborted };
      const level = status >= 500 ? 'error' : status >= 400 || aborted ? 'warn' : 'info';
      req.log[level](fields, 'request completed');
    };
    res.once('finish', finish);
    res.once('close', finish);
    next();
  };
}
