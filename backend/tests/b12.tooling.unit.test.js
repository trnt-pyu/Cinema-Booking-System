import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
  validateRefreshGuard,
  runScheduleRefresh,
} from '../scripts/b12-refresh-schedule.mjs';
import {
  DEMO_ACCOUNTS_SPEC,
  validateProvisioningEnv,
  provisionDemoAccounts,
  formatSafeCliError,
} from '../scripts/b12-provision-demo-accounts.mjs';
import {
  validateTransactionRunnerEnv,
  selectDemoSeatsForShowtime,
  extractManualTicketCodeFromText,
  reconcileReportSnapshots,
  listAllOnSaleShowtimes,
  buildRunTagGuestIdentity,
  findExistingBookingForRetry,
  computeBookingPayloadDigest,
  loadTxCheckpoint,
} from '../scripts/b12-seed-demo-transactions.mjs';
import { createPasswordHasher, BCRYPT_HASH_PREFIX } from '../src/modules/auth/password.js';

const require = createRequire(import.meta.url);
const {
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
  B12_ROOMS,
  prepareScheduleCandidates,
  deterministicUuid,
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

  it('includes b12-upgrade-catalog.mjs and b12-refresh-schedule.mjs in deploy/staging/Dockerfile without demo account scripts', () => {
    const dockerfile = readFileSync(resolve(process.cwd(), '../deploy/staging/Dockerfile'), 'utf8');
    const dockerignore = readFileSync(resolve(process.cwd(), '../deploy/staging/Dockerfile.dockerignore'), 'utf8');

    expect(dockerfile).toContain('backend/scripts/b12-upgrade-catalog.mjs');
    expect(dockerfile).toContain('backend/scripts/b12-refresh-schedule.mjs');
    expect(dockerfile).not.toContain('b12-provision-demo-accounts.mjs');
    expect(dockerfile).not.toContain('b12-seed-demo-transactions.mjs');

    expect(dockerignore).toContain('!backend/scripts/b12-upgrade-catalog.mjs');
    expect(dockerignore).toContain('!backend/scripts/b12-refresh-schedule.mjs');
  });

  it('detects and skips overlapping room showtimes in runControlledUpgrade and reports them in conflicts', async () => {
    const { buildScheduleOccurrences } = require('../db/b12-dataset.cjs');
    const sample = buildScheduleOccurrences({ referenceDate: '2026-12-20', days: 10, includeHistoricalAndDraft: true });
    const firstSlot = sample.showtimes[0];
    // Existing Admin showtime overlapping firstSlot in the same room (10 min earlier)
    const adminOverlapRow = {
      id: '99999999-9999-4999-8999-999999999999',
      room_id: firstSlot.room_id,
      starts_at: new Date(Date.parse(firstSlot.starts_at) - 10 * 60_000).toISOString(),
      ends_at: new Date(Date.parse(firstSlot.starts_at) + 90 * 60_000).toISOString(),
      cleaning_buffer_minutes: 15,
      status: 'on_sale',
    };

    const makeBuilder = (table) => {
      let onlyIds = null;
      const chain = {
        whereIn(col, vals) { if (col === 'id') onlyIds = vals; return chain; },
        whereNot() { return chain; },
        andWhere() { return chain; },
        distinct() { return chain; },
        orderBy() { return chain; },
        select() {
          if (table === 'showtimes' && onlyIds === null) return Promise.resolve([adminOverlapRow]);
          return Promise.resolve([]);
        },
        first() { return Promise.resolve(null); },
      };
      return chain;
    };
    const mockDb = Object.assign((table) => makeBuilder(table), {
      raw: async () => ({
        rows: [{
          db_name: 'cinema_staging',
          current_role: 'd12_migrator',
          session_role: 'd12_migrator',
          can_write_movies: true,
          can_write_showtimes: true,
        }],
      }),
      transaction: async (fn) => fn(mockDb),
    });

    const report = await runControlledUpgrade(mockDb, {
      apply: false,
      referenceDate: '2026-12-20',
      now: new Date('2026-12-20T06:00:00+07:00'),
    });
    expect(report.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(report.conflicts[0]).toMatchObject({
      roomId: firstSlot.room_id,
      reason: 'room_overlap',
    });
    expect(report.planned.showtimes).toBe(sample.showtimes.length - report.conflicts.length);
    expect(report.inserted.showtimes).toBe(0);
  });

  it('verifies actual PG DB identity and rejects restricted runtime roles even when D12_RUNTIME_ROLE env is unset', async () => {
    const mockDb = Object.assign(() => ({
      whereIn() { return this; },
      select() { return Promise.resolve([]); },
      first() { return Promise.resolve(null); },
    }), {
      raw: async () => ({
        rows: [{
          db_name: 'cinema_dev',
          current_role: 'd12_core_runtime',
          session_role: 'd12_core_runtime',
          can_write_movies: true,
          can_write_showtimes: true,
        }],
      }),
      transaction: async (fn) => fn(mockDb),
    });

    await expect(
      runControlledUpgrade(mockDb, { apply: false, expectedDbName: 'cinema_dev' }),
    ).rejects.toThrow(/restricted runtime/i);
  });

  it('protects concurrent Admin edits via FOR UPDATE + CAS where-clause and reports skippedAdminModified on race loss', async () => {
    const m1 = LEGACY_UPGRADED_MOVIES[0];
    const v1 = LEGACY_V1_MOVIE_FINGERPRINTS[m1.id];
    let lockedMovies = false;
    let lockedRooms = false;

    const makeChain = (table) => {
      let whereClause = {};
      const chain = {
        where(cond) { whereClause = { ...whereClause, ...cond }; return chain; },
        whereIn() { return chain; },
        whereNot() { return chain; },
        whereNull() { return chain; },
        andWhere() { return chain; },
        distinct() { return chain; },
        orderBy() { return chain; },
        forUpdate() {
          if (table === 'movies') lockedMovies = true;
          if (table === 'rooms') lockedRooms = true;
          return chain;
        },
        select() {
          if (table === 'movies') {
            return Promise.resolve([{ id: m1.id, poster_url: v1.poster_url, trailer_url: v1.trailer_url }]);
          }
          if (table === 'rooms') return Promise.resolve([]);
          return Promise.resolve([]);
        },
        first() { return Promise.resolve(table === 'showtimes' ? { id: 'skip' } : null); },
        insert() { return { onConflict() { return { ignore: async () => [] }; } }; },
        // Simulate concurrent Admin modifying poster_url right before CAS update, while trailer_url succeeds
        update() {
          if (table === 'movies' && whereClause.poster_url === v1.poster_url) return Promise.resolve(0);
          return Promise.resolve(1);
        },
      };
      return chain;
    };
    const mockDb = Object.assign((t) => makeChain(t), {
      fn: { now: () => new Date() },
      raw: async () => ({
        rows: [{
          db_name: 'cinema_staging',
          current_role: 'd12_migrator',
          session_role: 'd12_migrator',
          can_write_movies: true,
          can_write_showtimes: true,
        }],
      }),
      transaction: async (fn) => fn(mockDb),
    });

    const report = await runControlledUpgrade(mockDb, { apply: true, confirm: true, expectedDbName: 'cinema_staging' });
    expect(lockedMovies).toBe(true);
    expect(lockedRooms).toBe(true);
    expect(report.updatedLegacyMovies).toEqual([{ id: m1.id, fields: ['trailer_url'] }]);
    expect(report.skippedAdminModified).toEqual([{ id: m1.id, fields: ['poster_url'] }]);
  });
});

