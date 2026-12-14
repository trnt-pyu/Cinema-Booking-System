// B-12 (#168) controlled future schedule refresh CLI.
// Appends future non-overlapping showtime occurrences with deterministic IDs, VND prices, and showtime_seats.
// Verifies actual DB identity, acquires room row locks, checks real DB movie/room/seat metadata,
// filters out past slots, requires --apply --confirm + operator approval in production, and never shifts
// existing showtimes or bookings.

import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';

const require = createRequire(import.meta.url);
const {
  DATASET_VERSION,
  B12_ROOMS,
  buildScheduleOccurrences,
  filterNonOverlappingOccurrences,
  formatVietnamIsoFromMs,
  isValidDateString,
  resolveVietnamToday,
  safeCliError,
  formatSafeCliError,
  validateMaintenanceCliGuard,
  verifyActualDbIdentity,
} = require('../db/b12-dataset.cjs');

export { filterNonOverlappingOccurrences, formatSafeCliError };

const CHUNK_SIZE = 500;

export function validateRefreshOptions({ fromDate, days = 14, apply = false, confirm = false, now = new Date() } = {}) {
  const todayVn = resolveVietnamToday(now);
  const resolvedFrom = fromDate || todayVn;
  if (!isValidDateString(resolvedFrom)) {
    throw safeCliError(`Invalid --from date (expected YYYY-MM-DD): ${String(fromDate)}`);
  }
  const parsedDays = Number(days);
  if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 30) {
    throw safeCliError(`Invalid --days value (expected integer 1..30): ${String(days)}`);
  }
  if (apply && !confirm) {
    throw safeCliError('Applying controlled schedule refresh requires explicit --confirm');
  }
  return { fromDate: resolvedFrom, days: parsedDays, apply: Boolean(apply), confirm: Boolean(confirm), todayVn };
}

export function validateRefreshGuard(env = process.env, { apply = false, confirm = false } = {}) {
  return validateMaintenanceCliGuard(env, { apply, confirm, operation: 'schedule refresh' });
}

async function insertChunkedIgnore(trx, table, rows, conflictColumns) {
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    if (chunk.length > 0) {
      await trx(table).insert(chunk).onConflict(conflictColumns).ignore();
    }
  }
}

