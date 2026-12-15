// Explicit, local-only media preparation. Never writes the DB or approves evidence.
// TMDB token is used only for API calls, never for CDN requests or persisted output.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { inspectPosterBytes, requirePosterRatio } from './s08-poster-bytes.mjs';
const require = createRequire(import.meta.url);
const selection = require('../db/s08-modern-selection.json');
const hints = require('../db/s08-modern-source-hints.json');

export function normalizedTitle(title) {
  return String(title ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/đ/g, 'd').replace(/[^\p{L}\p{N}]/gu, '');
}
export function matchesFilm(movie, target, aliases = []) {
  const accepted = new Set([target.title, ...aliases].map(normalizedTitle));
  return typeof movie?.release_date === 'string' && movie.release_date.slice(0, 4) === String(target.year)
    && [movie.title, movie.original_title].some(title => accepted.has(normalizedTitle(title)));
}
export function chooseUniqueFilm(results, target, aliases = []) {
  const matching = [...new Map(results.filter(row => Number.isSafeInteger(row.id) && row.id > 0 &&
    matchesFilm(row, target, aliases)).map(row => [row.id, row])).values()];
  if (matching.length !== 1) throw new Error(matching.length ? 'Ambiguous film identity; specify a reviewed TMDB ID' : 'No exact title/year match');
  return matching[0];
}
export function officialTrailerCandidates(videos = []) {
  return videos.filter(v => v.site === 'YouTube' && v.type === 'Trailer' && v.official === true &&
    /^[A-Za-z0-9_-]{11}$/.test(v.key ?? '')).map(v => ({ id: v.key, name: v.name, language: v.iso_639_1 }));
}
async function jsonApi(path, token, params = {}) {
  const url = new URL('https://api.themoviedb.org/3/' + path);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('TMDB API HTTP ' + response.status);
  return response.json();
}
async function posterBytes(path) {
  if (!/^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png)$/.test(path ?? '')) throw new Error('Missing or invalid TMDB poster path');
  const url = 'https://image.tmdb.org/t/p/w500' + path;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!response.ok || !/^image\/(jpeg|png)(?:;|$)/i.test(response.headers.get('content-type') || '')) throw new Error('Poster CDN response rejected');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8 * 1024 * 1024) throw new Error('Poster exceeds 8 MiB');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = Buffer.concat(chunks);
  const dimensions = inspectPosterBytes(bytes);
  const mime = response.headers.get('content-type').split(';')[0].toLowerCase();
  if (mime !== (dimensions.extension === 'png' ? 'image/png' : 'image/jpeg')) throw new Error('Poster CDN response rejected');
  requirePosterRatio(dimensions);
  return { url, bytes, ...dimensions, sha256: createHash('sha256').update(bytes).digest('hex') };
}
async function prepareFilm(target, token, reviewedId, root) {
  const hint = hints[target.code] || {};
  const aliases = hint.aliases || [];
  let id = reviewedId;
  if (id !== undefined && (!Number.isSafeInteger(id) || id <= 0)) throw new Error('Invalid reviewed TMDB ID');
  if (id === undefined) {
    const results = [];
    for (const query of [target.title, ...aliases]) {
      const found = await jsonApi('search/movie', token, { query, year: target.year, include_adult: false, language: 'en-US' });
      results.push(...(found.results || []));
      if (found.total_pages > 1) throw new Error('Multiple search pages; specify a reviewed TMDB ID');
    }
    id = chooseUniqueFilm(results, target, aliases).id;
  }
  const movie = await jsonApi('movie/' + id, token, { language: 'en-US', append_to_response: 'credits,release_dates,videos' });
  if (movie.id !== id || !matchesFilm(movie, target, aliases)) throw new Error('TMDB detail identity mismatch');
  const art = await posterBytes(movie.poster_path);
  const filename = target.code + '.' + art.extension;
  await writeFile(join(root, 'public', 'posters', 's08-modern', filename), art.bytes, { flag: 'wx' });
  const vn = movie.release_dates?.results?.find(row => row.iso_3166_1 === 'VN')?.release_dates || [];
  const ratings = [...new Set(vn.map(row => row.certification).filter(value => ['P','K','T13','T16','T18','C'].includes(value)))];
  const videos = officialTrailerCandidates(movie.videos?.results);
  const candidateId = target.trailerCandidate?.match(/v=([A-Za-z0-9_-]{11})$/)?.[1];
  const trailer = videos.find(row => row.id === candidateId) || videos[0];
  return {
    code: target.code, title: target.title, year: target.year, status: target.status,
    durationMinutes: movie.runtime ?? null, releaseDate: movie.release_date ?? null,
    description: movie.overview || null, genre: (movie.genres || []).map(row => row.name).join(', ') || null,
    director: (movie.credits?.crew || []).filter(row => row.job === 'Director').map(row => row.name).join(', ') || null,
    cast: (movie.credits?.cast || []).slice(0, 5).map(row => row.name).join(', ') || null,
    rating: ratings.length === 1 ? ratings[0] : null, format: null, language: null,
    posterUrl: '/posters/s08-modern/' + filename,
    trailerUrl: trailer ? 'https://www.youtube.com/watch?v=' + trailer.id : target.trailerCandidate,
    evidence: {
      metadataSources: ['https://www.themoviedb.org/movie/' + id, ...target.references],
      metadataVerifiedAt: null, vietnamRatingSource: null, formatSource: null,
      poster: { provider: 'TMDB', sourceUrl: art.url, width: art.width, height: art.height, sha256: art.sha256,
        identityVerified: false, decoded: false, verifiedAt: null },
      trailer: { channel: null, channelUrl: null, officialChannelVerified: false, identityVerified: false,
        playbackVerified: false, playbackVerifiedAt: null, playbackOrigin: null },
    },
    review: { tmdbId: id, originalTitle: movie.original_title, originalLanguage: movie.original_language,
      vnReleaseDates: vn, ratingCandidates: ratings, vietnamReference: hint.vnReference || null,
      trailerCandidates: videos, handoffTrailerCandidate: target.trailerCandidate, downloadedAt: new Date().toISOString() },
  };
}
// Never print dynamic fetch errors, URLs, filesystem paths or credentials.
export function preparationFailure(error) {
  if (error?.name === 'TimeoutError') return 'Network timeout';
  const message = error?.message;
  if (/^TMDB API HTTP [1-5][0-9]{2}$/.test(message)) return message;
  const safe = [
    'Ambiguous film identity; specify a reviewed TMDB ID', 'No exact title/year match',
    'Invalid reviewed TMDB ID', 'Multiple search pages; specify a reviewed TMDB ID',
    'TMDB detail identity mismatch', 'Missing or invalid TMDB poster path', 'Poster CDN response rejected',
    'Poster exceeds 8 MiB', 'Poster size outside accepted bounds', 'Invalid PNG header', 'Not a JPEG or PNG',
    'JPEG frame dimensions missing', 'Invalid poster dimensions', 'Poster must have a 2:3 aspect ratio',
  ];
  return safe.includes(message) ? message : 'Preparation failed; check local output and network';
}

