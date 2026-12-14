// Transactional, explicitly confirmed catalogue switch. No network, no destructive cleanup.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { validateModernManifest, planModernRetirement } from './s08-modern-preflight.mjs';

const require = createRequire(import.meta.url);
const { MODERN_TARGETS, B12_ROOMS, LEGACY_UPGRADED_MOVIES, LEGACY_V1_MOVIE_FINGERPRINTS,
  validateMaintenanceCliGuard, verifyActualDbIdentity, safeCliError, formatSafeCliError } = require('../db/b12-dataset.cjs');
const original = require('../db/b12-original-media.json');
const fields = ['title', 'duration_minutes', 'poster_url', 'description', 'genre', 'director', 'cast',
  'release_date', 'rating', 'format', 'language', 'trailer_url', 'status'];
const normalize = (field, value) => field === 'release_date' && value instanceof Date
  ? value.toISOString().slice(0, 10) : (value ?? null);
const same = (field, a, b) => normalize(field, a) === normalize(field, b);

export function planModernUpgrade(rows, movies) {
  if (movies.length !== MODERN_TARGETS.length || movies.some((movie, i) =>
    movie.id !== MODERN_TARGETS[i].id || movie.code !== MODERN_TARGETS[i].code)) {
    throw safeCliError('Exact validated modern catalogue is required');
  }
  const byId = new Map(rows.map(row => [row.id, row]));
  const insert = [], update = [], conflicts = [], unchanged = [];
  const retirement = planModernRetirement(rows);
  const fixture = byId.get('cccccccc-cccc-4ccc-cccc-cccccccccccc');
  if (fixture && fixture.archived_at == null && fixture.title === 'Phim demo' &&
      fixture.duration_minutes === 100 && +new Date(fixture.created_at) === +new Date(fixture.updated_at)) {
    retirement.archive.push(fixture.id);
  }
  for (const [i, movie] of movies.entries()) {
    const current = byId.get(movie.id);
    if (!current) { insert.push(movie.id); continue; }
    if (current.archived_at != null) {
      conflicts.push({ id: movie.id, fields: ['archived_at'] });
      continue;
    }
    if (i >= 5) {
      const changed = fields.filter(field => !same(field, current[field], movie[field]));
      if (changed.length) conflicts.push({ id: movie.id, fields: changed });
      else unchanged.push(movie.id);
      continue;
    }
    // Legacy UUIDs already own historical bookings. Never rename them, even when
    // the selection uses the international title or different capitalization.
    const legacy = LEGACY_UPGRADED_MOVIES[i];
    const source = original.find(row => row.id === movie.id);
    if (![legacy.title, source?.title, movie.title].includes(current.title)) {
      conflicts.push({ id: movie.id, fields: ['title'] });
      continue;
    }
    const patch = {}, changed = [];
    for (const field of ['poster_url', 'trailer_url']) {
      if (same(field, current[field], movie[field])) continue;
      const oldValues = [legacy[field], source?.[field], LEGACY_V1_MOVIE_FINGERPRINTS[movie.id]?.[field]];
      if (oldValues.some(old => old !== undefined && same(field, current[field], old))) patch[field] = movie[field];
      else changed.push(field);
    }
    if (changed.length) conflicts.push({ id: movie.id, fields: changed });
    // Avatar's old coming-soon status is a known B12 fixture; change only the exact old values.
    if (i === 4 && same('release_date', current.release_date, '2027-01-22') &&
        current.duration_minutes === 180 && current.status === 'coming_soon' &&
        current.title === source?.title) {
      Object.assign(patch, { release_date: movie.release_date, duration_minutes: movie.duration_minutes, status: movie.status });
    }
    if (Object.keys(patch).length) update.push({ id: movie.id, patch });
    else unchanged.push(movie.id);
  }
  return { insert, update, unchanged, conflicts, retirement };
}

export async function runModernUpgrade(db, movies, { apply = false, confirm = false, expectedDbName = null } = {}) {
  if (apply && !confirm) throw safeCliError('Modern upgrade requires --apply --confirm');
  const execute = async conn => {
    await verifyActualDbIdentity(conn, { expectedDbName, requireCatalogWrite: apply });
    // All schedule maintenance uses room then movie locks. No existing showtime or booking is rewritten.
    if (apply) await conn('rooms').whereIn('id', B12_ROOMS.map(row => row.id).sort()).orderBy('id', 'asc').forUpdate().select('id');
    let query = conn('movies').orderBy('id', 'asc');
    if (apply) query = query.forUpdate();
    const rows = await query.select('*');
    const plan = planModernUpgrade(rows, movies);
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
