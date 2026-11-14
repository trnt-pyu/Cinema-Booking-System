exports.up = async function (knex) {
  // 1. Bổ sung trường cho bảng movies
  await knex.schema.alterTable('movies', (t) => {
    t.text('description');
    t.string('genre', 150);
    t.string('director', 255);
    t.text('cast');
    t.date('release_date');
    t.string('rating', 20).defaultTo('P'); // P, K, T13, T16, T18, C
    t.string('format', 50).defaultTo('2D'); // 2D, 3D, IMAX, 4DX
    t.string('language', 100).defaultTo('Phụ đề Tiếng Việt');
    t.string('trailer_url', 1000);
    t.string('status', 30).notNullable().defaultTo('now_showing'); // now_showing, coming_soon, ended
    t.timestamps(true, true);
  });

  // 2. Bổ sung trường cho bảng showtimes
  await knex.schema.alterTable('showtimes', (t) => {
    t.integer('cleaning_buffer_minutes').notNullable().defaultTo(15);
    t.timestamps(true, true);
  });

  // 3. Bổ sung timestamps cho prices
  await knex.schema.alterTable('prices', (t) => {
    t.timestamps(true, true);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('prices', (t) => {
    t.dropTimestamps();
  });

  await knex.schema.alterTable('showtimes', (t) => {
    t.dropColumn('cleaning_buffer_minutes');
    t.dropTimestamps();
  });

  await knex.schema.alterTable('movies', (t) => {
    t.dropColumn('description');
    t.dropColumn('genre');
    t.dropColumn('director');
    t.dropColumn('cast');
    t.dropColumn('release_date');
    t.dropColumn('rating');
    t.dropColumn('format');
    t.dropColumn('language');
    t.dropColumn('trailer_url');
    t.dropColumn('status');
    t.dropTimestamps();
  });
};
