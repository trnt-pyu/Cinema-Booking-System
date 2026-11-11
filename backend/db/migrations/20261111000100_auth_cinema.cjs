exports.up = async function (knex) {
  await knex.schema.createTable('users', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('email', 255).notNullable().unique();
    t.string('password_hash', 255).notNullable();
    t.string('role', 20).notNullable().defaultTo('customer');
    t.boolean('email_verified').notNullable().defaultTo(false);
    t.timestamps(true, true);
  });
  await knex.schema.createTable('cinemas', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('name', 255).notNullable();
    t.string('address', 500);
  });
  await knex.schema.createTable('rooms', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('cinema_id').notNullable().references('id').inTable('cinemas');
    t.string('name', 80).notNullable();
    t.unique(['cinema_id', 'name']);
  });
  await knex.schema.createTable('seats', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('room_id').notNullable().references('id').inTable('rooms');
    t.string('row_label', 8).notNullable();
    t.integer('seat_number').notNullable();
    t.string('seat_type', 20).notNullable().defaultTo('standard');
    t.unique(['room_id', 'row_label', 'seat_number']);
  });
};
exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('seats');
  await knex.schema.dropTableIfExists('rooms');
  await knex.schema.dropTableIfExists('cinemas');
  await knex.schema.dropTableIfExists('users');
};
