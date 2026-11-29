import { describe, expect, it } from 'vitest';
import { createTicketQrCredential, hashTicketQr, isTicketQrFormat, createTicketManualCredential, hashTicketManualCode } from '../src/modules/ticket/ticket.crypto.js';

describe('D-05 QR token', () => {
  it('generates a random opaque 256-bit bearer token', () => {
    const first = createTicketQrCredential();
    const second = createTicketQrCredential();
    expect(isTicketQrFormat(first.qrCode)).toBe(true);
    expect(first.qrCode).not.toBe(second.qrCode);
    expect(first.qrTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.qrTokenHash).not.toBe(first.qrCode);
    expect(first.qrCode).not.toContain('@');
    expect(first.qrTokenHash).toBe(hashTicketQr(first.qrCode));
  });

  it('generates independent manual credentials and rejects UUIDs and QR tokens', () => {
    const first = createTicketManualCredential();
    const second = createTicketManualCredential();
    expect(first.manualCode).toMatch(/^ctm_v1_[0-9a-f]{32}$/);
    expect(first.manualCode).not.toBe(second.manualCode);
    expect(first.manualCodeHash).toBe(hashTicketManualCode(first.manualCode));
    expect(first.manualCodeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashTicketManualCode(createTicketQrCredential().qrCode)).toBeNull();
    expect(hashTicketManualCode('11111111-1111-4111-8111-111111111111')).toBeNull();
  });

  it('rejects malformed tokens before hashing', () => {
    expect(hashTicketQr('')).toBeNull();
    expect(hashTicketQr('ctk_v1_abcd')).toBeNull();
    expect(hashTicketQr('a@customer.test')).toBeNull();
    expect(isTicketQrFormat(null)).toBe(false);
  });
});
