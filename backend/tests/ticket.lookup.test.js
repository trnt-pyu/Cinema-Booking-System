import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { lookupRequestSchema, lookupVerifySchema } from '../src/modules/ticket/ticket.lookup.schemas.js';
import { TicketLookupError } from '../src/modules/ticket/ticket.lookup.service.js';

const app = createApp();
app.set('ticketLookupService', {
  request: async () => ({ lookupId: '11111111-1111-4111-8111-111111111111', expiresInSeconds: 600, message: 'OK' }),
  verify: async () => ({ booking: { referenceCode: 'BK-TEST' }, tickets: [], emailSent: true }),
});

describe('D-06 – Ticket Lookup public API contract', () => {
  it('validates booking reference and email', () => {
    expect(lookupRequestSchema.safeParse({ referenceCode: 'BK-123', email: 'Test@Example.com' }).data.email)
      .toBe('test@example.com');
    expect(lookupRequestSchema.safeParse({ referenceCode: 'x', email: 'invalid' }).success).toBe(false);
  });
  it('validates one-time code input', () => {
    expect(lookupVerifySchema.safeParse({ lookupId: '11111111-1111-4111-8111-111111111111', code: '123456' }).success).toBe(true);
    expect(lookupVerifySchema.safeParse({ lookupId: '11111111-1111-4111-8111-111111111111', code: '111' }).success).toBe(false);
  });
  it('does not allow unverified legacy GET lookup to expose tickets', async () => {
    const result = await request(app).get('/api/v1/tickets/lookup');
    expect(result.status).toBe(410);
    expect(result.body.error.code).toBe('LOOKUP_VERIFICATION_REQUIRED');
    expect(result.body.error.details).toBeNull();
    expect(result.headers['cache-control']).toBe('no-store');
  });
  it('mounts POST request and verification endpoints', async () => {
    const start = await request(app).post('/api/v1/tickets/lookup/request').send({});
    expect(start.status).toBe(202);
    expect(start.body.data.lookupId).toBeTruthy();
    const finish = await request(app).post('/api/v1/tickets/lookup/verify').send({});
    expect(finish.status).toBe(200);
    expect(finish.body.data.tickets).toEqual([]);
    expect(finish.headers['cache-control']).toBe('no-store');
  });
  it('sets no-store and no-referrer for lookup error responses', async () => {
    const failApp = createApp();
    failApp.set('ticketLookupService', {
      request: async () => { throw new TicketLookupError('RATE_LIMITED', 429); },
      verify: async () => { throw new TicketLookupError('INVALID_OR_EXPIRED_CODE', 400); },
    });
    for (const [route, status] of [
      ['/api/v1/tickets/lookup/request', 429],
      ['/api/v1/tickets/lookup/verify', 400],
    ]) {
      const response = await request(failApp).post(route).send({});
      expect(response.status).toBe(status);
      expect(response.body.error.details).toBeNull();
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
    }
    const unexpectedApp = createApp();
    unexpectedApp.set('ticketLookupService', {
      request: async () => { throw new Error('boom'); },
      verify: async () => { throw new Error('boom'); },
    });
    const serverError = await request(unexpectedApp).post('/api/v1/tickets/lookup/request').send({});
    expect(serverError.status).toBe(500);
    expect(serverError.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(serverError.body.error.details).toBeNull();
  });
  it('bounds unauthenticated lookup traffic before service access across both POST routes', async () => {
    const limitedApp = createApp({ securityOptions: { lookupIngress: { limit: 2 } } });
    let accesses = 0;
    limitedApp.set('ticketLookupService', {
      request: async () => { accesses++; return { lookupId: '11111111-1111-4111-8111-111111111111' }; },
      verify: async () => { accesses++; return { tickets: [] }; },
    });
    expect((await request(limitedApp).post('/api/v1/tickets/lookup/request').send({})).status).toBe(202);
    expect((await request(limitedApp).post('/api/v1/tickets/lookup/verify').send({})).status).toBe(200);
    for (const route of ['request', 'verify']) {
      const response = await request(limitedApp).post('/api/v1/tickets/lookup/' + route).send({});
      expect(response.status).toBe(429);
      expect(response.body.error.code).toBe('RATE_LIMITED');
      expect(response.headers['retry-after']).toBeTruthy();
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
    }
    expect(accesses).toBe(2);
  });
  it('uses a bounded lookup store without evicting blocked keys and releases expired capacity', async () => {
    let now = 1_000_000;
    const limitedApp = createApp({ securityOptions: { lookupIngress: { limit: 1, maxKeys: 1, windowMs: 1000, now: () => now } } });
    // Synthetic trusted proxy for testing distinct client IPs only.
    limitedApp.set('trust proxy', 1);
    let accesses = 0;
    limitedApp.set('ticketLookupService', {
      request: async () => { accesses++; return { lookupId: '11111111-1111-4111-8111-111111111111' }; },
      verify: async () => { accesses++; return { tickets: [] }; },
    });
    const call = (ip, route = 'request') => request(limitedApp).post('/api/v1/tickets/lookup/' + route).set('X-Forwarded-For', ip).send({});
    expect((await call('203.0.113.1')).status).toBe(202);
    const full = await call('203.0.113.2', 'verify');
    expect(full.status).toBe(503);
    expect(full.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(full.headers['retry-after']).toBe('1');
    expect(full.headers['cache-control']).toBe('no-store');
    expect(full.headers['referrer-policy']).toBe('no-referrer');
    const blocked = await call('203.0.113.1', 'verify');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('1');
    expect(accesses).toBe(1);
    now += 1001;
    expect((await call('203.0.113.2', 'verify')).status).toBe(200);
    expect(accesses).toBe(2);
  });
  // D-07 check-in authorization is covered by ticket.checkin.test.js.
});
