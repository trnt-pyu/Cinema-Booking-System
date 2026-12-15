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
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createSecurityLogger } from '../../src/config/security-logger.js';
import { createApp } from '../../src/app.js';
import { MovieService } from '../../src/modules/movie/movie.service.js';
import { MovieRepository } from '../../src/modules/movie/movie.repository.js';
import { TEST_JWT_SECRET, bearer } from '../helpers/auth-token.js';
import { createPaymentApp } from '../../src/payment-app.js';
import { createCorePaymentClient } from '../../src/modules/payment/core-client.js';
import { createPaymentCancellationClient } from '../../src/modules/booking/payment-cancellation.client.js';
import { testServiceIdentities } from '../helpers/service-identities.js';
import { runControlledUpgrade } from '../../scripts/b12-upgrade-catalog.mjs';
import { runScheduleRefresh } from '../../scripts/b12-refresh-schedule.mjs';
import { planModernInventory } from '../../scripts/s08-modern-preflight.mjs';
import { runModernUpgrade } from '../../scripts/s08-modern-upgrade.mjs';
import {
  DEMO_ACCOUNTS_SPEC,
  provisionDemoAccounts,
} from '../../scripts/b12-provision-demo-accounts.mjs';
import {
  runDemoTransactions,
  selectDemoSeatsForShowtime,
} from '../../scripts/b12-seed-demo-transactions.mjs';

