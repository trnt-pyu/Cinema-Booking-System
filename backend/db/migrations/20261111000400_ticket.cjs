// Owner: Role D. FOUNDATION only – thiết kế ticket dự kiến, chưa có nghiệp vụ thật.
exports.up = async function (knex) {
  await knex.schema.createTable('tickets', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('booking_id').notNullable().references('id').inTable('bookings');
    t.uuid('booking_seat_id').notNullable().references('id').inTable('booking_seats');
    t.string('qr_token_hash', 128).notNullable().unique();
    t.string('status', 20).notNullable().defaultTo('valid');
    t.timestamp('issued_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('checked_in_at', { useTz: true });
    t.unique(['booking_seat_id']);
  });
  await knex.schema.createTable('ticket_checkins', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('ticket_id').notNullable().references('id').inTable('tickets');
    t.uuid('staff_user_id').nullable().references('id').inTable('users');
    t.string('result', 30).notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
};
exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('ticket_checkins');
  await knex.schema.dropTableIfExists('tickets');
};
