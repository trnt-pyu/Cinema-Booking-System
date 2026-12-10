// #140: count wrong verification codes per account (on its newest live code) so many IPs cannot keep guessing it.
// The limit is 5 in auth.service.js (MAX_VERIFICATION_ATTEMPTS); the CHECK keeps the counter inside 0..5.
exports.up = async function (knex) {
  await knex.schema.alterTable('email_verification_tokens', (t) => {
    t.integer('failed_attempts').notNullable().defaultTo(0);
  });
  await knex.raw('ALTER TABLE email_verification_tokens ADD CONSTRAINT email_verification_tokens_failed_attempts_check CHECK (failed_attempts >= 0 AND failed_attempts <= 5)');
};

exports.down = async function (knex) {
  // Dropping the column also drops its CHECK constraint.
  await knex.schema.alterTable('email_verification_tokens', (t) => {
    t.dropColumn('failed_attempts');
  });
};
