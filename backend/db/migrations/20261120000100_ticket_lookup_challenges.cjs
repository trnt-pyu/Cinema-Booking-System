// D-06. Separate from Foundation migrations. Never store OTP plaintext.
exports.up = async (knex) => {
  await knex.schema.createTable('ticket_lookup_challenges', (t) => {
    t.uuid('id').primary();
    t.uuid('booking_id').notNullable().references('id').inTable('bookings').onDelete('CASCADE');
    t.string('delivery_email', 255).notNullable();
    t.string('otp_hash', 64).notNullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('used_at', { useTz: true });
    t.integer('attempts').notNullable().defaultTo(0);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['booking_id', 'created_at']);
    t.index(['expires_at']);
  });
  await knex.schema.createTable('ticket_lookup_rate_limits', (t) => {
    t.string('key_hash', 64).primary();
    t.timestamp('window_started_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.integer('attempt_count').notNullable().defaultTo(0);
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTableIfExists('ticket_lookup_rate_limits');
  await knex.schema.dropTableIfExists('ticket_lookup_challenges');
};