const require = createRequire(import.meta.url);
const { seedCatalog } = require('../../db/catalog-seeds.cjs');
const seed00 = require('../../db/seeds/00_demo_catalog.cjs');
const {
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
  MODERN_TARGETS,
  loadModernCatalog,
  B12_NEW_MOVIES,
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
  state.catalog_installations = await db('catalog_installations').select('*').orderBy('version');
  return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

test.after(async () => {
  await adminDb.destroy();
});

test('S08: controlled retirement keeps original identities, ignores edited media and is idempotent', async () => {
  await withScratchSchema(async db => {
    const source = require('../../db/b12-original-media.json');
    await seed00.seed(db);
    await db('movies').insert(source);
    await db('movies').where({ id: source[5].id }).update({ title: 'Admin custom title' });
    const dry = await runControlledUpgrade(db, { fromB12: true });
    assert.equal(dry.media.archived, 18);
    assert.equal(dry.media.trailers, 5);
    assert.equal((await db('movies').where({ id: source[6].id }).first()).archived_at, null);
    const options = { apply: true, confirm: true, fromB12: true };
    const applied = await runControlledUpgrade(db, options);
    assert.equal(applied.media.archived, 18);
    const original = await db('movies').where({ id: source[6].id }).first();
    assert.equal(original.title, source[6].title);
    assert.ok(original.archived_at);
    assert.equal((await db('movies').where({ id: source[5].id }).first()).archived_at, null);
    const retry = await runControlledUpgrade(db, options);
    assert.deepEqual(retry.media, { archived: 0, trailers: 0, products: 0, releases: 0 });
    assert.equal(retry.inserted.newMovies, 0);
  });
});

// The old importer is the explicit S08.1 fixture builder. The default
// bootstrap must never switch an existing DB to the newer generation.
async function seedRetrospective(db) {
  await seed00.seed(db);
  const result = await runControlledUpgrade(db, { apply: true, confirm: true });
  assert.equal(result.datasetVersion, '2026.12-s08.1');
}

test('B-12: fresh PG17 seed, integrity invariants, 2x idempotent rerun snapshot, rollback, real API, and A-16 demo accounts', async () => {
  await withScratchSchema(async (db) => {
    // 1. Populate S08.1 to exercise the legacy upgrade and rerun checks.
    await seedRetrospective(db);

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

    // Role C Point 5: verify every B-12 showtime has standard < vip < couple VND price tiers
    const priceTiers = await db('prices')
      .whereIn('showtime_id', db('showtimes').whereIn('room_id', b12RoomIds).select('id'))
      .select('showtime_id', 'seat_type', 'amount_vnd');
    const tiersBySt = new Map();
    for (const row of priceTiers) {
      if (!tiersBySt.has(row.showtime_id)) tiersBySt.set(row.showtime_id, {});
      tiersBySt.get(row.showtime_id)[row.seat_type] = Number(row.amount_vnd);
    }
    assert.equal(tiersBySt.size, 104);
    for (const [stId, tiers] of tiersBySt.entries()) {
      assert.ok(
        Number.isInteger(tiers.standard) && tiers.standard > 0
        && Number.isInteger(tiers.vip) && tiers.vip > tiers.standard
        && Number.isInteger(tiers.couple) && tiers.couple > tiers.vip,
        `Showtime ${stId} failed strict standard < vip < couple integer VND ordering`,
      );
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
    assert.ok(dryRefresh.plannedShowtimes > 0);
    assert.equal(dryRefresh.insertedShowtimes, 0);
    assert.equal(await snapshotTables(db), beforeSnapshot, 'dry-run refresh must not mutate DB');
    await assert.rejects(
      runScheduleRefresh(db, { fromDate: refreshFrom, days: 2, apply: true }),
      /--confirm/,
      'runScheduleRefresh apply without confirm must reject',
    );
    const appliedRefresh = await runScheduleRefresh(db, { fromDate: refreshFrom, days: 2, apply: true, confirm: true });
    assert.equal(appliedRefresh.insertedShowtimes, dryRefresh.plannedShowtimes);
    assert.equal(await countOf('showtimes'), 105 + appliedRefresh.insertedShowtimes);

    // Role D B12-03: cancel a refreshed occurrence, snapshot DB, re-run refresh on same date -> 0 inserted & unchanged snapshot
    const cancelledCandidate = await db('showtimes')
      .where('starts_at', '>=', `${refreshFrom}T00:00:00+07:00`)
      .andWhere('status', 'on_sale')
      .orderBy('id', 'asc')
      .first();
    assert.ok(cancelledCandidate);
    await db('showtimes').where({ id: cancelledCandidate.id }).update({ status: 'cancelled' });
    await db('prices').where({ showtime_id: cancelledCandidate.id }).del();
    await db('showtime_seats').where({ showtime_id: cancelledCandidate.id }).del();
    const afterCancelSnapshot = await snapshotTables(db);
    const repeatRefresh = await runScheduleRefresh(db, { fromDate: refreshFrom, days: 2, apply: true, confirm: true });
    assert.equal(repeatRefresh.insertedShowtimes, 0, 'Must never re-insert cancelled occurrence');
    assert.equal(repeatRefresh.insertedPrices, 0, 'Must never insert prices for cancelled occurrence');
    assert.equal(repeatRefresh.insertedShowtimeSeats, 0, 'Must never insert showtime_seats for cancelled occurrence');
    assert.equal(await snapshotTables(db), afterCancelSnapshot, 'Cancelled occurrence & child tables must remain untouched');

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
      assert.equal(moviesPage1.body.pagination.total, 24);
      assert.equal(await countOf('movies'), 25, 'archiving preserves the legacy fixture');

      const imaxMovies = await request(app).get('/api/v1/movies?format=IMAX&status=now_showing');
      assert.equal(imaxMovies.status, 200);
      assert.ok(imaxMovies.body.data.length >= 3);
      assert.ok(imaxMovies.body.data.every((m) => m.format === 'IMAX' && m.status === 'now_showing'));

      const searchRes = await request(app).get('/api/v1/movies/search?q=Metropolis');
      assert.equal(searchRes.status, 200);
      assert.ok(searchRes.body.data.some((m) => m.title.includes('Metropolis')));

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

    // 1. Dry-run must leave DB untouched and distinguish planned from zero inserted
    const beforeDryRun = await snapshotTables(db);
    const dryReport = await runControlledUpgrade(db, { apply: false });
    assert.equal(await snapshotTables(db), beforeDryRun, 'Dry-run must not mutate DB');
    assert.equal(dryReport.mode, 'dry-run');
    assert.equal(dryReport.updatedLegacyMovies.length, 5);
    assert.deepEqual(dryReport.skippedAdminModified, [{ id: editedId, fields: ['poster_url'] }]);
    assert.equal(dryReport.planned.newMovies, 19);
    assert.equal(dryReport.planned.cinemas, 4);
    assert.equal(dryReport.planned.rooms, 8);
    assert.equal(dryReport.planned.seats, B12_SEATS.length);
    assert.equal(dryReport.inserted.newMovies, 0);
    assert.equal(dryReport.inserted.cinemas, 0);
    assert.equal(dryReport.inserted.rooms, 0);
    assert.equal(dryReport.inserted.seats, 0);
    assert.equal(dryReport.inserted.showtimes, 0);

    // 2. Apply upgrade -> preserves Admin-edited title/poster & existing booking, and apply report matches exact DB delta (B12-01)
    const countOf = async (table) => Number((await db(table).count({ c: '*' }).first()).c);
    const preApplyCounts = {
      movies: await countOf('movies'),
      cinemas: await countOf('cinemas'),
      rooms: await countOf('rooms'),
      seats: await countOf('seats'),
      combos: await countOf('products'),
      showtimes: await countOf('showtimes'),
      prices: await countOf('prices'),
      showtimeSeats: await countOf('showtime_seats'),
    };
    const applyReport = await runControlledUpgrade(db, { apply: true, confirm: true });
    assert.equal(applyReport.mode, 'apply');
    assert.equal(applyReport.inserted.newMovies, (await countOf('movies')) - preApplyCounts.movies);
    assert.equal(applyReport.inserted.cinemas, (await countOf('cinemas')) - preApplyCounts.cinemas);
    assert.equal(applyReport.inserted.rooms, (await countOf('rooms')) - preApplyCounts.rooms);
    assert.equal(applyReport.inserted.seats, (await countOf('seats')) - preApplyCounts.seats);
    assert.equal(applyReport.inserted.combos, (await countOf('products')) - preApplyCounts.combos);
    assert.equal(applyReport.inserted.showtimes, (await countOf('showtimes')) - preApplyCounts.showtimes);
    assert.equal(applyReport.inserted.prices, (await countOf('prices')) - preApplyCounts.prices);
    assert.equal(applyReport.inserted.showtimeSeats, (await countOf('showtime_seats')) - preApplyCounts.showtimeSeats);
    assert.equal(applyReport.inserted.newMovies, 19);
    assert.equal(applyReport.inserted.cinemas, 4);
    assert.equal(applyReport.inserted.rooms, 8);
    assert.equal(applyReport.inserted.seats, B12_SEATS.length);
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

    // 3. Second upgrade apply & dry-run both report 0 inserts and 0 updates
    const secondApply = await runControlledUpgrade(db, { apply: true, confirm: true });
    assert.equal(secondApply.updatedLegacyMovies.length, 0);
    assert.equal(secondApply.inserted.newMovies, 0);
    assert.equal(secondApply.inserted.cinemas, 0);
    assert.equal(secondApply.inserted.rooms, 0);
    assert.equal(secondApply.inserted.seats, 0);
    assert.equal(secondApply.inserted.showtimes, 0);
    const secondDry = await runControlledUpgrade(db, { apply: false });
    assert.equal(secondDry.updatedLegacyMovies.length, 0);
    assert.equal(secondDry.planned.newMovies, 0);
    assert.equal(secondDry.planned.showtimes, 0);
    assert.equal(secondDry.inserted.newMovies, 0);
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

test('B-12 Role D regressions (B12-02 & B12-04): past ref date, mutated DB movie metadata, and Admin-emptied room protection', async () => {
  // B12-04: Pre-existing B-12 room with 0 showtimes and 100% seats deleted by Admin is NEVER restored by seed or upgrade
  await withScratchSchema(async (db) => {
    await seedRetrospective(db);
    const emptyRoomId = B12_ROOMS[7].id;
    const roomShowtimeIds = (await db('showtimes').where({ room_id: emptyRoomId }).select('id')).map((r) => r.id);
    if (roomShowtimeIds.length > 0) {
      await db('prices').whereIn('showtime_id', roomShowtimeIds).del();
      await db('showtime_seats').whereIn('showtime_id', roomShowtimeIds).del();
      await db('showtimes').whereIn('id', roomShowtimeIds).del();
    }
    await db('seats').where({ room_id: emptyRoomId }).del();
    assert.equal(Number((await db('seats').where({ room_id: emptyRoomId }).count({ c: '*' }).first()).c), 0);

    const afterDeleteSnapshot = await snapshotTables(db);
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), afterDeleteSnapshot, 'seedCatalog rerun must not restore deleted room layout');
    const upgradeReport = await runControlledUpgrade(db, { apply: true, confirm: true });
    assert.ok(upgradeReport.skipped.emptyExistingRooms.includes(emptyRoomId));
    assert.equal(await snapshotTables(db), afterDeleteSnapshot, 'runControlledUpgrade must not restore deleted room layout');
  });

  // B12-02: Past referenceDate + mutated DB movie status/format/duration must produce 0 past on_sale & 0 invalid format showtimes
  await withScratchSchema(async (db) => {
    await seed00.seed(db);
    await db('cinemas').insert(B12_CINEMAS.map((c) => ({ id: c.id, name: c.name, address: c.address })));
    await db('rooms').insert(B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name })));
    const emptyRoomId = B12_ROOMS[7].id;
    for (const s of B12_SEATS.filter((x) => x.room_id !== emptyRoomId)) {
      await db('seats').insert({
        id: s.id,
        room_id: s.room_id,
        row_label: s.row_label,
        seat_number: s.seat_number,
        seat_type: s.seat_type,
        couple_pair_id: null,
      });
    }
    for (const m of LEGACY_UPGRADED_MOVIES) {
      const mut = m.id === LEGACY_UPGRADED_MOVIES[0].id
        ? { status: 'ended', duration_minutes: 140, format: 'IMAX' } // Non-IMAX rooms cannot host IMAX; ended cannot host on_sale
        : {};
      await db('movies').insert({
        id: m.id,
        title: m.title,
        duration_minutes: mut.duration_minutes || m.duration_minutes,
        poster_url: m.poster_url,
        description: m.description,
        genre: m.genre,
        director: m.director,
        cast: m.cast,
        release_date: m.release_date,
        rating: m.rating,
        format: mut.format || m.format,
        language: m.language,
        trailer_url: m.trailer_url,
        status: mut.status || m.status,
      });
    }
    const pastRef = addDaysToDateString(resolveVietnamToday(), -20);
    const pastReport = await runControlledUpgrade(db, {
      apply: true,
      confirm: true,
      referenceDate: pastRef,
    });
    assert.ok(pastReport.skipped.pastShowtimes > 0, 'Past candidate on_sale slots must be skipped');
    const createdOnSale = await db('showtimes').where({ status: 'on_sale' });
    assert.equal(createdOnSale.length, 0, 'Zero past on_sale showtimes may be created');
    const emptyRoomShowtimes = await db('showtimes').where({ room_id: emptyRoomId });
    assert.equal(emptyRoomShowtimes.length, 0, 'Zero showtimes may be created for empty existing room');
    // Historical completed showtime using DN-R1 with Mai (updated to format IMAX) must also be skipped by format check
    assert.ok(pastReport.skipped.ineligibleShowtimes > 0);
  });

  // Role D #1: completed showtime with starts_at < now < ends_at (still running according to DB duration) must be skipped
  await withScratchSchema(async (db) => {
    await seed00.seed(db);
    for (const m of LEGACY_UPGRADED_MOVIES) {
      await db('movies').insert({
        id: m.id,
        title: m.title,
        duration_minutes: m.duration_minutes,
        poster_url: m.poster_url,
        description: m.description,
        genre: m.genre,
        director: m.director,
        cast: m.cast,
        release_date: m.release_date,
        rating: m.rating,
        format: m.format,
        language: m.language,
        trailer_url: m.trailer_url,
        status: m.status,
      });
    }
    const todayVn = resolveVietnamToday();
    const tomorrowVn = addDaysToDateString(todayVn, 1);
    // ReferenceDate=tomorrow puts pastDay1 (15:00 & 19:00) on today. At 16:00+07:00, Mai 15:00 (131m -> ends 17:11)
    // has started (starts_at < now) but has NOT finished (now < ends_at).
    const nowDuring1500 = new Date(`${todayVn}T16:00:00+07:00`);
    const report = await runControlledUpgrade(db, {
      apply: true,
      confirm: true,
      referenceDate: tomorrowVn,
      now: nowDuring1500,
    });
    assert.ok(report.skipped.pastShowtimes >= 1, 'Ongoing showtime (starts_at < now < ends_at) must not be marked completed');
    const completedRows = await db('showtimes').where({ status: 'completed' });
    assert.ok(
      completedRows.every((r) => new Date(r.ends_at).getTime() <= nowDuring1500.getTime()),
      'Every inserted completed showtime must have ends_at <= now',
    );
    assert.equal(
      completedRows.length,
      2,
      'Only pastDay2 completed showtimes ending <= now may be inserted (pastDay1 15:00/19:00 skipped)',
    );
  });
});

test('B-12 Role D B12-05 + Role C 1-5: fail-closed customer retry, mid-run interruption, fallback seat & check-in persistence via real Core + Payment Simulator', async () => {
  await withScratchSchema(async (db) => {
    await seedRetrospective(db);

    const jwtSecret = randomBytes(32).toString('hex');
    const passwordPepper = randomBytes(32).toString('hex');
    const verificationPepper = randomBytes(32).toString('hex');
    const guestSecret = randomBytes(32).toString('hex');
    const lookupSecret = randomBytes(32).toString('hex');
    const internalApiKey = randomBytes(24).toString('hex');
    const signingSecret = randomBytes(32).toString('hex');
    const d12Keys = testServiceIdentities();

    const ephemeralPasswords = new Map(
      DEMO_ACCOUNTS_SPEC.map((spec, idx) => [spec.key, `B12IntTxPass${idx}A!`]),
    );
    await provisionDemoAccounts(db, {
      passwords: ephemeralPasswords,
      hashSettings: { pepper: passwordPepper, read: 'dual', write: 'bcrypt' },
    });

    // In-process Mailpit API stand-in capturing Core ticket emails for real end-to-end Staff check-in verification
    const mailbox = [];
    const notificationClient = {
      async sendVerification() { return { delivered: true }; },
      async sendPasswordReset() { return { delivered: true }; },
      async sendAccountExists() { return { delivered: true }; },
      async sendCancellation() { return { delivered: true }; },
      async sendTicket(payload) {
        const manualCode = payload?.tickets?.[0]?.manualCode || '';
        const ref = payload?.referenceCode || '';
        mailbox.push({
          ID: randomUUID(),
          Subject: `Ve xem phim ${ref}`,
          cinemaName: payload?.cinemaName || '',
          Snippet: manualCode,
          Text: `Ma tham chieu ${ref}. Ma ve: ${manualCode}`,
        });
        return { delivered: true };
      },
    };

    const mailpitServer = createServer((req, res) => {
      if (req.url === '/api/v1/messages') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messages: mailbox }));
        return;
      }
      if (req.url?.startsWith('/api/v1/message/')) {
        const id = decodeURIComponent(req.url.slice('/api/v1/message/'.length));
        const found = mailbox.find((m) => m.ID === id);
        res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(found || { error: 'Not found' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const sinkStream = new Writable({ write(_c, _e, cb) { cb(); } });
    const quietCoreLogger = createSecurityLogger(sinkStream, 'cinema-core');
    const quietPayLogger = createSecurityLogger(sinkStream, 'cinema-payment');
    const prevEnv = {
      AUTH_JWT_SECRET: process.env.AUTH_JWT_SECRET,
      AUTH_PASSWORD_PEPPER: process.env.AUTH_PASSWORD_PEPPER,
      AUTH_VERIFICATION_PEPPER: process.env.AUTH_VERIFICATION_PEPPER,
      BOOKING_ACCESS_TOKEN_SECRET: process.env.BOOKING_ACCESS_TOKEN_SECRET,
      TICKET_LOOKUP_SECRET: process.env.TICKET_LOOKUP_SECRET,
      AUTH_PASSWORD_HASH_READ: process.env.AUTH_PASSWORD_HASH_READ,
      AUTH_PASSWORD_HASH_WRITE: process.env.AUTH_PASSWORD_HASH_WRITE,
      FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN,
      C10_PAYMENT_OWNERSHIP_ENABLED: process.env.C10_PAYMENT_OWNERSHIP_ENABLED,
    };

    process.env.AUTH_JWT_SECRET = jwtSecret;
    process.env.AUTH_PASSWORD_PEPPER = passwordPepper;
    process.env.AUTH_VERIFICATION_PEPPER = verificationPepper;
    process.env.BOOKING_ACCESS_TOKEN_SECRET = guestSecret;
    process.env.TICKET_LOOKUP_SECRET = lookupSecret;
    process.env.AUTH_PASSWORD_HASH_READ = 'dual';
    process.env.AUTH_PASSWORD_HASH_WRITE = 'bcrypt';
    process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
    process.env.C10_PAYMENT_OWNERSHIP_ENABLED = 'true';

    let coreServer;
    let payServer;
    let scratchDir;
    try {
      const coreApp = createApp({
        database: db,
        logger: quietCoreLogger,
        notificationClient,
        securityOptions: {
          api: { limit: 5000 },
          login: { limit: 5000 },
          booking: { limit: 5000 },
          cancellation: { limit: 5000 },
        },
      });
      coreApp.locals.jwtSecret = jwtSecret;
      coreApp.locals.internalApiKey = internalApiKey;
      coreApp.locals.internalHmacSecret = signingSecret;
      coreApp.locals.serviceIdentity = d12Keys.core;

      coreServer = coreApp.listen(0, '127.0.0.1');
      mailpitServer.listen(0, '127.0.0.1');
      await Promise.all([
        new Promise((res) => coreServer.once('listening', res)),
        new Promise((res) => mailpitServer.once('listening', res)),
      ]);
      const coreBaseUrl = `http://127.0.0.1:${coreServer.address().port}`;
      const mailpitBaseUrl = `http://127.0.0.1:${mailpitServer.address().port}`;

      const coreClient = createCorePaymentClient({
        baseUrl: coreBaseUrl,
        internalApiKey,
        internalSigningSecret: signingSecret,
        serviceIdentity: d12Keys.payment,
        logger: quietPayLogger,
      });
      const payApp = createPaymentApp({
        database: db,
        coreClient,
        jwtSecret,
        bookingAccessTokenSecret: guestSecret,
        paymentSimulatorEnabled: true,
        internalApiKey,
        internalHmacSecret: signingSecret,
        c10PaymentOwnershipEnabled: true,
        logger: quietPayLogger,
        securityOptions: { payment: { limit: 5000 } },
      });
      payApp.locals.serviceIdentity = d12Keys.payment;
      payServer = payApp.listen(0, '127.0.0.1');
      await new Promise((res) => payServer.once('listening', res));
      const paymentBaseUrl = `http://127.0.0.1:${payServer.address().port}`;

      // Wire real signed Core -> Payment cancellation client so tx10/tx11 cancel-refund executes live
      const refundClient = createPaymentCancellationClient({
        baseUrl: paymentBaseUrl,
        internalApiKey,
        internalHmacSecret: signingSecret,
        serviceIdentity: d12Keys.core,
      });
      coreApp.set('paymentRefundClient', refundClient);

      scratchDir = mkdtempSync(join(tmpdir(), 'b12-int-ckpt-'));
      // 1. Role D B12-05: Run A cancels customer booking tx10 -> Run B rebooks exact same seat/showtime/customer (confirmed)
      //    -> Lose/corrupt Run A checkpoint -> Retrying Run A MUST fail closed and NEVER touch Run B's confirmed booking!
      const runACkpt = join(scratchDir, 'run-a.json');
      await assert.rejects(
        runDemoTransactions({
          coreBaseUrl,
          paymentBaseUrl,
          mailpitBaseUrl,
          frontendOrigin: 'http://localhost:5173',
          passwords: ephemeralPasswords,
          runTag: 'b12-05-run-a',
          stateFilePath: runACkpt,
          onProgress: async ({ itemKey }) => {
            if (itemKey === 'tx11') throw new Error('INTENTIONAL_STOP_AFTER_TX10');
          },
        }),
        /INTENTIONAL_STOP_AFTER_TX10/,
      );

      // Find the released tx10 showtime & seat slot and have Customer book it directly in independent Run B
      const cusLogin = await request(coreServer)
        .post('/api/v1/auth/login')
        .set('Origin', 'http://localhost:5173')
        .send({ email: DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'customer').email, password: ephemeralPasswords.get('customer') });
      const customerToken = cusLogin.body.data.accessToken;
      const onSaleSt = (await request(coreServer).get('/api/v1/showtimes?status=on_sale&page=1&limit=100')).body.data
        .filter((s) => s.cinemaId === B12_CINEMAS[0].id)
        .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)) || String(a.id).localeCompare(String(b.id)))[0];
      const stSeats = (await request(coreServer).get(`/api/v1/showtimes/${onSaleSt.id}/seats`)).body.data;
      const tx10SeatIds = selectDemoSeatsForShowtime(stSeats, 'standard', { slotIndex: 1, requireAvailable: true });
      const runBBookingRes = await request(coreServer)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: onSaleSt.id, seatIds: tx10SeatIds, combos: [] });
      assert.equal(runBBookingRes.status, 201);
      const runBBookingId = runBBookingRes.body.data.bookingId;
      const runBPayRes = await request(payServer)
        .post('/api/v1/payments/process')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({ bookingId: runBBookingId, paymentMethod: 'simulator_card', simulateOutcome: 'succeeded' });
      assert.equal(runBPayRes.status, 200);

      // Corrupt Run A checkpoint -> fail closed
      writeFileSync(runACkpt, '{broken-json', 'utf8');
      await assert.rejects(
        runDemoTransactions({
          coreBaseUrl,
          paymentBaseUrl,
          mailpitBaseUrl,
          frontendOrigin: 'http://localhost:5173',
          passwords: ephemeralPasswords,
          runTag: 'b12-05-run-a',
          stateFilePath: runACkpt,
        }),
        /Corrupted transaction checkpoint/,
      );

      // Delete Run A checkpoint -> retry hits BOOKING_NOT_PENDING on customer tx10 & MUST fail closed without cancelling Run B
      rmSync(runACkpt, { force: true });
      await assert.rejects(
        runDemoTransactions({
          coreBaseUrl,
          paymentBaseUrl,
          mailpitBaseUrl,
          frontendOrigin: 'http://localhost:5173',
          passwords: ephemeralPasswords,
          runTag: 'b12-05-run-a',
          stateFilePath: runACkpt,
        }),
        /verified checkpoint/i,
      );
      const runBRow = await db('bookings').where({ id: runBBookingId }).first();
      assert.equal(runBRow.status, 'confirmed', 'Run A lost-checkpoint retry must NEVER cancel Run B booking');

      // 2. Role C Point 1 & 2: Pre-hold tx01 default slot 0 -> fallback slot 1 selected -> interrupt BOTH after_payment (tx03)
      //    and after_booking/before_payment (tx04) -> retry with same runTag recovers fallback seat, 0 duplicate payments/tickets,
      //    executes real check-ins & retry TICKET_ALREADY_CHECKED_IN persistence check (Role C Point 4) & pricing sum check (Point 5).
      const tx01SeatSlot0 = selectDemoSeatsForShowtime(stSeats, 'standard', { slotIndex: 0, requireAvailable: true });
      const holdPreRes = await request(coreServer)
        .post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: onSaleSt.id,
          seatIds: tx01SeatSlot0,
          combos: [],
          guestInfo: { fullName: 'Pre Hold Blocker', email: 'prehold@example.invalid', phone: '0901111222' },
        });
      assert.equal(holdPreRes.status, 201);

      const runCCkpt = join(scratchDir, 'run-c.json');
      await assert.rejects(
        runDemoTransactions({
          coreBaseUrl,
          paymentBaseUrl,
          mailpitBaseUrl,
          frontendOrigin: 'http://localhost:5173',
          passwords: ephemeralPasswords,
          runTag: 'role-c-recovery',
          stateFilePath: runCCkpt,
          onProgress: async ({ itemKey, stage }) => {
            if (itemKey === 'tx03' && stage === 'after_payment') throw new Error('INTERRUPT_AFTER_PAYMENT');
          },
        }),
        /INTERRUPT_AFTER_PAYMENT/,
      );

      await assert.rejects(
        runDemoTransactions({
          coreBaseUrl,
          paymentBaseUrl,
          mailpitBaseUrl,
          frontendOrigin: 'http://localhost:5173',
          passwords: ephemeralPasswords,
          runTag: 'role-c-recovery',
          stateFilePath: runCCkpt,
          onProgress: async ({ itemKey, stage }) => {
            if (itemKey === 'tx04' && stage === 'after_booking') throw new Error('INTERRUPT_BEFORE_PAYMENT');
          },
        }),
        /INTERRUPT_BEFORE_PAYMENT/,
      );

      const recovered = await runDemoTransactions({
        coreBaseUrl,
        paymentBaseUrl,
        mailpitBaseUrl,
        frontendOrigin: 'http://localhost:5173',
        passwords: ephemeralPasswords,
        runTag: 'role-c-recovery',
        stateFilePath: runCCkpt,
      });
      assert.equal(recovered.transactions.confirmed, 9);
      assert.equal(recovered.transactions.checkedIn, 3, 'All 3 check-ins must complete with live Mailpit');
      assert.equal(recovered.transactions.checkedInSkippedNoMailpit, 0);
      assert.equal(recovered.transactions.cancelled, 2);
      assert.ok(recovered.transactions.reusedOnRetry >= 2, 'Interrupted bookings tx01..tx03 must reuse on retry');
      assert.equal(recovered.rbacChecks.staffCrossCinemaCheckinBlocked, true);

      // Full idempotent second retry: all 13 reused (including TICKET_ALREADY_CHECKED_IN persistence check), 0 revenue delta
      const retryFull = await runDemoTransactions({
        coreBaseUrl,
        paymentBaseUrl,
        mailpitBaseUrl,
        frontendOrigin: 'http://localhost:5173',
        passwords: ephemeralPasswords,
        runTag: 'role-c-recovery',
        stateFilePath: runCCkpt,
      });
      assert.equal(retryFull.transactions.reusedOnRetry, 13);
      assert.equal(retryFull.transactions.checkedIn, 3);
      assert.equal(retryFull.reconciliation.expectedDelta.admin.revenueVnd, 0);

      // Role C Point 4: Explicit 409 TICKET_ALREADY_CHECKED_IN + persisted status='used' verification
      const staffSgLogin = await request(coreServer)
        .post('/api/v1/auth/login')
        .set('Origin', 'http://localhost:5173')
        .send({ email: DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'staff_sg').email, password: ephemeralPasswords.get('staff_sg') });
      const staffSgToken = staffSgLogin.body.data.accessToken;
      const sampleMsg = mailbox.find(
        (m) => m.cinemaName === B12_CINEMAS[0].name && String(m.Snippet || '').startsWith('ctm_'),
      );
      assert.ok(sampleMsg?.Snippet, 'Expected Mailpit message with ticket manualCode');
      const firstScan = await request(coreServer)
        .post('/api/v1/tickets/check-in')
        .set('Authorization', `Bearer ${staffSgToken}`)
        .send({ ticketCode: sampleMsg.Snippet });
      assert.ok([200, 409].includes(firstScan.status));
      const dupCheckin = await request(coreServer)
        .post('/api/v1/tickets/check-in')
        .set('Authorization', `Bearer ${staffSgToken}`)
        .send({ ticketCode: sampleMsg.Snippet });
      assert.equal(dupCheckin.status, 409);
      assert.equal(dupCheckin.body.error.code, 'TICKET_ALREADY_CHECKED_IN');
      const sampleRef = String(sampleMsg.Subject || '').split(' ').pop();
      const persistedDetail = await request(coreServer)
        .get(`/api/v1/bookings/${encodeURIComponent(sampleRef)}`)
        .set('Authorization', `Bearer ${customerToken}`);
      assert.equal(persistedDetail.status, 200);
      assert.ok(persistedDetail.body.data.tickets.byStatus.used >= 1, 'Ticket must be persisted used after 409');

      // Verify zero duplicate payments & exact seat + combo totals for Role C bookings (Role C Point 1 & 5)
      const dupPayments = await db.raw('SELECT booking_id FROM payments GROUP BY booking_id HAVING count(*) > 1');
      assert.equal(dupPayments.rows.length, 0, 'Zero duplicate payments per booking allowed');
      const allRunBookings = await db('bookings').whereIn('status', ['confirmed', 'cancelled']);
      for (const bk of allRunBookings) {
        if (bk.status === 'confirmed') {
          const seatSum = Number((await db('booking_seats').where({ booking_id: bk.id }).sum({ s: 'unit_price_vnd' }).first()).s || 0);
          const itemRows = await db('booking_items').where({ booking_id: bk.id }).select('quantity', 'unit_price_vnd');
          const comboSum = itemRows.reduce((acc, it) => acc + Number(it.quantity) * Number(it.unit_price_vnd), 0);
          assert.equal(Number(bk.total_amount_vnd), seatSum + comboSum, `Booking ${bk.id} total mismatch`);
        }
      }

      // S08 R02/R06: archive a film after two future bookings are fully paid.
      // Existing sales remain operable; new sales must fail even with a valid seat ID.
      const managerLogin = await request(coreServer)
        .post('/api/v1/auth/login')
        .set('Origin', 'http://localhost:5173')
        .send({ email: DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'manager_sg').email, password: ephemeralPasswords.get('manager_sg') });
      assert.equal(managerLogin.status, 200);
      const managerToken = managerLogin.body.data.accessToken;
      async function revenueForCinema() {
        const report = await request(coreServer)
          .get('/api/v1/reports/revenue')
          .query({ cinemaId: B12_CINEMAS[0].id })
          .set('Authorization', `Bearer ${managerToken}`);
        assert.equal(report.status, 200);
        return Number(report.body.data.summary.totalRevenueVnd);
      }
      const screening = await db('showtimes')
        .whereIn('room_id', B12_ROOMS.filter(r => r.cinema_id === B12_CINEMAS[0].id).map(r => r.id))
        .whereIn('movie_id', B12_NEW_MOVIES.map(movie => movie.id))
        .where({ status: 'on_sale' }).orderBy('starts_at').first();
      assert.ok(screening);
      async function bookAndPay() {
        const seatsResponse = await request(coreServer).get(`/api/v1/showtimes/${screening.id}/seats`);
        assert.equal(seatsResponse.status, 200);
        const seatIds = selectDemoSeatsForShowtime(seatsResponse.body.data, 'standard');
        assert.equal(seatIds.length, 1);
        const booking = await request(coreServer)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${customerToken}`)
          .set('Idempotency-Key', randomUUID())
          .send({ showtimeId: screening.id, seatIds, combos: [] });
        assert.equal(booking.status, 201);
        const id = booking.body.data.bookingId;
        const payment = await request(payServer)
          .post('/api/v1/payments/process')
          .set('Authorization', `Bearer ${customerToken}`)
          .set('Idempotency-Key', randomUUID())
          .send({ bookingId: id, paymentMethod: 'simulator_card', simulateOutcome: 'succeeded' });
        assert.equal(payment.status, 200);
        const row = await db('bookings').where({ id }).first();
        assert.equal(row.status, 'confirmed');
        return row;
      }
      const beforeArchiveSales = await revenueForCinema();
      const scanBooking = await bookAndPay();
      const refundBooking = await bookAndPay();
      const paidTotal = Number(scanBooking.total_amount_vnd) + Number(refundBooking.total_amount_vnd);
      assert.equal(await revenueForCinema(), beforeArchiveSales + paidTotal);
      const beforeArchiveSeats = await request(coreServer).get(`/api/v1/showtimes/${screening.id}/seats`);
      const freeSeats = selectDemoSeatsForShowtime(beforeArchiveSeats.body.data, 'standard');
      assert.equal(freeSeats.length, 1);
      // Exercise the real import with paid tickets. Compare every booking owner,
      // payment, ticket and check-in before attempting a second scan or refund.
      const history = () => Promise.all(['bookings', 'payments', 'tickets'].map(table => db(table).orderBy('id')));
      const beforeUpgrade = await history();
      assert.ok(beforeUpgrade[0].some(row => row.user_id === null && row.guest_email));
      const movies = await loadModernCatalog();
      const dry = await runModernUpgrade(db, movies);
      assert.equal(dry.blocked, false);
      assert.ok(dry.plan.retirement.archive.includes(screening.movie_id));
      const applied = await runModernUpgrade(db, movies, { apply: true, confirm: true });
      assert.deepEqual([applied.inserted, applied.archived], [19, 19]);
      assert.deepEqual(await history(), beforeUpgrade);
      assert.ok((await db('movies').where({ id: screening.movie_id }).first()).archived_at);
      assert.equal(await revenueForCinema(), beforeArchiveSales + paidTotal);
      const blockedSale = await request(coreServer)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: screening.id, seatIds: freeSeats, combos: [] });
      assert.equal(blockedSale.status, 404);
      assert.equal(blockedSale.body.error.code, 'SHOWTIME_NOT_FOUND');
      const listed = await request(coreServer)
        .get('/api/v1/admin/showtimes')
        .query({ cinemaId: B12_CINEMAS[0].id, status: 'on_sale', page: 1, limit: 100 })
        .set('Authorization', `Bearer ${managerToken}`);
      assert.equal(listed.status, 200);
      assert.ok(listed.body.data.some(row => row.id === screening.id && row.movieArchived === true));
      const oldDetail = await request(coreServer)
        .get(`/api/v1/bookings/${encodeURIComponent(scanBooking.reference_code)}`)
        .set('Authorization', `Bearer ${customerToken}`);
      assert.equal(oldDetail.status, 200);
      const scanMessage = mailbox.find(message => message.Subject === `Ve xem phim ${scanBooking.reference_code}`);
      assert.ok(scanMessage?.Snippet);
      const archivedScan = await request(coreServer)
        .post('/api/v1/tickets/check-in')
        .set('Authorization', `Bearer ${staffSgToken}`)
        .send({ ticketCode: scanMessage.Snippet });
      assert.equal(archivedScan.status, 200);
      const checked = await db('tickets').where({ booking_id: scanBooking.id }).first();
      assert.equal(checked.status, 'used');
      assert.equal(await revenueForCinema(), beforeArchiveSales + paidTotal);

      const refund = await request(coreServer)
        .post(`/api/v1/bookings/${refundBooking.id}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({});
      assert.equal(refund.status, 200);
      assert.equal((await db('bookings').where({ id: refundBooking.id }).first()).status, 'cancelled');
      assert.equal((await db('payments').where({ booking_id: refundBooking.id }).first()).status, 'refunded');
      assert.equal(await revenueForCinema(), beforeArchiveSales + Number(scanBooking.total_amount_vnd));
      assert.equal((await db('showtimes').where({ id: screening.id }).first()).movie_id, screening.movie_id);
    } finally {
      if (scratchDir) rmSync(scratchDir, { recursive: true, force: true });
      const closeSrv = async (srv) => {
        if (!srv?.listening) return;
        srv.closeAllConnections?.();
        await new Promise((res) => srv.close(() => res()));
      };
      await Promise.all([closeSrv(payServer), closeSrv(coreServer), closeSrv(mailpitServer)]);
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});


