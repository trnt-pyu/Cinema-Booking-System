import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { verifyAccessToken } from '../src/middleware/auth.middleware.js';
import {
  assertSafeBenchmarkDatabaseUrl,
  createBenchmarkAccessToken,
  collectExplainIndexes,
  measureEndpoint,
  resolveBenchmarkJwtSecret,
  verifyCompressionBoundary,
} from '../scripts/b11-perf-benchmark.mjs';
import { isUserJwtSecretConfigured } from '../src/config/auth.js';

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

  it('refuses production/staging and narrows QA DB guard to explicit isolated QA target', () => {
    expect(() => assertSafeBenchmarkDatabaseUrl(
      'postgres://u:p@127.0.0.1:5432/cinema_prod',
      { NODE_ENV: 'development', B11_BENCH_ALLOW_NON_TEST_DB: '1', B11_BENCH_ISOLATED_QA_DB: 'cinema_prod' },
    )).toThrow(/protected/i);

    expect(() => assertSafeBenchmarkDatabaseUrl(
      'postgres://u:p@127.0.0.1:5432/cinema_qa',
      { NODE_ENV: 'development', B11_BENCH_ALLOW_NON_TEST_DB: '1' },
    )).toThrow(/non-test/i);

    expect(() => assertSafeBenchmarkDatabaseUrl(
      'postgres://u:p@127.0.0.1:5432/cinema_qa',
      { NODE_ENV: 'development', B11_BENCH_ISOLATED_QA_DB: 'cinema_qa' },
    )).not.toThrow();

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

  it('fails endpoint pass when a non-final warmup or sample returns non-200 or invalid shape (P2)', async () => {
    let callCount = 0;
    const mockFetch = async () => {
      callCount += 1;
      // Warmup 1 (call 1) returns 500; Sample 1 (call 2) returns 404; Sample 2 (call 3, final) returns 200
      if (callCount === 1) {
        return new Response('err', { status: 500 });
      }
      if (callCount === 2) {
        return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ data: [{ id: '1' }] }), { status: 200 });
    };

    const result = await measureEndpoint('http://127.0.0.1:0', '/api/v1/movies', {
      targetMs: 200,
      warmups: 1,
      samples: 2,
      validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe(200);
    expect(result.allRequestsOk).toBe(false);
    expect(result.pass).toBe(false);
    expect(result.statusFailures).toEqual([
      { phase: 'warmup', index: 0, status: 500, reason: 'HTTP 500' },
      { phase: 'sample', index: 0, status: 404, reason: 'HTTP 404' },
    ]);
  });

  it('fails endpoint pass when status is 200 but response shape is invalid', async () => {
    const mockFetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
    const result = await measureEndpoint('http://127.0.0.1:0', '/api/v1/movies', {
      targetMs: 200,
      warmups: 1,
      samples: 1,
      validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe(200);
    expect(result.allRequestsOk).toBe(false);
    expect(result.pass).toBe(false);
    expect(result.statusFailures).toHaveLength(2);
    expect(result.statusFailures[0].reason).toBe('INVALID_RESPONSE_SHAPE');
  });

  it('rejects missing or <32-byte env AUTH_JWT_SECRET instead of using a hardcoded fallback', () => {
    expect(() => resolveBenchmarkJwtSecret(undefined)).toThrow(/32 bytes/i);
    expect(() => resolveBenchmarkJwtSecret('test-only-jwt-secret-for-role-b')).toThrow(/32 bytes/i);

    const valid = 'valid-jwt-secret-that-is-at-least-32-bytes-long';
    expect(isUserJwtSecretConfigured(valid)).toBe(true);
    expect(resolveBenchmarkJwtSecret(valid)).toBe(valid);
  });

  it('verifies both positive gzip on public catalog >=1024B and negative on auth/booking/seat-map', async () => {
    const bigBody = JSON.stringify({ data: [{ description: 'x'.repeat(1200) }] });
    const mockFetch = async (url, init) => {
      const authHeader = init?.headers?.Authorization;
      if (url.includes('/api/v1/movies') && !authHeader) {
        return new Response(bigBody, {
          status: 200,
          headers: { 'content-encoding': 'gzip', vary: 'Accept-Encoding' },
        });
      }
      return new Response(bigBody, { status: 200 });
    };

    const okResult = await verifyCompressionBoundary('http://127.0.0.1:0', {
      customerToken: 'token',
      showtimeId: 'st-1',
      fetchImpl: mockFetch,
    });
    expect(okResult.pass).toBe(true);
    expect(okResult.checks).toHaveLength(4);

    const leakedCompression = await verifyCompressionBoundary('http://127.0.0.1:0', {
      customerToken: 'token',
      showtimeId: 'st-1',
      fetchImpl: async () => new Response(bigBody, {
        status: 200,
        headers: { 'content-encoding': 'gzip' },
      }),
    });
    expect(leakedCompression.pass).toBe(false);
    expect(leakedCompression.checks[1].reason).toBe('UNEXPECTED_CONTENT_ENCODING_gzip');
  });
});
