exports.up = async function (knex) {
  await knex.raw('ALTER TABLE ticket_lookup_challenges DROP CONSTRAINT IF EXISTS ticket_lookup_challenges_cancellation_intent_id_unique');
  await knex.raw('CREATE INDEX IF NOT EXISTS ticket_lookup_challenges_cancellation_intent_id_index ON ticket_lookup_challenges (cancellation_intent_id)');
};

exports.down = async function (knex) {
  const duplicate = await knex('ticket_lookup_challenges')
    .whereNotNull('cancellation_intent_id')
    .groupBy('cancellation_intent_id')
    .havingRaw('COUNT(*) > 1')
    .first('cancellation_intent_id');
  if (duplicate) throw new Error('Resolve multiple Guest challenges per cancellation intent before rolling back');
  await knex.raw('DROP INDEX IF EXISTS ticket_lookup_challenges_cancellation_intent_id_index');
  await knex.schema.alterTable('ticket_lookup_challenges', (table) => {
    table.unique('cancellation_intent_id');
  });
};
