/**
 * B-12 (#168): Seed-specific PostgreSQL 17 + real Core HTTP API acceptance suite.
 * Runs inside isolated scratch PostgreSQL schemas within `cinema_test` so it never collides
 * with or pollutes other integration suites in `npm run test:integration`.
 *
 * Usage:
 *   TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/b12.seed-acceptance-check.mjs
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { runControlledUpgrade } from '../../scripts/b12-upgrade-catalog.mjs';
import { runScheduleRefresh } from '../../scripts/b12-refresh-schedule.mjs';
import {
  DEMO_ACCOUNTS_SPEC,
  provisionDemoAccounts,
} from '../../scripts/b12-provision-demo-accounts.mjs';

const require = createRequire(import.meta.url);
const { seedCatalog } = require('../../db/catalog-seeds.cjs');
const seed00 = require('../../db/seeds/00_demo_catalog.cjs');
const {
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
  B12_CINEMAS,
  B12_ROOMS,
  B12_SEATS,
  addDaysToDateString,
  resolveVietnamToday,
} = require('../../db/b12-dataset.cjs');

const connection = process.env.TEST_DATABASE_URL;
if (!connection) {
  throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
}
const parsedUrl = new URL(connection);
if (decodeURIComponent(parsedUrl.pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to run B-12 integration suite against a database other than cinema_test');
}

const migrationsDir = fileURLToPath(new URL('../../db/migrations', import.meta.url));
const adminDb = knex({ client: 'pg', connection, pool: { min: 0, max: 2 } });

async function withScratchSchema(fn) {
  const schema = `b12_qa_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  await adminDb.raw('CREATE SCHEMA ??', [schema]);
  const db = knex({
    client: 'pg',
    connection,
    searchPath: [schema, 'public'],
    pool: { min: 0, max: 6 },
    migrations: { directory: migrationsDir, loadExtensions: ['.cjs'], schemaName: schema },
  });
  try {
    await db.migrate.latest();
    return await fn(db, schema);
  } finally {
    await db.destroy();
    await adminDb.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
  }
}

async function snapshotTables(db) {
  const tables = ['cinemas', 'rooms', 'movies', 'showtimes', 'seats', 'prices', 'showtime_seats', 'products', 'bookings'];
  const state = {};
  for (const table of tables) {
    state[table] = await db(table).select('*').orderBy('id');
  }
  return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

test.after(async () => {
  await adminDb.destroy();
});

test('B-12: fresh PG17 seed, integrity invariants, 2x idempotent rerun snapshot, rollback, real API, and A-16 demo accounts', async () => {
  await withScratchSchema(async (db) => {
    // 1. Fresh seedCatalog(db)
    await seedCatalog(db);

    const countOf = async (table) => Number((await db(table).count({ c: '*' }).first()).c);
    assert.equal(await countOf('movies'), 25, 'Expected 24 B-12 quality movies + 1 legacy Phim demo');
    assert.equal(await countOf('cinemas'), 5, 'Expected 4 CineNova cinemas + 1 legacy Rạp mẫu A');
    assert.equal(await countOf('rooms'), 9, 'Expected 8 B-12 rooms + 1 legacy Phòng 1');
    assert.equal(await countOf('seats'), 454, 'Expected 448 B-12 seats + 6 legacy seats');
    assert.equal(await countOf('showtimes'), 105, 'Expected 104 B-12 showtimes + 1 legacy draft showtime');
    assert.equal(await countOf('prices'), 312, 'Expected 104 * 3 VND price rows');
    assert.equal(await countOf('products'), 8, 'Expected 2 legacy + 6 B-12 active combos');
    assert.equal(await countOf('users'), 0, 'Public catalog seed must not insert users/credentials');

    // 2. Verify couple-seat bidirectional symmetry & full showtime_seats inventory for every B-12 showtime
    const badCouples = await db.raw(`
      SELECT s1.id
      FROM seats s1
      LEFT JOIN seats s2 ON s2.id = s1.couple_pair_id
      WHERE s1.seat_type = 'couple'
        AND (s1.couple_pair_id IS NULL OR s2.id IS NULL OR s2.seat_type <> 'couple' OR s2.couple_pair_id <> s1.id)
    `);
    assert.equal(badCouples.rows.length, 0, 'All couple seats must be bidirectionally paired');

    const b12RoomIds = B12_ROOMS.map((r) => r.id);
    const inventoryCheck = await db.raw(`
      SELECT st.id,
        (SELECT count(*) FROM seats s WHERE s.room_id = st.room_id) AS room_seats,
        (SELECT count(*) FROM showtime_seats ss WHERE ss.showtime_id = st.id) AS st_seats,
        (SELECT count(*) FROM prices p WHERE p.showtime_id = st.id) AS price_rows
      FROM showtimes st
      WHERE st.room_id = ANY(?)
    `, [b12RoomIds]);
    assert.equal(inventoryCheck.rows.length, 104);
    for (const row of inventoryCheck.rows) {
      assert.equal(Number(row.st_seats), Number(row.room_seats), `showtime ${row.id} seat inventory mismatch`);
      assert.equal(Number(row.price_rows), 3, `showtime ${row.id} missing 3 seat-type prices`);
    }

    // Zero room overlaps respecting duration + cleaning buffer
    const overlaps = await db.raw(`
      SELECT a.id AS a_id, b.id AS b_id
      FROM showtimes a
      JOIN showtimes b ON a.room_id = b.room_id AND a.id < b.id
      WHERE a.status <> 'cancelled' AND b.status <> 'cancelled'
        AND a.starts_at < (b.ends_at + (b.cleaning_buffer_minutes || ' minutes')::interval)
        AND b.starts_at < (a.ends_at + (a.cleaning_buffer_minutes || ' minutes')::interval)
    `);
    assert.equal(overlaps.rows.length, 0, 'Showtimes in the same room must never overlap including cleaning buffer');

    // 3. Simulate Admin edit + active booking/seat hold -> 2x seedCatalog rerun MUST keep SHA-256 snapshot identical
    const editedMovieId = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
    await db('movies').where({ id: editedMovieId }).update({ title: 'Admin Edited Demo Movie' });
    const sampleShowtime = await db('showtimes').whereIn('room_id', b12RoomIds).andWhere('status', 'on_sale').first();
    const sampleSeat = await db('showtime_seats').where({ showtime_id: sampleShowtime.id }).first();
    const bookingId = randomUUID();
    await db('bookings').insert({
      id: bookingId,
      showtime_id: sampleShowtime.id,
      reference_code: `B12-QA-${randomUUID().slice(0, 8)}`,
      guest_email: 'b12-rerun@example.invalid',
      status: 'pending',
      total_amount_vnd: 85000,
    });
    await db('showtime_seats').where({ id: sampleSeat.id }).update({
      status: 'held',
      held_by_booking_id: bookingId,
      hold_expires_at: new Date(Date.now() + 600_000),
    });

    const beforeSnapshot = await snapshotTables(db);
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), beforeSnapshot, 'seedCatalog rerun #1 mutated existing data');
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), beforeSnapshot, 'seedCatalog rerun #2 mutated existing data');

    // 3b. Aging showtimes (completed) + Admin-added early showtime in a B-12 room must NOT trigger shifted duplicate burst on rerun
    const adminEarlyShowtimeId = randomUUID();
    const todayStr = resolveVietnamToday();
    await db('showtimes').insert({
      id: adminEarlyShowtimeId,
      movie_id: '11111111-1111-4111-8111-111111111111',
      room_id: B12_ROOMS[0].id,
      starts_at: `${todayStr}T08:00:00+07:00`,
      ends_at: `${todayStr}T10:11:00+07:00`,
      cleaning_buffer_minutes: 15,
      status: 'on_sale',
    });
    const afterAdminInsertSnapshot = await snapshotTables(db);
    await seedCatalog(db);
    assert.equal(
      await snapshotTables(db),
      afterAdminInsertSnapshot,
      'seedCatalog rerun after Admin-added early showtime must not shift schedule or insert duplicates',
    );
    await db('showtimes').where({ id: adminEarlyShowtimeId }).del();

    // 4. Controlled schedule refresh adds new future occurrences without touching existing bookings/showtimes
    const refreshFrom = addDaysToDateString(resolveVietnamToday(), 14);
    const dryRefresh = await runScheduleRefresh(db, { fromDate: refreshFrom, days: 2, apply: false });
    assert.ok(dryRefresh.insertedShowtimes > 0);
    assert.equal(await snapshotTables(db), beforeSnapshot, 'dry-run refresh must not mutate DB');
    await assert.rejects(
      runScheduleRefresh(db, { fromDate: refreshFrom, days: 2, apply: true }),
      /--confirm/,
      'runScheduleRefresh apply without confirm must reject',
    );
    const appliedRefresh = await runScheduleRefresh(db, { fromDate: refreshFrom, days: 2, apply: true, confirm: true });
    assert.equal(appliedRefresh.insertedShowtimes, dryRefresh.insertedShowtimes);
    assert.equal(await countOf('showtimes'), 105 + appliedRefresh.insertedShowtimes);

    // 4b. Admin unpairs a couple seat in a B-12 room -> seedCatalog rerun and controlled upgrade NEVER restore edited pairing
    const targetCoupleSeat = await db('seats')
      .where({ room_id: B12_ROOMS[0].id, seat_type: 'couple' })
      .whereNotNull('couple_pair_id')
      .first();
    assert.ok(targetCoupleSeat);
    const partnerId = targetCoupleSeat.couple_pair_id;
    await db('seats').whereIn('id', [targetCoupleSeat.id, partnerId]).update({ couple_pair_id: null });
    const afterSeatEditSnapshot = await snapshotTables(db);
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), afterSeatEditSnapshot, 'seedCatalog rerun must not restore unpaired couple seats');
    await runControlledUpgrade(db, { apply: true, confirm: true });
    assert.equal(await snapshotTables(db), afterSeatEditSnapshot, 'runControlledUpgrade must not restore unpaired couple seats');
    // Restore original pair so downstream seat-map checks observe valid couple pairs
    await db('seats').where({ id: targetCoupleSeat.id }).update({ couple_pair_id: partnerId });
    await db('seats').where({ id: partnerId }).update({ couple_pair_id: targetCoupleSeat.id });

    // 5. Real Core HTTP API checks (catalog, filters, search, showtimes draft exclusion, seat map, combos)
    const jwtSecret = randomBytes(32).toString('hex');
    const passwordPepper = randomBytes(32).toString('hex');
    const prevEnv = {
      AUTH_JWT_SECRET: process.env.AUTH_JWT_SECRET,
      AUTH_PASSWORD_PEPPER: process.env.AUTH_PASSWORD_PEPPER,
      AUTH_PASSWORD_HASH_READ: process.env.AUTH_PASSWORD_HASH_READ,
      AUTH_PASSWORD_HASH_WRITE: process.env.AUTH_PASSWORD_HASH_WRITE,
      FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN,
    };
    process.env.AUTH_JWT_SECRET = jwtSecret;
    process.env.AUTH_PASSWORD_PEPPER = passwordPepper;
    process.env.AUTH_PASSWORD_HASH_READ = 'dual';
    process.env.AUTH_PASSWORD_HASH_WRITE = 'bcrypt';
    process.env.FRONTEND_ORIGIN = 'http://localhost:5173';

    try {
      const app = createApp({ database: db });

      const moviesPage1 = await request(app).get('/api/v1/movies?page=1&limit=10');
      assert.equal(moviesPage1.status, 200);
      assert.equal(moviesPage1.body.data.length, 10);
      assert.equal(moviesPage1.body.pagination.total, 25);

      const imaxMovies = await request(app).get('/api/v1/movies?format=IMAX&status=now_showing');
      assert.equal(imaxMovies.status, 200);
      assert.ok(imaxMovies.body.data.length >= 3);
      assert.ok(imaxMovies.body.data.every((m) => m.format === 'IMAX' && m.status === 'now_showing'));

      const searchRes = await request(app).get('/api/v1/movies/search?q=Ph%E1%BB%91%20C%E1%BA%A3ng');
      assert.equal(searchRes.status, 200);
      assert.ok(searchRes.body.data.some((m) => m.title.includes('Phố Cảng')));

      const sgCinemaId = B12_CINEMAS[0].id;
      const hnCinemaId = B12_CINEMAS[2].id;
      const filteredByCinema = await request(app).get(`/api/v1/movies?cinemaId=${sgCinemaId}`);
      assert.equal(filteredByCinema.status, 200);
      assert.ok(filteredByCinema.body.data.length >= 4, '#115 cinemaId filter must return CineNova SG movies');

      const publicShowtimes = await request(app).get('/api/v1/showtimes');
      assert.equal(publicShowtimes.status, 200);
      assert.ok(publicShowtimes.body.data.length >= 96);
      assert.ok(publicShowtimes.body.data.every((s) => s.status === 'on_sale'), 'Public showtimes must exclude draft');

      const seatMapRes = await request(app).get(`/api/v1/showtimes/${sampleShowtime.id}/seats`);
      assert.equal(seatMapRes.status, 200);
      const seatTypes = new Set(seatMapRes.body.data.map((s) => s.seatType));
      assert.deepEqual([...seatTypes].sort(), ['couple', 'standard', 'vip']);
      assert.ok(seatMapRes.body.data.every((s) => Number.isInteger(s.amountVnd) && s.amountVnd > 0));

      const productsRes = await request(app).get('/api/v1/products');
      assert.equal(productsRes.status, 200);
      assert.equal(productsRes.body.data.length, 8);

      // 6. Opt-in A-16 demo account provisioning + real login + two-cinema Manager RBAC scope check
      const ephemeralPasswords = new Map(
        DEMO_ACCOUNTS_SPEC.map((spec, idx) => [spec.key, `B12TestPass${idx}A!`]),
      );
      const provSummary = await provisionDemoAccounts(db, {
        passwords: ephemeralPasswords,
        hashSettings: { pepper: passwordPepper, read: 'dual', write: 'bcrypt' },
      });
      assert.equal(provSummary.createdUsers, 6);
      assert.equal(provSummary.createdAssignments, 5);

      // Idempotent rerun creates 0 duplicates
      const provRerun = await provisionDemoAccounts(db, {
        passwords: ephemeralPasswords,
        hashSettings: { pepper: passwordPepper, read: 'dual', write: 'bcrypt' },
      });
      assert.equal(provRerun.createdUsers, 0);
      assert.equal(provRerun.existingUsers, 6);

      // Existing account with unexpected extra cinema scope must fail closed without adding assignments
      const staffSgSpec = DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'staff_sg');
      await db('staff_assignments').insert({
        user_id: staffSgSpec.id,
        cinema_id: hnCinemaId,
        role: 'staff',
      });
      await assert.rejects(
        provisionDemoAccounts(db, {
          passwords: ephemeralPasswords,
          hashSettings: { pepper: passwordPepper, read: 'dual', write: 'bcrypt' },
        }),
        /cinema scope/i,
      );
      await db('staff_assignments').where({ user_id: staffSgSpec.id, cinema_id: hnCinemaId }).del();

      // Login as manager_sg (assigned SG + TD) and attempt to edit price on HN showtime -> 403 FORBIDDEN_CINEMA_SCOPE
      const mgrSgSpec = DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'manager_sg');
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', 'http://localhost:5173')
        .send({ email: mgrSgSpec.email, password: ephemeralPasswords.get('manager_sg') });
      assert.equal(loginRes.status, 200);
      const mgrSgToken = loginRes.body.data.accessToken;

      const hnRoom = B12_ROOMS.find((r) => r.cinema_id === hnCinemaId);
      const hnShowtime = await db('showtimes').where({ room_id: hnRoom.id, status: 'on_sale' }).first();
      const hnPrice = await db('prices').where({ showtime_id: hnShowtime.id }).first();
      const crossCinemaUpdate = await request(app)
        .patch(`/api/v1/prices/${hnPrice.id}`)
        .set('Authorization', `Bearer ${mgrSgToken}`)
        .send({ amountVnd: 99000 });
      assert.equal(crossCinemaUpdate.status, 403);
      assert.equal(crossCinemaUpdate.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

test('B-12: controlled staging v1->v2 upgrade preserves Admin edits & bookings, and rolls back cleanly on error', async () => {
  await withScratchSchema(async (db) => {
    // Seed old v1 6-movie baseline (00_demo_catalog + old v1 Unsplash/demo_* URLs)
    await seed00.seed(db);
    for (const movie of LEGACY_UPGRADED_MOVIES) {
      const v1 = LEGACY_V1_MOVIE_FINGERPRINTS[movie.id];
      await db('movies').insert({
        id: movie.id,
        title: movie.title,
        duration_minutes: movie.duration_minutes,
        poster_url: v1.poster_url,
        description: movie.description,
        genre: movie.genre,
        director: movie.director,
        cast: movie.cast,
        release_date: movie.release_date,
        rating: movie.rating,
        format: movie.format,
        language: movie.language,
        trailer_url: v1.trailer_url,
        status: movie.status,
      });
    }

    // Simulate Admin editing movie #1 poster + title, plus an existing booking on legacy draft showtime
    const editedId = LEGACY_UPGRADED_MOVIES[0].id;
    const customPoster = 'https://cdn.example.invalid/custom-mai-poster.webp';
    await db('movies').where({ id: editedId }).update({
      title: 'Mai (Bản Đặc Biệt Admin Sửa)',
      poster_url: customPoster,
    });
    const legacyBookingId = randomUUID();
    await db('bookings').insert({
      id: legacyBookingId,
      showtime_id: 'dddddddd-dddd-4ddd-dddd-dddddddddddd',
      reference_code: `V1-BK-${randomUUID().slice(0, 8)}`,
      guest_email: 'legacy-booking@example.invalid',
      status: 'confirmed',
      total_amount_vnd: 120000,
    });

    // 1. Dry-run must leave DB untouched and accurately classify 5 updates (1 partial + 4 full) and 1 Admin-modified field
    const beforeDryRun = await snapshotTables(db);
    const dryReport = await runControlledUpgrade(db, { apply: false });
    assert.equal(await snapshotTables(db), beforeDryRun, 'Dry-run must not mutate DB');
    assert.equal(dryReport.mode, 'dry-run');
    assert.equal(dryReport.updatedLegacyMovies.length, 5);
    assert.deepEqual(dryReport.skippedAdminModified, [{ id: editedId, fields: ['poster_url'] }]);
    assert.equal(dryReport.inserted.newMovies, 19);
    assert.equal(dryReport.inserted.cinemas, 4);
    assert.equal(dryReport.inserted.seats, B12_SEATS.length);

    // 2. Apply upgrade -> preserves Admin-edited title/poster & existing booking, upgrades unmodified v1 media & adds v2 entities
    const applyReport = await runControlledUpgrade(db, { apply: true, confirm: true });
    assert.equal(applyReport.mode, 'apply');
    const movie1After = await db('movies').where({ id: editedId }).first();
    assert.equal(movie1After.title, 'Mai (Bản Đặc Biệt Admin Sửa)');
    assert.equal(movie1After.poster_url, customPoster, 'Admin-edited poster must be preserved');
    assert.equal(movie1After.trailer_url, LEGACY_UPGRADED_MOVIES[0].trailer_url, 'Unmodified v1 trailer must be upgraded');

    const movie2After = await db('movies').where({ id: LEGACY_UPGRADED_MOVIES[1].id }).first();
    assert.equal(movie2After.poster_url, LEGACY_UPGRADED_MOVIES[1].poster_url);
    assert.equal(movie2After.trailer_url, LEGACY_UPGRADED_MOVIES[1].trailer_url);

    const legacyBookingAfter = await db('bookings').where({ id: legacyBookingId }).first();
    assert.equal(legacyBookingAfter.status, 'confirmed');
    assert.equal(legacyBookingAfter.total_amount_vnd, 120000);

    // 3. Second upgrade dry-run reports 0 pending inserts/updates
    const secondDry = await runControlledUpgrade(db, { apply: false });
    assert.equal(secondDry.updatedLegacyMovies.length, 0);
    assert.equal(secondDry.inserted.newMovies, 0);
    assert.equal(secondDry.inserted.showtimes, 0);
  });

  // 4. Simulated mid-transaction failure rolls back cleanly leaving 0 partial rows
  await withScratchSchema(async (db) => {
    const sentinel = new Error('B12_INTENTIONAL_SEED_ROLLBACK');
    await assert.rejects(
      db.transaction(async (trx) => {
        await seed00.seed(trx);
        throw sentinel;
      }),
      (err) => err === sentinel,
    );
    const moviesCount = Number((await db('movies').count({ c: '*' }).first()).c);
    assert.equal(moviesCount, 0, 'Rolled-back seed transaction must leave zero partial rows');
  });
});
