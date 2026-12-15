// R04/R05: read-only preflight. Selection is not an approved seed.
// No credentials, network downloads, database writes or runtime catalogue switches here.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { inspectPosterBytes, requirePosterRatio } from './s08-poster-bytes.mjs';
import { z } from 'zod';
import { createMovieSchemas } from '../../shared/validation/movie.js';

const require = createRequire(import.meta.url);
const selection = require('../db/s08-modern-selection.json');
const original = require('../db/b12-original-media.json');
const { LEGACY_UPGRADED_MOVIES, LEGACY_V1_MOVIE_FINGERPRINTS, B12_NEW_MOVIES, deterministicUuid, isValidDateString,
  validateMaintenanceCliGuard, verifyActualDbIdentity, hasModernInstallation } = require('../db/b12-dataset.cjs');
const { createMovieSchema } = createMovieSchemas(z);
const publicRoot = fileURLToPath(new URL('../../frontend/public/', import.meta.url));
const retiredIds = new Set([...original.slice(5).map(row => row.id), ...B12_NEW_MOVIES.map(row => row.id)]);
export const targetMovies = Object.freeze(selection.movies.map((movie, index) => Object.freeze({
  ...movie,
  id: index < 5 ? LEGACY_UPGRADED_MOVIES[index].id : deterministicUuid('movie', movie.code),
})));
if (new Set(targetMovies.map(row => row.id)).size !== 24 ||
    targetMovies.slice(5).some(row => retiredIds.has(row.id))) {
  throw new Error('Modern selection UUID collision');
}

const isText = value => typeof value === 'string' && value.trim().length > 0;
function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname);
  } catch { return false; }
}
const validDate = value => isValidDateString(value);
function fail(code, reason) { throw new Error(code + ': ' + reason); }

export function verifyPoster(assetRoot, relativeUrl, sha256, evidence = {}) {
  const root = realpathSync(assetRoot);
  const asset = realpathSync(resolve(root, '.' + relativeUrl));
  if (!asset.startsWith(root + sep)) throw new Error('Poster escaped public root');
  const bytes = readFileSync(asset);
  const info = inspectPosterBytes(bytes);
  requirePosterRatio(info);
  if (!(relativeUrl.endsWith('.png') ? info.extension === 'png' : info.extension === 'jpg')) throw new Error('Wrong poster file type');
  if (info.width !== evidence.width || info.height !== evidence.height) throw new Error('Poster dimensions mismatch');
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('Poster hash mismatch');
}