test('S08: archived movies never receive new occurrences from refresh or controlled upgrade', async () => {
  await withScratchSchema(async (db) => {
    await seedRetrospective(db);
    const movieId = LEGACY_UPGRADED_MOVIES[0].id;
    const existing = await db('showtimes').where({ movie_id: movieId }).orderBy('id');
    assert.ok(existing.length > 0);
    await db('movies').where({ id: movieId }).update({ archived_at: new Date() });
    const before = await snapshotTables(db);
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), before);

    const fromDate = addDaysToDateString(resolveVietnamToday(), 20);
    const dry = await runScheduleRefresh(db, { fromDate, days: 10 });
    assert.ok(dry.skippedInactiveOrMissingMovie > 0);
    assert.equal(await snapshotTables(db), before);
    const applied = await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
    assert.equal(applied.insertedShowtimes, dry.plannedShowtimes);
    assert.deepEqual(await db('showtimes').where({ movie_id: movieId }).orderBy('id'), existing);
    const afterRefresh = await snapshotTables(db);
    const repeat = await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
    assert.equal(repeat.insertedShowtimes, 0);
    assert.equal(await snapshotTables(db), afterRefresh);

    const referenceDate = addDaysToDateString(resolveVietnamToday(), 40);
    const planned = await runControlledUpgrade(db, { referenceDate });
    assert.ok(planned.skipped.ineligibleShowtimes > 0);
    assert.equal(await snapshotTables(db), afterRefresh);
    const upgraded = await runControlledUpgrade(db, { referenceDate, apply: true, confirm: true });
    assert.equal(upgraded.inserted.showtimes, planned.planned.showtimes);
    assert.deepEqual(await db('showtimes').where({ movie_id: movieId }).orderBy('id'), existing);
    assert.ok((await db('movies').where({ id: movieId }).first()).archived_at);
    const afterUpgrade = await snapshotTables(db);
    await runControlledUpgrade(db, { referenceDate, apply: true, confirm: true });
    assert.equal(await snapshotTables(db), afterUpgrade);
  });
});


