import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const EXPIRY_PATTERN = /^\d{1,12}$/;
const PAYMENT_PURPOSE = 'payment:process';

export function isGuestCheckoutTokenSecretConfigured(secret) {
  return typeof secret === 'string' && Buffer.byteLength(secret, 'utf8') >= 32;
}

export function createGuestCheckoutToken(
  { bookingId, expiresAt, now = Date.now() },
  secret = process.env.BOOKING_ACCESS_TOKEN_SECRET,
) {
  if (!isGuestCheckoutTokenSecretConfigured(secret)) {
    throw new Error('BOOKING_ACCESS_TOKEN_SECRET must contain at least 32 bytes.');
  }
  if (!z.uuid().safeParse(bookingId).success) {
    throw new TypeError('bookingId must be a UUID.');
  }
  const expiresAtMs = new Date(expiresAt).getTime();
  const nowMs = new Date(now).getTime();
  if (
    !Number.isFinite(expiresAtMs)
    || !Number.isFinite(nowMs)
    || expiresAtMs <= nowMs
  ) {
    throw new TypeError('expiresAt must be a future timestamp.');
  }

  const raw = `${bookingId.toLowerCase()}.${Math.floor(expiresAtMs / 1000)}.${PAYMENT_PURPOSE}`;
  const signature = createHmac('sha256', secret).update(raw).digest('base64url');
  return `${raw}.${signature}`;
}

export function verifyGuestCheckoutToken(
  token,
  { secret = process.env.BOOKING_ACCESS_TOKEN_SECRET, now = Date.now() } = {},
) {
  if (
    !isGuestCheckoutTokenSecretConfigured(secret)
    || typeof token !== 'string'
    || token.length > 1024
  ) {
    return null;
  }

  const [bookingId, expiresAt, purpose, signature, ...extra] = token.split('.');
  if (
    extra.length > 0
    || !z.uuid().safeParse(bookingId).success
    || !EXPIRY_PATTERN.test(expiresAt || '')
    || purpose !== PAYMENT_PURPOSE
    || !SIGNATURE_PATTERN.test(signature || '')
    || Number(expiresAt) * 1000 <= now
  ) return null;

  const raw = `${bookingId}.${expiresAt}.${PAYMENT_PURPOSE}`;
  const expected = Buffer.from(
    createHmac('sha256', secret).update(raw).digest('base64url'),
  );
  const supplied = Buffer.from(signature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  return {
    bookingId: bookingId.toLowerCase(),
    expiresAt: Number(expiresAt) * 1000,
    purpose: PAYMENT_PURPOSE,
  };
}
