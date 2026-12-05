exports.up = async function (knex) {
  await knex.raw(
    'ALTER TABLE payment_confirmation_outbox '
    + 'DROP CONSTRAINT payment_confirmation_outbox_status_check',
  );
  await knex.raw(
    "ALTER TABLE payment_confirmation_outbox ADD CONSTRAINT payment_confirmation_outbox_status_check "
    + "CHECK (status IN ('pending', 'processing', 'completed', 'refund_pending', 'refunded', 'failed'))",
  );
};

exports.down = async function (knex) {
  await knex('payment_confirmation_outbox')
    .where({ status: 'failed' })
    .update({ status: 'pending', completed_at: null });
  await knex.raw(
    'ALTER TABLE payment_confirmation_outbox '
    + 'DROP CONSTRAINT payment_confirmation_outbox_status_check',
  );
  await knex.raw(
    "ALTER TABLE payment_confirmation_outbox ADD CONSTRAINT payment_confirmation_outbox_status_check "
    + "CHECK (status IN ('pending', 'processing', 'completed', 'refund_pending', 'refunded'))",
  );
};