test('S08.2: concurrent clean bootstraps publish the verified catalogue and preserve edits on restart', async () => {
  await withScratchSchema(async db => {
    const movies = await loadModernCatalog();
    await Promise.all([seedCatalog(db), seedCatalog(db)]);
    const active = await db('movies').whereNull('archived_at');
    const byId = new Map(active.map(movie => [movie.id, movie]));
    assert.equal(active.length, 24);
    for (const movie of movies) {
      const saved = byId.get(movie.id);
      assert.equal(saved.title, movie.title);
      assert.equal(saved.poster_url, movie.poster_url);
      assert.equal(saved.trailer_url, movie.trailer_url);
    }
    const count = status => active.filter(movie => movie.status === status).length;
    assert.deepEqual(['now_showing', 'coming_soon', 'ended'].map(count), [14, 7, 3]);
    const plan = await runModernUpgrade(db, movies);
    assert.equal(plan.blocked, false);
    assert.equal(plan.plan.unchanged.length, 24);
    const roomIds = B12_ROOMS.map(room => room.id);
    assert.equal((await db('cinemas').whereIn('id', B12_CINEMAS.map(cinema => cinema.id))).length, 4);
    assert.equal((await db('rooms').whereIn('id', roomIds)).length, 8);
    assert.equal((await db('seats').whereIn('room_id', roomIds)).length, 448);
    assert.equal((await db('products').where({ is_active: true })).length, 8);
    const shows = await db('showtimes').whereIn('room_id', roomIds).orderBy('starts_at');
    assert.equal(shows.length, 104);
    const onSale = shows.filter(s => s.status === 'on_sale');
    assert.equal(onSale.length, 96);
    assert.equal(shows.filter(s => s.status === 'draft').length, 4);
    assert.equal(shows.filter(s => s.status === 'completed').length, 4);
    assert.equal(new Set(onSale.map(s => s.movie_id)).size, 14);
    assert.deepEqual(new Set(onSale.map(s => byId.get(s.movie_id).format)), new Set(['2D', '3D', 'IMAX']));
    const nextAvailable = new Map();
    for (const show of shows) {
      const movie = byId.get(show.movie_id);
      assert.ok(B12_ROOMS.find(r => r.id === show.room_id).supportedFormats.includes(movie.format));
      assert.equal(+show.ends_at - +show.starts_at, movie.duration_minutes * 60_000);
      assert.ok(+show.starts_at >= (nextAvailable.get(show.room_id) || 0));
      nextAvailable.set(show.room_id, +show.ends_at + show.cleaning_buffer_minutes * 60_000);
      if (show.status === 'on_sale') {
        assert.equal(movie.status, 'now_showing');
        assert.ok(+show.starts_at > Date.now());
      }
    }
    assert.equal(Number((await db('prices').count({ n: '*' }).first()).n), 312);
    assert.equal((await db('users')).length, 0);
    const app = createApp({ database: db });
    const discovery = await request(app).get('/api/v1/movies?limit=50');
    assert.equal(discovery.status, 200);
    assert.deepEqual(new Set(discovery.body.data.map(m => m.id)), new Set(byId.keys()));

    await db('movies').where({ id: movies[1].id }).update({ description: 'Operator edited synopsis' });
    await db('movies').where({ id: movies[0].id }).update({ archived_at: db.fn.now() });
    const edited = await snapshotTables(db);
    await seedCatalog(db);
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), edited);
    const blocked = await runModernUpgrade(db, movies, { apply: true, confirm: true });
    assert.equal(blocked.blocked, true);
    assert.equal(await snapshotTables(db), edited);
    const oldShows = await db('showtimes').where({ movie_id: movies[0].id }).orderBy('id');
    const fromDate = addDaysToDateString(resolveVietnamToday(), 20);
    const refreshed = await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
    assert.equal(refreshed.datasetVersion, '2026.12-s08.2');
    assert.ok(refreshed.insertedShowtimes > 0);
    assert.deepEqual(await db('showtimes').where({ movie_id: movies[0].id }).orderBy('id'), oldShows);

    await db('movies').insert(require('../../db/b12-original-media.json')[5]);
    const mixed = await snapshotTables(db);
    await assert.rejects(seedCatalog(db), /Mixed catalogue/);
    await assert.rejects(runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true }), /Mixed catalogue/);
    assert.equal(await snapshotTables(db), mixed);
  });
});

