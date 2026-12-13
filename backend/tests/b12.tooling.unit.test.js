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
} from '../scripts/b12-seed-demo-transactions.mjs';
import { createPasswordHasher, BCRYPT_HASH_PREFIX } from '../src/modules/auth/password.js';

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
        select() {
          if (table === 'showtimes' && onlyIds === null) return Promise.resolve([adminOverlapRow]);
          return Promise.resolve([]);
        },
        first() { return Promise.resolve(null); },
      };
      return chain;
    };
    const mockDb = Object.assign((table) => makeBuilder(table), {
      raw: (sql) => sql,
      transaction: async (fn) => fn(mockDb),
    });

    const report = await runControlledUpgrade(mockDb, { apply: false, referenceDate: '2026-12-20' });
    expect(report.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(report.conflicts[0]).toMatchObject({
      roomId: firstSlot.room_id,
      reason: 'room_overlap',
    });
    expect(report.inserted.showtimes).toBe(sample.showtimes.length - report.conflicts.length);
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

  it('starts schedule refresh inclusively on --from date and queries live DB seats for showtime_seats', async () => {
    const { B12_ROOMS, buildScheduleOccurrences } = require('../db/b12-dataset.cjs');
    const inclusive = buildScheduleOccurrences({
      referenceDate: '2026-12-24',
      days: 3,
      startDayOffset: 0,
      includeHistoricalAndDraft: false,
    });
    const dates = [...new Set(inclusive.showtimes.map((s) => s.starts_at.slice(0, 10)))].sort();
    expect(dates).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);

    const liveRoomSeats = B12_ROOMS.map((r, idx) => ({ id: `live-seat-${idx}`, room_id: r.id }));
    const queriedTables = [];
    const mockDb = Object.assign((table) => {
      queriedTables.push(table);
      const chain = {
        whereIn() { return chain; },
        whereNot() { return chain; },
        select() {
          if (table === 'seats') return Promise.resolve(liveRoomSeats);
          return Promise.resolve([]);
        },
      };
      return chain;
    }, { transaction: async (fn) => fn(mockDb) });

    const report = await runScheduleRefresh(mockDb, { fromDate: '2026-12-24', days: 3, apply: false });
    expect(queriedTables).toContain('seats');
    expect(report.insertedShowtimes).toBe(inclusive.showtimes.length);
    // 1 live seat per room -> exactly 1 showtime_seat per showtime (proves DB seats used instead of static 448 B12_SEATS)
    expect(report.insertedShowtimeSeats).toBe(inclusive.showtimes.length);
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
  });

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
    const insertedUsers = [];
    const insertedAssignments = [];
    const mockTrx = (table) => ({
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
});
