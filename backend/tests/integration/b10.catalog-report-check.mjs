/**
 * B-10: Real PostgreSQL integration tests for Admin Combo CRUD, Booking Price Snapshots,
 * Movie timeSlot filtering / FK delete guard, and Revenue/Occupancy Reports after Payment states.
 * Explicitly restricted to an isolated database named cinema_test.
 * Usage: TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/b10.catalog-report-check.mjs
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { assertHttpResponse } from '../../scripts/d13-openapi-check.mjs';
import { createApp } from '../../src/app.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const require = createRequire(import.meta.url);
const productCatalogMigration = require(
  '../../db/migrations/20261206000200_b10_product_catalog_fields.cjs',
);

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
const parsed = new URL(connection);
if (decodeURIComponent(parsed.pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to test B-10 integration against a database other than cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });
const rollbackSentinel = new Error('B10_MIGRATION_ROLLBACK');

test('B-10: combo CRUD + snapshots + movie timeSlot/FK 409 + reports on PostgreSQL', async (t) => {
  const tag = randomUUID();
  const adminId = randomUUID();
  const managerId = randomUUID();
  const customerId = randomUUID();
  const adminAuth = bearer({ userId: adminId, role: 'admin' });
  const managerAuth = bearer({ userId: managerId, role: 'manager' });
  const customerAuth = bearer({ userId: customerId, role: 'customer' });

  const cleanup = {
    bookingIds: [],
    showtimeIds: [],
    seatIds: [],
    roomIds: [],
    cinemaIds: [],
    movieIds: [],
    productIds: [],
  };

  t.after(async () => {
    try {
      if (cleanup.bookingIds.length > 0) {
        await db('tickets').whereIn('booking_id', cleanup.bookingIds).del().catch(() => {});
        await db('payments').whereIn('booking_id', cleanup.bookingIds).del().catch(() => {});
        await db('booking_items').whereIn('booking_id', cleanup.bookingIds).del();
        await db('booking_seats').whereIn('booking_id', cleanup.bookingIds).del();
        await db('bookings').whereIn('id', cleanup.bookingIds).del();
      }
      if (cleanup.showtimeIds.length > 0) {
        await db('showtime_seats').whereIn('showtime_id', cleanup.showtimeIds).del();
        await db('prices').whereIn('showtime_id', cleanup.showtimeIds).del();
        await db('showtimes').whereIn('id', cleanup.showtimeIds).del();
      }
      if (cleanup.seatIds.length > 0) {
        await db('seats').whereIn('id', cleanup.seatIds).del();
      }
      if (cleanup.roomIds.length > 0) {
        await db('rooms').whereIn('id', cleanup.roomIds).del();
      }
      if (cleanup.movieIds.length > 0) {
        await db('movies').whereIn('id', cleanup.movieIds).del();
      }
      if (cleanup.productIds.length > 0) {
        await db('products').whereIn('id', cleanup.productIds).del();
      }
      await db('staff_assignments').where({ user_id: managerId }).del().catch(() => {});
      if (cleanup.cinemaIds.length > 0) {
        await db('cinemas').whereIn('id', cleanup.cinemaIds).del();
      }
      await db('users').whereIn('id', [adminId, managerId, customerId]).del();
    } finally {
      await db.destroy();
    }
  });

  // 1. Verify B-10 migration up/down roundtrip in a rolled-back transaction
  try {
    await db.transaction(async (trx) => {
      await productCatalogMigration.down(trx);
      await productCatalogMigration.up(trx);
      const hasIsActive = await trx.schema.hasColumn('products', 'is_active');
      const hasDescription = await trx.schema.hasColumn('products', 'description');
      assert.equal(hasIsActive, true);
      assert.equal(hasDescription, true);
      throw rollbackSentinel;
    });
  } catch (error) {
    if (error !== rollbackSentinel) throw error;
  }

  // 2. Seed users, cinemas, rooms, seats, movies, showtimes
  await db('users').insert([
    { id: adminId, email: `admin-${tag}@example.test`, password_hash: 'test', role: 'admin', email_verified: true },
    { id: managerId, email: `mgr-${tag}@example.test`, password_hash: 'test', role: 'manager', email_verified: true },
    { id: customerId, email: `cust-${tag}@example.test`, password_hash: 'test', role: 'customer', email_verified: true },
  ]);

  const [cinema1] = await db('cinemas').insert({ name: `B10 Cinema 1 ${tag}`, address: 'Addr 1' }).returning('*');
  const [cinema2] = await db('cinemas').insert({ name: `B10 Cinema 2 ${tag}`, address: 'Addr 2' }).returning('*');
  cleanup.cinemaIds.push(cinema1.id, cinema2.id);

  await db('staff_assignments').insert({ user_id: managerId, cinema_id: cinema1.id, role: 'manager' });

  const [room1] = await db('rooms').insert({ cinema_id: cinema1.id, name: 'Room 1' }).returning('*');
  const [room2] = await db('rooms').insert({ cinema_id: cinema2.id, name: 'Room 2' }).returning('*');
  cleanup.roomIds.push(room1.id, room2.id);

  const [seat1] = await db('seats').insert({
    room_id: room1.id, row_label: 'A', seat_number: 1, seat_type: 'standard',
  }).returning('*');
  const [seat2] = await db('seats').insert({
    room_id: room1.id, row_label: 'A', seat_number: 2, seat_type: 'standard',
  }).returning('*');
  cleanup.seatIds.push(seat1.id, seat2.id);

  const [movieEvening] = await db('movies').insert({
    title: `B10 Evening ${tag}`, duration_minutes: 100, status: 'now_showing',
  }).returning('*');
  const [movieDraftOnly] = await db('movies').insert({
    title: `B10 Draft ${tag}`, duration_minutes: 100, status: 'now_showing',
  }).returning('*');
  cleanup.movieIds.push(movieEvening.id, movieDraftOnly.id);

  const [showtime1] = await db('showtimes').insert({
    movie_id: movieEvening.id,
    room_id: room1.id,
    starts_at: '2027-02-01T12:30:00.000Z', // 19:30 Asia/Ho_Chi_Minh (evening)
    ends_at: '2027-02-01T14:10:00.000Z',
    status: 'on_sale',
  }).returning('*');
  const [showtimeDraft] = await db('showtimes').insert({
    movie_id: movieDraftOnly.id,
    room_id: room1.id,
    starts_at: '2027-02-01T12:30:00.000Z',
    ends_at: '2027-02-01T14:10:00.000Z',
    status: 'draft',
  }).returning('*');
  cleanup.showtimeIds.push(showtime1.id, showtimeDraft.id);

  await db('prices').insert({ showtime_id: showtime1.id, seat_type: 'standard', amount_vnd: 90000 });
  await db('showtime_seats').insert([
    { showtime_id: showtime1.id, seat_id: seat1.id, status: 'available' },
    { showtime_id: showtime1.id, seat_id: seat2.id, status: 'available' },
  ]);

  const app = createApp({ database: db });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  app.locals.bookingAccessTokenSecret = 'b10-integration-booking-secret-32-bytes';

  // 3. Admin Combo CRUD & Public active filter
  const createComboRes = await request(app)
    .post('/api/v1/admin/products')
    .set('Authorization', adminAuth)
    .send({ name: `B10 Combo ${tag}`, priceVnd: 75000, description: '1 bap + 1 nuoc' });
  assertHttpResponse('/api/v1/admin/products','post',201,createComboRes);
  const comboId = createComboRes.body.data.productId;
  cleanup.productIds.push(comboId);

  const publicProductsRes = await request(app).get('/api/v1/products');
  assertHttpResponse('/api/v1/products','get',200,publicProductsRes);
  const foundPublic = publicProductsRes.body.data.find((p) => p.productId === comboId);
  assert.ok(foundPublic);
  assert.deepEqual(Object.keys(foundPublic).sort(), ['description', 'imageUrl', 'name', 'priceVnd', 'productId']);
  assert.equal(foundPublic.description, '1 bap + 1 nuoc');

  // Create booking with combo -> snapshots 75000
  const bookingRes = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', customerAuth)
    .set('Idempotency-Key', randomUUID())
    .send({
      showtimeId: showtime1.id,
      seatIds: [seat1.id],
      combos: [{ productId: comboId, quantity: 1 }],
    });
  assert.equal(bookingRes.status, 201);
  const bookingId = bookingRes.body.data.bookingId;
  cleanup.bookingIds.push(bookingId);
  assert.equal(bookingRes.body.data.totalAmountVnd, 165000);

  // Update combo price -> existing booking_items snapshot stays 75000
  const updateComboRes = await request(app)
    .patch(`/api/v1/admin/products/${comboId}`)
    .set('Authorization', adminAuth)
    .send({ priceVnd: 95000 });
  assert.equal(updateComboRes.status, 200);
  const itemRow = await db('booking_items').where({ booking_id: bookingId, product_id: comboId }).first();
  assert.equal(Number(itemRow.unit_price_vnd), 75000);

  // Deleting referenced combo -> 409 RESOURCE_IN_USE
  const deleteUsedCombo = await request(app)
    .delete(`/api/v1/admin/products/${comboId}`)
    .set('Authorization', adminAuth);
  assertHttpResponse('/api/v1/admin/products/{id}','delete',409,deleteUsedCombo);
  assert.equal(deleteUsedCombo.body.error.code, 'RESOURCE_IN_USE');

  // Disabling combo hides from public /products and rejects new booking
  const deactivateRes = await request(app)
    .patch(`/api/v1/admin/products/${comboId}`)
    .set('Authorization', adminAuth)
    .send({ isActive: false });
  assert.equal(deactivateRes.status, 200);

  const publicAfterDisable = await request(app).get('/api/v1/products');
  assert.equal(publicAfterDisable.body.data.some((p) => p.productId === comboId), false);

  const inactiveBookingRes = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', customerAuth)
    .set('Idempotency-Key', randomUUID())
    .send({
      showtimeId: showtime1.id,
      seatIds: [seat2.id],
      combos: [{ productId: comboId, quantity: 1 }],
    });
  assert.equal(inactiveBookingRes.status, 404);
  assert.equal(inactiveBookingRes.body.error.code, 'PRODUCT_NOT_FOUND');

  // 3b. Admin Products RBAC, filtering (q + isActive), no-store header, and unused DELETE 200
  const unauthProducts = await request(app).get('/api/v1/admin/products');
  assert.equal(unauthProducts.status, 401);
  const mgrProducts = await request(app).get('/api/v1/admin/products').set('Authorization', managerAuth);
  assert.equal(mgrProducts.status, 403);
  const custProducts = await request(app).get('/api/v1/admin/products').set('Authorization', customerAuth);
  assert.equal(custProducts.status, 403);

  const adminFilteredProducts = await request(app)
    .get(`/api/v1/admin/products?q=${encodeURIComponent(tag)}&isActive=false`)
    .set('Authorization', adminAuth);
  assertHttpResponse('/api/v1/admin/products','get',200,adminFilteredProducts);
  assert.match(String(adminFilteredProducts.headers['cache-control'] || ''), /no-store/i);
  assert.equal(adminFilteredProducts.body.data.some((p) => p.productId === comboId), true);

  const unusedComboRes = await request(app)
    .post('/api/v1/admin/products')
    .set('Authorization', adminAuth)
    .send({ name: `B10 Unused ${tag}`, priceVnd: 55000 });
  assert.equal(unusedComboRes.status, 201);
  const unusedComboId = unusedComboRes.body.data.productId;
  cleanup.productIds.push(unusedComboId);
  const deleteUnusedCombo = await request(app)
    .delete(`/api/v1/admin/products/${unusedComboId}`)
    .set('Authorization', adminAuth);
  assert.equal(deleteUnusedCombo.status, 200);
  assert.equal(deleteUnusedCombo.body.data.deleted, true);

  // 4. Movie timeSlot filter, autocomplete search, and FK delete guard
  const eveningMovies = await request(app).get(`/api/v1/movies?cinemaId=${cinema1.id}&timeSlot=evening`);
  assertHttpResponse('/api/v1/movies','get',200,eveningMovies);
  assert.equal(eveningMovies.body.data.some((m) => m.id === movieEvening.id), true);
  assert.equal(eveningMovies.body.data.some((m) => m.id === movieDraftOnly.id), false);

  const combinedDateMovies = await request(app)
    .get(`/api/v1/movies?cinemaId=${cinema1.id}&date=2027-02-01&timeSlot=evening`);
  assert.equal(combinedDateMovies.status, 200);
  assert.equal(combinedDateMovies.body.data.some((m) => m.id === movieEvening.id), true);
  assert.equal(combinedDateMovies.body.data.some((m) => m.id === movieDraftOnly.id), false);

  const autocompleteMovies = await request(app)
    .get(`/api/v1/movies/search?q=${encodeURIComponent(tag)}`);
  assert.equal(autocompleteMovies.status, 200);
  assert.equal(autocompleteMovies.body.data.some((m) => m.id === movieEvening.id), true);

  const morningMovies = await request(app).get(`/api/v1/movies?cinemaId=${cinema1.id}&timeSlot=morning`);
  assert.equal(morningMovies.status, 200);
  assert.equal(morningMovies.body.data.some((m) => m.id === movieEvening.id), false);

  const deleteMovieWithShowtime = await request(app)
    .delete(`/api/v1/movies/${movieEvening.id}`)
    .set('Authorization', adminAuth);
  assert.equal(deleteMovieWithShowtime.status, 409);
  assert.equal(deleteMovieWithShowtime.body.error.code, 'RESOURCE_IN_USE');

  // 5. Reports only count confirmed bookings (ignore failed/refunded payments) and enforce Manager scope
  const paymentIdempotencyKeyRaw = `idem-b10-${tag}`;
  await db('bookings').where({ id: bookingId }).update({ status: 'confirmed' });
  await db('payments').insert({
    booking_id: bookingId,
    amount_vnd: 165000,
    status: 'succeeded',
    provider_reference: `SIM_OK_${tag}`,
    idempotency_key: paymentIdempotencyKeyRaw,
    paid_at: new Date(),
  });

  const failedBookingId = randomUUID();
  const refundedBookingId = randomUUID();
  cleanup.bookingIds.push(failedBookingId, refundedBookingId);
  await db('bookings').insert([
    {
      id: failedBookingId,
      reference_code: `B10F-${tag.slice(0, 8)}`,
      showtime_id: showtime1.id,
      user_id: customerId,
      status: 'cancelled',
      total_amount_vnd: 90000,
    },
    {
      id: refundedBookingId,
      reference_code: `B10R-${tag.slice(0, 8)}`,
      showtime_id: showtime1.id,
      user_id: customerId,
      status: 'cancelled',
      total_amount_vnd: 120000,
    },
  ]);
  await db('payments').insert([
    {
      booking_id: failedBookingId,
      amount_vnd: 90000,
      status: 'failed',
      provider_reference: `SIM_FAIL_${tag}`,
    },
    {
      booking_id: refundedBookingId,
      amount_vnd: 120000,
      status: 'refunded',
      provider_reference: `SIM_REFUND_${tag}`,
      paid_at: new Date(),
      refunded_at: new Date(),
    },
  ]);

  const mgrAllowedReport = await request(app)
    .get(`/api/v1/reports/revenue?movieId=${movieEvening.id}`)
    .set('Authorization', managerAuth);
  assertHttpResponse('/api/v1/reports/revenue','get',200,mgrAllowedReport);
  assert.equal(mgrAllowedReport.body.data.summary.confirmedBookings, 1);
  assert.equal(mgrAllowedReport.body.data.summary.totalRevenueVnd, 165000);
  assert.equal(mgrAllowedReport.body.data.summary.ticketsSold, 1);

  const mgrDeniedReport = await request(app)
    .get(`/api/v1/reports/revenue?cinemaId=${cinema2.id}`)
    .set('Authorization', managerAuth);
  assertHttpResponse('/api/v1/reports/revenue','get',403,mgrDeniedReport);
  assert.equal(mgrDeniedReport.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');

  // 5b. Occupancy report reflects sold vs available seats and enforces Manager scope
  await db('showtime_seats')
    .where({ showtime_id: showtime1.id, seat_id: seat1.id })
    .update({ status: 'sold' });

  const mgrAllowedOccupancy = await request(app)
    .get(`/api/v1/reports/occupancy?movieId=${movieEvening.id}`)
    .set('Authorization', managerAuth);
  assertHttpResponse('/api/v1/reports/occupancy','get',200,mgrAllowedOccupancy);
  assert.equal(mgrAllowedOccupancy.body.data.summary.totalSeats, 2);
  assert.equal(mgrAllowedOccupancy.body.data.summary.bookedSeats, 1);
  assert.equal(mgrAllowedOccupancy.body.data.summary.occupancyRatePercent, 50);
  assert.equal(mgrAllowedOccupancy.body.data.byCinema.length, 1);
  assert.equal(mgrAllowedOccupancy.body.data.byCinema[0].cinemaId, cinema1.id);

  const mgrDeniedOccupancy = await request(app)
    .get(`/api/v1/reports/occupancy?cinemaId=${cinema2.id}`)
    .set('Authorization', managerAuth);
  assertHttpResponse('/api/v1/reports/occupancy','get',403,mgrDeniedOccupancy);
  assert.equal(mgrDeniedOccupancy.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');

  // 5c. Admin Bookings management API enforces Admin/Manager scope, no-store, and redacts PII/payment/ticket secrets
  const [showtimeCinema2] = await db('showtimes').insert({
    movie_id: movieEvening.id,
    room_id: room2.id,
    starts_at: '2027-02-01T12:30:00.000Z',
    ends_at: '2027-02-01T14:10:00.000Z',
    status: 'on_sale',
  }).returning('*');
  cleanup.showtimeIds.push(showtimeCinema2.id);

  const guestEmailRaw = `guest-b10-${tag}@example.test`;
  const guestPhoneRaw = '0909888777';
  const qrTokenHashRaw = `qr-secret-${tag}`;
  const manualCodeHashRaw = `manual-${tag}`;
  const guestBookingId = randomUUID();
  const cinema2BookingId = randomUUID();
  cleanup.bookingIds.push(guestBookingId, cinema2BookingId);

  await db('bookings').insert([
    {
      id: guestBookingId,
      reference_code: `B10G-${tag.slice(0, 8)}`,
      showtime_id: showtime1.id,
      user_id: null,
      guest_full_name: 'Khach B10',
      guest_email: guestEmailRaw,
      guest_phone: guestPhoneRaw,
      status: 'confirmed',
      total_amount_vnd: 90000,
    },
    {
      id: cinema2BookingId,
      reference_code: `B10C2-${tag.slice(0, 8)}`,
      showtime_id: showtimeCinema2.id,
      user_id: customerId,
      status: 'confirmed',
      total_amount_vnd: 110000,
    },
  ]);

  const bookingSeatRow = await db('booking_seats').where({ booking_id: bookingId }).first();
  assert.ok(bookingSeatRow);
  await db('tickets').insert({
    booking_id: bookingId,
    booking_seat_id: bookingSeatRow.id,
    qr_token_hash: qrTokenHashRaw,
    manual_code_hash: manualCodeHashRaw,
    status: 'valid',
  });

  const adminBookingsRes = await request(app)
    .get(`/api/v1/admin/bookings?query=${encodeURIComponent(bookingRes.body.data.referenceCode)}`)
    .set('Authorization', adminAuth);
  assert.equal(adminBookingsRes.status, 200);
  assert.match(String(adminBookingsRes.headers['cache-control'] || ''), /no-store/i);
  assert.equal(adminBookingsRes.body.data.some((b) => b.bookingId === bookingId), true);

  const adminAllBookingsRes = await request(app)
    .get('/api/v1/admin/bookings?limit=100')
    .set('Authorization', adminAuth);
  assert.equal(adminAllBookingsRes.status, 200);
  assert.ok(adminAllBookingsRes.body.summary.totalBookings >= 5);
  assert.equal(adminAllBookingsRes.body.data.some((b) => b.bookingId === cinema2BookingId), true);

  const mgrBookingsRes = await request(app)
    .get('/api/v1/admin/bookings?limit=100')
    .set('Authorization', managerAuth);
  assert.equal(mgrBookingsRes.status, 200);
  assert.equal(mgrBookingsRes.body.data.some((b) => b.bookingId === bookingId), true);
  assert.equal(mgrBookingsRes.body.data.some((b) => b.bookingId === guestBookingId), true);
  assert.equal(mgrBookingsRes.body.data.some((b) => b.bookingId === cinema2BookingId), false);
  assert.equal(mgrBookingsRes.body.data.every((b) => b.showtime.cinemaId === cinema1.id), true);

  const mgrGuestBooking = mgrBookingsRes.body.data.find((b) => b.bookingId === guestBookingId);
  assert.ok(mgrGuestBooking.customer?.emailMasked);
  assert.equal(mgrGuestBooking.customer.emailMasked.includes('@example.test'), true);
  assert.notEqual(mgrGuestBooking.customer.emailMasked, guestEmailRaw);

  const mgrConfirmedBooking = mgrBookingsRes.body.data.find((b) => b.bookingId === bookingId);
  assert.equal(mgrConfirmedBooking.tickets?.count, 1);
  assert.equal(mgrConfirmedBooking.tickets?.byStatus?.valid, 1);

  const serializedMgrBookings = JSON.stringify(mgrBookingsRes.body);
  assert.equal(serializedMgrBookings.includes(guestEmailRaw), false);
  assert.equal(serializedMgrBookings.includes(guestPhoneRaw), false);
  assert.equal(serializedMgrBookings.includes(qrTokenHashRaw), false);
  assert.equal(serializedMgrBookings.includes(manualCodeHashRaw), false);
  assert.equal(serializedMgrBookings.includes(`SIM_OK_${tag}`), false);
  assert.equal(serializedMgrBookings.includes(`SIM_FAIL_${tag}`), false);
  assert.equal(serializedMgrBookings.includes(`SIM_REFUND_${tag}`), false);
  assert.equal(serializedMgrBookings.includes(paymentIdempotencyKeyRaw), false);
  assert.equal(serializedMgrBookings.includes('password_hash'), false);
  assert.equal(serializedMgrBookings.includes('qr_token'), false);

  const mgrDeniedBookings = await request(app)
    .get(`/api/v1/admin/bookings?cinemaId=${cinema2.id}`)
    .set('Authorization', managerAuth);
  assert.equal(mgrDeniedBookings.status, 403);
  assert.equal(mgrDeniedBookings.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');

  const custDeniedBookings = await request(app)
    .get('/api/v1/admin/bookings')
    .set('Authorization', customerAuth);
  assert.equal(custDeniedBookings.status, 403);
  assert.equal(custDeniedBookings.body.error.code, 'FORBIDDEN_ROLE');

  // S08 R02: archive without deleting the movie or its historical FK targets.
  await db('movies').where({ id: movieDraftOnly.id }).update({ archived_at: db.fn.now() });
  for (const status of ['draft', 'on_sale']) {
    const createArchived = await request(app).post('/api/v1/showtimes')
      .set('Authorization', adminAuth)
      .send({ movieId: movieDraftOnly.id, roomId: room1.id, startsAt: '2027-02-02T12:30:00.000Z', status });
    assertHttpResponse('/api/v1/showtimes', 'post', 404, createArchived);
    assert.equal(createArchived.body.error.code, 'RESOURCE_NOT_FOUND');
  }
  const archivedList = await request(app).get(`/api/v1/showtimes?movieId=${movieDraftOnly.id}&status=draft`);
  assert.equal(archivedList.status, 200);
  assert.deepEqual(archivedList.body.data, []);

  const managementPath = '/api/v1/admin/showtimes';
  const archivedQuery = `${managementPath}?movieId=${movieDraftOnly.id}&status=draft`;
  for (const auth of [adminAuth, managerAuth]) {
    const visible = await request(app).get(archivedQuery).set('Authorization', auth);
    assertHttpResponse(managementPath, 'get', 200, visible);
    assert.match(visible.headers['cache-control'], /no-store/i);
    assert.equal(visible.body.pagination.total, 1);
    assert.equal(visible.body.data[0].id, showtimeDraft.id);
    assert.equal(visible.body.data[0].movieArchived, true);
  }
  assert.equal((await request(app).get(archivedQuery)).status, 401);
  assert.equal((await request(app).get(archivedQuery).set('Authorization', customerAuth)).status, 403);
  const crossScope = await request(app).get(`${managementPath}?cinemaId=${cinema2.id}`).set('Authorization', managerAuth);
  assert.equal(crossScope.status, 403);
  assert.equal(crossScope.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');
  const scoped = await request(app).get(`${managementPath}?status=on_sale`).set('Authorization', managerAuth);
  assert.equal(scoped.status, 200);
  assert.ok(scoped.body.data.some(row => row.id === showtime1.id));
  assert.ok(scoped.body.data.every(row => row.cinemaId === cinema1.id));

  for (const auth of [adminAuth, managerAuth]) {
    const reopen = await request(app).patch(`/api/v1/showtimes/${showtimeDraft.id}/status`)
      .set('Authorization', auth).send({ status: 'on_sale' });
    assertHttpResponse('/api/v1/showtimes/{id}/status', 'patch', 422, reopen);
    assert.equal(reopen.body.error.code, 'INVALID_STATUS_TRANSITION');
  }
  assert.equal((await db('showtimes').where({ id: showtimeDraft.id }).first()).status, 'draft');

  await db('movies').where({ id: movieEvening.id }).update({ archived_at: db.fn.now() });
  const archivedOccupancy = await request(app).get(`/api/v1/reports/occupancy?movieId=${movieEvening.id}`)
    .set('Authorization', managerAuth);
  assertHttpResponse('/api/v1/reports/occupancy', 'get', 200, archivedOccupancy);
  const archivedScreening = archivedOccupancy.body.data.byShowtime.find(row => row.showtimeId === showtime1.id);
  assert.equal(archivedScreening?.status, 'on_sale');
  assert.equal(archivedScreening?.movieArchived, true);
  assert.equal(archivedOccupancy.body.data.byShowtime.some(row => row.showtimeId === showtimeCinema2.id), false);
  const changeIdentity = await request(app).patch(`/api/v1/showtimes/${showtime1.id}`)
    .set('Authorization', adminAuth).send({ movieId: movieDraftOnly.id });
  assertHttpResponse('/api/v1/showtimes/{id}', 'patch', 422, changeIdentity);
  assert.equal((await db('showtimes').where({ id: showtime1.id }).first()).movie_id, movieEvening.id);
  for (const status of ['started', 'completed']) {
    const advance = await request(app).patch(`/api/v1/showtimes/${showtime1.id}/status`)
      .set('Authorization', managerAuth).send({ status });
    assertHttpResponse('/api/v1/showtimes/{id}/status', 'patch', 200, advance);
    assert.equal(advance.body.data.status, status);
    assert.equal(advance.body.data.movieId, movieEvening.id);
  }
  const historicalOrders = await request(app)
    .get(`/api/v1/admin/bookings?query=${encodeURIComponent(bookingRes.body.data.referenceCode)}`)
    .set('Authorization', managerAuth);
  assert.equal(historicalOrders.status, 200);
  const historicalOrder = historicalOrders.body.data.find((b) => b.bookingId === bookingId);
  assert.equal(historicalOrder?.tickets?.count, 1);
});
