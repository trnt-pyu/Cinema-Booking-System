import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

describe('current user profile', () => {
  it('requires authentication and returns only the signed-in user profile', async () => {
    const db = () => ({ where: ({ id }) => ({ first: async () => id === '11111111-1111-4111-8111-111111111111' ? {
      id, email: 'customer@example.com', role: 'customer', email_verified: true, password_hash: 'secret',
      authorization_version: 0,
    } : undefined }) });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app).get('/api/v1/users/me')).status).toBe(401);
    const res = await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: '11111111-1111-4111-8111-111111111111', role: 'customer' }));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: '11111111-1111-4111-8111-111111111111', email: 'customer@example.com', role: 'customer', emailVerified: true, cinemaId: null });
    expect(res.body.data).not.toHaveProperty('password_hash');
    expect((await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: '22222222-2222-4222-8222-222222222222', role: 'customer' }))).status).toBe(401);
  });
  it('bounds authenticated profile writes by owner without blocking reads or another owner', async () => {
    const db = () => ({ where: ({ id }) => ({ first: async () => ({
      id, role: 'customer', email_verified: true, authorization_version: 0,
    }) }) });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const first = bearer({ userId: '33333333-3333-4333-8333-333333333333', role: 'customer' });
    const second = bearer({ userId: '44444444-4444-4444-8444-444444444444', role: 'customer' });
    const submit = (token) => request(app).patch('/api/v1/users/me').set('Authorization', token).send({ role: 'admin' });
    for (let i = 0; i < 10; i += 1) {
      await submit(first).expect(400);
    }
    const blocked = await submit(first).expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    await submit(second).expect(400);
    await request(app).get('/api/v1/users/me').set('Authorization', first).expect(200);
  });
  it('limits unauthenticated PATCH traffic separately before looking up a user', async () => {
    const app = createApp({ database: () => { throw new Error('Unexpected database access'); } });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const first = await request(app).patch('/api/v1/users/me').send({}).expect(401);
    expect(Number(first.headers['ratelimit-limit'])).toBe(60);
    const remaining = Number(first.headers['ratelimit-remaining']);
    expect(remaining).toBeGreaterThan(0);
    for (let i = 0; i < remaining; i += 1) {
      await request(app).patch('/api/v1/users/me').send({}).expect(401);
    }
    const blocked = await request(app).patch('/api/v1/users/me').send({}).expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    await request(app).get('/api/v1/users/me').expect(401);
  });

  it('returns 503 when the database is not configured', async () => {
    const app = createApp();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app).get('/api/v1/users/me').set('Authorization', bearer({ userId: '11111111-1111-4111-8111-111111111111', role: 'customer' }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.body.error.details).toBeNull();
  });
});
