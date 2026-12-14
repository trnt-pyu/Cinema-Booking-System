exports.up = (knex) => knex.schema.alterTable('movies', (table) => {
  table.timestamp('archived_at', { useTz: true }).nullable();
});

exports.down = (knex) => knex.schema.alterTable('movies', (table) => {
  table.dropColumn('archived_at');
});
