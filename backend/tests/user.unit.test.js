import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import {
  updateSchema,
  createStaffSchema,
  patchSchema,
  userIdSchema,
  listQuerySchema,
} from '../src/modules/user/user.schema.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

function createAdminUserDb({
  actorId = '11111111-1111-4111-8111-111111111111',
  actorRole = 'admin',
  actorAuthVersion = 0,
  users = [],
  assignments = [],
  admins = [],
  targetUser = undefined,
  validCinemas = [],
  throwAfterAuth = false,
} = {}) {
  let userQueries = 0;
  const mk = (table) => {
    const ctx = { filters: [], whereIn: [], updates: null, inserts: null, selected: false };
    const resolveSelect = async () => {
      if (throwAfterAuth) throw new Error('db failure');
      if (table === 'users' && ctx.filters.some((f) => f?.role === 'admin')) return admins;
      if (table === 'users') return users;
      if (table === 'staff_assignments') return assignments;
      if (table === 'cinemas') {
        const requested = ctx.whereIn.find(([col]) => col === 'id')?.[1] || [];
        return validCinemas.filter((id) => requested.includes(id)).map((id) => ({ id }));
      }
      return [];
    };
    const b = {
      where(f) { ctx.filters.push(f); return b; },
      whereIn(c, v) { ctx.whereIn.push([c, v]); return b; },
      whereNull: () => b,
      orderBy: () => b,
      forUpdate: () => b,
      limit: () => b,
      offset: () => b,
      select: () => { ctx.selected = true; return b; },
      then: (onFulfilled, onRejected) => resolveSelect().then(onFulfilled, onRejected),
      count: () => ({ first: async () => ({ total: String(users.length) }) }),
      first: async () => {
        if (table === 'users') {
          userQueries += 1;
          const idFilter = ctx.filters.find((f) => f?.id)?.id;
          if (throwAfterAuth && userQueries > 1) throw new Error('db failure');
          if (idFilter && idFilter.toLowerCase() === actorId.toLowerCase()) {
            return {
              id: actorId,
              role: actorRole,
              email: `${actorRole}@cinema.local`,
              email_verified: true,
              authorization_version: actorAuthVersion,
            };
          }
          if (targetUser !== undefined) return targetUser;
          return null;
        }
        return null;
      },
      pluck: async () => {
        if (throwAfterAuth) throw new Error('db failure');
        return assignments.map((a) => a.cinema_id);
      },
      update: async (patch) => { ctx.updates = patch; return 1; },
      insert: async (rows) => { ctx.inserts = rows; return rows; },
      delete: async () => 1,
    };
    return b;
  };
  const db = (table) => mk(table);
  db.fn = { now: () => new Date('2026-12-12T12:00:00Z') };
  db.raw = (sql) => sql;
  db.transaction = async (cb) => cb(db);
  return db;
}

