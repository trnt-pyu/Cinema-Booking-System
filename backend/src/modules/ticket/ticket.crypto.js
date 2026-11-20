import { createHash, randomBytes } from 'node:crypto';

// 32 random bytes = 256 bits of entropy. This is an opaque bearer credential;
// it must never include booking IDs, customer information or a JWT.
const PREFIX = 'ctk_v1_';
const TOKEN_PATTERN = /^ctk_v1_[A-Za-z0-9_-]{43}$/;

export function isTicketQrFormat(value) {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

export function hashTicketQr(value) {
  if (!isTicketQrFormat(value)) return null;
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createTicketQrCredential() {
  const qrCode = PREFIX + randomBytes(32).toString('base64url');
  const qrTokenHash = hashTicketQr(qrCode);
  return { qrCode, qrTokenHash };
}
