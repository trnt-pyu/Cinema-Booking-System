exports.up = async function (knex) {
  const invalid = await knex('products')
    .where('price_vnd', '<', 0)
    .count({ count: '*' })
    .first();
  if (Number(invalid?.count || 0) > 0) {
    throw new Error(
      'C-05 migration requires manual remediation of negative products.price_vnd values',
    );
  }
  await knex.raw(
    'ALTER TABLE products ADD CONSTRAINT products_price_vnd_nonnegative_check '
    + 'CHECK (price_vnd >= 0)',
  );
};

exports.down = async function (knex) {
  await knex.raw(
    'ALTER TABLE products DROP CONSTRAINT IF EXISTS products_price_vnd_nonnegative_check',
  );
};
