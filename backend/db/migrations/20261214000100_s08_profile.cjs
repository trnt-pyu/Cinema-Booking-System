exports.up = (knex) => knex.schema.alterTable('users', (table) => {
  table.string('full_name', 100).nullable();
  table.string('phone', 16).nullable();
});

exports.down = (knex) => knex.schema.alterTable('users', (table) => {
  table.dropColumns('full_name', 'phone');
});
