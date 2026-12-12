exports.up = async function (knex) {
  await knex.raw('ALTER TABLE booking_cancellation_intents ALTER COLUMN payment_id DROP NOT NULL');
  await knex.raw('ALTER TABLE booking_cancellation_intents ALTER COLUMN refund_idempotency_key DROP NOT NULL');
  await knex.raw('ALTER TABLE booking_cancellation_intents DROP CONSTRAINT booking_cancellation_intents_status_check');
  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT booking_cancellation_intents_status_check "
    + "CHECK (status IN ('preparing', 'refund_pending', 'refunded', 'failed', 'completed'))",
  );
  await knex.raw(
    'ALTER TABLE booking_cancellation_intents ADD CONSTRAINT booking_cancellation_intents_binding_check '
    + "CHECK ((status = 'preparing' AND payment_id IS NULL AND refund_idempotency_key IS NULL) "
    + "OR (status <> 'preparing' AND payment_id IS NOT NULL AND refund_idempotency_key IS NOT NULL))",
  );
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.uuid('reservation_version').nullable();
    table.integer('authoritative_amount_vnd').nullable();
  });
  await knex.raw(
    'ALTER TABLE booking_cancellation_intents ADD CONSTRAINT booking_cancellation_intents_amount_check '
    + 'CHECK (authoritative_amount_vnd IS NULL OR authoritative_amount_vnd >= 0)',
  );
  await knex.raw(`
    CREATE FUNCTION c10_guard_intent_binding() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id)
        OR (OLD.refund_idempotency_key IS NOT NULL AND NEW.refund_idempotency_key IS DISTINCT FROM OLD.refund_idempotency_key)
        OR (OLD.reservation_version IS NOT NULL AND NEW.reservation_version IS DISTINCT FROM OLD.reservation_version)
        OR (OLD.authoritative_amount_vnd IS NOT NULL AND NEW.authoritative_amount_vnd IS DISTINCT FROM OLD.authoritative_amount_vnd)
      THEN
        RAISE EXCEPTION 'Cancellation binding cannot change' USING ERRCODE = '23514';
      END IF;
      IF OLD.payment_id IS NULL AND NEW.status IN ('refunded', 'completed') THEN
        RAISE EXCEPTION 'Cancellation must be bound before refund or completion' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $$
  `);
  await knex.raw(
    'CREATE TRIGGER c10_guard_intent_binding BEFORE UPDATE ON booking_cancellation_intents '
    + 'FOR EACH ROW EXECUTE FUNCTION c10_guard_intent_binding()',
  );

  await knex.schema.createTable('payment_cancellation_reservations', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('booking_id').notNullable().unique();
    table.uuid('intent_id').notNullable().unique();
    table.uuid('payment_id').notNullable().unique()
      .references('id').inTable('payments').onDelete('RESTRICT');
    table.uuid('version').notNullable().unique().defaultTo(knex.raw('gen_random_uuid()'));
    table.integer('amount_vnd').notNullable();
    table.string('status', 20).notNullable().defaultTo('reserved');
    table.uuid('refund_id').nullable().references('id').inTable('payment_refunds').onDelete('RESTRICT');
    table.timestamp('refunded_at', { useTz: true }).nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.raw(
    'ALTER TABLE payment_cancellation_reservations ADD CONSTRAINT payment_cancellation_reservations_state_check '
    + "CHECK (amount_vnd >= 0 AND status IN ('reserved', 'refunded', 'failed') "
    + "AND ((status = 'refunded' AND refund_id IS NOT NULL AND refunded_at IS NOT NULL) "
    + "OR (status <> 'refunded' AND refund_id IS NULL AND refunded_at IS NULL)))",
  );
};

exports.down = async function (knex) {
  const reservation = await knex('payment_cancellation_reservations').first('id');
  const intent = await knex('booking_cancellation_intents')
    .where('status', 'preparing')
    .orWhereNull('payment_id')
    .orWhereNull('refund_idempotency_key')
    .orWhereNotNull('reservation_version')
    .orWhereNotNull('authoritative_amount_vnd')
    .first('id');
  if (reservation || intent) throw new Error('Resolve C10 reservation data before rolling back');

  await knex.schema.dropTable('payment_cancellation_reservations');
  await knex.raw('DROP TRIGGER c10_guard_intent_binding ON booking_cancellation_intents');
  await knex.raw('DROP FUNCTION c10_guard_intent_binding()');
  await knex.raw('ALTER TABLE booking_cancellation_intents DROP CONSTRAINT booking_cancellation_intents_amount_check');
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.dropColumns('reservation_version', 'authoritative_amount_vnd');
  });
  await knex.raw('ALTER TABLE booking_cancellation_intents DROP CONSTRAINT booking_cancellation_intents_binding_check');
  await knex.raw('ALTER TABLE booking_cancellation_intents DROP CONSTRAINT booking_cancellation_intents_status_check');
  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT booking_cancellation_intents_status_check "
    + "CHECK (status IN ('refund_pending', 'refunded', 'failed', 'completed'))",
  );
  await knex.raw('ALTER TABLE booking_cancellation_intents ALTER COLUMN payment_id SET NOT NULL');
  await knex.raw('ALTER TABLE booking_cancellation_intents ALTER COLUMN refund_idempotency_key SET NOT NULL');
};
