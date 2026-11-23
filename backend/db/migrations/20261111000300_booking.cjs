exports.up = async function (knex) {
  await knex.schema.createTable('showtime_seats', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    t.uuid('seat_id').notNullable().references('id').inTable('seats');
    t.string('status', 20).notNullable().defaultTo('available');
    t.check("status IN ('available', 'held', 'sold')");
    t.timestamp('hold_expires_at', { useTz: true });
    t.unique(['showtime_id', 'seat_id']);
  });
  await knex.schema.createTable('bookings', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').nullable().references('id').inTable('users');
    t.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    t.string('reference_code', 80).notNullable().unique();
    t.string('guest_email', 255);
    t.string('status', 20).notNullable().defaultTo('pending');
    t.check("status IN ('pending', 'confirmed', 'cancelled', 'expired'")
    t.integer('total_amount_vnd').notNullable().defaultTo(0);
    t.timestamps(true, true);
  });
  await knex.schema.createTable('booking_seats', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('booking_id').notNullable().references('id').inTable('bookings');
    t.uuid('showtime_seat_id').notNullable().references('id').inTable('showtime_seats');
    t.integer('unit_price_vnd').notNullable();
    t.unique(['booking_id', 'showtime_seat_id']);
  });
  await knex.schema.createTable('payments', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('booking_id').notNullable().references('id').inTable('bookings');
    t.integer('amount_vnd').notNullable();
    t.string('status', 30).notNullable().defaultTo('pending');
    t.check("status IN ('pending', 'succeeded', 'failed')");
    t.string('provider_reference', 255).unique();
    t.timestamps(true, true);
  });
  await knex.schema.createTable('products', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('name', 255).notNullable();
    t.integer('price_vnd').notNullable();
  });
  await knex.schema.createTable('booking_items', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('booking_id').notNullable().references('id').inTable('bookings');
    t.uuid('product_id').notNullable().references('id').inTable('products');
    t.integer('quantity').notNullable().defaultTo(1);
    t.integer('unit_price_vnd').notNullable();
  });
};
exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('booking_items');
  await knex.schema.dropTableIfExists('products');
  await knex.schema.dropTableIfExists('payments');
  await knex.schema.dropTableIfExists('booking_seats');
  await knex.schema.dropTableIfExists('bookings');
  await knex.schema.dropTableIfExists('showtime_seats');
};
