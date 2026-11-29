// Legacy tickets keep their QR; a verified lookup issues their first manual code.
exports.up = async function (knex) {
  await knex.schema.alterTable('tickets', (t) => {
    t.string('manual_code_hash', 64).nullable().unique();
  });
};
exports.down = async function (knex) {
  await knex.schema.alterTable('tickets', (t) => {
    t.dropColumn('manual_code_hash');
  });
};
