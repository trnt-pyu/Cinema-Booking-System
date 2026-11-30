import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

describe('current user profile', () => {
  it('requires authentication and returns only the signed-in user profile', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const missingUserId = '22222222-2222-4222-8222-222222222222';
    const db = () => ({ where: ({ id }) => ({ first: async () => id === userId ? {
      id, email: 'customer@example.com', role: 'customer', email_verified: true, password_hash: 'secret',
      authorization_version: 0,
    } : undefined }) });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app).get('/api/v1/users/me')).status).toBe(401);
    const res = await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId, role: 'customer' }));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: userId, email: 'customer@example.com', role: 'customer', emailVerified: true, cinemaId: null });
    expect(res.body.data).not.toHaveProperty('password_hash');
    expect((await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: missingUserId, role: 'customer' }))).status).toBe(401);
  });
  it('returns 503 when the database is not configured', async () => {
    const app = createApp();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: '33333333-3333-4333-8333-333333333333', role: 'customer' }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_DATABASE_UNAVAILABLE');
    expect(res.body.error.details).toBeNull();
  });
});
