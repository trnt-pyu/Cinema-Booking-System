import pino from 'pino';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

// Allowlist the HTTP metadata. Redaction is defense in depth, not permission to log bodies.
export function createSecurityLogger(stream, service = 'cinema-core') {
  if (!['cinema-core', 'cinema-payment', 'cinema-notification'].includes(service)) throw new Error('Unknown logger service');
  const options = {
    level: process.env.NODE_ENV === 'test' && !stream ? 'silent' : 'info',
    base: { service },
    redact: {
      paths: ['serviceToken', 'privateKey', 'D12_CORE_PRIVATE_KEY', 'D12_PAYMENT_PRIVATE_KEY', 'x-internal-service-token', '*.serviceToken', '*.privateKey', '*.x-internal-service-token', 'password', 'password_hash', 'token', 'accessToken', 'refreshToken', 'apiKey', 'secret', 'otp', 'code', 'email', 'qrCode', 'qrCodePayload', 'authorization', 'cookie', 'headers', 'body', 'query', 'req.headers', 'req.body', 'req.query', 'res.headers', 'res.body', '*.password', '*.password_hash', '*.accessToken', '*.refreshToken', '*.apiKey', '*.secret', '*.otp', '*.email', '*.qrCode', '*.qrCodePayload'],
      remove: true,
    },
    serializers: { err: () => ({ type: 'Error' }) },
  };
  return stream ? pino(options, stream) : pino(options);
}

export const logger = createSecurityLogger();
export const paymentLogger = createSecurityLogger(undefined, 'cinema-payment');
// Enumerated metadata only: arbitrary error names/codes may contain sensitive values.
const errorNames = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'AggregateError', 'ZodError', 'DatabaseError', 'InternalSecurityError']);
const errorCodes = new Set(['EADDRINUSE', 'EACCES', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EPIPE', '23505', '23503', '23502', '23514', '22P02', '40001', '40P01', '57P01', '08006', 'INVALID_SIGNATURE', 'IDEMPOTENCY_CONFLICT', 'INTERNAL_AUTH_UNAVAILABLE']);
export function safeErrorMetadata(error) {
  return { errorName: errorNames.has(error?.name) ? error.name : 'Error', ...(errorCodes.has(error?.code) ? { errorCode: error.code } : {}) };
}
export function logModuleError(req, event) {
  (req?.log || logger).error({ event }, 'unexpected module failure');
}
// Current router mount prefixes are static; never use a dynamic base URL as a log field.
const staticMounts = new Set(['', '/api/v1', '/api/v1/auth', '/internal/v1']);
const errorRoutes = new WeakMap();
const capturedRouters = new WeakMap();
// Read-only introspection for the D13 runtime inventory; no request data exposed.
export function inspectCapturedRouter(handler) { return capturedRouters.get(handler); }
const generatedRequestIds = new WeakMap();
const verifiedParentIds = new WeakMap();
// Call only after the internal envelope and its optional correlation proof are verified.
export function setVerifiedParentRequestId(req, id) {
  if (typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) verifiedParentIds.set(req, id);
}
// Use only locally generated request IDs. Never propagate caller-controlled headers.
// A background job can create its own ID and retain the returned headers for that attempt.
// This is correlation metadata, not authentication, an Event ID, or an Idempotency-Key.
export function outboundRequestIdHeaders(req) {
  return { 'X-Request-Id': generatedRequestIds.get(req) || randomUUID() };
}
function routeTemplate(mount, route) {
  return staticMounts.has(mount) && typeof route?.path === 'string'
    ? mount + route.path : 'unmatched-or-middleware';
}
// Express restores baseUrl while propagating errors out of mounted routers.
// Capture only a declared mount and matched route template, never a request URL.
export function captureRouterErrors(router, mount) {
  if (!staticMounts.has(mount)) throw new Error('Unknown static router mount');
  const wrapped = (req, res, next) => {
    const previous = req.route;
    return router(req, res, error => {
      if (error) {
        errorRoutes.set(req, routeTemplate(mount, req.route === previous ? undefined : req.route));
      }
      return next(error);
    });
  };
  capturedRouters.set(wrapped,Object.freeze({router,mount}));
  return wrapped;
}
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

export function requestLogging(parent = logger) {
  const bind = pinoHttp({
    logger: parent, autoLogging: false, quietReqLogger: true, quietResLogger: true,
    genReqId: (req, res) => {
      const id = randomUUID(); // never trust a caller-supplied request ID
      generatedRequestIds.set(req, id);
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
      const base = (req.baseUrl || '').toLowerCase();
      const route = errorRoutes.get(req) ?? routeTemplate(base, req.route);
      const aborted = !res.writableFinished;
      const fields = { event: 'http_request', method, route, statusCode: status, durationMs: Math.round(performance.now() - start), aborted };
      const parentReqId = verifiedParentIds.get(req);
      if (parentReqId) fields.parentReqId = parentReqId;
      const level = status >= 500 ? 'error' : status >= 400 || aborted ? 'warn' : 'info';
      req.log[level](fields, 'request completed');
    };
    res.once('finish', finish);
    res.once('close', finish);
    next();
  };
}
