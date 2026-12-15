import { Buffer } from 'node:buffer';
import { createPrivateKey, createPublicKey, randomUUID, sign, verify } from 'node:crypto';

export const SERVICE_TOKEN_HEADER = 'X-Internal-Service-Token';
export const SERVICE_TOKEN_TTL = 60;
// Allow bounded sender clock lead at iat only; never extend expiration.
export const SERVICE_TOKEN_IAT_SKEW = 5;
export const SERVICE_SCOPES = Object.freeze({
  paymentResult: 'booking:payment-result',
  paymentAccess: 'booking:payment-access',
  refund: 'payment:refund',
  cancellationReserve: 'payment:cancellation-reserve',
  paymentHistory: 'payment:booking-history',
  notificationVerification: 'notification:verification',
  notificationTicket: 'notification:ticket',
  notificationCancellation: 'notification:cancellation',
  notificationPasswordReset: 'notification:password-reset',
  notificationAccountExists: 'notification:account-exists',
});
const policies = Object.freeze({
  'payment-service': Object.freeze({ 'core-service': Object.freeze([SERVICE_SCOPES.paymentResult, SERVICE_SCOPES.paymentAccess]) }),
  'core-service': Object.freeze({
    'payment-service': Object.freeze([SERVICE_SCOPES.refund, SERVICE_SCOPES.cancellationReserve, SERVICE_SCOPES.paymentHistory]),
    'notification-service': Object.freeze([SERVICE_SCOPES.notificationVerification, SERVICE_SCOPES.notificationTicket, SERVICE_SCOPES.notificationCancellation, SERVICE_SCOPES.notificationPasswordReset, SERVICE_SCOPES.notificationAccountExists]),
  }),
});
const names = Object.freeze({ 'core-service': 'CORE', 'payment-service': 'PAYMENT' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fields = (object, expected) => object && typeof object === 'object' && !Array.isArray(object)
  && Object.keys(object).length === expected.length && expected.every(key => Object.hasOwn(object, key));
function allowed(issuer, audience, scope) {
  return Object.hasOwn(policies, issuer) && Object.hasOwn(policies[issuer], audience)
    && policies[issuer][audience].includes(scope);
}
function invalid() { return new Error('Invalid service token'); }
function unavailable() { return new Error('Invalid service key configuration'); }
function decode(value, encoding = 'base64url') {
  if (typeof value !== 'string' || !value || value.length > 4096) throw invalid();
  const bytes = Buffer.from(value, encoding);
  if (!bytes.length || bytes.toString(encoding) !== value) throw invalid();
  return bytes;
}
function parsePart(value) { return JSON.parse(decode(value).toString('utf8')); }
function encode(value) { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
function readKey(value, kind, name) {
  try {
    // Secret files may include a terminal newline; JWT encoding stays strict.
    if (typeof value !== 'string') throw unavailable();
    value = value.trim();
    const key = kind === 'private'
      ? createPrivateKey({ key: decode(value, 'base64'), format: 'der', type: 'pkcs8' })
      : createPublicKey({ key: decode(value, 'base64'), format: 'der', type: 'spki' });
    checkKey(key, kind);
    return key;
  } catch { throw new Error(`Invalid service key configuration: ${name}`); }
}
function checkKey(key, type) {
  if (!key || key.type !== type || key.asymmetricKeyType !== 'ed25519') throw unavailable();
}
export function createServiceIdentity({ service, privateKey, peerPublicKey }) {
  if (!Object.hasOwn(names, service)) throw unavailable();
  checkKey(privateKey, 'private');
  checkKey(peerPublicKey, 'public');
  if (createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).equals(peerPublicKey.export({ format: 'der', type: 'spki' }))) throw unavailable();
  const peer = service === 'core-service' ? 'payment-service' : 'core-service';
  return Object.freeze({
    issue: (scope, options) => issueFor(service, peer, privateKey, scope, options),
    verify: (token, scope, options) => verifyFor(service, peer, peerPublicKey, token, scope, options),
  });
}
export function loadServiceIdentity(service, env = process.env) {
  if (!Object.hasOwn(names, service)) throw unavailable();
  const peer = service === 'core-service' ? 'payment-service' : 'core-service';
  const privateName = `D12_${names[service]}_PRIVATE_KEY`;
  const publicName = `D12_${names[peer]}_PUBLIC_KEY`;
  return createServiceIdentity({ service,
    privateKey: readKey(env[privateName], 'private', privateName),
    peerPublicKey: readKey(env[publicName], 'public', publicName),
  });
}

function issueFor(service, peer, privateKey, scope, { now = Math.floor(Date.now() / 1000), ttl = SERVICE_TOKEN_TTL } = {}) {
      if (!allowed(service, peer, scope) || !Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > SERVICE_TOKEN_TTL || !Number.isSafeInteger(now + ttl)) throw invalid();
      const input = `${encode({ alg: 'EdDSA', typ: 'service+jwt' })}.${encode({ iss: service, sub: service, aud: peer, scope, iat: now, exp: now + ttl, jti: randomUUID() })}`;
      return `${input}.${sign(null, Buffer.from(input), privateKey).toString('base64url')}`;
    }

function verifyFor(service, peer, peerPublicKey, token, scope, { now = Math.floor(Date.now() / 1000) } = {}) {
      try {
        if (!allowed(peer, service, scope) || typeof token !== 'string' || token.length > 2048 || !Number.isSafeInteger(now) || now < 0) throw invalid();
        const parts = token.split('.');
        if (parts.length !== 3) throw invalid();
        const [header, payload, signature] = parts;
        const h = parsePart(header);
        if (!fields(h, ['alg', 'typ']) || h.alg !== 'EdDSA' || h.typ !== 'service+jwt') throw invalid();
        const sig = decode(signature);
        if (sig.length !== 64 || !verify(null, Buffer.from(`${header}.${payload}`), peerPublicKey, sig)) throw invalid();
        const p = parsePart(payload);
        if (!fields(p, ['iss', 'sub', 'aud', 'scope', 'iat', 'exp', 'jti'])
          || p.iss !== peer || p.sub !== peer || p.aud !== service || p.scope !== scope
          || !Number.isSafeInteger(p.iat) || !Number.isSafeInteger(p.exp) || p.iat < 0
          || p.iat - now > SERVICE_TOKEN_IAT_SKEW || p.exp <= now || p.exp <= p.iat || p.exp - p.iat > SERVICE_TOKEN_TTL
          || typeof p.jti !== 'string' || !uuid.test(p.jti)) throw invalid();
        return Object.freeze({ issuer: p.iss, audience: p.aud, scope: p.scope });
      } catch { throw invalid(); }
    }

// Notification is currently a receive-only service. It needs only Core's public key;
// Core's dedicated issuer cannot sign refund or callback scopes through this adapter.
export function createNotificationSender(privateKey) {
  checkKey(privateKey, 'private');
  return Object.freeze({issue: (scope, options) => issueFor('core-service', 'notification-service', privateKey, scope, options)});
}
export function createNotificationVerifier(corePublicKey) {
  checkKey(corePublicKey, 'public');
  return Object.freeze({verify: (token, scope, options) => verifyFor('notification-service', 'core-service', corePublicKey, token, scope, options)});
}
export function loadNotificationSender(env = process.env) {
  return createNotificationSender(readKey(env.D12_CORE_PRIVATE_KEY, 'private', 'D12_CORE_PRIVATE_KEY'));
}
export function loadNotificationVerifier(env = process.env) {
  return createNotificationVerifier(readKey(env.D12_CORE_PUBLIC_KEY, 'public', 'D12_CORE_PUBLIC_KEY'));
}