describe('User & Admin User Routes unit + branch coverage (>= 8 cases)', () => {
  const adminId = '11111111-1111-4111-8111-111111111111';
  const targetId = '22222222-2222-4222-8222-222222222222';
  const cinema1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const cinema2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

  it('1. GET /api/v1/users/me returns cinemaId/cinemaIds for assigned manager/staff and strips secrets', async () => {
    const db = createAdminUserDb({
      actorId: targetId,
      actorRole: 'manager',
      assignments: [{ user_id: targetId, cinema_id: cinema1 }],
    });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', bearer({ userId: targetId, role: 'manager', cinemaId: cinema1 }));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ id: targetId, role: 'manager', cinemaId: cinema1 });
    expect(res.body.data).not.toHaveProperty('password_hash');
  });

  it('2. returns 503 AUTH_DATABASE_UNAVAILABLE on /api/v1/admin/users when DB is not configured', async () => {
    const app = createApp();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_DATABASE_UNAVAILABLE');
  });

  it('3. returns 503 ADMIN_USER_DATABASE_UNAVAILABLE when DB fails after authentication', async () => {
    const app = createApp({ database: createAdminUserDb({ throwAfterAuth: true }) });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ADMIN_USER_DATABASE_UNAVAILABLE');
  });

  it('4. lists users with cinemaIds mapped per user and clamped pagination bounds', async () => {
    const db = createAdminUserDb({
      users: [{ id: targetId, email: 'staff@cinema.local', role: 'staff', email_verified: true }],
      assignments: [{ user_id: targetId, cinema_id: cinema1 }],
    });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(app)
      .get('/api/v1/admin/users?page=-5')
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }));
    expect(res.status).toBe(200);
    expect(res.body.pagination.page).toBe(1);
    expect(res.body.data[0].cinemaIds).toEqual([cinema1]);
  });

  it('5. rejects POST /api/v1/admin/users with duplicate cinemaIds (400) and maps service CONFLICT/INVALID_CINEMA/SMTP errors', async () => {
    const db = createAdminUserDb();
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;

    const dupRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }))
      .send({ email: 's@example.com', password: 'Password1!', cinemaIds: [cinema1, cinema1] });
    expect(dupRes.status).toBe(400);

    const createStaff = vi.fn()
      .mockResolvedValueOnce({ error: 'CONFLICT' })
      .mockResolvedValueOnce({ error: 'INVALID_CINEMA' })
      .mockResolvedValueOnce({ error: 'SMTP_FAILED' })
      .mockResolvedValueOnce({ userId: randomUUID() });
    app.locals.authService = { createStaff };

    const validBody = { email: 'staff-new@example.com', password: 'Password1!', cinemaIds: [cinema1] };
    expect((await request(app).post('/api/v1/admin/users').set('Authorization', bearer({ userId: adminId, role: 'admin' })).send(validBody)).status).toBe(409);
    expect((await request(app).post('/api/v1/admin/users').set('Authorization', bearer({ userId: adminId, role: 'admin' })).send(validBody)).status).toBe(400);
    expect((await request(app).post('/api/v1/admin/users').set('Authorization', bearer({ userId: adminId, role: 'admin' })).send(validBody)).status).toBe(503);
    const created = await request(app).post('/api/v1/admin/users').set('Authorization', bearer({ userId: adminId, role: 'admin' })).send(validBody);
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('staff');
  });

  it('6. prevents self-modification (403) and rejects invalid UUID / empty PATCH body (400)', async () => {
    const app = createApp({ database: createAdminUserDb() });
    app.locals.jwtSecret = TEST_JWT_SECRET;

    const badUuid = await request(app)
      .patch('/api/v1/admin/users/not-a-uuid')
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }))
      .send({ role: 'staff' });
    expect(badUuid.status).toBe(400);

    const emptyPatch = await request(app)
      .patch(`/api/v1/admin/users/${targetId}`)
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }))
      .send({});
    expect(emptyPatch.status).toBe(400);

    const selfEdit = await request(app)
      .patch(`/api/v1/admin/users/${adminId}`)
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }))
      .send({ role: 'customer' });
    expect(selfEdit.status).toBe(403);
  });

  it('7. rejects demoting last remaining admin (400), stale admin authVersion (403), missing user (404), and nonexistent cinema (400)', async () => {
    const lastAdminDb = createAdminUserDb({
      admins: [{ id: adminId, authorization_version: 0 }],
      targetUser: { id: targetId, role: 'admin' },
    });
    const app1 = createApp({ database: lastAdminDb });
    app1.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app1).put(`/api/v1/admin/users/${targetId}`).set('Authorization', bearer({ userId: adminId, role: 'admin' })).send({ role: 'customer', cinemaIds: [] })).status).toBe(400);

    const staleAdminDb = createAdminUserDb({
      admins: [{ id: adminId, authorization_version: 5 }],
      targetUser: { id: targetId, role: 'customer' },
    });
    const app2 = createApp({ database: staleAdminDb });
    app2.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app2).put(`/api/v1/admin/users/${targetId}`).set('Authorization', bearer({ userId: adminId, role: 'admin', authVersion: 0 })).send({ role: 'staff', cinemaIds: [cinema1] })).status).toBe(403);

    const missingUserDb = createAdminUserDb({
      admins: [{ id: adminId, authorization_version: 0 }],
      targetUser: null,
    });
    const app3 = createApp({ database: missingUserDb });
    app3.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app3).put(`/api/v1/admin/users/${targetId}`).set('Authorization', bearer({ userId: adminId, role: 'admin' })).send({ role: 'customer', cinemaIds: [] })).status).toBe(404);

    const badCinemaDb = createAdminUserDb({
      admins: [{ id: adminId, authorization_version: 0 }],
      targetUser: { id: targetId, role: 'customer' },
      validCinemas: [],
    });
    const app4 = createApp({ database: badCinemaDb });
    app4.locals.jwtSecret = TEST_JWT_SECRET;
    expect((await request(app4).put(`/api/v1/admin/users/${targetId}`).set('Authorization', bearer({ userId: adminId, role: 'admin' })).send({ role: 'manager', cinemaIds: [cinema1] })).status).toBe(400);
  });

  it('8. PATCH preserves existing cinema assignments when changing role between staff and manager and clears them for customer', async () => {
    const db = createAdminUserDb({
      admins: [{ id: adminId, authorization_version: 0 }],
      targetUser: { id: targetId, role: 'staff' },
      assignments: [{ user_id: targetId, cinema_id: cinema1 }],
      validCinemas: [cinema1, cinema2],
    });
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;

    const toManager = await request(app)
      .patch(`/api/v1/admin/users/${targetId}`)
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }))
      .send({ role: 'manager' });
    expect(toManager.status).toBe(200);
    expect(toManager.body.data).toEqual({ id: targetId, role: 'manager', cinemaIds: [cinema1] });

    const toCustomer = await request(app)
      .patch(`/api/v1/admin/users/${targetId}`)
      .set('Authorization', bearer({ userId: adminId, role: 'admin' }))
      .send({ role: 'customer' });
    expect(toCustomer.status).toBe(200);
    expect(toCustomer.body.data).toEqual({ id: targetId, role: 'customer', cinemaIds: [] });
  });
});

