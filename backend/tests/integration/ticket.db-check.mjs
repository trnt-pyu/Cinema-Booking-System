/**
 * D-04: Real PostgreSQL schema/constraint checks.
 * Requires a dedicated database named cinema_test.
 * Does not implement or claim to test Ticket Issuance (D-05).
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) {
  throw new Error('TEST_DATABASE_URL must point to a dedicated cinema_test database');
}

const parsed = new URL(connection);
if (decodeURIComponent(parsed.pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run integration tests outside database cinema_test');
}

const db = knex({
  client: 'pg',
  connection,
  pool: { min: 0, max: 2 },
});

const hash = (value) => createHash('sha256').update(value).digest('hex');

function isPgErrorCode(code) {
  return (error) => error?.code === code;
}

test('D-04: PostgreSQL migrations, Ticket FK/unique constraints and check-in schema', async (t) => {
  t.after(async () => db.destroy());

  const expectedMigrations = [
    '20261111000100_auth_cinema.cjs',
    '20261111000200_movie_showtime.cjs',
    '20261111000300_booking.cjs',
    '20261111000400_ticket.cjs',
    '20261117000100_auth_sessions_verification_assignments.cjs',
    '20261124000100_c01_booking_constraints.cjs',
    '20261125000100_c02_cancellation_intents.cjs',
  ];

  const rows = await db('knex_migrations').select('name');
  const applied = new Set(rows.map((row) => row.name));
  for (const name of expectedMigrations) {
    assert.ok(applied.has(name), `Missing migration: ${name}`);
  }

  // All fixture inserts are rolled back even when assertions succeed.
  const rollbackSentinel = new Error('D04_ROLLBACK_TEST_FIXTURES');
  let assertionsCompleted = false;

  try {
    await db.transaction(async (trx) => {
      const [cinema] = await trx('cinemas')
        .insert({ name: `D04 CI ${randomUUID()}`, address: 'Test only' })
        .returning('id');

      const [room] = await trx('rooms')
        .insert({ cinema_id: cinema.id, name: 'D04 test room' })
        .returning('id');

      const [seat1] = await trx('seats')
        .insert({ room_id: room.id, row_label: 'A', seat_number: 1 })
        .returning('id');
      const [seat2] = await trx('seats')
        .insert({ room_id: room.id, row_label: 'A', seat_number: 2 })
        .returning('id');

      const [movie] = await trx('movies')
        .insert({ title: 'D04 CI Movie', duration_minutes: 100 })
        .returning('id');

      const [showtime] = await trx('showtimes')
        .insert({
          movie_id: movie.id,
          room_id: room.id,
          starts_at: '2030-05-20T10:00:00.000Z',
          ends_at: '2030-05-20T11:40:00.000Z',
        })
        .returning('id');

      const [showtimeSeat1] = await trx('showtime_seats')
        .insert({ showtime_id: showtime.id, seat_id: seat1.id, status: 'sold' })
        .returning('id');
      const [showtimeSeat2] = await trx('showtime_seats')
        .insert({ showtime_id: showtime.id, seat_id: seat2.id, status: 'sold' })
        .returning('id');

      const [booking] = await trx('bookings')
        .insert({
          showtime_id: showtime.id,
          reference_code: `D04-${randomUUID()}`,
          guest_email: 'ci@example.invalid',
          status: 'confirmed',
          total_amount_vnd: 170000,
        })
        .returning('id');

      const [bookingSeat1] = await trx('booking_seats')
        .insert({ booking_id: booking.id, showtime_seat_id: showtimeSeat1.id, unit_price_vnd: 85000 })
        .returning('id');
      const [bookingSeat2] = await trx('booking_seats')
        .insert({ booking_id: booking.id, showtime_seat_id: showtimeSeat2.id, unit_price_vnd: 85000 })
        .returning('id');

      const qrHash = hash(randomUUID());
      const [ticket] = await trx('tickets')
        .insert({ booking_id: booking.id, booking_seat_id: bookingSeat1.id, qr_token_hash: qrHash })
        .returning(['id', 'status']);
      assert.equal(ticket.status, 'valid');

      // A nested Knex transaction creates a PostgreSQL SAVEPOINT. Expected
      // database constraint failures will not abort our outer transaction.
      await assert.rejects(
        trx.transaction(async (sp) => {
          await sp('tickets').insert({
            booking_id: booking.id,
            booking_seat_id: bookingSeat1.id,
            qr_token_hash: hash(randomUUID()),
          });
        }),
        isPgErrorCode('23505'), // unique booking_seat_id
      );

      await assert.rejects(
        trx.transaction(async (sp) => {
          await sp('tickets').insert({
            booking_id: booking.id,
            booking_seat_id: bookingSeat2.id,
            qr_token_hash: qrHash,
          });
        }),
        isPgErrorCode('23505'), // unique qr_token_hash
      );

      await assert.rejects(
        trx.transaction(async (sp) => {
          await sp('tickets').insert({
            booking_id: booking.id,
            booking_seat_id: randomUUID(),
            qr_token_hash: hash(randomUUID()),
          });
        }),
        isPgErrorCode('23503'), // foreign key
      );

      const updatedOnce = await trx('tickets')
        .where({ id: ticket.id, status: 'valid' })
        .update({ status: 'used', checked_in_at: trx.fn.now() });
      const updatedTwice = await trx('tickets')
        .where({ id: ticket.id, status: 'valid' })
        .update({ status: 'used', checked_in_at: trx.fn.now() });
      assert.equal(updatedOnce, 1);
      assert.equal(updatedTwice, 0);

      await trx('ticket_checkins').insert({ ticket_id: ticket.id, result: 'accepted' });
      const checkin = await trx('ticket_checkins').where({ ticket_id: ticket.id }).first();
      assert.equal(checkin.result, 'accepted');

      assertionsCompleted = true;
      throw rollbackSentinel;
    });
  } catch (error) {
    if (error !== rollbackSentinel) throw error;
  }

  assert.ok(assertionsCompleted, 'Integration assertions did not finish');
});
