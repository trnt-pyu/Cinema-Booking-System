exports.up = async function (knex) {
  await knex.raw(
    'ALTER TABLE booking_cancellation_intents '
    + 'DROP CONSTRAINT booking_cancellation_intents_notification_status_check',
  );
  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT "
    + "booking_cancellation_intents_notification_status_check "
    + "CHECK (notification_status IS NULL OR notification_status IN ('pending', 'processing', 'sent', 'unknown'))",
  );
  await knex('booking_cancellation_intents')
    .where({ notification_status: 'pending' })
    .where('notification_attempts', '>', 0)
    .update({ notification_status: 'unknown' });
};

exports.down = async function (knex) {
  const unresolved = await knex('booking_cancellation_intents')
    .whereIn('notification_status', ['processing', 'unknown'])
    .first('id');
  if (unresolved) throw new Error('Resolve cancellation notification outcomes before rolling back');
  await knex.raw(
    'ALTER TABLE booking_cancellation_intents '
    + 'DROP CONSTRAINT booking_cancellation_intents_notification_status_check',
  );
  await knex.raw(
    "ALTER TABLE booking_cancellation_intents ADD CONSTRAINT "
    + "booking_cancellation_intents_notification_status_check "
    + "CHECK (notification_status IS NULL OR notification_status IN ('pending', 'sent'))",
  );
};