import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { verifyAccessToken } from '../src/middleware/auth.middleware.js';
import {
  assertSafeBenchmarkDatabaseUrl,
  createBenchmarkAccessToken,
  collectExplainIndexes,
} from '../scripts/b11-perf-benchmark.mjs';

describe('b11-perf-benchmark.mjs safety, JWT, and EXPLAIN helpers (TDD fix pass)', () => {
  it('mints JWT tokens accepted by real auth.middleware verifyAccessToken (Critical #1)', async () => {
    const userId = randomUUID();
    const secret = 'b11-ephemeral-test-jwt-secret-32-chars-minimum';
    const token = await createBenchmarkAccessToken(
      { id: userId, authorization_version: 2 },
      'admin',
      secret,
    );
    const verified = await verifyAccessToken(token, secret);
    expect(verified).toMatchObject({
      userId,
      role: 'admin',
      authVersion: 2,
    });
  });

  it('refuses production environments and non-test/dev/local database names (Important #1)', () => {
    expect(() => assertSafeBenchmarkDatabaseUrl(
      'postgres://u:p@127.0.0.1:5432/cinema_prod',
      { NODE_ENV: 'development' },
    )).toThrow(/non-test/i);

    expect(() => assertSafeBenchmarkDatabaseUrl(
      'postgres://u:p@127.0.0.1:5432/cinema_test',
      { NODE_ENV: 'production' },
    )).toThrow(/production/i);

    expect(() => assertSafeBenchmarkDatabaseUrl(
      'postgres://u:p@127.0.0.1:5432/cinema_test',
      { NODE_ENV: 'test' },
    )).not.toThrow();
  });

  it('recursively collects Index Name and scan Node Types from nested EXPLAIN Plans (Important #1)', () => {
    const nestedPlan = {
      'Node Type': 'Limit',
      Plans: [
        {
          'Node Type': 'Nested Loop',
          Plans: [
            { 'Node Type': 'Index Scan', 'Index Name': 'showtimes_status_starts_at_idx' },
            { 'Node Type': 'Index Only Scan', 'Index Name': 'seats_room_id_row_label_seat_number_unique' },
          ],
        },
      ],
    };
    const summary = collectExplainIndexes(nestedPlan);
    expect(summary.indexNames).toEqual([
      'showtimes_status_starts_at_idx',
      'seats_room_id_row_label_seat_number_unique',
    ]);
    expect(summary.nodeTypes).toContain('Index Scan');
    expect(summary.nodeTypes).toContain('Index Only Scan');
  });
});