test('S08.2: a partial import cannot be completed implicitly by bootstrap or refresh', async () => {
  await withScratchSchema(async db => {
    const movie = { ...(await loadModernCatalog())[5] };
    delete movie.code;
    await db('movies').insert(movie);
    const before = await snapshotTables(db);
    await assert.rejects(seedCatalog(db), /Partial modern catalogue/);
    const fromDate = addDaysToDateString(resolveVietnamToday(), 1);
    await assert.rejects(runScheduleRefresh(db, { fromDate, days: 10 }), /Partial modern catalogue/);
    assert.equal(await snapshotTables(db), before);
  });
});

test('S08.2: original B12 alone upgrades without changing the booking or the retired film identity', async () => {
  await withScratchSchema(async db => {
    const original = require('../../db/b12-original-media.json');
    const movies = await loadModernCatalog();
    await seed00.seed(db);
    await db('movies').insert(original);
    const film = original[5];
    const showtimeId = randomUUID();
    const bookingId = randomUUID();
    const starts = Date.now() + 15 * 86400_000;
    await db('showtimes').insert({
      id: showtimeId, movie_id: film.id, room_id: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
      starts_at: new Date(starts), ends_at: new Date(starts + film.duration_minutes * 60_000), status: 'on_sale',
    });
    await db('bookings').insert({
      id: bookingId, showtime_id: showtimeId, reference_code: 'B12-HISTORY',
      guest_email: 'history@example.invalid', status: 'pending', total_amount_vnd: 85000,
    });
    const before = await snapshotTables(db);
    await seedCatalog(db);
    const dry = await runModernUpgrade(db, movies);
    assert.equal(dry.blocked, false);
    assert.equal(dry.plan.retirement.archive.length, 19);
    assert.equal(await snapshotTables(db), before);
    const history = async () => Promise.all([
      db('bookings').where({ id: bookingId }).first(),
      db('showtimes').where({ id: showtimeId }).first(),
      db('movies').where({ id: film.id }).first('id', 'title', 'poster_url'),
    ]);
    const prior = await history();
    const apply = () => runModernUpgrade(db, movies, { apply: true, confirm: true });
    const result = await apply();
    assert.deepEqual([result.inserted, result.archived], [19, 19]);
    assert.ok((await db('movies').where({ id: film.id }).first()).archived_at);
    const after = await snapshotTables(db);
    const retry = await apply();
    assert.deepEqual([retry.inserted, retry.updated, retry.archived], [0, 0, 0]);
    assert.equal(await snapshotTables(db), after);
    await seedCatalog(db);
    const fromDate = addDaysToDateString(resolveVietnamToday(), 20);
    const refresh = () => runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
    assert.ok((await refresh()).insertedShowtimes > 0);
    const afterRefresh = await snapshotTables(db);
    assert.equal((await refresh()).insertedShowtimes, 0);
    assert.equal(await snapshotTables(db), afterRefresh);
    assert.deepEqual(await history(), prior);
  });
});

