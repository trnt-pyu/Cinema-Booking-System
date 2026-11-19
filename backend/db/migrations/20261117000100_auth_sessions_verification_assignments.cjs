exports.up = async function (knex) {
  await knex.schema.createTable('email_verification_tokens', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('code_hash', 255).notNullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.boolean('used').notNullable().defaultTo(false);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'expires_at']);
    t.index(['user_id', 'code_hash']);
  });

  await knex.schema.createTable('refresh_sessions', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('token_hash', 255).notNullable().unique();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('revoked_at', { useTz: true });
    t.uuid('replaced_by_session_id').references('id').inTable('refresh_sessions');
    t.timestamps(true, true);
    t.index(['user_id', 'expires_at']);
  });

  await knex.raw('ALTER TABLE users ADD CONSTRAINT users_id_role_unique UNIQUE (id, role)');
  await knex.raw("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'staff', 'manager', 'admin'))");

  await knex.schema.createTable('staff_assignments', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.uuid('cinema_id').notNullable().references('id').inTable('cinemas').onDelete('CASCADE');
    t.string('role', 20).notNullable();
    t.timestamps(true, true);
    t.unique(['user_id', 'cinema_id']);
    t.index(['cinema_id', 'role']);
    t.foreign(['user_id', 'role']).references(['id', 'role']).inTable('users');
  });

  await knex.raw("ALTER TABLE staff_assignments ADD CONSTRAINT staff_assignments_role_check CHECK (role IN ('staff', 'manager'))");
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('staff_assignments');
  await knex.schema.dropTableIfExists('refresh_sessions');
  await knex.schema.dropTableIfExists('email_verification_tokens');
  await knex.raw('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
  await knex.raw('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_id_role_unique');
};
