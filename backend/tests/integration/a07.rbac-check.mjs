import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { scryptSync } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { ReportService } from '../../src/modules/report/report.service.js';
import { authenticate } from '../../src/middleware/auth.middleware.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') throw new Error('A-07 tests require cinema_test');
const db = knex({ client: 'pg', connection });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;
const scopeApp = express();
scopeApp.locals.db = db;
scopeApp.locals.jwtSecret = TEST_JWT_SECRET;
scopeApp.get('/test-scope', authenticate, (req, res) => res.json(req.user));
let reportCinema;
app.set('reportService', new ReportService({ getRevenueData: async ({ cinemaIds }) => { reportCinema = cinemaIds?.[0]; return []; } }));

test('A-07 assignments, forged scopes and revoked roles', async (t) => {
  const admin = 'abcdefab-cdef-4abc-8def-abcdefabcdef', manager = randomUUID(), customer = randomUUID(), secondAdmin = randomUUID();
  const a = randomUUID(), b = randomUUID(), foreign = randomUUID();
  const room = randomUUID(), movie = randomUUID();
  const staffEmail = `${randomUUID()}@example.test`;
  let verificationCode;
  t.after(async () => {
    await db('users').where({ email: staffEmail }).delete();
    await db('users').whereIn('id', [admin, manager, customer, secondAdmin]).delete();
    const showtimes = await db('showtimes').where({ room_id: room }).select('id');
    await db('prices').whereIn('showtime_id', showtimes.map((item) => item.id)).delete();
    await db('showtime_seats').whereIn('showtime_id', showtimes.map((item) => item.id)).delete();
    await db('showtimes').where({ room_id: room }).delete();
    await db('rooms').where({ id: room }).delete();
    await db('movies').where({ id: movie }).delete();
    await db('cinemas').whereIn('id', [a, b, foreign]).delete();
    await db.destroy();
  });
  await db('users').insert([admin, manager, customer].map((id, index) => ({ id, email: `${id}@example.test`, password_hash: 'test', email_verified: true, role: ['admin', 'manager', 'customer'][index] })));
  await db('cinemas').insert([a, b, foreign].map((id) => ({ id, name: `A07 ${id}` })));
  await db('rooms').insert({ id: room, cinema_id: foreign, name: 'A07 room' });
  await db('movies').insert({ id: movie, title: 'A07 movie', duration_minutes: 100 });
  const adminToken = bearer({ userId: admin, role: 'admin' });
  const managerToken = bearer({ userId: manager, role: 'manager', cinemaId: foreign });
  const customerToken = bearer({ userId: customer, role: 'customer' });
  const api = '/api/v1/admin/users';
  const unassignedProfile = await request(app).get('/api/v1/users/me').set('Authorization', managerToken);
  assert.equal(unassignedProfile.body.data.cinemaId, null);
  assert.deepEqual(unassignedProfile.body.data.cinemaIds, []);
  assert.equal((await request(app).put(`${api}/${admin.toUpperCase()}`).set('Authorization', adminToken).send({ role: 'customer', cinemaIds: [] })).status, 403);
  assert.equal((await db('users').where({ id: admin }).first('role')).role, 'admin');
  const deniedUsers = await request(app).get(api).set('Authorization', customerToken);
  assert.equal(deniedUsers.status, 403);
  assert.equal(deniedUsers.headers['cache-control'], 'no-store');
  app.locals.authService = createAuthService(db, { jwtSecret: TEST_JWT_SECRET });
  assert.equal((await request(app).post(api).set('Authorization', adminToken).send({ email: staffEmail, password: 'Password1', cinemaIds: [a] })).status, 503);
  assert.equal(await db('users').where({ email: staffEmail }).first(), undefined);
  app.locals.authService = createAuthService(db, { jwtSecret: TEST_JWT_SECRET, sendVerificationCode: async ({ code }) => { verificationCode = code; } });
  const staffInput = { email: staffEmail, password: 'Password1', cinemaIds: [a, b] };
  assert.equal((await request(app).post(api).set('Authorization', customerToken).send(staffInput)).status, 403);
  const createdStaff = await request(app).post(api).set('Authorization', adminToken).send(staffInput);
  assert.equal(createdStaff.status, 201);
  assert.equal(createdStaff.body.data.emailVerified, false);
  assert.equal((await app.locals.authService.login(staffInput)).error, 'EMAIL_NOT_VERIFIED');
  assert.deepEqual(new Set((await db('staff_assignments').where({ user_id: createdStaff.body.data.userId }).pluck('cinema_id'))), new Set([a, b]));
  assert.equal((await request(app).post(api).set('Authorization', adminToken).send(staffInput)).status, 409);
  assert.equal((await app.locals.authService.verifyEmail({ email: staffEmail, code: verificationCode, password: staffInput.password })).emailVerified, true);
  assert.ok((await app.locals.authService.login(staffInput)).refreshToken);

  assert.equal((await request(app).put(`${api}/${manager}`).set('Authorization', adminToken).send({ role: 'manager', cinemaIds: [a, b] })).status, 200);
  const list = await request(app).get(api).set('Authorization', adminToken);
  assert.deepEqual(new Set(list.body.data.find((row) => row.id === manager).cinemaIds), new Set([a, b]));
  const scope = await request(scopeApp).get('/test-scope').set('Authorization', managerToken);
  assert.equal(scope.body.cinemaId, null);
  assert.deepEqual(new Set(scope.body.cinemaIds), new Set([a, b]));
  const multiProfile = await request(app).get('/api/v1/users/me').set('Authorization', managerToken);
  assert.equal(multiProfile.headers['cache-control'], 'no-store');
  assert.equal(multiProfile.body.data.cinemaId, null);
  assert.deepEqual(new Set(multiProfile.body.data.cinemaIds), new Set([a, b]));
  assert.equal((await request(app).get(`/api/v1/reports/revenue?cinemaId=${b}`).set('Authorization', managerToken)).status, 200);
  assert.equal(reportCinema, b);
  assert.equal((await request(app).get(`/api/v1/reports/revenue?cinemaId=${foreign}`).set('Authorization', managerToken).set('X-Cinema-Id', foreign)).status, 403);
  const showtime = { movieId: movie, roomId: room, startsAt: '2030-07-10T10:00:00+07:00', cleaningBufferMinutes: 15, prices: [{ seatType: 'standard', amountVnd: 90000 }] };
  assert.equal((await request(app).post('/api/v1/showtimes').set('Authorization', managerToken).send(showtime)).status, 403);
  assert.equal((await request(app).post('/api/v1/showtimes').set('Authorization', customerToken).send(showtime)).status, 403);
  await db('rooms').where({ id: room }).update({ cinema_id: b });
  assert.equal((await request(app).post('/api/v1/showtimes').set('Authorization', managerToken).send(showtime)).status, 201);
  assert.equal((await request(app).put(`${api}/${manager}`).set('Authorization', adminToken).send({ role: 'manager', cinemaIds: [a] })).status, 200);
  assert.equal((await request(scopeApp).get('/test-scope').set('Authorization', managerToken)).body.cinemaId, a);
  assert.equal((await request(app).get('/api/v1/users/me').set('Authorization', managerToken)).body.data.cinemaId, a);
  assert.equal((await request(app).get(`/api/v1/reports/revenue?cinemaId=${b}`).set('Authorization', managerToken)).status, 403);
  const password = 'Password1';
  const salt = 'a07-test-salt';
  await db('users').where({ id: manager }).update({ password_hash: `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}` });
  const authService = createAuthService(db, { jwtSecret: TEST_JWT_SECRET });
  const session = await authService.login({ email: `${manager}@example.test`, password });
  assert.ok(session.refreshToken);
  assert.equal((await request(app).patch(`${api}/${manager}`).set('Authorization', adminToken).send({ cinemaIds: [a, b] })).status, 200);
  const unchangedRole = await authService.refresh({ refreshToken: session.refreshToken, userId: manager });
  assert.ok(unchangedRole.refreshToken);
  assert.equal((await request(app).patch(`${api}/${manager}`).set('Authorization', adminToken).send({ role: 'customer' })).status, 200);
  assert.equal((await request(app).get('/api/v1/reports/revenue').set('Authorization', managerToken)).status, 401);
  const refreshed = await authService.refresh({ refreshToken: unchangedRole.refreshToken, userId: manager });
  assert.deepEqual(refreshed, { error: 'UNAUTHORIZED' });
  const customerSession = await authService.login({ email: `${manager}@example.test`, password });
  assert.ok(customerSession.refreshToken);
  assert.equal((await request(app).put(`${api}/${manager}`).set('Authorization', adminToken).send({ role: 'manager', cinemaIds: [a] })).status, 200);
  assert.equal((await request(app).get('/api/v1/reports/revenue').set('Authorization', managerToken)).status, 401);
  assert.equal((await request(app).get('/api/v1/reports/revenue').set('Authorization', `Bearer ${session.accessToken}`)).status, 401);
  assert.deepEqual(await authService.refresh({ refreshToken: customerSession.refreshToken, userId: manager }), { error: 'UNAUTHORIZED' });
  const newSession = await authService.login({ email: `${manager}@example.test`, password });
  assert.ok(newSession.refreshToken);
  assert.equal((await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${newSession.accessToken}`)).body.data.role, 'manager');
  const [roleChange, racingRefresh] = await Promise.all([
    request(app).patch(`${api}/${manager}`).set('Authorization', adminToken).send({ role: 'staff' }),
    authService.refresh({ refreshToken: newSession.refreshToken, userId: manager }),
  ]);
  assert.equal(roleChange.status, 200);
  if (racingRefresh.refreshToken) {
    assert.deepEqual(await authService.refresh({ refreshToken: racingRefresh.refreshToken, userId: manager }), { error: 'UNAUTHORIZED' });
  } else {
    assert.equal(racingRefresh.error, 'UNAUTHORIZED');
  }

  assert.equal((await request(app).put(`${api}/${admin}`).set('Authorization', adminToken).send({ role: 'customer', cinemaIds: [] })).status, 403);
  assert.equal((await request(app).put(`${api}/${manager}`).set('Authorization', adminToken).send({ role: 'staff', cinemaIds: [randomUUID()] })).status, 400);
  await db('users').insert({ id: secondAdmin, email: `${secondAdmin}@example.test`, password_hash: 'test', email_verified: true, role: 'admin' });
  const secondAdminToken = bearer({ userId: secondAdmin, role: 'admin' });
  const concurrent = await Promise.all([
    request(app).put(`${api}/${secondAdmin}`).set('Authorization', adminToken).send({ role: 'customer', cinemaIds: [] }),
    request(app).put(`${api}/${admin}`).set('Authorization', secondAdminToken).send({ role: 'customer', cinemaIds: [] }),
  ]);
  // The losing request may reach authentication after the winning demotion commits
  // (401 stale JWT), or reach the locked authorization check first (403).
  // Require exactly one success, the correct denial code, and the same final state.
  const winners = concurrent.map((response, index) => response.status === 200 ? index : -1).filter((index) => index !== -1);
  assert.equal(winners.length, 1, 'Exactly one concurrent admin demotion may succeed');
  const winner = winners[0];
  const loser = 1 - winner;
  const denied = concurrent[loser];
  assert.ok([401, 403].includes(denied.status), 'The other admin must be denied');
  assert.equal(denied.body.error.code, denied.status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN_ROLE');
  const actors = [admin, secondAdmin];
  const tokens = [adminToken, secondAdminToken];
  const survivingAdmin = await db('users').where({ id: actors[winner] }).first('role', 'authorization_version');
  const demotedAdmin = await db('users').where({ id: actors[loser] }).first('role', 'authorization_version');
  assert.equal(survivingAdmin.role, 'admin');
  assert.equal(survivingAdmin.authorization_version, 0);
  assert.equal(demotedAdmin.role, 'customer');
  assert.equal(demotedAdmin.authorization_version, 1);
  assert.equal(Number((await db('users').whereIn('id', actors).where({ role: 'admin' }).count('* as count').first()).count), 1);
  const stale = await request(app).get(api).set('Authorization', tokens[loser]);
  assert.equal(stale.status, 401);
  assert.equal(stale.body.error.code, 'UNAUTHORIZED');
  assert.equal((await request(app).get(api).set('Authorization', tokens[winner])).status, 200);
});
