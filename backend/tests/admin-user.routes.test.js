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

describe('Admin User API validation and updates', () => {
  const adminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const cinemaId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const oldCinemaId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const now = '2026-12-03T00:00:00.000Z';
  const url = '/api/v1/admin/users';
  const auth = () => bearer({ userId: adminId, role: 'admin' });

  function setup() {
    const admin = { id: adminId, email: 'admin@example.com', role: 'admin', email_verified: true, authorization_version: 0 };
    const user = { id: userId, email: 'staff@example.com', role: 'staff', email_verified: false, authorization_version: 3 };
    const users = [admin, user];
    const assignments = [{ user_id: userId, cinema_id: oldCinemaId, role: 'staff' }];
    const sessions = [
      { user_id: userId, revoked_at: null },
      { user_id: userId, revoked_at: '2026-12-02T00:00:00.000Z' },
      { user_id: adminId, revoked_at: null },
    ];
    const database = (table) => {
      if (table === 'users') {
        return {
          where: ({ id, role }) => {
            const row = users.find((candidate) => candidate.id === id);
            return {
              first: async () => row,
              orderBy: () => ({ forUpdate: () => ({ select: async () => users.filter((candidate) => candidate.role === role) }) }),
              forUpdate: () => ({ first: async () => row }),
              update: async (values) => Object.assign(row, values),
            };
          },
          select: () => ({ orderBy: () => ({ limit: (limit) => ({ offset: async (offset) => users.slice(offset, offset + limit) }) }) }),
          count: () => ({ first: async () => ({ total: String(users.length) }) }),
        };
      }
      if (table === 'staff_assignments') {
        return {
          whereIn: (_column, ids) => ({
            orderBy: () => ({ select: async () => assignments.filter((assignment) => ids.includes(assignment.user_id)) }),
          }),
          where: ({ user_id }) => ({
            delete: async () => {
              const retained = assignments.filter((assignment) => assignment.user_id !== user_id);
              assignments.splice(0, assignments.length, ...retained);
            },
          }),
          insert: async (rows) => assignments.push(...rows),
        };
      }
      if (table === 'cinemas') {
        return { whereIn: (_column, ids) => ({ select: async () => [cinemaId, oldCinemaId].filter((id) => ids.includes(id)).map((id) => ({ id })) }) };
      }
      if (table === 'refresh_sessions') {
        return { where: ({ user_id }) => ({ whereNull: (column) => ({
          update: async (values) => {
            for (const session of sessions) {
              if (session.user_id === user_id && session[column] === null) Object.assign(session, values);
            }
          },
        }) }) };
      }
      throw new Error(`Unexpected table: ${table}`);
    };
    database.transaction = async (operation) => operation(database);
    database.fn = { now: () => now };
    database.raw = (expression) => {
      expect(expression).toBe('authorization_version + 1');
      return user.authorization_version + 1;
    };
    const app = createApp({ database });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    return { app, user, assignments, sessions };
  }

  it.each([
    ['invalid ID', 'not-a-uuid', { role: 'staff', cinemaIds: [] }, 'id'],
    ['unknown role', userId, { role: 'owner', cinemaIds: [] }, 'role'],
    ['invalid cinema ID', userId, { role: 'staff', cinemaIds: ['not-a-uuid'] }, 'cinemaIds.0'],
  ])('returns 400 for %s', async (_label, targetId, body, field) => {
    const { app } = setup();
    const res = await request(app).put(`${url}/${targetId}`).set('Authorization', auth()).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
  });

  it('forbids an admin from changing their own role through a differently cased UUID', async () => {
    const { app } = setup();
    const res = await request(app).put(`${url}/${adminId.toUpperCase()}`).set('Authorization', auth())
      .send({ role: 'customer', cinemaIds: [] });
    expect(res.status).toBe(403);
    expect(res.body.error).toEqual({
      code: 'FORBIDDEN_ROLE', message: 'Không thể tự thay đổi quyền của mình.', details: null,
    });
  });

  it('lists public user fields and each user’s cinema assignments', async () => {
    const { app } = setup();
    const res = await request(app).get(url).set('Authorization', auth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [
        { id: adminId, email: 'admin@example.com', role: 'admin', emailVerified: true, cinemaIds: [] },
        { id: userId, email: 'staff@example.com', role: 'staff', emailVerified: false, cinemaIds: [oldCinemaId] },
      ],
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
    });
  });

  it('updates the role and assignments, increments the authorization version, and revokes active sessions', async () => {
    const { app, user, assignments, sessions } = setup();
    const change = { role: 'manager', cinemaIds: [cinemaId] };
    const res = await request(app).put(`${url}/${userId}`).set('Authorization', auth()).send(change);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { id: userId, ...change } });
    expect(user).toMatchObject({ role: 'manager', authorization_version: 4 });
    expect(assignments).toEqual([{ user_id: userId, cinema_id: cinemaId, role: 'manager' }]);
    expect(sessions.map((session) => session.revoked_at)).toEqual([now, '2026-12-02T00:00:00.000Z', null]);
  });
});

describe('GET /admin/users page query (Zod listQuerySchema)', () => {
  it.each([[undefined, 1], ['3', 3], ['0', 1], ['-4', 1], ['abc', 1], ['2.9', 2], ['999999999', 100000]])('page=%s reads as %s', async (value, expected) => {
    const { listQuerySchema } = await import('../src/modules/user/user.schema.js');
    expect(listQuerySchema.parse(value === undefined ? {} : { page: value }).page).toBe(expected);
    expect(listQuerySchema.parse({ page: [value ?? '1'] }).page).toBe(listQuerySchema.parse({ page: value ?? '1' }).page);
  });
});
