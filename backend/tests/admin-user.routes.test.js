import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

function appWithFailure(failAt) {
  let userReads = 0;
  const database = () => ({
    where: () => ({
      first: async () => {
        userReads += 1;
        if (failAt === 'authorization' && userReads === 2) throw new Error('database offline');
        return { role: 'admin' };
      },
    }),
    select: () => ({ orderBy: () => ({ limit: () => ({ offset: async () => {
      if (failAt === 'list') throw new Error('database offline');
      return [];
    } }) }) }),
    whereIn: () => ({ orderBy: () => ({ select: async () => {
      if (failAt === 'assignments') throw new Error('database offline');
      return [];
    } }) }),
  });
  database.transaction = async () => { throw new Error('database offline'); };
  const app = createApp({ database });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  return app;
}

describe('Admin User API IDOR', () => {
  it.each(['customer', 'staff', 'manager'])('%s cannot list or change another user', async (role) => {
    const database = () => ({ where: () => ({
      first: async () => ({ role }),
      orderBy: () => ({ select: async () => [{ cinema_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }] }),
    }) });
    const app = createApp({ database });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const auth = bearer({ role });
    for (const res of [
      await request(app).get('/api/v1/admin/users').set('Authorization', auth),
      await request(app).put('/api/v1/admin/users/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').set('Authorization', auth).send({ role: 'admin', cinemaIds: [] }),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
    }
  });
});

describe('Admin User API database failures', () => {
  it('sets no-store even when JSON parsing rejects a private request', async () => {
    const response = await request(appWithFailure('none')).post('/api/v1/admin/users').set('Content-Type', 'application/json').send('{');
    expect(response.status).toBe(400);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each(['authorization', 'list', 'assignments'])('returns 503 when %s query fails', async (failure) => {
    const res = await request(appWithFailure(failure)).get('/api/v1/admin/users').set('Authorization', bearer({ role: 'admin' }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ADMIN_USER_DATABASE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('database offline');
  });

  it('returns 503 when the update transaction fails', async () => {
    const res = await request(appWithFailure('transaction'))
      .put('/api/v1/admin/users/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
      .set('Authorization', bearer({ role: 'admin' }))
      .send({ role: 'customer', cinemaIds: [] });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ADMIN_USER_DATABASE_UNAVAILABLE');
  });
});