export async function runScheduleRefresh(db, rawOptions = {}) {
  const now = rawOptions.now instanceof Date ? rawOptions.now : new Date();
  const { fromDate, days, apply, confirm, todayVn } = validateRefreshOptions({ ...rawOptions, now });
  if (fromDate < todayVn) {
    throw safeCliError(`Refusing past --from date ${fromDate} (current Vietnam date: ${todayVn})`);
  }
  if (apply && !confirm) {
    throw safeCliError('Applying controlled schedule refresh requires explicit --confirm');
  }
  if (typeof db?.transaction !== 'function') {
    throw safeCliError('Schedule refresh requires a Knex database instance with transaction support');
  }

  const { showtimes: rawCandidates, prices: candidatePrices } = buildScheduleOccurrences({
    referenceDate: fromDate,
    days,
    startDayOffset: 0,
    includeHistoricalAndDraft: false,
  });

  const sortedRoomIds = B12_ROOMS.map((r) => r.id).sort();
  const roomSpecById = new Map(B12_ROOMS.map((r) => [r.id, r]));
  const nowMs = now.getTime();
  const expectedDbName = rawOptions.expectedDbName || null;

  const execute = async (conn) => {
    await verifyActualDbIdentity(conn, {
      expectedDbName,
      requireCatalogWrite: Boolean(apply),
    });

    // Lock target rooms deterministically before reading showtimes/seats to prevent concurrent schedule overlap
    let roomsQuery = conn('rooms').whereIn('id', sortedRoomIds).orderBy('id', 'asc');
    if (apply) roomsQuery = roomsQuery.forUpdate();
    const dbRooms = await roomsQuery.select('id', 'cinema_id', 'name');
    const activeRoomIds = new Set(dbRooms.map((r) => r.id));

    const dbSeats = await conn('seats').whereIn('room_id', sortedRoomIds).select('id', 'room_id');
    const seatsByRoom = new Map();
    for (const seat of dbSeats) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }

    const movieIds = [...new Set(rawCandidates.map((s) => s.movie_id))];
    const dbMovies = await conn('movies')
      .whereIn('id', movieIds)
      .select('id', 'duration_minutes', 'status', 'format');
    const movieMap = new Map(dbMovies.map((m) => [m.id, m]));

    let skippedPast = 0;
    let skippedInactiveOrMissingMovie = 0;
    let skippedMissingRoomOrSeats = 0;
    const validCandidates = [];

    for (const cand of rawCandidates) {
      const startMs = Date.parse(cand.starts_at);
      if (!Number.isFinite(startMs) || startMs <= nowMs) {
        skippedPast += 1;
        continue;
      }
      if (!activeRoomIds.has(cand.room_id) || (seatsByRoom.get(cand.room_id)?.length || 0) === 0) {
        skippedMissingRoomOrSeats += 1;
        continue;
      }
      const movie = movieMap.get(cand.movie_id);
      const roomSpec = roomSpecById.get(cand.room_id);
      if (
        !movie
        || movie.status !== 'now_showing'
        || !Number.isInteger(Number(movie.duration_minutes))
        || Number(movie.duration_minutes) <= 0
        || (roomSpec && movie.format && !roomSpec.supportedFormats.includes(movie.format))
      ) {
        skippedInactiveOrMissingMovie += 1;
        continue;
      }
      validCandidates.push({
        ...cand,
        ends_at: formatVietnamIsoFromMs(startMs + Number(movie.duration_minutes) * 60_000),
      });
    }

    const existingShowtimes = await conn('showtimes')
      .whereIn('room_id', sortedRoomIds)
      .whereNot('status', 'cancelled')
      .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes');

    const { toInsert, overlaps, skippedExisting, skippedOverlap } = filterNonOverlappingOccurrences(
      validCandidates,
      existingShowtimes,
    );

    const insertIds = new Set(toInsert.map((s) => s.id));
    const pricesToInsert = candidatePrices.filter((p) => insertIds.has(p.showtime_id));

    const showtimeSeatsToInsert = [];
    for (const st of toInsert) {
      for (const seatId of seatsByRoom.get(st.room_id) || []) {
        showtimeSeatsToInsert.push({ showtime_id: st.id, seat_id: seatId, status: 'available' });
      }
    }

    if (apply && toInsert.length > 0) {
      await insertChunkedIgnore(conn, 'showtimes', toInsert, 'id');
      await insertChunkedIgnore(conn, 'prices', pricesToInsert, ['showtime_id', 'seat_type']);
      await insertChunkedIgnore(conn, 'showtime_seats', showtimeSeatsToInsert, ['showtime_id', 'seat_id']);
    }

    return {
      datasetVersion: DATASET_VERSION,
      mode: apply ? 'apply' : 'dry-run',
      fromDate,
      days,
      candidates: rawCandidates.length,
      insertedShowtimes: toInsert.length,
      insertedPrices: pricesToInsert.length,
      insertedShowtimeSeats: showtimeSeatsToInsert.length,
      skippedPast,
      skippedInactiveOrMissingMovie,
      skippedMissingRoomOrSeats,
      skippedExisting,
      skippedOverlap,
      conflicts: overlaps,
    };
  };

  if (apply) {
    return db.transaction(execute);
  }
  return execute(db);
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let fromDate;
  let days = 14;
  let apply = false;
  let confirm = false;
  for (const arg of args) {
    if (arg === '--apply') apply = true;
    else if (arg === '--confirm') confirm = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg.startsWith('--from=')) fromDate = arg.slice('--from='.length);
    else if (arg.startsWith('--days=')) days = Number(arg.slice('--days='.length));
    else throw safeCliError(`Unknown CLI option: ${arg}`);
  }
  return { fromDate, days, apply, confirm };
}

async function main() {
  let db;
  try {
    const opts = parseCliArgs(process.argv);
    const { connection, expectedDbName } = validateRefreshGuard(process.env, opts);
    db = knex({ client: 'pg', connection, pool: { min: 0, max: 2 } });
    const report = await runScheduleRefresh(db, { ...opts, expectedDbName });
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(`B-12 schedule refresh failed: ${formatSafeCliError(error)}`);
    process.exitCode = 1;
  } finally {
    if (db) await db.destroy();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
