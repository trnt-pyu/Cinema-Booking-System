exports.up = async function (knex) {
  await knex.schema.alterTable('users', (t) => {
    t.integer('authorization_version').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('payment_confirmation_outbox', (t) => {
    t.uuid('payment_id').primary()
      .references('id').inTable('payments').onDelete('CASCADE');
    t.uuid('event_id').notNullable().unique();
    t.jsonb('payload').notNullable();
    t.string('status', 24).notNullable().defaultTo('pending');
    t.integer('attempts').notNullable().defaultTo(0);
    t.timestamp('next_attempt_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.string('last_error', 100).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('completed_at', { useTz: true }).nullable();
    t.index(['status', 'next_attempt_at']);
  });
  await knex.raw(
    "ALTER TABLE payment_confirmation_outbox ADD CONSTRAINT payment_confirmation_outbox_status_check "
    + "CHECK (status IN ('pending', 'processing', 'completed', 'refund_pending', 'refunded'))",
  );

  await knex.schema.createTable('payment_callback_receipts', (t) => {
    t.uuid('event_id').primary();
    t.uuid('payment_id').notNullable()
      .references('id').inTable('payments').onDelete('CASCADE');
    t.string('source', 32).notNullable();
    t.string('payload_hash', 64).notNullable();
    t.jsonb('response').notNullable();
    t.timestamp('processed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.unique(['source', 'event_id']);
  });

  await knex.schema.createTable('payment_refunds', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('payment_id').notNullable().unique()
      .references('id').inTable('payments').onDelete('RESTRICT');
    t.string('refund_idempotency_key', 100).notNullable().unique();
    t.string('status', 16).notNullable().defaultTo('pending');
    t.string('refund_reference', 255).nullable();
    t.timestamp('refunded_at', { useTz: true }).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.raw(
    "ALTER TABLE payment_refunds ADD CONSTRAINT payment_refunds_status_check "
    + "CHECK (status IN ('pending', 'succeeded', 'failed'))",
  );
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('payment_refunds');
  await knex.schema.dropTableIfExists('payment_callback_receipts');
  await knex.schema.dropTableIfExists('payment_confirmation_outbox');
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('authorization_version');
  });
};
