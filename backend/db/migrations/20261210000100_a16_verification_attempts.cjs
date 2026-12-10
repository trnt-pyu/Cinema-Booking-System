// #140: count wrong verification codes per account (on its newest live code) so many IPs cannot keep guessing it.
exports.up = async function (knex) {
  await knex.schema.alterTable('email_verification_tokens', (t) => {
    t.integer('failed_attempts').notNullable().defaultTo(0);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('email_verification_tokens', (t) => {
    t.dropColumn('failed_attempts');
  });
};
