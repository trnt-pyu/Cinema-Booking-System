import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import knex from 'knex';

const require = createRequire(import.meta.url);
const migration = require('../../db/migrations/20261124000100_c01_booking_constraints.cjs');

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

test('C-01: constraints, legacy sold migration, idempotency, FK and rollback', async (t) => {
  const db = knex({ client: 'pg', connection, pool: { min: 1, max: 1 } });
  const schema = `c01_${randomUUID().replaceAll('-', '')}`;
  t.after(async () => {
    await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    await db.destroy();
  });

  await db.raw('CREATE SCHEMA ??', [schema]);
  await db.raw(`SET search_path TO "${schema}"`);

  await db.schema.createTable('seats', (table) => {
    table.uuid('id').primary();
    table.uuid('couple_pair_id').references('id').inTable('seats');
  });
  await db.schema.createTable('showtimes', (table) => table.uuid('id').primary());
  await db.schema.createTable('bookings', (table) => {
    table.uuid('id').primary();
    table.string('status', 20).notNullable().defaultTo('pending');
  });
  await db.schema.createTable('showtime_seats', (table) => {
    table.uuid('id').primary();
    table.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    table.uuid('seat_id').notNullable().references('id').inTable('seats');
    table.string('status', 20).notNullable().defaultTo('available');
    table.timestamp('hold_expires_at', { useTz: true });
  });
  await db.schema.createTable('payments', (table) => {
    table.uuid('id').primary();
    table.uuid('booking_id').notNullable().references('id').inTable('bookings');
    table.integer('amount_vnd').notNullable();
    table.string('status', 30).notNullable().defaultTo('pending');
  });
  await db.schema.createTable('products', (table) => {
    table.uuid('id').primary();
    table.string('name', 255).notNullable();
    table.integer('price_vnd').notNullable();
  });

  const seatId = randomUUID();
  const showtimeId = randomUUID();
  const bookingId = randomUUID();
  const showtimeSeatId = randomUUID();
  await db('seats').insert({ id: seatId });
  await db('showtimes').insert({ id: showtimeId });
  await db('bookings').insert({ id: bookingId });
  await db('showtime_seats').insert({
    id: showtimeSeatId, showtime_id: showtimeId, seat_id: seatId, status: 'booked',
  });

  await migration.up(db);

  assert.equal((await db('showtime_seats').where({ id: showtimeSeatId }).first()).status, 'sold');
  assert.equal(await db.schema.hasColumn('payments', 'paid_at'), true);

  async function expectPgError(action, code) {
    await assert.rejects(db.transaction((trx) => action(trx)), (error) => error.code === code);
  }

  await expectPgError((trx) => trx('showtime_seats').where({ id: showtimeSeatId }).update({ status: 'reserved' }), '23514');
  await expectPgError((trx) => trx('bookings').insert({ id: randomUUID(), status: 'failed' }), '23514');
  await expectPgError((trx) => trx('payments').insert({ id: randomUUID(), booking_id: bookingId, amount_vnd: 100, status: 'processing' }), '23514');
  await expectPgError((trx) => trx('seats').where({ id: seatId }).update({ couple_pair_id: seatId }), '23514');
  await expectPgError((trx) => trx('showtime_seats').where({ id: showtimeSeatId }).update({
    status: 'held', held_by_booking_id: randomUUID(),
  }), '23503');

  await db('payments').insert({
    id: randomUUID(), booking_id: bookingId, amount_vnd: 100, idempotency_key: 'c01-key',
  });
  await expectPgError((trx) => trx('payments').insert({
    id: randomUUID(), booking_id: bookingId, amount_vnd: 100, idempotency_key: 'c01-key',
  }), '23505');

  await migration.down(db);
  assert.equal(await db.schema.hasColumn('seats', 'couple_pair_id'), true);
  assert.equal(await db.schema.hasColumn('showtime_seats', 'held_by_booking_id'), false);
  assert.equal(await db.schema.hasColumn('payments', 'paid_at'), false);
  assert.equal((await db('showtime_seats').where({ id: showtimeSeatId }).first()).status, 'booked');
});
