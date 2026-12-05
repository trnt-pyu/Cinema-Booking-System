exports.up = async function (knex) {
  await knex.schema.alterTable('payments', (table) => {
    table.string('payment_method', 32).notNullable().defaultTo('simulator_card');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('payments', (table) => {
    table.dropColumn('payment_method');
  });
};
