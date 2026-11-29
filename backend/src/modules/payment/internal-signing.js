import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const SIGNATURE_PATTERN = /^[a-f0-9]{64}$/i;
const uuidSchema = z.uuid();

export function isInternalSigningSecretConfigured(secret) {
  return typeof secret === 'string' && Buffer.byteLength(secret, 'utf8') >= 32;
}

export function signInternalRequest({ body, eventId, timestamp }, secret) {
  if (!isInternalSigningSecretConfigured(secret)) {
    throw new Error('INTERNAL_HMAC_SECRET must contain at least 32 bytes.');
  }
  if (!uuidSchema.safeParse(eventId).success) throw new TypeError('eventId must be a UUID.');
  const rawBody = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  const message = Buffer.concat([
    Buffer.from(`${timestamp}\n${eventId.toLowerCase()}\n`, 'utf8'),
    rawBody,
  ]);
  return createHmac('sha256', secret).update(message).digest('hex');
}

export function verifyInternalRequest({ body, eventId, timestamp, signature }, {
  secret,
  toleranceSeconds = 300,
  now = Date.now(),
} = {}) {
  if (
    !isInternalSigningSecretConfigured(secret)
    || !uuidSchema.safeParse(eventId).success
    || !/^\d{10,13}$/.test(timestamp || '')
    || !SIGNATURE_PATTERN.test(signature || '')
  ) return false;

  const timestampMs = Number(timestamp);
  if (!Number.isSafeInteger(timestampMs) || Math.abs(now - timestampMs) > toleranceSeconds * 1000) {
    return false;
  }
  const expected = signInternalRequest({ body, eventId, timestamp }, secret);
  const expectedBuffer = Buffer.from(expected, 'hex');
  const suppliedBuffer = Buffer.from(signature, 'hex');
  return expectedBuffer.length === suppliedBuffer.length
    && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export function hashInternalPayload(body) {
  const rawBody = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  return createHash('sha256').update(rawBody).digest('hex');
}
