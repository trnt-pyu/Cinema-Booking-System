import { performance } from 'node:perf_hooks';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SignJWT } from 'jose';
import { isUserJwtSecretConfigured, JWT_AUDIENCE, JWT_ISSUER } from '../src/config/auth.js';
import { createDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';

export function resolveBenchmarkJwtSecret(candidate) {
  if (!isUserJwtSecretConfigured(candidate)) {
    throw new Error('AUTH_JWT_SECRET must be configured (>= 32 bytes) to run B-11 benchmark.');
  }
  return candidate;
}

export function assertSafeBenchmarkDatabaseUrl(connectionString, env = process.env) {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to run B-11 benchmark against production environment.');
  }
  if (!connectionString || typeof connectionString !== 'string') {
    throw new Error('TEST_DATABASE_URL or DATABASE_URL is required to run the PostgreSQL benchmark.');
  }
  const parsed = new URL(connectionString);
  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName || /(prod|production|staging)/i.test(dbName)) {
    throw new Error(`Refusing to run B-11 benchmark against protected database "${dbName}".`);
  }
  const isDefaultSafeDb = /(test|dev|local)/i.test(dbName);
  const isExplicitIsolatedQaDb = Boolean(
    env.B11_BENCH_ISOLATED_QA_DB
    && env.B11_BENCH_ISOLATED_QA_DB === dbName
    && /(qa|bench|sandbox|ci)/i.test(dbName),
  );
  if (!isDefaultSafeDb && !isExplicitIsolatedQaDb) {
    throw new Error(`Refusing to run B-11 benchmark against non-test/dev database "${dbName}".`);
  }
  return parsed;
}

export async function createBenchmarkAccessToken(user, role, jwtSecret) {
  const secret = new TextEncoder().encode(jwtSecret);
  return new SignJWT({
    userId: user.id,
    role,
    authVersion: Number(user.authorization_version ?? 0),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(secret);
}

export function collectExplainIndexes(planNode) {
  const nodeTypes = [];
  const indexNames = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node['Node Type']) nodeTypes.push(node['Node Type']);
    if (node['Index Name']) indexNames.push(node['Index Name']);
    if (Array.isArray(node.Plans)) {
      for (const child of node.Plans) walk(child);
    }
  }
  walk(planNode);
  return {
    nodeTypes: [...new Set(nodeTypes)],
    indexNames: [...new Set(indexNames)],
  };
}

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

function defaultValidateBody(body) {
  return body !== null && typeof body === 'object' && ('data' in body);
}

export async function measureEndpoint(
  baseUrl,
  path,
  { headers = {}, targetMs, warmups, samples, validateBody = defaultValidateBody, fetchImpl = fetch },
) {
  const statusFailures = [];

  async function runAndCheck(phase, index, recordTiming) {
    const t0 = performance.now();
    const res = await fetchImpl(`${baseUrl}${path}`, { headers });
    const rawText = await res.text();
    const elapsed = performance.now() - t0;

    let shapeOk = false;
    let failureReason = null;
    if (res.status !== 200) {
      failureReason = `HTTP ${res.status}`;
    } else {
      try {
        const parsed = JSON.parse(rawText);
        if (validateBody(parsed)) {
          shapeOk = true;
        } else {
          failureReason = 'INVALID_RESPONSE_SHAPE';
        }
      } catch {
        failureReason = 'INVALID_JSON';
      }
    }

    if (!shapeOk) {
      statusFailures.push({ phase, index, status: res.status, reason: failureReason });
    }
    if (recordTiming) {
      rawMs.push(elapsed);
    }
    return res;
  }

  for (let i = 0; i < warmups; i += 1) {
    await runAndCheck('warmup', i, false);
  }
  const rawMs = [];
  let lastStatus = null;
  let contentEncoding = null;
  for (let i = 0; i < samples; i += 1) {
    const res = await runAndCheck('sample', i, true);
    lastStatus = res.status;
    contentEncoding = res.headers.get('content-encoding') || null;
  }
  const summary = summarize(rawMs, targetMs);
  const allRequestsOk = statusFailures.length === 0;
  return {
    endpoint: path,
    status: lastStatus,
    contentEncoding,
    allRequestsOk,
    statusFailures,
    ...summary,
    pass: summary.pass && allRequestsOk,
  };
}

