exports.up = async function (knex) {
  await knex.schema.createTable('internal_event_receipts', (table) => {
    table.string('source', 64).notNullable();
    table.string('event_id', 128).notNullable();
    table.string('fingerprint', 64).notNullable();
    table.timestamp('received_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.primary(['source', 'event_id']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTable('internal_event_receipts');
};
