exports.up = async function (knex) {
  await knex.schema.alterTable('bookings', (table) => {
    table.index(['user_id', 'created_at'], 'bookings_user_created_at_idx');
    table.index(['status', 'created_at'], 'bookings_status_created_at_idx');
  });
  await knex.raw(
    'CREATE INDEX bookings_reference_code_lower_idx '
    + 'ON bookings (LOWER(reference_code))',
  );
};

exports.down = async function (knex) {
  await knex.raw('DROP INDEX IF EXISTS bookings_reference_code_lower_idx');
  await knex.schema.alterTable('bookings', (table) => {
    table.dropIndex(['status', 'created_at'], 'bookings_status_created_at_idx');
    table.dropIndex(['user_id', 'created_at'], 'bookings_user_created_at_idx');
  });
};
