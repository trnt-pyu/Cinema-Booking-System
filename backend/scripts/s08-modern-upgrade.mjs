// Transactional, explicitly confirmed catalogue switch. No network, no destructive cleanup.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { validateModernManifest, planModernInventory } from './s08-modern-preflight.mjs';

const require = createRequire(import.meta.url);
const { MODERN_TARGETS, B12_ROOMS, lockCatalogMaintenance, hasModernInstallation, markModernInstallation,
  validateMaintenanceCliGuard, verifyActualDbIdentity, safeCliError, formatSafeCliError } = require('../db/b12-dataset.cjs');
const fields = ['title', 'duration_minutes', 'poster_url', 'description', 'genre', 'director', 'cast',
  'release_date', 'rating', 'format', 'language', 'trailer_url', 'status'];
export function planModernUpgrade(rows, movies, options) {
  if (movies.length !== MODERN_TARGETS.length || movies.some((movie, i) =>
    movie.id !== MODERN_TARGETS[i].id || movie.code !== MODERN_TARGETS[i].code)) {
    throw safeCliError('Exact validated modern catalogue is required');
  }
  return planModernInventory(rows, movies, options);
}

export async function runModernUpgrade(db, movies, { apply = false, confirm = false, expectedDbName = null } = {}) {
  if (apply && !confirm) throw safeCliError('Modern upgrade requires --apply --confirm');
  const execute = async conn => {
    await verifyActualDbIdentity(conn, { expectedDbName, requireCatalogWrite: apply });
    if (apply) await lockCatalogMaintenance(conn);
    // All schedule maintenance uses room then movie locks. No existing showtime or booking is rewritten.
    if (apply) await conn('rooms').whereIn('id', B12_ROOMS.map(row => row.id).sort()).orderBy('id', 'asc').forUpdate().select('id');
    let query = conn('movies').orderBy('id', 'asc');
    if (apply) query = query.forUpdate();
    const rows = await query.select('*');
    const plan = planModernUpgrade(rows, movies, { installed: await hasModernInstallation(conn) });
    const blocked = plan.conflicts.length > 0 || plan.retirement.conflicts.length > 0;
    const result = { mode: apply ? 'apply' : 'dry-run', datasetVersion: '2026.12-s08.2', blocked, plan,
      inserted: 0, updated: 0, archived: 0 };
    if (!apply || blocked) return result;
    const insertIds = new Set(plan.insert);
    for (const movie of movies.filter(row => insertIds.has(row.id))) {
      const row = Object.fromEntries(['id', ...fields].map(field => [field, movie[field]]));
      await conn('movies').insert(row);
      result.inserted += 1;
    }
    for (const { id, patch } of plan.update) {
      result.updated += await conn('movies').where({ id }).update({ ...patch, updated_at: conn.fn.now() });
    }
    if (plan.retirement.archive.length) {
      result.archived = await conn('movies').whereIn('id', plan.retirement.archive).whereNull('archived_at')
        .update({ archived_at: conn.fn.now() });
    }
    await markModernInstallation(conn);
    return result;
  };
  return apply ? db.transaction(execute) : execute(db);
}

async function main() {
  let db;
  try {
    const args = process.argv.slice(2);
    const manifest = args.find(arg => arg.startsWith('--manifest='));
    const assetRoot = args.find(arg => arg.startsWith('--public-root='));
    if (!manifest || args.some(arg => !arg.startsWith('--manifest=') && !arg.startsWith('--public-root=') &&
        !['--course-demo', '--apply', '--confirm', '--dry-run'].includes(arg))) {
      throw safeCliError('Supply --manifest=<path>, optionally --course-demo and --apply --confirm');
    }
    const apply = args.includes('--apply');
    const confirm = args.includes('--confirm');
    if (apply && args.includes('--dry-run')) throw safeCliError('Choose either --apply or --dry-run');
    const movies = validateModernManifest(JSON.parse(readFileSync(manifest.slice(11), 'utf8')), {
      courseDemo: args.includes('--course-demo'), ...(assetRoot ? { assetRoot: resolve(assetRoot.slice(14)) } : {}),
    });
    const { connection, expectedDbName } = validateMaintenanceCliGuard(process.env, { apply, confirm, operation: 'modern catalogue upgrade' });
    db = knex({ client: 'pg', connection, pool: { min: 0, max: 2 } });
    const result = await runModernUpgrade(db, movies, { apply, confirm, expectedDbName });
    console.log(JSON.stringify(result, null, 2));
    if (result.blocked) process.exitCode = 1;
  } catch (error) {
    console.error('Modern catalogue upgrade rejected: ' + formatSafeCliError(error));
    process.exitCode = 1;
  } finally { if (db) await db.destroy(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
