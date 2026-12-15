exports.up = async function (knex) {
  await knex.schema.alterTable('ticket_lookup_challenges', (t) => {
    t.uuid('cancellation_intent_id')
      .nullable()
      .unique()
      .references('id')
      .inTable('booking_cancellation_intents')
      .onDelete('CASCADE');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('ticket_lookup_challenges', (t) => {
    t.dropColumn('cancellation_intent_id');
  });
};
