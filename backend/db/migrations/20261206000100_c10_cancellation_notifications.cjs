exports.up = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (t) => {
    t.string('notification_idempotency_key', 100).nullable();
    t.string('notification_status', 20).nullable();
    t.integer('notification_attempts').notNullable().defaultTo(0);
    t.timestamp('notification_sent_at', { useTz: true }).nullable();
  });
  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT "
    + "booking_cancellation_intents_notification_status_check "
    + "CHECK (notification_status IS NULL OR notification_status IN ('pending', 'sent'))",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX booking_cancellation_intents_notification_key_unique "
    + "ON booking_cancellation_intents (notification_idempotency_key) "
    + "WHERE notification_idempotency_key IS NOT NULL",
  );
};

exports.down = async function (knex) {
  await knex.raw(
    'DROP INDEX IF EXISTS booking_cancellation_intents_notification_key_unique',
  );
  await knex.raw(
    'ALTER TABLE booking_cancellation_intents '
    + 'DROP CONSTRAINT IF EXISTS booking_cancellation_intents_notification_status_check',
  );
  await knex.schema.alterTable('booking_cancellation_intents', (t) => {
    t.dropColumn('notification_idempotency_key');
    t.dropColumn('notification_status');
    t.dropColumn('notification_attempts');
    t.dropColumn('notification_sent_at');
  });
};