test('S08 modern upgrade preserves historical IDs, supports B12 and S08.1, and never resurrects retired movies', async () => {
  for (const generation of ['B12', 'S08.1']) {
    await withScratchSchema(async db => {
      await seedRetrospective(db);
      if (generation === 'B12') {
        // Add original immutable B12 fixtures to the pre-existing schema; both generations must be retired.
        const original = require('../../db/b12-original-media.json');
        await db('movies').insert(original.slice(5));
      }
      const movies = await loadModernCatalog();
      const snapshot = await snapshotTables(db);
      const showtimes = await db('showtimes').orderBy('id');
      const dry = await runModernUpgrade(db, movies);
      assert.equal(dry.blocked, false);
      assert.equal(dry.plan.insert.length, 19);
      assert.deepEqual(dry.plan, planModernInventory(await db('movies').orderBy('id'), movies));
      assert.equal(await snapshotTables(db), snapshot);
      await assert.rejects(runModernUpgrade(db, movies, { apply: true }), /confirm/);
      const applied = await runModernUpgrade(db, movies, { apply: true, confirm: true });
      assert.equal(applied.blocked, false);
      assert.equal(applied.inserted, 19);
      assert.equal(applied.archived, generation === 'B12' ? 38 : 19);
      assert.equal(Number((await db('movies').whereNull('archived_at').count({ c: '*' }).first()).c), 24);
      assert.deepEqual(await db('showtimes').orderBy('id'), showtimes);
      const after = await snapshotTables(db);
      const retry = await runModernUpgrade(db, movies, { apply: true, confirm: true });
      assert.equal(retry.blocked, false);
      assert.deepEqual([retry.inserted, retry.updated, retry.archived], [0, 0, 0]);
      await seedCatalog(db);
      assert.equal(await snapshotTables(db), after);
      await assert.rejects(runControlledUpgrade(db, { apply: true, confirm: true }), /Modern catalogue/);
      const fromDate = addDaysToDateString(resolveVietnamToday(), 20);
      const planned = await runScheduleRefresh(db, { fromDate, days: 10 });
      assert.equal(planned.datasetVersion, '2026.12-s08.2');
      assert.equal(await snapshotTables(db), after);
      const refreshed = await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
      assert.equal(refreshed.insertedShowtimes, planned.plannedShowtimes);
      assert.ok(refreshed.insertedShowtimes > 0);
      const fresh = await db('showtimes').where('starts_at', '>=', `${fromDate}T00:00:00+07:00`);
      const modernIds = new Set(MODERN_TARGETS.map(movie => movie.id));
      assert.ok(fresh.every(row => modernIds.has(row.movie_id)));
      assert.ok(fresh.some(row => MODERN_TARGETS.slice(5).some(movie => movie.id === row.movie_id)));
      const afterRefresh = await snapshotTables(db);
      await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
      assert.equal(await snapshotTables(db), afterRefresh);
    });
  }
});

