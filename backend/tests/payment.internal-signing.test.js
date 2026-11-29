import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import {
  hashInternalPayload,
  signInternalRequest,
  verifyInternalRequest,
} from '../src/modules/payment/internal-signing.js';

const secret = 'test-only-internal-signing-secret-at-least-32-bytes';
const eventId = '55555555-5555-4555-8555-555555555555';
const body = Buffer.from('{"status":"succeeded"}');
const timestamp = '1796000000000';

describe('internal payment request signing', () => {
  it('verifies the exact event identity, timestamp and raw body', () => {
    const signature = signInternalRequest({ body, eventId, timestamp }, secret);
    expect(verifyInternalRequest(
      { body, eventId, timestamp, signature },
      { secret, now: Number(timestamp) },
    )).toBe(true);
    expect(verifyInternalRequest(
      { body: Buffer.from('{"status":"failed"}'), eventId, timestamp, signature },
      { secret, now: Number(timestamp) },
    )).toBe(false);
  });

  it('rejects stale or malformed signatures', () => {
    const signature = signInternalRequest({ body, eventId, timestamp }, secret);
    expect(verifyInternalRequest(
      { body, eventId, timestamp, signature },
      { secret, now: Number(timestamp) + 301_000 },
    )).toBe(false);
    expect(verifyInternalRequest(
      { body, eventId, timestamp, signature: 'invalid' },
      { secret, now: Number(timestamp) },
    )).toBe(false);
  });

  it('creates a stable payload hash for replay conflict detection', () => {
    expect(hashInternalPayload(body)).toBe(hashInternalPayload(Buffer.from(body)));
    expect(hashInternalPayload(body)).not.toBe(hashInternalPayload('{"status":"failed"}'));
  });
});
