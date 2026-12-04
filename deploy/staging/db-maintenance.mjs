import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { loadConfig } from './config.mjs';

const require = createRequire(import.meta.url);
const migrations = { directory: fileURLToPath(new URL('../db/migrations', import.meta.url)), loadExtensions: ['.cjs'] };
// Only reviewed catalog seeds may run on staging. New seed files require review.
const catalogSeeds = [
  '../db/seeds/00_demo_catalog.cjs',
  '../db/seeds/01_movie_catalog.cjs',
];

export async function migrateDatabase(db, mode) {
  if (mode === 'auto') {
    const [, applied] = await db.migrate.latest(migrations);
    return applied.length;
  }
  if (mode !== 'verify') throw new Error('Invalid migration mode');
  if (!await db.schema.hasTable('knex_migrations') || !await db.schema.hasTable('knex_migrations_lock')) {
    throw Object.assign(new Error('Migration metadata missing'), { code: 'D08_MIGRATION_METADATA_MISSING' });
  }
  // list() also checks that completed migrations are present in the source.
  const [, pending] = await db.migrate.list(migrations);
  if (pending.length !== 0) throw Object.assign(new Error('Pending migrations'), { code: 'D08_MIGRATIONS_PENDING' });
  return 0;
}

export async function seedCatalog(db) {
  await db.transaction(async trx => {
    for (const file of catalogSeeds) await require(file).seed(trx);
  });
}

// Explicit one-off migration command; never seeds or rolls back automatically.
async function cli() {
  let db;
  try {
    loadConfig();
    const action = process.argv[2];
    if (process.argv.length !== 3 || !['migrate', 'verify'].includes(action)) throw new Error('Invalid maintenance action');
    ({ db } = await import('../src/config/db.js'));
    await db.raw('SELECT 1');
    const applied = await migrateDatabase(db, action === 'migrate' ? 'auto' : 'verify');
    console.log(`D08: maintenance ${action} completed; applied=${applied}`);
  } catch (error) {
    const code = ['D08_MIGRATION_METADATA_MISSING','D08_MIGRATIONS_PENDING'].includes(error?.code) ? error.code : 'D08_MAINTENANCE_FAILED';
    console.error(`D08: database maintenance failed (${code})`);
    process.exitCode = 1;
  } finally {
    if (db) await db.destroy();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await cli();