test('S08 modern upgrade refuses all writes when an operator edited a retiring film', async () => {
  await withScratchSchema(async db => {
    await seedRetrospective(db);
    await db('movies').where({ id: B12_NEW_MOVIES[0].id }).update({ title: 'Operator edit' });
    const before = await snapshotTables(db);
    const report = await runModernUpgrade(db, await loadModernCatalog(), { apply: true, confirm: true });
    assert.equal(report.blocked, true);
    assert.equal(report.plan.retirement.conflicts[0].id, B12_NEW_MOVIES[0].id);
    assert.deepEqual([report.inserted, report.updated, report.archived], [0, 0, 0]);
    assert.equal(await snapshotTables(db), before);
  });
});

test('S08 concurrent bootstrap, import and refresh writers do not mix generations', async () => {
  await withScratchSchema(async db => {
    await seedRetrospective(db);
    const movies = await loadModernCatalog();
    const opts = { apply: true, confirm: true };
    const results = await Promise.all([runModernUpgrade(db, movies, opts), runModernUpgrade(db, movies, opts), seedCatalog(db)]);
    assert.deepEqual(results.slice(0, 2).map(r => r.inserted).sort((a, b) => a - b), [0, 19]);
    const fromDate = addDaysToDateString(resolveVietnamToday(), 22);
    const refresh = () => runScheduleRefresh(db, { ...opts, fromDate, days: 2 });
    const counts = (await Promise.all([refresh(), refresh()])).map(r => r.insertedShowtimes);
    assert.equal(Math.min(...counts), 0);
    assert.ok(Math.max(...counts) > 0);
    assert.equal((await db('movies').whereNull('archived_at')).length, 24);
    const snapshot = await snapshotTables(db);
    await Promise.all([seedCatalog(db), refresh(), runModernUpgrade(db, movies, opts)]);
    assert.equal(await snapshotTables(db), snapshot);
  });
});

