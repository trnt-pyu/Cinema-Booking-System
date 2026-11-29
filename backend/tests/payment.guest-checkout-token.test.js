import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createGuestCheckoutToken,
  verifyGuestCheckoutToken,
} from '../src/modules/payment/guest-checkout-token.js';

const SECRET = 'test-only-guest-checkout-secret-at-least-32-bytes';
const BOOKING_ID = '44444444-4444-4444-8444-444444444444';

describe('guest checkout capability', () => {
  it('signs the booking-scoped checkout token contract without embedding PII', () => {
    const token = createGuestCheckoutToken({
      bookingId: BOOKING_ID,
      expiresAt: Date.now() + 60_000,
    }, SECRET);

    const [bookingId, expiresAt, purpose, signature] = token.split('.');
    expect(token).not.toContain('@');
    expect(bookingId).toBe(BOOKING_ID);
    expect(Number(expiresAt)).toBeGreaterThan(0);
    expect(purpose).toBe('payment:process');
    expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(signature).toBe(
      createHmac('sha256', SECRET)
        .update(`${bookingId}.${expiresAt}.${purpose}`)
        .digest('base64url'),
    );
    expect(verifyGuestCheckoutToken(token, { secret: SECRET })).toMatchObject({
      bookingId: BOOKING_ID,
      expiresAt: Number(expiresAt) * 1000,
    });
  });

  it.each([
    ['tampered token', (token) => {
      const parts = token.split('.');
      const signature = parts[3];
      const replacement = signature.endsWith('A') ? 'B' : 'A';
      parts[3] = `${signature.slice(0, -1)}${replacement}`;
      return parts.join('.');
    }, SECRET],
    ['wrong secret', (token) => token, 'a-different-secret-with-32-bytes-minimum'],
    ['expired token', (token) => token, SECRET],
  ])('rejects a %s', (scenario, mutate, secret) => {
    const expiresAt = scenario === 'expired token' ? Date.now() + 1000 : Date.now() + 60_000;
    const token = mutate(createGuestCheckoutToken({ bookingId: BOOKING_ID, expiresAt }, SECRET));
    const now = scenario === 'expired token' ? Date.now() + 2_000 : Date.now();

    expect(verifyGuestCheckoutToken(token, { secret, now })).toBeNull();
  });

  it('rejects weak signing secrets and invalid expiry values', () => {
    expect(() => createGuestCheckoutToken({
      bookingId: BOOKING_ID,
      expiresAt: Date.now() + 60_000,
    }, 'short')).toThrow(/at least 32 bytes/);
    expect(() => createGuestCheckoutToken({
      bookingId: BOOKING_ID,
      expiresAt: Date.now() - 1,
    }, SECRET)).toThrow(/future timestamp/);
  });
});
