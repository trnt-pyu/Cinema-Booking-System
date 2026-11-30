import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

describe('current user profile', () => {
  it('requires authentication and returns only the signed-in user profile', async () => {
    const db = () => ({ where: ({ id }) => ({ first: async () => id === 'user-1' ? {
      id, email: 'customer@example.com', role: 'customer', email_verified: true, password_hash: 'secret',
    } : undefined }) });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app).get('/api/v1/users/me')).status).toBe(401);
    const res = await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: 'user-1', role: 'customer' }));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: 'user-1', email: 'customer@example.com', role: 'customer', emailVerified: true, cinemaId: null });
    expect(res.body.data).not.toHaveProperty('password_hash');
    expect((await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: 'missing', role: 'customer' }))).status).toBe(404);
  });
  it('returns 503 when the database is not configured', async () => {
    const app = createApp();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: 'user-1', role: 'customer' }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.body.error.details).toBeNull();
  });
});