test('S08 rejects edits to original B12 metadata even without a timestamp change', async () => {
  await withScratchSchema(async db => {
    const original = require('../../db/b12-original-media.json');
    await db('movies').insert(original);
    const movies = await loadModernCatalog();
    const dry = await runModernUpgrade(db, movies);
    assert.equal(dry.blocked, false);
    assert.equal(dry.plan.retirement.archive.length, 19);
    await db('movies').where({ id: original[6].id }).update({ director: 'Operator' });
    await db('movies').where({ id: original[0].id }).update({ description: 'Custom synopsis' });
    const before = await snapshotTables(db);
    const conflict = await runModernUpgrade(db, movies, { apply: true, confirm: true });
    assert.equal(conflict.blocked, true);
    assert.deepEqual(conflict.plan.retirement.conflicts[0].changedFields, ['director']);
    assert.deepEqual(conflict.plan.conflicts[0].changedFields, ['description']);
    assert.equal(await snapshotTables(db), before);
  });
});


test('S08 review: Admin deletion survives seed restart and refresh without resurrecting films', async () => {
  await withScratchSchema(async db => {
    await seedCatalog(db);
    const movie = await db('movies').where({ title: 'Wicked' }).first();
    assert.ok(movie);
    assert.equal((await db('showtimes').where({ movie_id: movie.id })).length, 0);
    await new MovieService(new MovieRepository(db)).deleteMovie(movie.id);
    assert.equal(await db('movies').where({ id: movie.id }).first(), undefined);
    const before = await snapshotTables(db);
    // Exact Knex seed runner used by npm run db:seed, plus the staging/D13 registry.
    await db.seed.run({ directory: fileURLToPath(new URL('../../db/seeds', import.meta.url)), loadExtensions: ['.cjs'] });
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), before);
    // Simulate a pre-fix S08.2 database that already deleted an unscheduled film.
    const markerMigration = require('../../db/migrations/20261215000100_s08_catalog_installation.cjs');
    await markerMigration.down(db);
    await markerMigration.up(db);
    assert.equal(await snapshotTables(db), before);
    await seedCatalog(db);
    assert.equal(await snapshotTables(db), before);
    const fromDate = addDaysToDateString(resolveVietnamToday(), 20);
    const dry = await runScheduleRefresh(db, { fromDate, days: 10 });
    assert.equal(dry.datasetVersion, '2026.12-s08.2');
    assert.equal(await snapshotTables(db), before);
    const applied = await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
    assert.ok(applied.insertedShowtimes > 0);
    assert.equal((await db('showtimes').where({ movie_id: movie.id })).length, 0);
    const after = await snapshotTables(db);
    const retry = await runScheduleRefresh(db, { fromDate, days: 10, apply: true, confirm: true });
    assert.equal(retry.insertedShowtimes, 0);
    const importRetry = await runModernUpgrade(db, await loadModernCatalog(), { apply: true, confirm: true });
    assert.equal(importRetry.blocked, true);
    assert.ok(importRetry.plan.conflicts.some(c => c.id === movie.id && c.changedFields.includes('deleted_after_installation')));
    assert.equal(await snapshotTables(db), after);
  });
});


test('S08 review: profile PATCH persists partial updates and null for the authenticated owner only', async () => {
  await withScratchSchema(async db => {
    const owner = randomUUID(), other = randomUUID();
    await db('users').insert([
      { id: owner, email: 'profile-owner@example.invalid', password_hash: 'test', role: 'customer', email_verified: true },
      { id: other, email: 'profile-other@example.invalid', password_hash: 'test', role: 'customer', email_verified: true, full_name: 'Other Person', phone: '0901111111' },
    ]);
    const app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const token = bearer({ userId: owner, role: 'customer' });
    const patch = body => request(app).patch('/api/v1/users/me').set('Authorization', token).send(body);
    const original = await db('users').where({ id: other }).first();
    const initial = await db('users').where({ id: owner }).first();
    const a = await patch({ fullName: 'Hà An' }).expect(200);
    assert.equal(a.body.data.fullName, 'Hà An');
    assert.equal(a.body.data.phone, null);
    assert.equal(a.body.data.id, owner);
    assert.equal(a.body.data.role, 'customer');
    assert.equal(a.body.data.email, initial.email);
    assert.match(a.headers['cache-control'], /no-store/);
    assert.equal((await db('users').where({ id: owner }).first()).full_name, 'Hà An');
    const b = await patch({ phone: '0900000000' }).expect(200);
    assert.equal(b.body.data.phone, '0900000000');
    assert.equal(b.body.data.fullName, 'Hà An');
    assert.equal((await db('users').where({ id: owner }).first()).phone, '0900000000');
    await patch({ phone: null }).expect(200);
    await patch({ role: 'admin' }).expect(400);
    await patch({}).expect(400);
    await patch({ id: other, fullName: 'Unauthorized' }).expect(400);
    const read = await request(app).get('/api/v1/users/me').set('Authorization', token).expect(200);
    assert.equal(read.body.data.fullName, 'Hà An');
    assert.equal(read.body.data.phone, null);
    const saved = await db('users').where({ id: owner }).first();
    assert.equal(saved.phone, null);
    assert.equal(saved.full_name, 'Hà An');
    for (const key of ['id','email','role','email_verified','password_hash','authorization_version','created_at']) {
      assert.deepEqual(saved[key], initial[key]);
    }
    assert.deepEqual(await db('users').where({ id: other }).first(), original);
    assert.ok(!Object.hasOwn(read.body.data, 'password_hash'));
  });
});


test('S08 review: public prices hide archived movies and unchanged foundation cinema without deleting prices', async () => {
  await withScratchSchema(async db => {
    const oldFlag = process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE;
    try {
      await seedCatalog(db);
      // The original foundation showtime ID has a non-RFC UUID variant and
      // cannot be sent through the public query schema. Use an API-valid
      // screening in the same unchanged foundation cinema instead.
      const foundationShowtime = randomUUID();
      const foundationRoom = await db('rooms').where({ cinema_id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa' }).first();
      const activeMovie = await db('movies').whereNull('archived_at').where({ status: 'now_showing' }).first();
      assert.ok(foundationRoom && activeMovie);
      const startsAt = new Date(Date.now() + 60 * 86400000);
      await db('showtimes').insert({
        id: foundationShowtime, movie_id: activeMovie.id, room_id: foundationRoom.id,
        starts_at: startsAt, ends_at: new Date(+startsAt + activeMovie.duration_minutes * 60000),
        status: 'draft',
      });
      await db('prices').insert({ showtime_id: foundationShowtime, seat_type: 'standard', amount_vnd: 10000 });
      const app = createApp({ database: db });
      process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE = '0';
      const visible = await request(app).get('/api/v1/prices').query({ showtimeId: foundationShowtime }).expect(200);
      assert.equal(visible.body.data.length, 1);
      assert.equal(visible.body.data[0].showtimeId, foundationShowtime);
      assert.equal(visible.body.data[0].amountVnd, 10000);
      const invalid = await request(app).get('/api/v1/prices')
        .query({ showtimeId: 'dddddddd-dddd-4ddd-dddd-dddddddddddd' }).expect(400);
      assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
      process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE = '1';
      const hidden = await request(app).get('/api/v1/prices').query({ showtimeId: foundationShowtime }).expect(200);
      assert.deepEqual(hidden.body.data, []);
      const publicList = await request(app).get('/api/v1/prices').expect(200);
      assert.ok(publicList.body.data.length > 0);
      assert.ok(!publicList.body.data.some(price => price.showtimeId === foundationShowtime));
      // Independently prove archive exclusion even when foundation hiding is off.
      process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE = '0';
      await db('movies').where({ id: activeMovie.id }).update({ archived_at: db.fn.now() });
      const archived = await request(app).get('/api/v1/prices').query({ showtimeId: foundationShowtime }).expect(200);
      assert.deepEqual(archived.body.data, []);
      assert.equal((await db('prices').where({ showtime_id: foundationShowtime })).length, 1);
    } finally {
      if (oldFlag === undefined) delete process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE;
      else process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE = oldFlag;
    }
  });
});
