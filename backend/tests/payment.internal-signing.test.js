import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';
import {
  verifySignedEvent,
  InternalSecurityError,
} from '../src/security/internal-security.js';

const secret = 'test-only-internal-signing-secret-at-least-32-bytes';
const source = 'payment-service';
const eventId = '55555555-5555-4555-8555-555555555555';
const body = Buffer.from('{"status":"succeeded"}');
const timestamp = Math.floor(Date.now() / 1000).toString();
const method = 'PATCH';
const path = '/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result';

describe('C-06 sender / D-09 receiver canonical HMAC envelope', () => {
  it('verifies source, event ID, seconds timestamp, method, path and raw body', () => {
    const signature = signInternalRequest({
      body, source, eventId, timestamp, method, path,
    }, secret);
    const event = verifySignedEvent({
      secret, source, eventId, timestamp, signature, method, path, rawBody: body,
    });
    expect(event).toMatchObject({ source, eventId });

    expect(() => verifySignedEvent({
      secret, source, eventId, timestamp, signature, method: 'POST', path, rawBody: body,
    })).toThrow(InternalSecurityError);
    expect(() => verifySignedEvent({
      secret, source, eventId, timestamp, signature, method, path: '/internal/v1/bookings/other', rawBody: body,
    })).toThrow(InternalSecurityError);
    expect(() => verifySignedEvent({
      secret, source, eventId, timestamp, signature, method, path, rawBody: Buffer.from('{"status":"failed"}'),
    })).toThrow(InternalSecurityError);
  });

  it('rejects expired timestamps and malformed signatures', () => {
    const signature = signInternalRequest({
      body, source, eventId, timestamp, method, path,
    }, secret);
    expect(() => verifySignedEvent({
      secret, source, eventId, timestamp, signature, method, path, rawBody: body,
      now: (Number(timestamp) + 301) * 1000,
    })).toThrow(InternalSecurityError);
    expect(() => verifySignedEvent({
      secret, source, eventId, timestamp, signature: 'invalid', method, path, rawBody: body,
    })).toThrow(InternalSecurityError);
  });
});
