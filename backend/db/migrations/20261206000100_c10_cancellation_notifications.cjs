exports.up = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (t) => {
    t.string('notification_idempotency_key', 100).nullable().unique();
    t.string('notification_status', 20).nullable();
    t.integer('notification_attempts').notNullable().defaultTo(0);
    t.timestamp('notification_sent_at', { useTz: true }).nullable();
  });
  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT "
    + "booking_cancellation_intents_notification_status_check "
    + "CHECK (notification_status IS NULL OR notification_status IN ('pending', 'sent'))",
  );
};

exports.down = async function (knex) {
  await knex.raw(
    'ALTER TABLE booking_cancellation_intents '
    + 'DROP CONSTRAINT booking_cancellation_intents_notification_status_check',
  );
  await knex.schema.alterTable('booking_cancellation_intents', (t) => {
    t.dropColumns(
      'notification_idempotency_key',
      'notification_status',
      'notification_attempts',
      'notification_sent_at',
    );
  });
};
