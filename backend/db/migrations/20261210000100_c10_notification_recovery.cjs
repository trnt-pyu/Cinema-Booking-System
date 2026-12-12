exports.up = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.jsonb('notification_payload').nullable();
    table.string('notification_transport', 8).nullable();
    table.uuid('notification_claim_token').nullable();
  });
  // Historical claims have no durable payload or transport and cannot be replayed safely.
  await knex('booking_cancellation_intents')
    .where((query) => query
      .whereIn('notification_status', ['processing', 'unknown'])
      .orWhere((pending) => pending.where({ notification_status: 'pending' }).where('notification_attempts', '>', 0)))
    .update({
      notification_status: 'unknown',
      notification_reconcile_after: null,
    });
};

exports.down = async function (knex) {
  const active = await knex('booking_cancellation_intents')
    .whereIn('notification_status', ['processing', 'unknown'])
    .first('id');
  if (active) throw new Error('Resolve uncertain cancellation notifications before rolling back');
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.dropColumns('notification_payload', 'notification_transport', 'notification_claim_token');
  });
};