export async function verifyCompressionBoundary(
  baseUrl,
  { customerToken, showtimeId, fetchImpl = fetch },
) {
  async function probe(path, headers, expectCompressed) {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      headers: { 'Accept-Encoding': 'gzip', ...headers },
    });
    const rawText = await res.text();
    const rawBytes = Buffer.byteLength(rawText, 'utf8');
    const contentEncoding = res.headers.get('content-encoding') || null;
    const vary = res.headers.get('vary') || null;

    let pass = res.status === 200;
    let reason = pass ? null : `HTTP ${res.status}`;
    if (pass && expectCompressed) {
      if (rawBytes < 1024) {
        pass = false;
        reason = `PAYLOAD_BELOW_THRESHOLD (${rawBytes} < 1024)`;
      } else if (contentEncoding !== 'gzip') {
        pass = false;
        reason = `EXPECTED_GZIP_GOT_${contentEncoding || 'null'}`;
      }
    } else if (pass && !expectCompressed && contentEncoding !== null) {
      pass = false;
      reason = `UNEXPECTED_CONTENT_ENCODING_${contentEncoding}`;
    }

    return {
      endpoint: path,
      expectCompressed,
      status: res.status,
      rawBytes,
      contentEncoding,
      vary,
      pass,
      reason,
    };
  }

  const checks = [
    await probe('/api/v1/movies?page=1&limit=10', {}, true),
    await probe('/api/v1/movies?page=1&limit=10', { Authorization: `Bearer ${customerToken}` }, false),
    await probe('/api/v1/bookings/me?page=1&limit=10', { Authorization: `Bearer ${customerToken}` }, false),
    await probe(`/api/v1/showtimes/${showtimeId}/seats`, {}, false),
  ];

  return {
    pass: checks.every((c) => c.pass),
    checks,
  };
}