describe('B-12 controlled schedule refresh', () => {
  it('validates fromDate and days bounds strictly', () => {
    expect(validateRefreshOptions({ fromDate: '2026-12-20', days: 7 })).toMatchObject({
      fromDate: '2026-12-20',
      days: 7,
      apply: false,
      confirm: false,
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

  it('starts schedule refresh inclusively on --from date and queries live DB seats for showtime_seats', async () => {
    const { ALL_B12_QUALITY_MOVIES, B12_ROOMS, buildScheduleOccurrences } = require('../db/b12-dataset.cjs');
    const inclusive = buildScheduleOccurrences({
      referenceDate: '2026-12-24',
      days: 3,
      startDayOffset: 0,
      includeHistoricalAndDraft: false,
    });
    const dates = [...new Set(inclusive.showtimes.map((s) => s.starts_at.slice(0, 10)))].sort();
    expect(dates).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);

    const liveRoomSeats = B12_ROOMS.map((r, idx) => ({ id: `live-seat-${idx}`, room_id: r.id }));
    const liveMovies = ALL_B12_QUALITY_MOVIES.map((m) => ({
      id: m.id,
      duration_minutes: m.duration_minutes,
      status: m.status,
      format: m.format,
    }));
    const liveRooms = B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name }));
    const queriedTables = [];
    const mockDb = Object.assign((table) => {
      queriedTables.push(table);
      const chain = {
        whereIn() { return chain; },
        whereNot() { return chain; },
        orderBy() { return chain; },
        select() {
          if (table === 'movies') return Promise.resolve(liveMovies);
          if (table === 'rooms') return Promise.resolve(liveRooms);
          if (table === 'seats') return Promise.resolve(liveRoomSeats);
          return Promise.resolve([]);
        },
      };
      return chain;
    }, {
      raw: async () => ({
        rows: [{
          db_name: 'cinema_dev',
          current_role: 'd12_migrator',
          session_role: 'd12_migrator',
          can_write_movies: true,
          can_write_showtimes: true,
        }],
      }),
      transaction: async (fn) => fn(mockDb),
    });

    const report = await runScheduleRefresh(mockDb, {
      fromDate: '2026-12-24',
      days: 3,
      apply: false,
      now: new Date('2026-12-23T12:00:00+07:00'),
    });
    expect(queriedTables).toContain('seats');
    expect(report.plannedShowtimes).toBe(inclusive.showtimes.length);
    expect(report.plannedShowtimeSeats).toBe(inclusive.showtimes.length);
    // Dry-run writes zero rows
    expect(report.insertedShowtimes).toBe(0);
    expect(report.insertedShowtimeSeats).toBe(0);
  });

  it('requires --confirm and operator approval for schedule refresh, rejects past --from, and filters past/inactive DB metadata', async () => {
    expect(() => validateRefreshGuard({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://migrator:pass@db:5432/cinema_staging',
    }, { apply: true, confirm: true })).toThrow(/B12_ALLOW_CONTROLLED_UPGRADE|B12_ALLOW_SCHEDULE_REFRESH/);

    expect(() => validateRefreshGuard({
      NODE_ENV: 'development',
      D12_RUNTIME_ROLE: 'd12_core_runtime',
      DATABASE_URL: 'postgres://core:pass@db:5432/cinema_dev',
    }, { apply: false, confirm: false })).toThrow(/restricted runtime role/i);

    await expect(
      runScheduleRefresh({}, { fromDate: '2026-12-24', days: 2, apply: true, confirm: false }),
    ).rejects.toThrow(/--confirm/);

    // Past --from date rejected against explicit now
    await expect(
      runScheduleRefresh({ transaction: async (fn) => fn({}) }, {
        fromDate: '2026-12-10',
        days: 2,
        apply: false,
        now: new Date('2026-12-14T13:00:00+07:00'),
      }),
    ).rejects.toThrow(/past/i);

    // Same-day refresh at 13:00+07:00 skips morning (09:30/09:45) slots and skips movies marked ended in DB
    const { ALL_B12_QUALITY_MOVIES, B12_ROOMS } = require('../db/b12-dataset.cjs');
    const liveMovies = ALL_B12_QUALITY_MOVIES.map((m, idx) => ({
      id: m.id,
      duration_minutes: idx === 0 ? 155 : m.duration_minutes,
      status: m.id === '22222222-2222-4222-8222-222222222222' ? 'ended' : m.status,
      format: m.format,
    }));
    const liveRooms = B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name }));
    const liveRoomSeats = B12_ROOMS.map((r, idx) => ({ id: `live-seat-${idx}`, room_id: r.id }));
    let lockedRooms = false;
    let lockedMovies = false;

    const makeChain = (table) => {
      const chain = {
        whereIn() { return chain; },
        whereNot() { return chain; },
        orderBy() { return chain; },
        forUpdate() { if (table === 'rooms') lockedRooms = true; return chain; },
        forShare() { if (table === 'movies') lockedMovies = true; return chain; },
        select() {
          if (table === 'movies') return Promise.resolve(liveMovies);
          if (table === 'rooms') return Promise.resolve(liveRooms);
          if (table === 'seats') return Promise.resolve(liveRoomSeats);
          return Promise.resolve([]);
        },
        insert(rows) {
          const list = Array.isArray(rows) ? rows : [rows];
          return {
            onConflict() {
              return {
                ignore() {
                  return {
                    returning: async () => list.map((r, i) => ({ id: r.id || `gen-${i}` })),
                  };
                },
              };
            },
          };
        },
      };
      return chain;
    };
    const mockDb = Object.assign((t) => makeChain(t), {
      raw: async () => ({
        rows: [{
          db_name: 'cinema_dev',
          current_role: 'd12_migrator',
          session_role: 'd12_migrator',
          can_write_movies: true,
          can_write_showtimes: true,
        }],
      }),
      transaction: async (fn) => fn(mockDb),
    });

    const report = await runScheduleRefresh(mockDb, {
      fromDate: '2026-12-14',
      days: 1,
      apply: true,
      confirm: true,
      now: new Date('2026-12-14T13:00:00+07:00'),
    });
    expect(lockedRooms).toBe(true);
    expect(lockedMovies).toBe(true);
    expect(report.skippedPast).toBeGreaterThan(0);
    expect(report.skippedInactiveOrMissingMovie).toBeGreaterThanOrEqual(1);
    expect(report.insertedShowtimes).toBeGreaterThan(0);
  });
});

