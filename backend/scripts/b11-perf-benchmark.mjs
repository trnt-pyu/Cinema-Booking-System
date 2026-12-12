import { performance } from 'node:perf_hooks';
import { execSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SignJWT } from 'jose';
import { createDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';

const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('TEST_DATABASE_URL or DATABASE_URL is required to run the PostgreSQL benchmark.');
  process.exit(1);
}

const outArgIndex = process.argv.indexOf('--out');
const outPath = outArgIndex >= 0 ? process.argv[outArgIndex + 1] : null;
const samples = Number(process.env.B11_BENCH_SAMPLES || 20);
const warmups = Number(process.env.B11_BENCH_WARMUPS || 3);

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

function summarize(rawMs, targetMs) {
  const sorted = [...rawMs].sort((a, b) => a - b);
  const medianMs = percentile(sorted, 50);
  const p95Ms = percentile(sorted, 95);
  return {
    samples: rawMs.length,
    minMs: Number(sorted[0].toFixed(2)),
    medianMs,
    p95Ms,
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    targetMs,
    pass: medianMs < targetMs && p95Ms < targetMs,
    rawMs: rawMs.map((v) => Number(v.toFixed(2))),
  };
}

async function measureEndpoint(baseUrl, path, { headers = {}, targetMs }) {
  for (let i = 0; i < warmups; i += 1) {
    const r = await fetch(`${baseUrl}${path}`, { headers });
    await r.arrayBuffer();
  }
  const rawMs = [];
  let lastStatus = null;
  let contentEncoding = null;
  for (let i = 0; i < samples; i += 1) {
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}${path}`, { headers });
    await res.arrayBuffer();
    const elapsed = performance.now() - t0;
    lastStatus = res.status;
    contentEncoding = res.headers.get('content-encoding') || null;
    rawMs.push(elapsed);
  }
  return {
    endpoint: path,
    status: lastStatus,
    contentEncoding,
    ...summarize(rawMs, targetMs),
  };
}

async function main() {
  const db = createDatabase(undefined, { connectionString: databaseUrl });
  const jwtSecret = process.env.AUTH_JWT_SECRET || 'b11-ephemeral-benchmark-jwt-secret-32-chars';
  const app = createApp({ database: db });
  app.locals.jwtSecret = jwtSecret;

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const [counts, timeoutRow, sampleShowtime, sampleAdmin, sampleCustomer] = await Promise.all([
      Promise.all([
        db('movies').count({ c: '*' }).first(),
        db('cinemas').count({ c: '*' }).first(),
        db('rooms').count({ c: '*' }).first(),
        db('seats').count({ c: '*' }).first(),
        db('showtimes').count({ c: '*' }).first(),
        db('showtime_seats').count({ c: '*' }).first(),
        db('bookings').count({ c: '*' }).first(),
      ]),
      db.raw('SHOW statement_timeout'),
      db('showtimes').where({ status: 'on_sale' }).where('starts_at', '>', db.raw('clock_timestamp()')).first('id', 'movie_id'),
      db('users').where({ role: 'admin' }).first('id', 'authorization_version'),
      db('users').where({ role: 'customer' }).first('id', 'authorization_version'),
    ]);

    const signToken = async (user, role) => {
      if (!user) return null;
      const secret = new TextEncoder().encode(jwtSecret);
      return new SignJWT({ sub: user.id, role, authVersion: Number(user.authorization_version ?? 0) })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(secret);
    };

    const adminToken = await signToken(sampleAdmin, 'admin');
    const customerToken = await signToken(sampleCustomer, 'customer');

    const endpoints = [];
    endpoints.push(await measureEndpoint(baseUrl, '/api/v1/movies?page=1&limit=10', {
      headers: { 'Accept-Encoding': 'gzip' },
      targetMs: 200,
    }));
    endpoints.push(await measureEndpoint(baseUrl, '/api/v1/showtimes?status=on_sale&page=1&limit=20', {
      headers: { 'Accept-Encoding': 'gzip' },
      targetMs: 200,
    }));
    endpoints.push(await measureEndpoint(baseUrl, '/api/v1/cinemas?page=1&limit=10', {
      headers: { 'Accept-Encoding': 'gzip' },
      targetMs: 200,
    }));
    if (adminToken) {
      endpoints.push(await measureEndpoint(baseUrl, '/api/v1/admin/bookings?page=1&limit=20', {
        headers: { Authorization: `Bearer ${adminToken}`, 'Accept-Encoding': 'gzip' },
        targetMs: 200,
      }));
    }
    if (customerToken) {
      endpoints.push(await measureEndpoint(baseUrl, '/api/v1/bookings/me?page=1&limit=10', {
        headers: { Authorization: `Bearer ${customerToken}`, 'Accept-Encoding': 'gzip' },
        targetMs: 200,
      }));
    }
    if (sampleShowtime?.id) {
      endpoints.push(await measureEndpoint(baseUrl, `/api/v1/showtimes/${sampleShowtime.id}/seats`, {
        headers: { 'Accept-Encoding': 'gzip' },
        targetMs: 100,
      }));
    }

    const explainPlans = {};
    const explainQueries = [
      ['movies_list', 'SELECT * FROM movies WHERE status = ? ORDER BY created_at DESC LIMIT 10', ['now_showing']],
      ['showtimes_on_sale', 'SELECT * FROM showtimes WHERE status = ? ORDER BY starts_at ASC LIMIT 20', ['on_sale']],
      ['bookings_by_showtime', 'SELECT id, status FROM bookings WHERE showtime_id = ? LIMIT 20', [sampleShowtime?.id || '00000000-0000-4000-8000-000000000000']],
      ['seat_map_by_showtime', 'SELECT s.id, ss.status FROM showtime_seats ss JOIN seats s ON s.id = ss.seat_id WHERE ss.showtime_id = ?', [sampleShowtime?.id || '00000000-0000-4000-8000-000000000000']],
    ];
    for (const [name, sql, bindings] of explainQueries) {
      const { rows } = await db.raw(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, bindings);
      const plan = rows?.[0]?.['QUERY PLAN']?.[0];
      explainPlans[name] = {
        planningTimeMs: plan?.['Planning Time'],
        executionTimeMs: plan?.['Execution Time'],
        nodeType: plan?.Plan?.['Node Type'],
        indexName: plan?.Plan?.['Index Name'] || null,
      };
    }

    let sha = 'unknown';
    try { sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { /* ignore */ }

    const report = {
      sha,
      measuredAt: new Date().toISOString(),
      environment: `${process.platform} / Node ${process.version} / PostgreSQL (loopback single-client, ${warmups} warmups, ${samples} sequential samples)`,
      dbConfig: {
        statementTimeout: timeoutRow?.rows?.[0]?.statement_timeout || null,
        pool: { min: 0, max: 5 },
      },
      dataset: {
        movies: Number(counts[0]?.c || 0),
        cinemas: Number(counts[1]?.c || 0),
        rooms: Number(counts[2]?.c || 0),
        seats: Number(counts[3]?.c || 0),
        showtimes: Number(counts[4]?.c || 0),
        showtimeSeats: Number(counts[5]?.c || 0),
        bookings: Number(counts[6]?.c || 0),
      },
      endpoints,
      explainPlans,
      allPassed: endpoints.every((e) => e.pass && e.status === 200),
    };

    const json = JSON.stringify(report, null, 2);
    if (outPath) {
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, `${json}\n`, 'utf8');
    }
    console.log(json);
    if (!report.allPassed) {
      process.exitCode = 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.destroy();
  }
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((error) => {
    console.error(error?.message || 'Benchmark failed');
    process.exit(1);
  });
