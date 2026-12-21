// Run via stdin inside the disposable local Compose web container, never Render.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import knex from 'knex';
import { loadConfig } from './staging/config.mjs';
import { migrateDatabase, seedCatalog } from './staging/db-maintenance.mjs';

const cfg = loadConfig();
const phase = process.env.D08_DB_QA_PHASE;
const url = new URL(process.env.DATABASE_URL);
assert.ok(cfg.local && process.env.RENDER !== 'true' && process.env.D08_DB_QA === 'true', 'Disposable local QA only');
assert.match(process.env.D08_QA_PROJECT || '', /^cinema-d08-qa-[a-f0-9]{12}$/);
assert.equal(url.hostname, 'db');
assert.equal(url.pathname, '/cinema_staging');
assert.equal(url.username, 'cinema_staging');
assert.ok(['before', 'after-web', 'after-db'].includes(phase));
const { db } = await import('./src/config/db.js');
const tables = ['cinemas', 'rooms', 'movies', 'showtimes', 'seats', 'bookings', 'payments', 'products', 'prices', 'showtime_seats', 'knex_migrations'];
const pass = message => console.log(`PASS ${message}`);
async function snapshot() {
  const data = {};
  for (const table of tables) data[table] = await db(table).select('*').orderBy('id');
  data.catalog_installations = await db('catalog_installations').select('*').orderBy('version');
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
async function expectPgError(action, code) {
  await assert.rejects(db.transaction(action), error => error?.code === code);
}
// A failing Knex migration in a random scratch schema, never a real migration file.
async function migrationFailureTest() {
  const schema = `d08_qa_${randomUUID().replaceAll('-', '')}`;
  await db.raw('CREATE SCHEMA ??', [schema]);
  const scratch = knex({ client: 'pg', connection: process.env.DATABASE_URL, searchPath: [schema], pool: { min: 0, max: 1 } });
  const marker = 'D08_INTENTIONAL_MIGRATION_FAILURE';
  const source = {
    async getMigrations() { return ['d08_intentional_failure.cjs']; },
    getMigrationName(name) { return name; },
    async getMigration() { return {
      async up(trx) { await trx.schema.createTable('rollback_probe', t => t.integer('id')); throw new Error(marker); },
      async down(trx) { await trx.schema.dropTableIfExists('rollback_probe'); },
    }; },
  };
  try {
    await assert.rejects(scratch.migrate.latest({ migrationSource: source, schemaName: schema, disableTransactions: false }), e => e?.message === marker);
    assert.equal(await scratch.schema.withSchema(schema).hasTable('rollback_probe'), false);
    assert.equal((await scratch('knex_migrations').withSchema(schema).select('name')).length, 0);
    pass('failed transactional migration rolled back; no applied history entry (intentional failure)');
  } finally {
    await scratch.destroy();
    await db.raw('DROP SCHEMA ?? CASCADE', [schema]);
  }
}
try {
  const info = (await db.raw('SELECT current_database() AS name, current_user AS username')).rows[0];
  assert.equal(info.name, 'cinema_staging');
  assert.equal(info.username, 'cinema_staging');
  if (phase === 'before') {
    assert.equal(cfg.seed, true);
    assert.equal(cfg.migrationMode, 'auto');
    const history = await db('knex_migrations').select('name').orderBy('name');
    assert.ok(history.length > 0);
    assert.equal(new Set(history.map(r => r.name)).size, history.length);
    assert.equal(await migrateDatabase(db, 'auto'), 0);
    assert.equal(await migrateDatabase(db, 'auto'), 0);
    assert.equal(await migrateDatabase(db, 'verify'), 0);
    assert.deepEqual(await db('knex_migrations').select('name').orderBy('name'), history);
    pass(`migration idempotency; ${history.length} unique applied migrations, no pending migrations`);
    await migrationFailureTest();
    assert.equal(cfg.catalogUpgrade, 'apply');
    const beforeApplyRerun = await snapshot();
    await seedCatalog(db, cfg);
    assert.equal(await snapshot(), beforeApplyRerun);
    pass('catalog apply-mode rerun is idempotent across catalog, installation, and transaction tables');

    const showtime = await db('showtimes').where({ id: 'dddddddd-dddd-4ddd-dddd-dddddddddddd' }).first();
    assert.ok(showtime, 'Expected controlled catalog seed showtime');
    const movie = await db('movies').where({ id: showtime.movie_id }).first();
    assert.ok(movie, 'Expected controlled catalog seed movie');
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const reference = `D08-QA-${randomUUID()}`;
    const idempotency = `D08-QA-${randomUUID()}`;
    await db.transaction(async trx => {
      await trx('bookings').insert({ id: bookingId, showtime_id: showtime.id, reference_code: reference, guest_email: 'd08-qa@example.test', status: 'pending', total_amount_vnd: 10000 });
      await trx('payments').insert({ id: paymentId, booking_id: bookingId, amount_vnd: 10000, status: 'pending', idempotency_key: idempotency });
    });
    assert.equal((await db('payments').where({ id: paymentId }).first()).booking_id, bookingId);
    pass('INSERT committed; booking/payment foreign-key relationship verified');
    assert.equal(await db('movies').where({ id: movie.id }).update({ title: 'D08 QA modified demo title' }), 1);
    assert.equal(await db('bookings').where({ id: bookingId }).update({ total_amount_vnd: 12000 }), 1);
    assert.equal(await db('payments').where({ id: paymentId }).update({ amount_vnd: 12000 }), 1);
    assert.equal((await db('movies').where({ id: movie.id }).first()).title, 'D08 QA modified demo title');
    assert.equal((await db('bookings').where({ id: bookingId }).first()).total_amount_vnd, 12000);
    assert.equal((await db('payments').where({ id: paymentId }).first()).amount_vnd, 12000);
    pass('UPDATE committed and read back for movie, booking and payment');
    const beforeRollback = await snapshot();
    const marker = new Error('D08_INTENTIONAL_TRANSACTION_ROLLBACK');
    await assert.rejects(db.transaction(async trx => {
      await trx('bookings').where({ id: bookingId }).update({ total_amount_vnd: 999 });
      await trx('payments').where({ id: paymentId }).update({ amount_vnd: 999 });
      throw marker;
    }), error => error === marker);
    assert.equal(await snapshot(), beforeRollback);
    pass('transaction rollback preserved original booking/payment and catalog rows');
    await expectPgError(trx => trx('payments').insert({ id: randomUUID(), booking_id: randomUUID(), amount_vnd: 10000, status: 'pending' }), '23503');
    await expectPgError(trx => trx('bookings').insert({ id: randomUUID(), showtime_id: randomUUID(), reference_code: `D08-QA-${randomUUID()}`, status: 'pending' }), '23503');
    pass('foreign-key constraints reject orphan payment and booking (23503)');
    await expectPgError(trx => trx('payments').insert({ id: randomUUID(), booking_id: bookingId, amount_vnd: 12000, status: 'pending', idempotency_key: idempotency }), '23505');
    pass('unique payment idempotency-key constraint rejects duplicate (23505; database level only)');
    assert.equal(await snapshot(), beforeRollback);
    for (let i = 1; i <= 2; i++) {
      await seedCatalog(db);
      assert.equal(await snapshot(), beforeRollback);
      pass(`seed rerun ${i}/2: all tracked rows unchanged, including edited demo movie and booking/payment`);
    }
    console.log(`D08_SNAPSHOT=${await snapshot()}`);
  } else {
    assert.equal(cfg.seed, false);
    assert.equal(cfg.migrationMode, 'verify');
    assert.equal(await migrateDatabase(db, 'verify'), 0);
    const expected = process.env.D08_DB_QA_EXPECTED || '';
    assert.match(expected, /^[a-f0-9]{64}$/);
    assert.equal(await snapshot(), expected);
    pass(`${phase}: seed disabled, no pending migration, complete tracked row snapshot preserved`);
    console.log(`D08_SNAPSHOT=${expected}`);
  }
} catch (error) {
  // Do not print SQL, connection strings, row data or environment values.
  console.error(`D08 DB QA FAIL (${phase}): ${error?.code || error?.name || 'Error'}`);
  process.exitCode = 1;
} finally { await db.destroy(); }