describe('B-12 opt-in A-16 demo account provisioning', () => {
  const validPasswords = {
    B12_DEMO_ADMIN_PASSWORD: 'DemoAdmin1234',
    B12_DEMO_MANAGER_SG_PASSWORD: 'DemoManagerSg1',
    B12_DEMO_MANAGER_HN_PASSWORD: 'DemoManagerHn1',
    B12_DEMO_STAFF_SG_PASSWORD: 'DemoStaffSg12',
    B12_DEMO_STAFF_HN_PASSWORD: 'DemoStaffHn12',
    B12_DEMO_CUSTOMER_PASSWORD: 'DemoCustomer1',
  };
  const validEnv = {
    NODE_ENV: 'development',
    B12_DEMO_ACCOUNTS_ENABLE: '1',
    DATABASE_URL: 'postgres://d12_core_runtime:local@db:5432/cinema_dev',
    AUTH_PASSWORD_PEPPER: 'a'.repeat(64),
    AUTH_PASSWORD_HASH_READ: 'dual',
    AUTH_PASSWORD_HASH_WRITE: 'bcrypt',
    ...validPasswords,
  };

  it('defines 6 synthetic .invalid accounts across all 4 roles with distinct two-cinema scopes', () => {
    expect(DEMO_ACCOUNTS_SPEC).toHaveLength(6);
    const roles = new Set(DEMO_ACCOUNTS_SPEC.map((a) => a.role));
    expect([...roles].sort()).toEqual(['admin', 'customer', 'manager', 'staff']);
    for (const acc of DEMO_ACCOUNTS_SPEC) {
      expect(acc.email).toMatch(/@cinenova-demo\.example\.invalid$/);
    }
    const mgrSg = DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'manager_sg');
    const mgrHn = DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'manager_hn');
    expect(mgrSg.cinemaIds.length).toBeGreaterThanOrEqual(1);
    expect(mgrHn.cinemaIds.length).toBeGreaterThanOrEqual(1);
    expect(mgrSg.cinemaIds.some((id) => mgrHn.cinemaIds.includes(id))).toBe(false);
  });

  it('rejects production, missing opt-in flag, non-local DB, weak passwords, and invalid A-16 hash configs', () => {
    expect(() => validateProvisioningEnv({ ...validEnv, NODE_ENV: 'production' })).toThrow();
    expect(() => validateProvisioningEnv({ ...validEnv, B12_DEMO_ACCOUNTS_ENABLE: '0' })).toThrow();
    expect(() => validateProvisioningEnv({ ...validEnv, DATABASE_URL: 'postgres://u:p@prod.example.invalid:5432/cinema' })).toThrow();
    expect(() => validateProvisioningEnv({ ...validEnv, B12_DEMO_ADMIN_PASSWORD: 'short' })).toThrow();
    expect(() => validateProvisioningEnv({ ...validEnv, AUTH_PASSWORD_HASH_READ: 'legacy', AUTH_PASSWORD_HASH_WRITE: 'bcrypt' })).toThrow();
    expect(() => validateProvisioningEnv({ ...validEnv, AUTH_PASSWORD_PEPPER: 'too-short' })).toThrow();
    expect(() => validateProvisioningEnv({ ...validEnv, AUTH_PASSWORD_PEPPER: 'replace-with-local-pepper-32-bytes' })).toThrow();
  });

  it('rejects existing demo account with mismatched role/id/unverified or out-of-scope cinema assignment', async () => {
    const { B12_CINEMAS } = require('../db/b12-dataset.cjs');
    const validated = validateProvisioningEnv(validEnv);
    const mgrSg = DEMO_ACCOUNTS_SPEC.find((a) => a.key === 'manager_sg');
    const foreignCinemaId = B12_CINEMAS.find((c) => !mgrSg.cinemaIds.includes(c.id)).id;

    const makeMockDb = ({ existingRole = 'manager', existingId = mgrSg.id, extraCinema = false }) => {
      const makeChain = (table) => {
        const chain = {
          where(cond) { chain._where = cond; return chain; },
          orWhere() { return chain; },
          whereIn() { return chain; },
          forUpdate() { return chain; },
          select() {
            if (table === 'cinemas') return Promise.resolve(B12_CINEMAS.map((c) => ({ id: c.id })));
            if (table === 'users') {
              if (chain._where?.email === mgrSg.email) {
                return Promise.resolve([{
                  id: existingId,
                  email: mgrSg.email,
                  role: existingRole,
                  email_verified: true,
                }]);
              }
              return Promise.resolve([]);
            }
            if (table === 'staff_assignments') {
              if (extraCinema) return Promise.resolve([{ cinema_id: foreignCinemaId, role: 'manager' }]);
              return Promise.resolve([]);
            }
            return Promise.resolve([]);
          },
          insert(row) {
            return {
              onConflict() {
                return {
                  ignore() {
                    return { returning: async () => [{ id: row.id || 'assign-1' }] };
                  },
                };
              },
            };
          },
        };
        return chain;
      };
      const identityRow = {
        db_name: 'cinema_dev',
        current_role: 'd12_core_runtime',
        session_role: 'd12_core_runtime',
        can_write_users: true,
        can_write_assignments: true,
      };
      return Object.assign((t) => makeChain(t), {
        raw: async () => ({ rows: [identityRow] }),
        transaction: async (fn) => fn(Object.assign((t) => makeChain(t), { raw: async () => ({ rows: [identityRow] }) })),
      });
    };

    await expect(provisionDemoAccounts(makeMockDb({ existingRole: 'customer' }), validated)).rejects.toThrow(/role/i);
    await expect(provisionDemoAccounts(makeMockDb({ existingId: '99999999-9999-4999-8999-999999999999' }), validated)).rejects.toThrow(/id/i);
    await expect(provisionDemoAccounts(makeMockDb({ extraCinema: true }), validated)).rejects.toThrow(/scope|cinema/i);
  }, 20000);

  it('sanitizes malformed password-file parse errors and unexpected DB/runtime errors without leaking secrets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'b12-pw-test-'));
    const badFile = join(dir, 'bad-passwords.json');
    const secretToken = 'SuperSecretPasswordValue999!';
    try {
      writeFileSync(badFile, `{ "admin": "${secretToken}" BROKEN_JSON`, 'utf8');
      let caught = null;
      try {
        validateProvisioningEnv({
          ...validEnv,
          B12_DEMO_ACCOUNT_PASSWORD_FILE: badFile,
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeTruthy();
      expect(caught.message).toBe('Failed to read or parse B12_DEMO_ACCOUNT_PASSWORD_FILE');
      expect(caught.message).not.toContain(secretToken);
      expect(formatSafeCliError(caught)).toBe('Failed to read or parse B12_DEMO_ACCOUNT_PASSWORD_FILE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const dbError = new Error('password authentication failed for user "postgres://admin:TopSecret123@db:5432/cinema_dev"');
    dbError.code = '28P01';
    const sanitized = formatSafeCliError(dbError);
    expect(sanitized).toBe('Unexpected database or runtime error (code: 28P01)');
    expect(sanitized).not.toContain('TopSecret123');
  });

  it('hashes provisioned passwords via A-16 bcrypt-hmac-sha384$v1$ and never leaks secrets in summary', async () => {
    const { B12_CINEMAS } = require('../db/b12-dataset.cjs');
    const insertedUsers = [];
    const insertedAssignments = [];
    const makeTrx = (table) => ({
      where() { return this; },
      orWhere() { return this; },
      whereIn() { return this; },
      forUpdate() { return this; },
      async select() {
        if (table === 'cinemas') return B12_CINEMAS.map((c) => ({ id: c.id }));
        return [];
      },
      insert(row) {
        return {
          onConflict() {
            return {
              ignore() {
                if (table === 'users') insertedUsers.push(row);
                if (table === 'staff_assignments') insertedAssignments.push(row);
                return { returning: async () => [{ id: row.id || 'assign-1' }] };
              },
            };
          },
        };
      },
    });
    const mockTrx = Object.assign((table) => makeTrx(table), {
      raw: async () => ({
        rows: [{
          db_name: 'cinema_dev',
          current_role: 'd12_core_runtime',
          session_role: 'd12_core_runtime',
          can_write_users: true,
          can_write_assignments: true,
        }],
      }),
    });
    const mockDb = { transaction: async (fn) => fn(mockTrx) };

    const validated = validateProvisioningEnv(validEnv);
    const summary = await provisionDemoAccounts(mockDb, validated);

    expect(summary).toEqual({
      createdUsers: 6,
      existingUsers: 0,
      createdAssignments: 5,
      existingAssignments: 0,
    });
    const summaryText = JSON.stringify(summary);
    for (const pw of Object.values(validPasswords)) {
      expect(summaryText).not.toContain(pw);
    }
    expect(insertedUsers).toHaveLength(6);
    expect(insertedAssignments).toHaveLength(5);

    const hasher = createPasswordHasher(validated.hashSettings);
    const adminRow = insertedUsers.find((u) => u.role === 'admin');
    expect(adminRow.password_hash.startsWith(BCRYPT_HASH_PREFIX)).toBe(true);
    expect(await hasher.verify(validPasswords.B12_DEMO_ADMIN_PASSWORD, adminRow.password_hash)).toBe(true);
    expect(adminRow.email_verified).toBe(true);
  });
});

describe('B-12 isolated real-API transaction & report runner guards', () => {
  const baseEnv = {
    NODE_ENV: 'development',
    B12_DEMO_TRANSACTIONS_ENABLE: '1',
    CORE_BASE_URL: 'http://127.0.0.1:3000',
    PAYMENT_BASE_URL: 'http://127.0.0.1:3001',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    B12_DEMO_ADMIN_PASSWORD: 'DemoAdmin1234',
    B12_DEMO_MANAGER_SG_PASSWORD: 'DemoManagerSg1',
    B12_DEMO_MANAGER_HN_PASSWORD: 'DemoManagerHn1',
    B12_DEMO_STAFF_SG_PASSWORD: 'DemoStaffSg12',
    B12_DEMO_STAFF_HN_PASSWORD: 'DemoStaffHn12',
    B12_DEMO_CUSTOMER_PASSWORD: 'DemoCustomer1',
  };

  it('accepts local demo URLs and rejects production, missing opt-in, remote URLs, or missing credentials', () => {
    const ok = validateTransactionRunnerEnv(baseEnv);
    expect(ok.coreBaseUrl).toBe('http://127.0.0.1:3000');
    expect(ok.paymentBaseUrl).toBe('http://127.0.0.1:3001');

    expect(() => validateTransactionRunnerEnv({ ...baseEnv, NODE_ENV: 'production' })).toThrow();
    expect(() => validateTransactionRunnerEnv({ ...baseEnv, B12_DEMO_TRANSACTIONS_ENABLE: '0' })).toThrow();
    expect(() => validateTransactionRunnerEnv({ ...baseEnv, CORE_BASE_URL: 'https://staging.example.invalid' })).toThrow();
    expect(() => validateTransactionRunnerEnv({ ...baseEnv, PAYMENT_BASE_URL: 'https://payments.example.invalid' })).toThrow();
    expect(() => validateTransactionRunnerEnv({ ...baseEnv, B12_DEMO_CUSTOMER_PASSWORD: '' })).toThrow();
  });

  it('selects atomic couple pairs or standard/vip seats and supports deterministic slot indexing for retry safety', () => {
    const seats = [
      { seatId: 's1', rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'sold', amountVnd: 85000, couplePairId: null },
      { seatId: 's2', rowLabel: 'A', seatNumber: 2, seatType: 'standard', status: 'available', amountVnd: 85000, couplePairId: null },
      { seatId: 'v1', rowLabel: 'D', seatNumber: 1, seatType: 'vip', status: 'available', amountVnd: 105000, couplePairId: null },
      { seatId: 'c1', rowLabel: 'F', seatNumber: 1, seatType: 'couple', status: 'available', amountVnd: 130000, couplePairId: 'c2' },
      { seatId: 'c2', rowLabel: 'F', seatNumber: 2, seatType: 'couple', status: 'available', amountVnd: 130000, couplePairId: 'c1' },
    ];
    expect(selectDemoSeatsForShowtime(seats, 'couple')).toEqual(['c1', 'c2']);
    expect(selectDemoSeatsForShowtime(seats, 'vip')).toEqual(['v1']);
    expect(selectDemoSeatsForShowtime(seats, 'standard')).toEqual(['s2']);
    expect(selectDemoSeatsForShowtime(seats, 'standard', { slotIndex: 0, requireAvailable: false })).toEqual(['s1']);
    expect(selectDemoSeatsForShowtime(seats, 'standard', { slotIndex: 1, requireAvailable: false })).toEqual(['s2']);
  });

  it('reconciles exact revenue/ticket/occupancy deltas and rejects scope leakage or drift', () => {
    const beforeRevenue = { summary: { totalRevenueVnd: 100000, ticketsSold: 1, confirmedBookings: 1 }, byCinema: [] };
    const afterRevenue = {
      summary: { totalRevenueVnd: 350000, ticketsSold: 3, confirmedBookings: 2 },
      byCinema: [{ cinemaId: 'cin-sg', totalRevenueVnd: 350000 }],
    };
    const beforeOccupancy = { summary: { totalSeats: 100, bookedSeats: 1, occupancyRatePercent: 1 }, byCinema: [] };
    const afterOccupancy = {
      summary: { totalSeats: 100, bookedSeats: 3, occupancyRatePercent: 3 },
      byCinema: [{ cinemaId: 'cin-sg', totalSeats: 100, bookedSeats: 3, occupancyRatePercent: 3 }],
    };

    const reconciled = reconcileReportSnapshots({
      label: 'Manager SG',
      beforeRevenue,
      afterRevenue,
      beforeOccupancy,
      afterOccupancy,
      expectedDelta: { revenueVnd: 250000, ticketsSold: 2, confirmedBookings: 1 },
      minExpectedTotals: { revenueVnd: 250000, ticketsSold: 2, confirmedBookings: 1 },
      allowedCinemaIds: new Set(['cin-sg']),
    });
    expect(reconciled).toEqual({
      totalRevenueVnd: 350000,
      ticketsSold: 3,
      confirmedBookings: 2,
      totalSeats: 100,
      bookedSeats: 3,
      occupancyRatePercent: 3,
    });

    // Drift in revenue must fail
    expect(() => reconcileReportSnapshots({
      label: 'Manager SG',
      beforeRevenue,
      afterRevenue,
      beforeOccupancy,
      afterOccupancy,
      expectedDelta: { revenueVnd: 260000, ticketsSold: 2, confirmedBookings: 1 },
    })).toThrow(/revenue delta mismatch/);

    // Foreign cinema leaked in occupancy byCinema must fail
    expect(() => reconcileReportSnapshots({
      label: 'Manager SG',
      beforeRevenue,
      afterRevenue,
      beforeOccupancy,
      afterOccupancy: {
        ...afterOccupancy,
        byCinema: [{ cinemaId: 'cin-hn', totalSeats: 100, bookedSeats: 3, occupancyRatePercent: 3 }],
      },
      expectedDelta: { revenueVnd: 250000, ticketsSold: 2, confirmedBookings: 1 },
      allowedCinemaIds: new Set(['cin-sg']),
    })).toThrow(/leaked cinema/);
  });

  it('extracts valid manual ticket code from Mailpit message text without matching invalid prefixes', () => {
    const sample = ['ctm', 'v1', 'a'.repeat(32)].join('_');
    expect(extractManualTicketCodeFromText(`Ma ve cua ban: ${sample} (dung tai quay)`)).toBe(sample);
    expect(extractManualTicketCodeFromText('No ticket credential here')).toBeNull();
  });

  it('paginates GET /api/v1/showtimes across all B-11 pages and handles unpaginated legacy responses', async () => {
    const origFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      const parsed = new URL(String(url));
      const page = Number(parsed.searchParams.get('page') || 1);
      const data = page === 1
        ? [{ id: 'st-1', startsAt: '2026-12-20T10:00:00+07:00' }]
        : [{ id: 'st-2', startsAt: '2026-12-20T14:00:00+07:00' }];
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => JSON.stringify({
          data,
          pagination: { page, limit: 100, total: 2, totalPages: 2 },
        }),
      };
    };
    try {
      const all = await listAllOnSaleShowtimes('http://127.0.0.1:3000');
      expect(all.map((s) => s.id)).toEqual(['st-1', 'st-2']);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toContain('page=1');
      expect(calls[1]).toContain('page=2');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('binds guest retry lookup to runTag identity and avoids matching another runTag booking on the same showtime/seat', async () => {
    const origFetch = globalThis.fetch;
    const runA = buildRunTagGuestIdentity('run-A', 'tx04');
    const runB = buildRunTagGuestIdentity('run-B', 'tx04');
    expect(runA.email).not.toBe(runB.email);
    expect(runA.fullName).not.toBe(runB.fullName);

    globalThis.fetch = async (url) => {
      expect(String(url)).toContain(encodeURIComponent(runB.tagMarker));
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => JSON.stringify({
          data: [
            {
              bookingId: 'bk-run-a',
              referenceCode: 'BK-A',
              showtime: { showtimeId: 'st-1' },
              customer: { type: 'guest', displayName: runA.fullName },
              seats: [{ label: 'A1' }],
              items: [],
            },
            {
              bookingId: 'bk-run-b',
              referenceCode: 'BK-B',
              showtime: { showtimeId: 'st-1' },
              customer: { type: 'guest', displayName: runB.fullName },
              seats: [{ label: 'A1' }],
              items: [],
            },
          ],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
        }),
      };
    };
    try {
      const matched = await findExistingBookingForRetry({
        coreBaseUrl: 'http://127.0.0.1:3000',
        adminToken: 'adm',
        customerToken: 'cus',
        runTag: 'run-B',
        item: { key: 'tx04', actor: 'guest', showtime: { id: 'st-1', cinemaId: 'cin-1' }, comboIdx: null },
        targetLabels: ['A1'],
        expectedComboName: null,
      });
      expect(matched?.bookingId).toBe('bk-run-b');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('skips cancelled showtime IDs on rerun without blocking non-identical overlapping slots and filters invalid schedule candidates uniformly', () => {
    const cancelledExisting = [
      {
        id: 'cancelled-slot-1',
        room_id: B12_ROOMS[0].id,
        starts_at: '2026-12-24T19:00:00+07:00',
        ends_at: '2026-12-24T21:00:00+07:00',
        cleaning_buffer_minutes: 15,
        status: 'cancelled',
      },
    ];
    const filtered = filterNonOverlappingOccurrences([
      { ...cancelledExisting[0], status: 'on_sale' },
      {
        id: 'new-slot-same-window',
        room_id: B12_ROOMS[0].id,
        starts_at: '2026-12-24T19:00:00+07:00',
        ends_at: '2026-12-24T21:00:00+07:00',
        cleaning_buffer_minutes: 15,
        status: 'on_sale',
      },
    ], cancelledExisting);
    expect(filtered.skippedExisting).toBe(1);
    expect(filtered.skippedOverlap).toBe(0);
    expect(filtered.toInsert.map((s) => s.id)).toEqual(['new-slot-same-window']);

    const stdRoom = B12_ROOMS[0]; // SG-R1 only supports 2D/3D (not IMAX)
    const imaxMovieId = '33333333-3333-4333-8333-333333333333';
    const endedMovieId = '11111111-1111-4111-8111-111111111111';
    const prep = prepareScheduleCandidates({
      rawCandidates: [
        { id: 'past-onsale', movie_id: endedMovieId, room_id: stdRoom.id, starts_at: '2026-12-10T10:00:00+07:00', status: 'on_sale' },
        { id: 'bad-format', movie_id: imaxMovieId, room_id: stdRoom.id, starts_at: '2026-12-25T10:00:00+07:00', status: 'on_sale' },
        { id: 'ongoing-completed', movie_id: endedMovieId, room_id: B12_ROOMS[1].id, starts_at: '2026-12-14T11:00:00+07:00', status: 'completed' },
        { id: 'hist-ok', movie_id: endedMovieId, room_id: B12_ROOMS[1].id, starts_at: '2026-12-12T10:00:00+07:00', status: 'completed' },
      ],
      movieMap: new Map([
        [endedMovieId, { id: endedMovieId, status: 'ended', duration_minutes: 120, format: '2D' }],
        [imaxMovieId, { id: imaxMovieId, status: 'now_showing', duration_minutes: 165, format: 'IMAX' }],
      ]),
      activeRoomIds: new Set([stdRoom.id, B12_ROOMS[1].id]),
      seatsByRoom: new Map([[stdRoom.id, ['seat-1']], [B12_ROOMS[1].id, ['seat-2']]]),
      nowMs: Date.parse('2026-12-14T12:00:00+07:00'),
      allowHistoricalCompleted: true,
    });
    expect(prep.skippedPast).toBe(2);
    expect(prep.skippedInactiveOrMissingMovie).toBe(1);
    expect(prep.validCandidates.map((c) => c.id)).toEqual(['hist-ok']);
  });

  it('fails closed on customer retry when checkpoint is missing, corrupted, or payload/idempotency mismatched', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'b12-ckpt-test-'));
    const badPath = join(dir, 'corrupt.json');
    try {
      writeFileSync(badPath, '{not-valid-json', 'utf8');
      expect(() => loadTxCheckpoint(badPath, 'run-A')).toThrow(/Corrupted transaction checkpoint/);

      writeFileSync(badPath, JSON.stringify({ runTag: 'run-OTHER', items: {} }), 'utf8');
      expect(() => loadTxCheckpoint(badPath, 'run-A')).toThrow(/mismatched transaction checkpoint/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const digest = computeBookingPayloadDigest({
      showtimeId: 'st-1',
      seatIds: ['s1'],
      combos: [],
      actor: 'customer',
    });
    const idem = deterministicUuid('b12-tx-booking', 'run-A:tx10');

    // Missing checkpoint for customer -> fail closed (never guess from /bookings/me)
    await expect(findExistingBookingForRetry({
      coreBaseUrl: 'http://127.0.0.1:3000',
      adminToken: 'adm',
      customerToken: 'cus',
      runTag: 'run-A',
      item: { key: 'tx10', actor: 'customer', showtime: { id: 'st-1', cinemaId: 'cin-1' }, postAction: 'cancel' },
      targetLabels: ['A1'],
      checkpointEntry: null,
      expectedIdempotencyKey: idem,
      expectedPayloadDigest: digest,
    })).rejects.toThrow(/verified checkpoint/i);

    // Mismatched payloadDigest -> fail closed
    await expect(findExistingBookingForRetry({
      coreBaseUrl: 'http://127.0.0.1:3000',
      adminToken: 'adm',
      customerToken: 'cus',
      runTag: 'run-A',
      item: { key: 'tx10', actor: 'customer', showtime: { id: 'st-1', cinemaId: 'cin-1' }, postAction: 'cancel' },
      targetLabels: ['A1'],
      checkpointEntry: {
        runTag: 'run-A',
        idempotencyKey: idem,
        payloadDigest: 'wrong-digest',
        bookingId: 'bk-1',
        referenceCode: 'REF-1',
      },
      expectedIdempotencyKey: idem,
      expectedPayloadDigest: digest,
    })).rejects.toThrow(/verified checkpoint/i);
  });
});
