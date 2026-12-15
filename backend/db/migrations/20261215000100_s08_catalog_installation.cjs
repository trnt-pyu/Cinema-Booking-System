// Maintenance-only marker, not a runtime/application table. Survives movie deletion.
const { DATASET_VERSION, MODERN_TARGETS, B12_ROOMS } = require('../b12-dataset.cjs');

exports.up = async knex => {
  await knex.schema.createTable('catalog_installations', table => {
    table.string('version', 64).primary();
  });
  // Backfill existing S08.2. Prior fresh seeds may have deleted unscheduled
  // titles; all originally scheduled now_showing identities survive API DELETE.
  const ids = MODERN_TARGETS.map(movie => movie.id);
  const movies = await knex('movies').whereIn('id', ids).select('id');
  const scheduledIds = MODERN_TARGETS.filter(movie => movie.status === 'now_showing').map(movie => movie.id);
  const scheduled = await knex('showtimes').whereIn('movie_id', scheduledIds)
    .whereIn('room_id', B12_ROOMS.map(room => room.id)).distinct('movie_id');
  if (movies.length === ids.length || scheduled.length === scheduledIds.length) {
    await knex('catalog_installations').insert({ version: DATASET_VERSION });
  }
};
exports.down = knex => knex.schema.dropTable('catalog_installations');
