import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  planLegacyMovieUpgrades,
  validateUpgradeGuard,
  runControlledUpgrade,
} from '../scripts/b12-upgrade-catalog.mjs';
import {
  filterNonOverlappingOccurrences,
  validateRefreshOptions,
} from '../scripts/b12-refresh-schedule.mjs';

const require = createRequire(import.meta.url);
const {
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
} = require('../db/b12-dataset.cjs');

describe('B-12 controlled staging catalog upgrade', () => {
  it('upgrades unmodified legacy v1 media fields while preserving Admin-edited fields', () => {
    const m1Id = LEGACY_UPGRADED_MOVIES[0].id;
    const m2Id = LEGACY_UPGRADED_MOVIES[1].id;
    const m3Id = LEGACY_UPGRADED_MOVIES[2].id;

    const existingRows = [
      // Unmodified v1 row -> both poster_url & trailer_url patched
      {
        id: m1Id,
        poster_url: LEGACY_V1_MOVIE_FINGERPRINTS[m1Id].poster_url,
        trailer_url: LEGACY_V1_MOVIE_FINGERPRINTS[m1Id].trailer_url,
      },
      // Admin customized poster_url; trailer_url still v1 -> only trailer_url patched, poster preserved
      {
        id: m2Id,
        poster_url: 'https://cdn.example.invalid/admin-custom-poster.jpg',
        trailer_url: LEGACY_V1_MOVIE_FINGERPRINTS[m2Id].trailer_url,
      },
      // Already upgraded v2 -> skippedAlreadyCurrent
      {
        id: m3Id,
        poster_url: LEGACY_UPGRADED_MOVIES[2].poster_url,
        trailer_url: LEGACY_UPGRADED_MOVIES[2].trailer_url,
      },
    ];

    const plan = planLegacyMovieUpgrades(existingRows);
    expect(plan.toUpdate).toEqual([
      {
        id: m1Id,
        patch: {
          poster_url: LEGACY_UPGRADED_MOVIES[0].poster_url,
          trailer_url: LEGACY_UPGRADED_MOVIES[0].trailer_url,
        },
      },
      {
        id: m2Id,
        patch: {
          trailer_url: LEGACY_UPGRADED_MOVIES[1].trailer_url,
        },
      },
    ]);
    expect(plan.skippedAdminModified).toEqual([
      { id: m2Id, fields: ['poster_url'] },
    ]);
    expect(plan.skippedAlreadyCurrent).toEqual([m3Id]);
    expect(plan.missing).toEqual([
      LEGACY_UPGRADED_MOVIES[3].id,
      LEGACY_UPGRADED_MOVIES[4].id,
    ]);
  });

  it('rejects apply without confirm, restricted runtime roles, and production without explicit operator flag', async () => {
    expect(() => validateUpgradeGuard({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://migrator:pass@db:5432/cinema_staging',
    }, { apply: true, confirm: true })).toThrow(/B12_ALLOW_CONTROLLED_UPGRADE/);

    expect(() => validateUpgradeGuard({
      NODE_ENV: 'development',
      D12_RUNTIME_ROLE: 'd12_core_runtime',
      DATABASE_URL: 'postgres://core:pass@db:5432/cinema_dev',
    }, { apply: false, confirm: false })).toThrow(/restricted runtime role/i);

    await expect(runControlledUpgrade({}, { apply: true, confirm: false })).rejects.toThrow(/--confirm/);
  });
});

describe('B-12 controlled schedule refresh', () => {
  it('validates fromDate and days bounds strictly', () => {
    expect(validateRefreshOptions({ fromDate: '2026-12-20', days: 7 })).toEqual({
      fromDate: '2026-12-20',
      days: 7,
      apply: false,
    });
    expect(() => validateRefreshOptions({ fromDate: '2026-02-30', days: 7 })).toThrow();
    expect(() => validateRefreshOptions({ fromDate: '2026-12-20', days: 0 })).toThrow();
    expect(() => validateRefreshOptions({ fromDate: '2026-12-20', days: 31 })).toThrow();
  });

  it('skips existing IDs and occurrences overlapping existing room showtimes (including cleaning buffer)', () => {
    const existing = [
      {
        id: 'existing-1',
        room_id: 'room-1',
        starts_at: '2026-12-21T19:00:00+07:00',
        ends_at: '2026-12-21T21:00:00+07:00',
        cleaning_buffer_minutes: 15,
      },
    ];
    const candidates = [
      // Duplicate ID
      {
        id: 'existing-1',
        room_id: 'room-1',
        starts_at: '2026-12-21T19:00:00+07:00',
        ends_at: '2026-12-21T21:00:00+07:00',
        cleaning_buffer_minutes: 15,
      },
      // Overlaps cleaning buffer (starts 21:10 < 21:00 + 15m)
      {
        id: 'cand-overlap-buffer',
        room_id: 'room-1',
        starts_at: '2026-12-21T21:10:00+07:00',
        ends_at: '2026-12-21T22:50:00+07:00',
        cleaning_buffer_minutes: 15,
      },
      // Clean non-overlapping slot (starts 21:15 == 21:00 + 15m)
      {
        id: 'cand-clean-after',
        room_id: 'room-1',
        starts_at: '2026-12-21T21:15:00+07:00',
        ends_at: '2026-12-21T23:00:00+07:00',
        cleaning_buffer_minutes: 15,
      },
      // Different room at exact same time -> allowed
      {
        id: 'cand-other-room',
        room_id: 'room-2',
        starts_at: '2026-12-21T19:00:00+07:00',
        ends_at: '2026-12-21T21:00:00+07:00',
        cleaning_buffer_minutes: 15,
      },
    ];

    const result = filterNonOverlappingOccurrences(candidates, existing);
    expect(result.toInsert.map((s) => s.id)).toEqual(['cand-clean-after', 'cand-other-room']);
    expect(result.skippedExisting).toBe(1);
    expect(result.skippedOverlap).toBe(1);
  });
});
