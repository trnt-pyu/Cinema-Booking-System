// C-01. Booking, payment, seat-hold, and couple-seat constraints.
exports.up = async function (knex) {
  await knex.schema.alterTable('seats', (t) => {
    t.uuid('couple_pair_id')
      .nullable()
      .references('id')
      .inTable('seats')
      .onDelete('SET NULL');
  });
  await knex.raw(
    'ALTER TABLE seats ADD CONSTRAINT seats_couple_pair_not_self_check CHECK (couple_pair_id IS NULL OR couple_pair_id <> id)',
  );

  await knex.schema.alterTable('showtime_seats', (t) => {
    t.uuid('held_by_booking_id')
      .nullable()
      .references('id')
      .inTable('bookings')
      .onDelete('SET NULL');
    t.index(['held_by_booking_id']);
    t.index(['showtime_id', 'status', 'hold_expires_at']);
  });

  await knex.schema.alterTable('bookings', (t) => {
    t.string('guest_full_name', 255).nullable();
    t.string('guest_phone', 20).nullable();
  });

  await knex.schema.alterTable('payments', (t) => {
    t.string('idempotency_key', 100).nullable().unique();
    t.timestamp('refunded_at', { useTz: true }).nullable();
  });

  await knex.schema.alterTable('products', (t) => {
    t.string('image_url', 500).nullable();
  });

  await knex('showtime_seats').where({ status: 'booked' }).update({ status: 'sold' });
  await knex.raw(
    "ALTER TABLE showtime_seats ADD CONSTRAINT showtime_seats_status_check CHECK (status IN ('available', 'held', 'sold'))",
  );
  await knex.raw(
    "ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired'))",
  );
  await knex.raw(
    "ALTER TABLE payments ADD CONSTRAINT payments_status_check CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded'))",
  );

};

exports.down = async function (knex) {
  await knex.raw('ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check');
  await knex.raw('ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check');
  await knex.raw('ALTER TABLE showtime_seats DROP CONSTRAINT IF EXISTS showtime_seats_status_check');
  await knex.raw('ALTER TABLE seats DROP CONSTRAINT IF EXISTS seats_couple_pair_not_self_check');
  await knex('showtime_seats').where({ status: 'sold' }).update({ status: 'booked' });

  await knex.schema.alterTable('products', (t) => {
    t.dropColumn('image_url');
  });
  await knex.schema.alterTable('payments', (t) => {
    t.dropUnique(['idempotency_key']);
    t.dropColumn('refunded_at');
    t.dropColumn('idempotency_key');
  });
  await knex.schema.alterTable('bookings', (t) => {
    t.dropColumn('guest_phone');
    t.dropColumn('guest_full_name');
  });
  await knex.schema.alterTable('showtime_seats', (t) => {
    t.dropIndex(['held_by_booking_id']);
    t.dropIndex(['showtime_id', 'status', 'hold_expires_at']);
    t.dropColumn('held_by_booking_id');
  });
  await knex.schema.alterTable('seats', (t) => {
    t.dropColumn('couple_pair_id');
  });
};
