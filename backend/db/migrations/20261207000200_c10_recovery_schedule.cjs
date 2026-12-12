exports.up = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (t) => {
    t.timestamp('refund_reconcile_after', { useTz: true }).nullable();
    t.integer('refund_reconcile_attempts').notNullable().defaultTo(0);
    t.timestamp('notification_reconcile_after', { useTz: true }).nullable();
    t.integer('notification_reconcile_attempts').notNullable().defaultTo(0);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (t) => {
    t.dropColumns(
      'refund_reconcile_after',
      'refund_reconcile_attempts',
      'notification_reconcile_after',
      'notification_reconcile_attempts',
    );
  });
};