// The evidence fields record a human/media QA decision; they are not proof of legal rights
// or playback by themselves. Validate shape, actual bytes and exact identity; fail closed.
export function validateModernManifest(manifest, { assetRoot = publicRoot, verify = verifyPoster, courseDemo = false } = {}) {
  if (manifest?.datasetVersion !== selection.targetVersion || (manifest.approval !== 'verified' && !(courseDemo && manifest.approval === 'course-demo'))
      || !Array.isArray(manifest.movies) || manifest.movies.length !== 24) {
    throw new Error('A separate verified 24-film manifest is required; selection-only input is not importable');
  }
  const byCode = new Map(manifest.movies.map(row => [row?.code, row]));
  if (byCode.size !== 24) throw new Error('Duplicate or missing film code');
  const posterHashes = new Set();
  const trailerIds = new Set();
  return targetMovies.map(target => {
    const row = byCode.get(target.code);
    if (!row || row.title !== target.title || row.year !== target.year || row.status !== target.status
      || (row.id !== undefined && row.id !== target.id)) fail(target.code, 'identity mismatch');
    const evidence = row.evidence;
    const poster = evidence?.poster;
    const trailer = evidence?.trailer;
    if (!Array.isArray(evidence?.metadataSources) || !evidence.metadataSources.length
      || !evidence.metadataSources.every(https) || !https(evidence.vietnamRatingSource)
      || !https(evidence.formatSource) || !validDate(evidence.metadataVerifiedAt)
      || !validDate(row.releaseDate) || !Number.isInteger(row.durationMinutes) || row.durationMinutes <= 0
      || !['description', 'genre', 'director', 'cast', 'rating', 'format', 'language'].every(key => isText(row[key]))) {
      fail(target.code, 'verified metadata, classification and format sources required');
    }
    if (!poster || !https(poster.sourceUrl) || (!courseDemo && (!https(poster.rightsUrl) || !isText(poster.usageTerms)))
      || !isText(poster.provider) || !validDate(poster.verifiedAt)
      || poster.identityVerified !== true || poster.decoded !== true
      || !Number.isInteger(poster.width) || !Number.isInteger(poster.height)
      || poster.width <= 0 || poster.height <= 0 || Math.abs(poster.width / poster.height - 2 / 3) > 0.04
      || !/^[a-f0-9]{64}$/.test(poster.sha256 || '')
      || typeof row.posterUrl !== 'string'
      || !new RegExp('^/posters/s08-modern/' + target.code + '\\.(jpg|jpeg|png)$').test(row.posterUrl)) {
      fail(target.code, 'approved local poster and 2:3 media evidence required');
    }
    if (posterHashes.has(poster.sha256)) fail(target.code, 'duplicate poster bytes');
    posterHashes.add(poster.sha256);
    try { verify(assetRoot, row.posterUrl, poster.sha256, poster); } catch { fail(target.code, 'poster bytes missing or invalid'); }
    if (!trailer || !isText(trailer.channel) || !https(trailer.channelUrl) || trailer.officialChannelVerified !== true
      || trailer.identityVerified !== true || trailer.playbackVerified !== true
      || !validDate(trailer.playbackVerifiedAt) || !https(trailer.playbackOrigin)
      || typeof row.trailerUrl !== 'string'
      || !/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(row.trailerUrl)) {
      fail(target.code, 'official exact-film trailer and playback evidence required');
    }
    if (trailerIds.has(row.trailerUrl)) fail(target.code, 'duplicate trailer');
    trailerIds.add(row.trailerUrl);
    const parsed = createMovieSchema.safeParse(row);
    if (!parsed.success) fail(target.code, 'movie validation failed');
    const m = parsed.data;
    return {
      code: target.code, id: target.id, title: m.title, duration_minutes: m.durationMinutes,
      poster_url: m.posterUrl, description: m.description, genre: m.genre, director: m.director,
      cast: m.cast, release_date: m.releaseDate, rating: m.rating, format: m.format,
      language: m.language, trailer_url: m.trailerUrl, status: m.status,
    };
  });
}

const persistedFields = ['title', 'duration_minutes', 'poster_url', 'description', 'genre', 'director',
  'cast', 'release_date', 'rating', 'format', 'language', 'trailer_url', 'status'];
function normalize(field, value) {
  // pg maps a DATE to local midnight. UTC conversion changes the day east of UTC.
  if (field === 'release_date' && value instanceof Date) {
    return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-');
  }
  return value ?? null;
}
export function planModernRetirement(rows) {
  const fingerprints = new Map([
    ...original.slice(5).map(row => [row.id, row]),
    ...B12_NEW_MOVIES.map(row => [row.id, Object.fromEntries(persistedFields.map(key => [key, row[key]]))]),
  ]);
  const archive = [], conflicts = [], alreadyArchived = [];
  const existing = new Map(rows.map(row => [row.id, row]));
  for (const [id, fingerprint] of fingerprints) {
    const row = existing.get(id);
    if (!row) continue;
    if (row.archived_at != null) { alreadyArchived.push(id); continue; }
    const changed = Object.keys(fingerprint).filter(key => normalize(key, row[key]) !== normalize(key, fingerprint[key]));
    const untouched = row.created_at != null && row.updated_at != null
      && Number.isFinite(new Date(row.created_at).getTime())
      && new Date(row.created_at).getTime() === new Date(row.updated_at).getTime();
    if (changed.length || !untouched) conflicts.push({ id, changedFields: changed, modifiedTimestamp: !untouched });
    else archive.push(id);
  }
  return { archive, alreadyArchived, conflicts };
}