async function main() {
  const args = process.argv.slice(2);
  const output = args.find(arg => arg.startsWith('--output='));
  const idsArg = args.find(arg => arg.startsWith('--ids='));
  if (!output || args.some(arg => !arg.startsWith('--output=') && !arg.startsWith('--ids='))) throw new Error('Supply --output=<new-directory> and optional --ids=<reviewed-map.json>');
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token) throw new Error('Set TMDB_READ_ACCESS_TOKEN in local environment; never commit it');
  const ids = idsArg ? JSON.parse(await readFile(resolve(idsArg.slice(6)), 'utf8')) : {};
  const root = resolve(output.slice(9));
  // Never overwrite existing images or approved evidence. Choose a new staging directory.
  await mkdir(root);
  await mkdir(join(root, 'public', 'posters', 's08-modern'), { recursive: true });
  const movies = [], failures = [];
  for (const target of selection.movies) {
    try { movies.push(await prepareFilm(target, token, ids[target.code], root)); }
    catch (error) { failures.push({ code: target.code, reason: preparationFailure(error) }); }
  }
  await writeFile(join(root, 'manifest.draft.json'), JSON.stringify({
    datasetVersion: selection.targetVersion, approval: 'draft', movies, failures,
    note: 'Not importable: confirm identity, metadata, Vietnamese rating/format/language, full poster decode and actual trailer playback before marking course-demo.',
    attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ prepared: movies.length, failed: failures.length, approval: 'draft' }));
  if (failures.length) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(() => { console.error('Media preparation rejected; check flags, fresh output directory and local TMDB token.'); process.exitCode = 1; });
}
