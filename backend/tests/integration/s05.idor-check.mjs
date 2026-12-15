import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') throw new Error('S-05 tests require cinema_test');
const db = knex({ client: 'pg', connection });

// Object-level authorization (IDOR): the caller's identity and scope come only from the verified
// token plus the database, never from ids the caller supplies in the query, headers, body or path case.
test('S-05 IDOR: identity binding, object-level writes and path-id scope', async (t) => {
  t.after(async () => db.destroy());
  const rollback = new Error('ROLLBACK_S05_IDOR_FIXTURE');
  try {
    await db.transaction(async (trx) => {
      const id = () => randomUUID();
      const [alice, bob, manager, staff, ghost] = [id(), id(), id(), id(), id()];
      const [own, foreign, movie, ownRoom, foreignRoom, ownShow, foreignShow] = [id(), id(), id(), id(), id(), id(), id()];
      await trx('users').insert([
        { id: alice, email: `${alice}@example.test`, password_hash: 'secret-hash-canary', email_verified: true, role: 'customer' },
        { id: bob, email: `${bob}@example.test`, password_hash: 'secret-hash-canary', email_verified: true, role: 'customer' },
        { id: manager, email: `${manager}@example.test`, password_hash: 'test', email_verified: true, role: 'manager' },
        { id: staff, email: `${staff}@example.test`, password_hash: 'test', email_verified: true, role: 'staff' },
      ]);
      await trx('cinemas').insert([{ id: own, name: 'S05 own' }, { id: foreign, name: 'S05 foreign' }]);
      await trx('staff_assignments').insert([
        { user_id: manager, cinema_id: own, role: 'manager' },
        { user_id: staff, cinema_id: own, role: 'staff' },
      ]);
      await trx('rooms').insert([{ id: ownRoom, cinema_id: own, name: 'Own room' }, { id: foreignRoom, cinema_id: foreign, name: 'Foreign room' }]);
      await trx('movies').insert({ id: movie, title: 'S05 movie', duration_minutes: 100 });
      await trx('showtimes').insert([
        { id: ownShow, movie_id: movie, room_id: ownRoom, starts_at: '2030-08-10T10:00:00Z', ends_at: '2030-08-10T11:40:00Z' },
        { id: foreignShow, movie_id: movie, room_id: foreignRoom, starts_at: '2030-08-10T10:00:00Z', ends_at: '2030-08-10T11:40:00Z' },
      ]);
      const app = createApp({ database: trx });
      app.locals.jwtSecret = TEST_JWT_SECRET;
      const as = (userId, role) => bearer({ userId, role });

      // 1. /users/me always answers for the token's user, whatever ids the caller injects.
      const me = (token, build = (r) => r) => build(request(app).get('/api/v1/users/me')).set('Authorization', token);
      const a = await me(as(alice, 'customer'));
      const b = await me(as(bob, 'customer'));
      assert.equal(a.body.data.id, alice);
      assert.equal(b.body.data.id, bob);
      const injected = await me(as(alice, 'customer'), (r) => r
        .query({ id: bob, userId: bob, user_id: bob, email: `${bob}@example.test`, role: 'admin' })
        .set('X-User-Id', bob).set('X-User-Role', 'admin').set('X-Cinema-Id', foreign));
      assert.equal(injected.status, 200);
      assert.equal(injected.body.data.id, alice, 'injected ids must not change the profile owner');
      assert.equal(injected.body.data.role, 'customer');
      assert.ok(!JSON.stringify(injected.body).includes('secret-hash-canary'), 'profile never exposes password_hash');
      assert.equal(injected.headers['cache-control'], 'no-store');

      const patch = (body) => request(app).patch('/api/v1/users/me').query({ id: bob })
        .set('Authorization', as(alice, 'customer')).send(body);
      for (const invalid of [{}, { id: bob }, { role: 'admin' }, { cinemaIds: [foreign] },
        { emailVerified: true }, { email: 'x@example.invalid' }, { password: 'x' }, { phone: 'abc' }]) {
        assert.equal((await patch(invalid)).status, 400);
      }
      const saved = await patch({ fullName: '  Hà An  ', phone: '0900000000' });
      assert.equal(saved.status, 200);
      assert.equal(saved.headers['cache-control'], 'no-store');
      assert.equal(saved.body.data.id, alice);
      assert.equal(saved.body.data.fullName, 'Hà An');
      assert.ok(saved.body.data.createdAt);
      assert.equal(saved.body.data.password_hash, undefined);
      assert.equal((await me(as(bob, 'customer'))).body.data.phone, null);
      assert.equal((await me(as(alice, 'customer'))).body.data.phone, '0900000000');
      assert.equal((await patch({ phone: null })).body.data.fullName, 'Hà An');
      assert.equal((await me(as(alice, 'customer'))).body.data.phone, null);

      // 2. A token whose role differs from the database is rejected (auth.middleware.js compares on every request).
      assert.equal((await request(app).get('/api/v1/admin/users').set('Authorization', as(alice, 'admin'))).status, 401, 'forged admin claim');
      assert.equal((await request(app).get('/api/v1/admin/users').set('Authorization', as(alice, 'manager'))).status, 401, 'forged manager claim');
      assert.equal((await request(app).get('/api/v1/admin/users').set('Authorization', as(alice, 'customer'))).status, 403, 'real customer role');
      // A token for a user that no longer exists is rejected, not served.
      assert.equal((await me(as(ghost, 'customer'))).status, 401);

      // 3. Manager/Staff of a cinema still cannot mutate that cinema's objects (Admin-only), and nothing changes.
      const writes = [
        ['patch', `/api/v1/cinemas/${own}`, { name: 'hacked' }],
        ['delete', `/api/v1/cinemas/${own}`],
        ['post', `/api/v1/cinemas/${own}/rooms`, { name: 'extra' }],
        ['patch', `/api/v1/rooms/${ownRoom}`, { name: 'hacked' }],
        ['delete', `/api/v1/rooms/${ownRoom}`],
        ['put', `/api/v1/rooms/${ownRoom}/seats`, { seats: [{ rowLabel: 'Z', seatNumber: 1 }] }],
        ['post', `/api/v1/rooms/${ownRoom}/seats`, { seats: [{ rowLabel: 'Z', seatNumber: 1 }] }],
      ];
      for (const [who, token] of [['manager', as(manager, 'manager')], ['staff', as(staff, 'staff')], ['customer', as(alice, 'customer')]]) {
        for (const [method, url, body] of writes) {
          const res = await request(app)[method](url).set('Authorization', token).send(body);
          assert.equal(res.status, 403, `${who} ${method.toUpperCase()} ${url}`);
        }
      }
      assert.equal((await trx('cinemas').where({ id: own }).first()).name, 'S05 own');
      assert.equal((await trx('rooms').where({ id: ownRoom }).first()).name, 'Own room');
      assert.equal((await trx('rooms').where({ cinema_id: own })).length, 1);
      assert.equal((await trx('seats').where({ room_id: ownRoom })).length, 0);

      // 4. Scope cannot be bypassed by changing the case of a foreign id in the path or query.
      const managerToken = as(manager, 'manager');
      for (const showtimeId of [foreignShow, foreignShow.toUpperCase()]) {
        const res = await request(app).patch(`/api/v1/showtimes/${showtimeId}`).set('Authorization', managerToken).send({ cleaningBufferMinutes: 20 });
        assert.equal(res.status, 403, `PATCH showtime ${showtimeId}`);
      }
      for (const cinemaId of [foreign, foreign.toUpperCase()]) {
        const res = await request(app).get(`/api/v1/reports/revenue?cinemaId=${cinemaId}`).set('Authorization', managerToken);
        assert.equal(res.status, 403, `report for ${cinemaId}`);
      }
      assert.equal((await request(app).patch(`/api/v1/showtimes/${ownShow}`).set('Authorization', managerToken).send({ cleaningBufferMinutes: 20 })).status, 200);
      assert.equal((await trx('showtimes').where({ id: foreignShow }).first()).cleaning_buffer_minutes, 15);

      // 5. Moving an owned showtime into a foreign room is refused (cannot pull objects across scopes).
      assert.equal((await request(app).patch(`/api/v1/showtimes/${ownShow}`).set('Authorization', managerToken).send({ roomId: foreignRoom })).status, 403);
      assert.equal((await trx('showtimes').where({ id: ownShow }).first()).room_id, ownRoom);

      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
