import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { targetMovies, validateModernManifest, planModernRetirement, planModernInventory } from '../scripts/s08-modern-preflight.mjs';
const require = createRequire(import.meta.url);
const { B12_NEW_MOVIES, LEGACY_UPGRADED_MOVIES } = require('../db/b12-dataset.cjs');
const original = require('../db/b12-original-media.json');

describe('S08 modern selection and offline catalogue preflight', () => {
  it('keeps five original IDs, allocates nineteen distinct new IDs and exact status counts', () => {
    expect(targetMovies.slice(0, 5).map(row => row.id)).toEqual(LEGACY_UPGRADED_MOVIES.map(row => row.id));
    expect(new Set(targetMovies.map(row => row.id)).size).toBe(24);
    expect(targetMovies.slice(5).every(row => ![...original, ...B12_NEW_MOVIES].some(old => old.id === row.id))).toBe(true);
    expect(['now_showing', 'coming_soon', 'ended'].map(status => targetMovies.filter(row => row.status === status).length)).toEqual([14, 7, 3]);
  });
  it('binds the offline course manifest to the reviewed identities, exact trailer IDs and actual poster bytes', () => {
    const manifest = require('../db/s08-modern-catalog.json');
    expect(() => validateModernManifest(manifest)).toThrow(/verified 24-film/);
    const rows = validateModernManifest(manifest, { courseDemo: true });
    expect(rows.map(m => m.trailer_url)).toEqual(targetMovies.map(m => m.trailerCandidate));
    expect(new Set(manifest.movies.map(m => m.tmdbId)).size).toBe(24);
    expect(manifest.movies.find(m => m.code === 'M01')).toMatchObject({ tmdbId: 1210973, director: 'Trấn Thành' });
    expect(manifest.movies.find(m => m.code === 'C26-11')).toMatchObject({
      title: 'Spider-Man: No Way Home', year: 2021, tmdbId: 634649, rating: 'T13',
    });
    for (const movie of manifest.movies) {
      expect(movie.evidence.poster).toMatchObject({ width: 500, height: 750, mimeType: 'image/jpeg' });
      expect(movie.evidence.metadataSources).toContain('https://www.themoviedb.org/movie/' + movie.tmdbId);
    }
  });
  it('rejects selection-only inputs, incomplete metadata and missing poster evidence', () => {
    expect(() => validateModernManifest(require('../db/s08-modern-selection.json'))).toThrow(/verified 24-film/);
    const manifest = { datasetVersion: '2026.12-s08.2', approval: 'verified', movies: targetMovies.map(row => ({ ...row })) };
    expect(() => validateModernManifest(manifest)).toThrow(/metadata/);
    manifest.movies[0].year = 2020;
    expect(() => validateModernManifest(manifest)).toThrow(/identity mismatch/);
  });
  it('archives only known unchanged fingerprints and reports edited rows without mutation', () => {
    const stamp = new Date('2026-01-01T00:00:00Z');
    const old = { ...original[5], created_at: stamp, updated_at: stamp, archived_at: null };
    const changed = { ...B12_NEW_MOVIES[0], title: 'Edited by Admin', created_at: stamp, updated_at: stamp, archived_at: null };
    const archived = { ...B12_NEW_MOVIES[1], created_at: stamp, updated_at: stamp, archived_at: stamp };
    const modified = { ...B12_NEW_MOVIES[2], created_at: stamp, updated_at: new Date('2026-01-02T00:00:00Z'), archived_at: null };
    const unknown = { id: 'custom-movie', title: 'Admin movie' };
    const rows = [old, changed, archived, modified, unknown];
    const before = JSON.stringify(rows);
    const plan = planModernRetirement(rows);
    expect(plan.archive).toEqual([old.id]);
    expect(plan.alreadyArchived).toEqual([archived.id]);
    expect(plan.conflicts.map(row => row.id)).toEqual([changed.id, modified.id]);
    expect(plan.conflicts[0].changedFields).toContain('title');
    expect(JSON.stringify(rows)).toBe(before);
    const rerun = planModernRetirement([{ ...old, archived_at: stamp }]);
    expect(rerun.archive).toEqual([]);
  });
  it('reports existing-ID conflicts rather than overwriting rows', () => {
    const target = { id: targetMovies[5].id, title: targetMovies[5].title };
    const plan = planModernInventory([{ id: target.id, title: 'Existing different movie' }], [target]);
    expect(plan.insert).toEqual([]);
    expect(plan.conflicts[0].changedFields).toContain('title');
  });
});
