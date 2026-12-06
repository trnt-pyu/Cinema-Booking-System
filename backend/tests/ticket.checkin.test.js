import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';
import { checkinInput, pageInput } from '../src/modules/ticket/ticket.checkin.service.js';

describe('D-07 check-in contract and authentication', () => {
  const app = createApp({ database: createAuthDatabase() }); app.locals.jwtSecret = TEST_JWT_SECRET;
  const id = '11111111-1111-4111-8111-111111111111';
  const manual = 'ctm_v1_' + 'a'.repeat(32);
  it('accepts one credential only and rejects injected fields', () => {
    expect(checkinInput.safeParse({ ticketCode: manual }).success).toBe(true);
    expect(checkinInput.safeParse({ ticketCode: id }).success).toBe(false);
    expect(checkinInput.safeParse({ qrCode: 'ctk_v1_example' }).success).toBe(true);
    expect(checkinInput.safeParse({}).success).toBe(false);
    expect(checkinInput.safeParse({ ticketCode: manual, qrCode: 'x' }).success).toBe(false);
    expect(checkinInput.safeParse({ ticketCode: manual, role: 'staff' }).success).toBe(false);
    expect(pageInput.safeParse({ limit: '101' }).success).toBe(false);
    expect(pageInput.parse({})).toEqual({ page: 1, limit: 20 });
  });
  it('rejects unauthenticated requests on all routes and disables caching', async () => {
    for (const result of await Promise.all([request(app).post('/api/v1/tickets/check-in').send({}), request(app).get(`/api/v1/showtimes/${id}/attendees`), request(app).get('/api/v1/check-in/showtimes')])) {
      expect(result.status).toBe(401); expect(result.headers['cache-control']).toBe('no-store');
    }
  });
  it('rejects forged JWT, customer and admin even when a role header is supplied', async () => {
    const path = '/api/v1/tickets/check-in';
    expect((await request(app).post(path).set('Authorization', bearer({ role: 'staff' }, { secret: 'wrong-secret' })).send({})).status).toBe(401);
    for (const role of ['customer', 'admin']) {
      expect((await request(app).post(path).set('Authorization', bearer({ role })).set('x-user-role', 'staff').send({})).status).toBe(403);
    }
  });
});
