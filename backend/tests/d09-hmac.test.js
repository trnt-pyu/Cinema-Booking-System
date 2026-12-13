import { describe, it, expect } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { verifySignedEvent, consumeSignedEvent } from '../src/security/internal-security.js';
const secret = 'qa-only-secret-01234567890123456789';
const now = 1795890000000;
function input(overrides = {}) {
  const v = { secret, source: 'payment', eventId: 'event-1', timestamp: String(now / 1000), method: 'PATCH', path: '/internal/v1/bookings/qa/payment-result', rawBody: Buffer.from('{"status":"succeeded"}'), now, ...overrides };
  const hash = createHash('sha256').update(v.rawBody).digest('hex');
  return { ...v, signature: createHmac('sha256', v.secret).update(JSON.stringify(['cinema-internal-v1', v.source, v.eventId, v.timestamp, v.method, v.path, hash])).digest('hex') };
}
describe('D-09 proposed signed internal event protocol', () => {
  it('verifies exact signed envelope', () => expect(verifySignedEvent(input())).toMatchObject({ source: 'payment', eventId: 'event-1' }));
  it.each([{ eventId: 'other' }, { source: 'notification' }, { method: 'POST' }, { path: '/internal/v1/other' }, { rawBody: Buffer.from('{}') }, { timestamp: String(now/1000-1) }, { secret: 'different-secret-01234567890123456789' }, { signature: 'x' }])('rejects tampering', patch => expect(() => verifySignedEvent({ ...input(), ...patch })).toThrow('INVALID_SIGNATURE'));
  it.each([-301,301])('rejects stale/future signed timestamp (%s)', delta => expect(() => verifySignedEvent(input({ timestamp: String(now/1000 + delta) }))).toThrow('INVALID_SIGNATURE'));
  it('fails closed on missing key', () => expect(() => verifySignedEvent({ ...input(), secret: '' })).toThrow('INTERNAL_AUTH_UNAVAILABLE'));
  it('rejects unverified event before touching database', async () => await expect(consumeSignedEvent(null, { source: 'payment', eventId: 'fake' }, () => {})).rejects.toThrow('INVALID_SIGNATURE'));
});

it('rejects correctly signed oversized body, malformed timestamp and malformed path', () => {
  for (const patch of [{ rawBody: Buffer.alloc(100 * 1024 + 1) }, { timestamp: 'not-a-timestamp' }, { path: '/internal/v1/qa?secret=x' }]) {
    expect(() => verifySignedEvent(input(patch))).toThrow('INVALID_SIGNATURE');
  }
  expect(verifySignedEvent(input({ rawBody: Buffer.alloc(100 * 1024) }))).toBeTruthy();
});

it('rejects array values rather than treating them as raw request bytes', () => {
  expect(() => verifySignedEvent({ ...input(), rawBody: ['{}'] })).toThrow('INVALID_SIGNATURE');
  expect(() => verifySignedEvent({ ...input(), method: ['PATCH'] })).toThrow('INVALID_SIGNATURE');
});
