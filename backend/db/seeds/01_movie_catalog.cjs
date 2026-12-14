'use strict';

// Seed data danh mục phim phục vụ demo và tra cứu khách hàng (Issue B-03, upgraded in B-12 #168).
// Preserves the exact 5 legacy movie UUIDs (11111111-... through 55555555-...) with non-placeholder media
// and uses onConflict('id').ignore() so existing/Admin-edited rows are never overwritten on rerun.
const { LEGACY_UPGRADED_MOVIES } = require('../b12-dataset.cjs');

function toMovieRow(movie) {
  return {
    id: movie.id,
    title: movie.title,
    duration_minutes: movie.duration_minutes,
    poster_url: movie.poster_url,
    description: movie.description,
    genre: movie.genre,
    director: movie.director,
    cast: movie.cast,
    release_date: movie.release_date,
    rating: movie.rating,
    format: movie.format,
    language: movie.language,
    trailer_url: movie.trailer_url,
    status: movie.status,
  };
}

exports.seed = async function (knex) {
  for (const movie of LEGACY_UPGRADED_MOVIES) {
    await knex('movies').insert(toMovieRow(movie)).onConflict('id').ignore();
  }
};
