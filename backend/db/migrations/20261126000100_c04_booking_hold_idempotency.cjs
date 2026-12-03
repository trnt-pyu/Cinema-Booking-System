exports.up = async function (knex) {
  await knex.schema.alterTable('bookings', (t) => {
    t.string('hold_idempotency_key', 100).nullable().unique();
    t.string('hold_request_fingerprint', 64).nullable();
    t.index(['status', 'updated_at']);
  });

  await knex.raw(
    'ALTER TABLE bookings ADD CONSTRAINT bookings_hold_idempotency_pair_check '
    + 'CHECK ((hold_idempotency_key IS NULL) = (hold_request_fingerprint IS NULL))',
  );
};

exports.down = async function (knex) {
  await knex.raw(
    'ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_hold_idempotency_pair_check',
  );
  await knex.schema.alterTable('bookings', (t) => {
    t.dropIndex(['status', 'updated_at']);
    t.dropUnique(['hold_idempotency_key']);
    t.dropColumn('hold_request_fingerprint');
    t.dropColumn('hold_idempotency_key');
  });
};
