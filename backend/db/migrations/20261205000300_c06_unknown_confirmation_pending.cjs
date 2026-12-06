exports.up = async function (knex) {
  await knex('payment_confirmation_outbox')
    .where({ status: 'failed' })
    .update({
      status: 'pending',
      completed_at: null,
      next_attempt_at: knex.fn.now(),
    });
  await knex.raw(
    'ALTER TABLE payment_confirmation_outbox '
    + 'DROP CONSTRAINT payment_confirmation_outbox_status_check',
  );
  await knex.raw(
    "ALTER TABLE payment_confirmation_outbox ADD CONSTRAINT payment_confirmation_outbox_status_check "
    + "CHECK (status IN ('pending', 'processing', 'completed', 'refund_pending', 'refunded'))",
  );
};

exports.down = async function (knex) {
  await knex.raw(
    'ALTER TABLE payment_confirmation_outbox '
    + 'DROP CONSTRAINT payment_confirmation_outbox_status_check',
  );
  await knex.raw(
    "ALTER TABLE payment_confirmation_outbox ADD CONSTRAINT payment_confirmation_outbox_status_check "
    + "CHECK (status IN ('pending', 'processing', 'completed', 'refund_pending', 'refunded', 'failed'))",
  );
};
