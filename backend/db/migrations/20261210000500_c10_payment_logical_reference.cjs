exports.up = async function (knex) {
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.dropForeign('payment_id');
  });
};

exports.down = async function (knex) {
  const intent = await knex('booking_cancellation_intents')
    .where('status', 'preparing')
    .orWhereNotNull('reservation_version')
    .first('id');
  if (intent) throw new Error('Resolve C10 reservation intents before restoring the Payment foreign key');
  await knex.schema.alterTable('booking_cancellation_intents', (table) => {
    table.foreign('payment_id').references('id').inTable('payments').onDelete('RESTRICT');
  });
};
