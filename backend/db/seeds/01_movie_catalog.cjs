'use strict';

const {
  CATALOG_MOVIE_IDS, loadModernCatalog, lockCatalogMaintenance, hasModernInstallation, markModernInstallation,
} = require('../b12-dataset.cjs');

exports.seed = async function seedMovieCatalog(knex) {
  await knex.transaction(async trx => {
    await lockCatalogMaintenance(trx);
    // Only a fresh catalogue can use this path. Existing generations, including
    // archived rows, require the explicit, conflict-aware upgrade command.
    if (await hasModernInstallation(trx) || await trx('movies').whereIn('id', CATALOG_MOVIE_IDS).first('id')) return;
    const movies = await loadModernCatalog();
    const rows = movies.map(movie => {
      const row = { ...movie };
      delete row.code;
      return row;
    });
    await trx('movies').insert(rows);
    await markModernInstallation(trx);
  });
};
