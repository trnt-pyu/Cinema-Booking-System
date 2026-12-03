exports.up = async function (knex) {
  await knex.schema.alterTable('users', (table) => {
    table.integer('authorization_version').notNullable().defaultTo(0);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('users', (table) => {
    table.dropColumn('authorization_version');
  });
};
