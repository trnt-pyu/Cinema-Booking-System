exports.up = async function (knex) {
  await knex.schema.alterTable('seats', (t) => {
    t.uuid('couple_pair_id').nullable().references('id').inTable('seats');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('seats', (t) => {
    t.dropColumn('couple_pair_id');
  });
};
