import pino from 'pino';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

export function createSecurityLogger(stream, service = 'cinema-core') {
  const options = {
    level: process.env.NODE_ENV === 'test' && !stream ? 'silent' : 'info',
    base: { service },
    redact: {
      paths: [
        'password', 'password_hash', 'token', 'accessToken', 'refreshToken',
        'apiKey', 'secret', 'otp', 'code', 'email', 'qrCode', 'qrCodePayload',
        'authorization', 'cookie', 'headers', 'body', 'query', 'req.headers',
        'req.body', 'req.query', 'res.headers', 'res.body', '*.password',
        '*.password_hash', '*.accessToken', '*.refreshToken', '*.apiKey',
        '*.secret', '*.otp', '*.email', '*.qrCode', '*.qrCodePayload',
      ],
      remove: true,
    },
    serializers: { err: () => ({ type: 'Error' }) },
  };
  return stream ? pino(options, stream) : pino(options);
}

export const logger = createSecurityLogger();
export const paymentLogger = createSecurityLogger(undefined, 'cinema-payment');
const errorNames = new Set([
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError',
  'AggregateError', 'ZodError', 'DatabaseError', 'InternalSecurityError',
  'PaymentServiceError',
]);
const errorCodes = new Set([
  'EADDRINUSE', 'EACCES', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
  'ENOTFOUND', 'EPIPE', '23505', '23503', '23502', '23514', '22P02',
  '40001', '40P01', '57P01', '08006', 'INVALID_SIGNATURE',
  'IDEMPOTENCY_CONFLICT', 'INTERNAL_AUTH_UNAVAILABLE',
]);

export function safeErrorMetadata(error) {
  return {
    errorName: errorNames.has(error?.name) ? error.name : 'Error',
    ...(errorCodes.has(error?.code) ? { errorCode: error.code } : {}),
  };
}

export function logModuleError(req, event) {
  (req?.log || logger).error({ event }, 'unexpected module failure');
}

const staticMounts = new Set(['', '/api/v1', '/api/v1/auth', '/internal/v1']);
const errorRoutes = new WeakMap();
const generatedRequestIds = new WeakMap();
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

export function outboundRequestIdHeaders(req) {
  return { 'X-Request-Id': generatedRequestIds.get(req) || randomUUID() };
}

function routeTemplate(mount, route) {
  return staticMounts.has(mount) && typeof route?.path === 'string'
    ? mount + route.path
    : 'unmatched-or-middleware';
}

export function captureRouterErrors(router, mount) {
  if (!staticMounts.has(mount)) throw new Error('Unknown static router mount');
  return (req, res, next) => {
    const previous = req.route;
    return router(req, res, (error) => {
      if (error) {
        errorRoutes.set(
          req,
          routeTemplate(mount, req.route === previous ? undefined : req.route),
        );
      }
      return next(error);
    });
  };
}

export function requestLogging(parent = logger) {
  const bind = pinoHttp({
    logger: parent,
    autoLogging: false,
    quietReqLogger: true,
    quietResLogger: true,
    genReqId: (req, res) => {
      const id = randomUUID();
      generatedRequestIds.set(req, id);
      res.setHeader('X-Request-Id', id);
      return id;
    },
    wrapSerializers: false,
    serializers: {
      req: () => ({}),
      res: () => ({}),
      err: () => ({ type: 'Error' }),
    },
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
      const base = (req.baseUrl || '').toLowerCase();
      const route = errorRoutes.get(req) ?? routeTemplate(base, req.route);
      const aborted = !res.writableFinished;
      const fields = {
        event: 'http_request',
        method,
        route,
        statusCode: status,
        durationMs: Math.round(performance.now() - start),
        aborted,
      };
      const level = status >= 500 ? 'error' : status >= 400 || aborted ? 'warn' : 'info';
      req.log[level](fields, 'request completed');
    };
    res.once('finish', finish);
    res.once('close', finish);
    next();
  };
}
