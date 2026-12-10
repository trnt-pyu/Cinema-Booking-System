exports.up = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.boolean('payment_owned').notNullable().defaultTo(false);
  });
  await knex.raw(`
    ALTER TABLE booking_cancellation_intents ADD CONSTRAINT c10_owned_binding_check CHECK (
      NOT payment_owned OR (
        (status = 'preparing' AND payment_id IS NULL AND refund_idempotency_key IS NULL
          AND reservation_version IS NULL AND authoritative_amount_vnd IS NULL)
        OR
        (status IN ('refund_pending', 'refunded', 'completed') AND payment_id IS NOT NULL
          AND refund_idempotency_key IS NOT NULL AND refund_idempotency_key = 'refund:' || payment_id::text
          AND reservation_version IS NOT NULL AND authoritative_amount_vnd IS NOT NULL)
      )
    )
  `);
  await knex.raw(`
    CREATE FUNCTION c10_guard_payment_ownership() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.payment_owned IS DISTINCT FROM NEW.payment_owned THEN
        RAISE EXCEPTION 'Cancellation payment ownership cannot change' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $$
  `);
  await knex.raw(`
    CREATE TRIGGER c10_guard_payment_ownership BEFORE UPDATE ON booking_cancellation_intents
    FOR EACH ROW EXECUTE FUNCTION c10_guard_payment_ownership()
  `);
};

exports.down = async function (knex) {
  if (await knex('booking_cancellation_intents').where({ payment_owned: true }).first('id')) {
    throw new Error('Resolve Payment-owned cancellation intents before rolling back');
  }
  await knex.raw('DROP TRIGGER c10_guard_payment_ownership ON booking_cancellation_intents');
  await knex.raw('DROP FUNCTION c10_guard_payment_ownership()');
  await knex.raw('ALTER TABLE booking_cancellation_intents DROP CONSTRAINT c10_owned_binding_check');
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.dropColumn('payment_owned');
  });
};
