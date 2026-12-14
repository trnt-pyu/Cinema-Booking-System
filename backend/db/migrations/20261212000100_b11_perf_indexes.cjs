/**
 * B-11 (#159) forward-only performance indexes for movie/showtime/booking/ticket hot paths.
 * Requires Role D migrator/ownership review before production deployment.
 */
exports.up = async function up(knex) {
  await knex.schema.alterTable('movies', (table) => {
    table.index(['status', 'created_at'], 'movies_status_created_at_idx');
  });
  await knex.schema.alterTable('showtimes', (table) => {
    table.index(['movie_id', 'status', 'starts_at'], 'showtimes_movie_status_starts_at_idx');
    table.index(['status', 'starts_at'], 'showtimes_status_starts_at_idx');
  });
  await knex.schema.alterTable('bookings', (table) => {
    table.index(['showtime_id', 'status'], 'bookings_showtime_status_idx');
  });
  await knex.schema.alterTable('tickets', (table) => {
    table.index(['booking_id'], 'tickets_booking_id_idx');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('tickets', (table) => {
    table.dropIndex(['booking_id'], 'tickets_booking_id_idx');
  });
  await knex.schema.alterTable('bookings', (table) => {
    table.dropIndex(['showtime_id', 'status'], 'bookings_showtime_status_idx');
  });
  await knex.schema.alterTable('showtimes', (table) => {
    table.dropIndex(['status', 'starts_at'], 'showtimes_status_starts_at_idx');
    table.dropIndex(['movie_id', 'status', 'starts_at'], 'showtimes_movie_status_starts_at_idx');
  });
  await knex.schema.alterTable('movies', (table) => {
    table.dropIndex(['status', 'created_at'], 'movies_status_created_at_idx');
  });
};