export function planModernInventory(rows, validatedMovies, { installed = false } = {}) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const insert = [], update = [], unchanged = [], conflicts = [];
  const retirement = planModernRetirement(rows);
  const fixture = byId.get('cccccccc-cccc-4ccc-cccc-cccccccccccc');
  if (fixture && fixture.archived_at == null && fixture.title === 'Phim demo' &&
      fixture.duration_minutes === 100 && fixture.created_at && +new Date(fixture.created_at) === +new Date(fixture.updated_at)) {
    retirement.archive.push(fixture.id);
  }
  for (const movie of validatedMovies) {
    const current = byId.get(movie.id);
    if (!current) {
      if (installed) conflicts.push({ id: movie.id, changedFields: ['deleted_after_installation'] });
      else insert.push(movie.id);
      continue;
    }
    const legacy = LEGACY_UPGRADED_MOVIES.find(row => row.id === movie.id);
    const source = legacy && original.find(row => row.id === movie.id);
    const patch = {};
    const changedFields = current.archived_at == null ? [] : ['archived_at'];
    for (const field of persistedFields) {
      const value = normalize(field, current[field]);
      if (value === normalize(field, movie[field])) continue;
      // Only patch exact seed values for the same five works. Never relabel a
      // historical translation or overwrite a value changed by an operator.
      const known = legacy && [legacy, source, LEGACY_V1_MOVIE_FINGERPRINTS[movie.id]]
        .some(row => row && Object.hasOwn(row, field) && value === normalize(field, row[field]));
      if (!known) changedFields.push(field);
      else if (field !== 'title') patch[field] = movie[field];
    }
    if (changedFields.length) conflicts.push({ id: movie.id, changedFields });
    else if (Object.keys(patch).length) update.push({ id: movie.id, patch });
    else unchanged.push(movie.id);
  }
  return { insert, update, unchanged, conflicts, retirement };
}

async function main() {
  let db;
  try {
    const args = process.argv.slice(2);
    const manifestArg = args.find(arg => arg.startsWith('--manifest='));
    const rootArg = args.find(arg => arg.startsWith('--public-root='));
    const inventory = args.includes('--inventory');
    const courseDemo = args.includes('--course-demo');
    if (args.some(arg => !arg.startsWith('--manifest=') && !arg.startsWith('--public-root=') && arg !== '--inventory' && arg !== '--course-demo')) {
      throw new Error('Only read-only preflight flags are accepted; no apply mode');
    }
    if (!manifestArg) throw new Error('Supply --manifest=<verified-manifest.json>; the selection is not importable');
    const movies = validateModernManifest(JSON.parse(readFileSync(manifestArg.slice(11), 'utf8')), {
      assetRoot: rootArg ? resolve(rootArg.slice(14)) : publicRoot, courseDemo,
    });
    let plan;
    if (inventory) {
      const { connection, expectedDbName } = validateMaintenanceCliGuard(process.env, { operation: 'modern catalog preflight' });
      db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
      await verifyActualDbIdentity(db, { expectedDbName });
      plan = planModernInventory(await db('movies').orderBy('id').select('*'), movies, { installed: await hasModernInstallation(db) });
    }
    console.log(JSON.stringify({ mode: 'read-only', courseDemo, targetVersion: selection.targetVersion, validatedMovies: movies.length, ...(plan ? { plan } : {}) }, null, 2));
  } catch {
    // Keep connection strings, filesystem paths and input contents out of logs.
    console.error('Modern catalog preflight rejected; check manifest, media hashes, source evidence and database guard.');
    process.exitCode = 1;
  } finally { if (db) await db.destroy(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
