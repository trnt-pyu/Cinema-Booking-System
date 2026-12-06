exports.up = async function (knex) {
  await knex.schema.alterTable('ticket_lookup_challenges', (t) => {
    t.uuid('cancellation_intent_id')
      .nullable()
      .references('id')
      .inTable('booking_cancellation_intents')
      .onDelete('SET NULL');
    t.index(['cancellation_intent_id']);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('ticket_lookup_challenges', (t) => {
    t.dropColumn('cancellation_intent_id');
  });
};
