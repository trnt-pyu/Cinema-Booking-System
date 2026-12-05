// Additive migration: never edit the replay table migration already applied on Render.
exports.up = async function (knex) {
  await knex.schema.alterTable('internal_event_receipts', table => {
    table.index(['received_at'], 'internal_event_receipts_received_at_idx');
  });
};
exports.down = async function (knex) {
  await knex.schema.alterTable('internal_event_receipts', table => {
    table.dropIndex(['received_at'], 'internal_event_receipts_received_at_idx');
  });
};
