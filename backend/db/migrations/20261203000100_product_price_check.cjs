exports.up = async function (knex) {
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