async function ensureBenchmarkFixtures(db) {
  const created = {
    bookingIds: [],
    showtimeIds: [],
    userIds: [],
    seatIds: [],
    roomIds: [],
    cinemaIds: [],
    movieIds: [],
  };

  let movie = await db('movies').whereNull('archived_at').first('id');
  if (!movie) {
    const id = randomUUID();
    await db('movies').insert({
      id,
      title: 'B11 Benchmark Movie',
      description: 'B11 isolated benchmark fixture movie '.repeat(45),
      duration_minutes: 120,
      status: 'now_showing',
    });
    created.movieIds.push(id);
    movie = { id };
  }

  let room = await db('rooms').first('id', 'cinema_id');
  if (!room) {
    const cinemaId = randomUUID();
    await db('cinemas').insert({ id: cinemaId, name: 'B11 Benchmark Cinema', address: 'HCMC' });
    created.cinemaIds.push(cinemaId);
    const roomId = randomUUID();
    await db('rooms').insert({ id: roomId, cinema_id: cinemaId, name: 'B11 Hall 1' });
    created.roomIds.push(roomId);
    room = { id: roomId, cinema_id: cinemaId };
  }

  let seats = await db('seats').where({ room_id: room.id }).select('id', 'seat_type');
  if (seats.length === 0) {
    const newSeats = Array.from({ length: 10 }, (_, i) => ({
      id: randomUUID(),
      room_id: room.id,
      row_label: 'A',
      seat_number: i + 1,
      seat_type: i < 8 ? 'standard' : 'vip',
    }));
    await db('seats').insert(newSeats);
    created.seatIds.push(...newSeats.map((s) => s.id));
    seats = newSeats.map(({ id, seat_type }) => ({ id, seat_type }));
  }

  let showtime = await db('showtimes')
    .whereIn('movie_id', db('movies').select('id').whereNull('archived_at'))
    .where({ status: 'on_sale' })
    .where('starts_at', '>', db.raw('clock_timestamp()'))
    .first('id', 'movie_id', 'room_id');
  if (!showtime) {
    const showtimeId = randomUUID();
    const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 120 * 60 * 1000);
    await db('showtimes').insert({
      id: showtimeId,
      movie_id: movie.id,
      room_id: room.id,
      starts_at: startsAt,
      ends_at: endsAt,
      cleaning_buffer_minutes: 15,
      status: 'on_sale',
    });
    await db('prices').insert([
      { id: randomUUID(), showtime_id: showtimeId, seat_type: 'standard', amount_vnd: 90000 },
      { id: randomUUID(), showtime_id: showtimeId, seat_type: 'vip', amount_vnd: 120000 },
      { id: randomUUID(), showtime_id: showtimeId, seat_type: 'couple', amount_vnd: 220000 },
    ]);
    await db('showtime_seats').insert(seats.map((seat) => ({
      id: randomUUID(),
      showtime_id: showtimeId,
      seat_id: seat.id,
      status: 'available',
    })));
    created.showtimeIds.push(showtimeId);
    showtime = { id: showtimeId, movie_id: movie.id, room_id: room.id };
  }

  let admin = await db('users').where({ role: 'admin', email_verified: true }).first('id', 'authorization_version');
  if (!admin) {
    const id = randomUUID();
    await db('users').insert({
      id,
      email: `b11-bench-admin-${id.slice(0, 8)}@example.invalid`,
      password_hash: 'scrypt:benchmark-ephemeral-non-login-hash',
      role: 'admin',
      email_verified: true,
    });
    created.userIds.push(id);
    admin = { id, authorization_version: 0 };
  }

  let customer = await db('users').where({ role: 'customer', email_verified: true }).first('id', 'authorization_version');
  if (!customer) {
    const id = randomUUID();
    await db('users').insert({
      id,
      email: `b11-bench-customer-${id.slice(0, 8)}@example.invalid`,
      password_hash: 'scrypt:benchmark-ephemeral-non-login-hash',
      role: 'customer',
      email_verified: true,
    });
    created.userIds.push(id);
    customer = { id, authorization_version: 0 };
  }

  let booking = await db('bookings').where({ user_id: customer.id }).first('id');
  if (!booking) {
    const bookingId = randomUUID();
    await db('bookings').insert({
      id: bookingId,
      reference_code: `B11BENCH-${bookingId.slice(0, 8).toUpperCase()}`,
      user_id: customer.id,
      showtime_id: showtime.id,
      status: 'confirmed',
      total_amount_vnd: 90000,
    });
    created.bookingIds.push(bookingId);
    booking = { id: bookingId };
  }

  return { showtime, admin, customer, booking, created };
}

async function cleanupBenchmarkFixtures(db, created) {
  if (!created) return;
  if (created.bookingIds.length) {
    await db('bookings').whereIn('id', created.bookingIds).del();
  }
  if (created.showtimeIds.length) {
    await db('showtime_seats').whereIn('showtime_id', created.showtimeIds).del();
    await db('prices').whereIn('showtime_id', created.showtimeIds).del();
    await db('showtimes').whereIn('id', created.showtimeIds).del();
  }
  if (created.userIds.length) {
    await db('users').whereIn('id', created.userIds).del();
  }
  if (created.seatIds.length) {
    await db('seats').whereIn('id', created.seatIds).del();
  }
  if (created.roomIds.length) {
    await db('rooms').whereIn('id', created.roomIds).del();
  }
  if (created.cinemaIds.length) {
    await db('cinemas').whereIn('id', created.cinemaIds).del();
  }
  if (created.movieIds.length) {
    await db('movies').whereIn('id', created.movieIds).del();
  }
}

