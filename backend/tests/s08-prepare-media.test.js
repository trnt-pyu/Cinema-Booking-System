import { describe, expect, it } from 'vitest';
import { inspectPosterBytes, requirePosterRatio } from '../scripts/s08-poster-bytes.mjs';
import { preparationFailure, matchesFilm, chooseUniqueFilm, officialTrailerCandidates } from '../scripts/s08-prepare-media.mjs';
import { validateModernManifest, targetMovies } from '../scripts/s08-modern-preflight.mjs';

describe('S08 poster header validation', () => {
  it('reads real PNG and JPEG header dimensions, not manifest assertions', () => {
    const png = Buffer.alloc(33);
    Buffer.from('89504e470d0a1a0a','hex').copy(png);
    png.writeUInt32BE(13, 8);
    png.write('IHDR', 12);
    png.writeUInt32BE(500, 16);
    png.writeUInt32BE(750, 20);
    const jpg = Buffer.from('ffd8ffe00002ffc000110802ee01f403011100021100031100ffd9', 'hex');
    expect(inspectPosterBytes(png)).toEqual({ extension: 'png', width: 500, height: 750 });
    expect(inspectPosterBytes(jpg)).toEqual({ extension: 'jpg', width: 500, height: 750 });
    expect(() => requirePosterRatio({ width: 750, height: 500 })).toThrow(/aspect/);
    expect(() => inspectPosterBytes(Buffer.alloc(30))).toThrow();
  });
});
describe('S08 preparation identity and trailer filtering', () => {
  const target = { title: 'Bố già (bản điện ảnh)', year: 2021 };
  const film = { id: 1, title: "Dad, I'm Sorry", original_title: 'Bố già', release_date: '2021-03-12' };
  it('exposes only fixed diagnostics when media preparation fails', () => {
    expect(preparationFailure(new Error('TMDB API HTTP 429'))).toBe('TMDB API HTTP 429');
    expect(preparationFailure(new Error('TMDB API HTTP 429 private-value'))).not.toContain('private-value');
    expect(preparationFailure(new Error('file:///private'))).not.toContain('private');
  });
  it('matches reviewed alias and year, rejects remakes and ambiguous IDs', () => {
    expect(matchesFilm(film, target, ['Bố già'])).toBe(true);
    expect(matchesFilm({ ...film, release_date: '2020-01-01' }, target, ['Bố già'])).toBe(false);
    expect(chooseUniqueFilm([film, film], target, ['Bố già']).id).toBe(1);
    expect(() => chooseUniqueFilm([film, { ...film, id: 2 }], target, ['Bố già'])).toThrow(/Ambiguous/);
  });
  it('selects only marked official YouTube trailers as candidates', () => {
    const v = { key: 'abcdefghijk', site: 'YouTube', type: 'Trailer', official: true, name: 'Official', iso_639_1: 'en' };
    expect(officialTrailerCandidates([v, { ...v, official: false }, { ...v, type: 'Teaser' }])).toEqual([{ id: v.key, name: v.name, language: 'en' }]);
  });
  it('waives rights evidence only with course-demo option; draft and unplayed videos remain rejected', () => {
    const manifest = { datasetVersion: '2026.12-s08.2', approval: 'course-demo', movies: targetMovies.map((t, index) => ({
      ...t, durationMinutes: 100, releaseDate: t.year + '-01-01', description: 'Synthetic test', genre: 'Test', director: 'Test',
      cast: 'Test', rating: 'P', format: '2D', language: 'Test', posterUrl: '/posters/s08-modern/' + t.code + '.jpg',
      trailerUrl: 'https://www.youtube.com/watch?v=' + String(index).padStart(11,'0'),
      evidence: { metadataSources: ['https://example.com'], vietnamRatingSource: 'https://example.com', formatSource: 'https://example.com',
        metadataVerifiedAt: '2026-12-14', poster: { provider: 'Test', sourceUrl: 'https://example.com', verifiedAt: '2026-12-14',
          identityVerified: true, decoded: true, width: 500, height: 750, sha256: String(index).padStart(64,'0') },
        trailer: { channel: 'Test', channelUrl: 'https://example.com', officialChannelVerified: true, identityVerified: true,
          playbackVerified: true, playbackVerifiedAt: '2026-12-14', playbackOrigin: 'https://example.com' } },
    })) };
    const options = { courseDemo: true, verify: () => {} };
    expect(() => validateModernManifest(manifest, { verify: () => {} })).toThrow();
    expect(validateModernManifest(manifest, options)).toHaveLength(24);
    expect(() => validateModernManifest({ ...manifest, approval: 'draft' }, options)).toThrow();
    manifest.movies[0].evidence.trailer.playbackVerified = false;
    expect(() => validateModernManifest(manifest, options)).toThrow(/trailer/);
  });
});
