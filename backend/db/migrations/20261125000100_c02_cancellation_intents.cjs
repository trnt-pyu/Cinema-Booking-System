// C-02/C-08. Durable cancellation/refund intent shared by cancellation and D-07 check-in.
exports.up = async function (knex) {
  await knex.schema.createTable('booking_cancellation_intents', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('booking_id').notNullable().unique()
      .references('id').inTable('bookings').onDelete('CASCADE');
    t.uuid('payment_id').notNullable()
      .references('id').inTable('payments').onDelete('RESTRICT');
    t.string('refund_idempotency_key', 100).notNullable().unique();
    t.string('status', 20).notNullable().defaultTo('refund_pending');
    t.string('refund_id', 255).nullable();
    t.timestamp('refunded_at', { useTz: true }).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('completed_at', { useTz: true }).nullable();
    t.index(['status', 'created_at']);
  });

  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT booking_cancellation_intents_status_check "
    + "CHECK (status IN ('refund_pending', 'refunded', 'failed', 'completed'))",
  );
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('booking_cancellation_intents');
};