async function main() {
  const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  assertSafeBenchmarkDatabaseUrl(databaseUrl, process.env);

  const outArgIndex = process.argv.indexOf('--out');
  const outPath = outArgIndex >= 0 ? process.argv[outArgIndex + 1] : null;
  const samples = Number(process.env.B11_BENCH_SAMPLES || 20);
  const warmups = Number(process.env.B11_BENCH_WARMUPS || 3);

  const db = createDatabase(undefined, { connectionString: databaseUrl });
  const jwtSecret = resolveBenchmarkJwtSecret(process.env.AUTH_JWT_SECRET);
  const app = createApp({ database: db });
  app.locals.jwtSecret = jwtSecret;
  // Benchmark runs Core in-process without a separate Payment Service; wire paymentHistory directly to DB.
  app.locals.paymentHistory = async (bookingIds) => db('payments as p')
    .leftJoin('payment_confirmation_outbox as pco', 'pco.payment_id', 'p.id')
    .whereIn('p.booking_id', bookingIds)
    .orderBy('p.booking_id')
    .orderBy('p.created_at', 'desc')
    .orderBy('p.id', 'desc')
    .select('p.booking_id', 'p.status as payment_status', 'pco.status as confirmation_status');

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let fixtures = null;
  try {
    fixtures = await ensureBenchmarkFixtures(db);
    const [counts, timeoutRow] = await Promise.all([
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
    ]);

    const adminToken = await createBenchmarkAccessToken(fixtures.admin, 'admin', jwtSecret);
    const customerToken = await createBenchmarkAccessToken(fixtures.customer, 'customer', jwtSecret);

    const endpoints = [
      await measureEndpoint(baseUrl, '/api/v1/movies?page=1&limit=10', {
        headers: { 'Accept-Encoding': 'gzip' },
        targetMs: 200,
        warmups,
        samples,
        validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      }),
      await measureEndpoint(baseUrl, '/api/v1/showtimes?status=on_sale&page=1&limit=20', {
        headers: { 'Accept-Encoding': 'gzip' },
        targetMs: 200,
        warmups,
        samples,
        validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      }),
      await measureEndpoint(baseUrl, '/api/v1/cinemas?page=1&limit=10', {
        headers: { 'Accept-Encoding': 'gzip' },
        targetMs: 200,
        warmups,
        samples,
        validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      }),
      await measureEndpoint(baseUrl, '/api/v1/admin/bookings?page=1&limit=20', {
        headers: { Authorization: `Bearer ${adminToken}`, 'Accept-Encoding': 'gzip' },
        targetMs: 200,
        warmups,
        samples,
        validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      }),
      await measureEndpoint(baseUrl, '/api/v1/bookings/me?page=1&limit=10', {
        headers: { Authorization: `Bearer ${customerToken}`, 'Accept-Encoding': 'gzip' },
        targetMs: 200,
        warmups,
        samples,
        validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      }),
      await measureEndpoint(baseUrl, `/api/v1/showtimes/${fixtures.showtime.id}/seats`, {
        headers: { 'Accept-Encoding': 'gzip' },
        targetMs: 100,
        warmups,
        samples,
        validateBody: (b) => Array.isArray(b?.data) && b.data.length >= 1,
      }),
    ];

    const compressionVerification = await verifyCompressionBoundary(baseUrl, {
      customerToken,
      showtimeId: fixtures.showtime.id,
    });

    const explainPlans = {};
    const explainQueries = [
      [
        'movies_list',
        'SELECT movies.* FROM movies WHERE movies.status = ? ORDER BY movies.created_at DESC LIMIT 10',
        ['now_showing'],
      ],
      [
        'showtimes_on_sale',
        'SELECT showtimes.*, movies.title AS movie_title, rooms.name AS room_name, cinemas.id AS cinema_id, cinemas.name AS cinema_name FROM showtimes JOIN movies ON movies.id = showtimes.movie_id JOIN rooms ON rooms.id = showtimes.room_id JOIN cinemas ON cinemas.id = rooms.cinema_id WHERE movies.archived_at IS NULL AND showtimes.status = ? ORDER BY showtimes.starts_at ASC, showtimes.id ASC LIMIT 20',
        ['on_sale'],
      ],
      [
        'bookings_admin_list',
        'SELECT b.id AS booking_id, b.reference_code, b.status, b.total_amount_vnd, b.created_at, st.starts_at, m.title AS movie_title, r.name AS room_name, c.name AS cinema_name FROM bookings b JOIN showtimes st ON st.id = b.showtime_id JOIN movies m ON m.id = st.movie_id JOIN rooms r ON r.id = st.room_id JOIN cinemas c ON c.id = r.cinema_id ORDER BY b.created_at DESC, b.id DESC LIMIT 20',
        [],
      ],
      [
        'bookings_by_showtime',
        'SELECT id, status FROM bookings WHERE showtime_id = ? LIMIT 20',
        [fixtures.showtime.id],
      ],
      [
        'seat_map_by_showtime',
        "SELECT seats.id AS seat_id, seats.row_label, seats.seat_number, seats.seat_type, showtime_seats.id AS showtime_seat_id, prices.amount_vnd, CASE WHEN showtime_seats.status = 'sold' THEN 'sold' WHEN showtime_seats.status = 'held' AND showtime_seats.hold_expires_at > clock_timestamp() THEN 'held' ELSE 'available' END AS seat_status FROM showtimes JOIN movies ON movies.id = showtimes.movie_id JOIN rooms ON rooms.id = showtimes.room_id LEFT JOIN seats ON seats.room_id = showtimes.room_id LEFT JOIN showtime_seats ON showtime_seats.showtime_id = showtimes.id AND showtime_seats.seat_id = seats.id LEFT JOIN seats AS partner ON partner.id = seats.couple_pair_id AND partner.room_id = showtimes.room_id LEFT JOIN prices ON prices.showtime_id = showtimes.id AND prices.seat_type = seats.seat_type WHERE movies.archived_at IS NULL AND showtimes.id = ? AND showtimes.status = 'on_sale' AND showtimes.starts_at > clock_timestamp() ORDER BY seats.row_label, seats.seat_number",
        [fixtures.showtime.id],
      ],
      [
        'tickets_by_booking',
        'SELECT t.booking_id, t.status FROM tickets t WHERE t.booking_id = ? ORDER BY t.booking_id, t.status',
        [fixtures.booking.id],
      ],
    ];
    for (const [name, sql, bindings] of explainQueries) {
      const { rows } = await db.raw(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, bindings);
      const plan = rows?.[0]?.['QUERY PLAN']?.[0];
      const scanned = collectExplainIndexes(plan?.Plan);
      explainPlans[name] = {
        planningTimeMs: plan?.['Planning Time'],
        executionTimeMs: plan?.['Execution Time'],
        rootNodeType: plan?.Plan?.['Node Type'] || null,
        nodeTypes: scanned.nodeTypes,
        indexNames: scanned.indexNames,
      };
    }

    const indexInventoryRows = await db('pg_indexes')
      .where('schemaname', 'public')
      .whereIn('tablename', ['movies', 'showtimes', 'bookings', 'tickets', 'showtime_seats', 'seats', 'prices'])
      .orderBy('tablename', 'asc')
      .orderBy('indexname', 'asc')
      .select('tablename', 'indexname', 'indexdef');

    let sha = 'unknown';
    try { sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { /* ignore */ }

    const report = {
      sha,
      measuredAt: new Date().toISOString(),
      environment: `${process.platform} / Node ${process.version} / PostgreSQL (loopback single-client isolated baseline, ${warmups} warmups, ${samples} sequential samples)`,
      paymentHistoryMode: 'in-process-isolated-db',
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
      compressionVerification,
      explainPlans,
      indexInventory: indexInventoryRows,
      allPassed: endpoints.length === 6
        && endpoints.every((e) => e.pass && e.status === 200 && e.allRequestsOk)
        && compressionVerification.pass,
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
    await cleanupBenchmarkFixtures(db, fixtures?.created).catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await db.destroy();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main()
    .then(() => process.exit(process.exitCode || 0))
    .catch((error) => {
      console.error(error?.message || 'Benchmark failed');
      process.exit(1);
    });
}
