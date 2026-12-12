exports.up = async function (knex) {
  await knex.schema.createTable('payment_internal_event_receipts', (table) => {
    table.string('source', 64).notNullable();
    table.string('event_id', 128).notNullable();
    table.string('fingerprint', 64).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.primary(['source', 'event_id']);
  });
};

exports.down = async function (knex) {
  const receipt = await knex('payment_internal_event_receipts').first('event_id');
  if (receipt) throw new Error('Preserve Payment event receipts during rollback');
  await knex.schema.dropTable('payment_internal_event_receipts');
};
