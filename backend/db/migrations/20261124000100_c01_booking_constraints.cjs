// C-01. Booking, payment, seat-hold, and couple-seat constraints.
exports.up = async function (knex) {
  await knex.schema.alterTable('seats', (t) => {
    t.uuid('couple_pair_id')
      .nullable()
      .references('id')
      .inTable('seats')
      .onDelete('SET NULL');
  });

  await knex.schema.alterTable('showtime_seats', (t) => {
    t.uuid('held_by_booking_id')
      .nullable()
      .references('id')
      .inTable('bookings')
      .onDelete('SET NULL');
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

};

exports.down = async function (knex) {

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
    t.dropIndex(['showtime_id', 'status', 'hold_expires_at']);
    t.dropColumn('held_by_booking_id');
  });
  await knex.schema.alterTable('seats', (t) => {
    t.dropColumn('couple_pair_id');
  });
};
