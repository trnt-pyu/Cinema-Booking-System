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

// Separate, rotatable manual bearer credential (128 random bits).
const MANUAL_PATTERN = /^ctm_v1_[0-9a-f]{32}$/;
export function hashTicketManualCode(value) {
  if (typeof value !== 'string' || !MANUAL_PATTERN.test(value)) return null;
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
export function createTicketManualCredential() {
  const manualCode = 'ctm_v1_' + randomBytes(16).toString('hex');
  return { manualCode, manualCodeHash: hashTicketManualCode(manualCode) };
}