describe('user.schema pure unit tests (no HTTP)', () => {
  const cinema1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const cinema2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

  it('U1: updateSchema accepts valid staff/manager role with unique cinemaIds', () => {
    expect(updateSchema.safeParse({ role: 'staff', cinemaIds: [cinema1, cinema2] }).success).toBe(true);
    expect(updateSchema.safeParse({ role: 'manager', cinemaIds: [cinema1] }).success).toBe(true);
    expect(updateSchema.safeParse({ role: 'customer', cinemaIds: [] }).success).toBe(true);
  });

  it('U2: updateSchema rejects case-insensitive duplicate cinemaIds and non-empty cinemaIds for customer/admin', () => {
    expect(updateSchema.safeParse({ role: 'staff', cinemaIds: [cinema1.toLowerCase(), cinema1.toUpperCase()] }).success).toBe(false);
    expect(updateSchema.safeParse({ role: 'customer', cinemaIds: [cinema1] }).success).toBe(false);
    expect(updateSchema.safeParse({ role: 'admin', cinemaIds: [cinema1] }).success).toBe(false);
  });

  it('U3: updateSchema enforces strict keys and valid role enum', () => {
    expect(updateSchema.safeParse({ role: 'superadmin', cinemaIds: [] }).success).toBe(false);
    expect(updateSchema.safeParse({ role: 'staff', cinemaIds: [], extra: true }).success).toBe(false);
  });

  it('U4: createStaffSchema validates registration constraints and rejects duplicate cinemaIds', () => {
    expect(createStaffSchema.safeParse({
      email: 'staff@cinema.local',
      password: 'Password1!',
      cinemaIds: [cinema1],
    }).success).toBe(true);
    expect(createStaffSchema.safeParse({
      email: 'staff@cinema.local',
      password: 'Password1!',
      cinemaIds: [cinema1.toLowerCase(), cinema1.toUpperCase()],
    }).success).toBe(false);
  });

  it('U5: createStaffSchema rejects weak passwords and unexpected extra properties', () => {
    expect(createStaffSchema.safeParse({
      email: 'staff@cinema.local',
      password: 'weak',
      cinemaIds: [cinema1],
    }).success).toBe(false);
    expect(createStaffSchema.safeParse({
      email: 'staff@cinema.local',
      password: 'Password1!',
      cinemaIds: [cinema1],
      role: 'admin',
    }).success).toBe(false);
  });

  it('U6: patchSchema accepts partial role or cinemaIds and rejects empty or unknown-key payloads', () => {
    expect(patchSchema.safeParse({ role: 'manager' }).success).toBe(true);
    expect(patchSchema.safeParse({ cinemaIds: [cinema1] }).success).toBe(true);
    expect(patchSchema.safeParse({}).success).toBe(false);
    expect(patchSchema.safeParse({ role: 'staff', extra: 1 }).success).toBe(false);
  });

  it('U7: userIdSchema validates strict UUID format', () => {
    expect(userIdSchema.safeParse(cinema1).success).toBe(true);
    expect(userIdSchema.safeParse('not-a-uuid').success).toBe(false);
  });

  it('U8: listQuerySchema defaults page to 1 and clamps out-of-range page numbers to 1..100000', () => {
    expect(listQuerySchema.parse({})).toEqual({ page: 1 });
    expect(listQuerySchema.parse({ page: '-5' })).toEqual({ page: 1 });
    expect(listQuerySchema.parse({ page: 'abc' })).toEqual({ page: 1 });
    expect(listQuerySchema.parse({ page: '999999' })).toEqual({ page: 100000 });
    expect(listQuerySchema.parse({ page: '4' })).toEqual({ page: 4 });
  });
});
