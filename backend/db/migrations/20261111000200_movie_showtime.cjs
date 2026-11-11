exports.up = async function (knex) {
  await knex.schema.createTable('movies', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('title', 255).notNullable();
    t.integer('duration_minutes').notNullable();
    t.string('poster_url', 1000);
  });
  await knex.schema.createTable('showtimes', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('movie_id').notNullable().references('id').inTable('movies');
    t.uuid('room_id').notNullable().references('id').inTable('rooms');
    t.timestamp('starts_at', { useTz: true }).notNullable();
    t.timestamp('ends_at', { useTz: true }).notNullable();
    t.string('status', 20).notNullable().defaultTo('draft');
    t.index(['room_id', 'starts_at']);
  });
  await knex.schema.createTable('prices', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    t.string('seat_type', 20).notNullable();
    t.integer('amount_vnd').notNullable();
    t.unique(['showtime_id', 'seat_type']);
  });
};
exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('prices');
  await knex.schema.dropTableIfExists('showtimes');
  await knex.schema.dropTableIfExists('movies');
};
