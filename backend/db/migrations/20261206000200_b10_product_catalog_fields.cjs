exports.up = async function (knex) {
  const hasDescription = await knex.schema.hasColumn('products', 'description');
  const hasIsActive = await knex.schema.hasColumn('products', 'is_active');
  const hasCreatedAt = await knex.schema.hasColumn('products', 'created_at');
  const hasUpdatedAt = await knex.schema.hasColumn('products', 'updated_at');

  await knex.schema.alterTable('products', (t) => {
    if (!hasDescription) t.text('description').nullable();
    if (!hasIsActive) t.boolean('is_active').notNullable().defaultTo(true);
    if (!hasCreatedAt) t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    if (!hasUpdatedAt) t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
};

exports.down = async function (knex) {
  const hasDescription = await knex.schema.hasColumn('products', 'description');
  const hasIsActive = await knex.schema.hasColumn('products', 'is_active');
  const hasCreatedAt = await knex.schema.hasColumn('products', 'created_at');
  const hasUpdatedAt = await knex.schema.hasColumn('products', 'updated_at');

  await knex.schema.alterTable('products', (t) => {
    if (hasUpdatedAt) t.dropColumn('updated_at');
    if (hasCreatedAt) t.dropColumn('created_at');
    if (hasIsActive) t.dropColumn('is_active');
    if (hasDescription) t.dropColumn('description');
  });
};
