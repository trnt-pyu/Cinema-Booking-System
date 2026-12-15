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
  RETROSPECTIVE_VERSION,
  readModernRoster,
  B12_ROOMS,
  buildScheduleOccurrences,
  filterNonOverlappingOccurrences,
  insertChunkedIgnore,
  prepareScheduleCandidates,
  isValidDateString,
  resolveVietnamToday,
  safeCliError,
  formatSafeCliError,
  validateMaintenanceCliGuard,
  verifyActualDbIdentity,
  lockCatalogMaintenance,
} = require('../db/b12-dataset.cjs');

export { filterNonOverlappingOccurrences, formatSafeCliError };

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

  const sortedRoomIds = B12_ROOMS.map((r) => r.id).sort();
  const roomSpecById = new Map(B12_ROOMS.map((r) => [r.id, r]));
  const nowMs = now.getTime();
  const expectedDbName = rawOptions.expectedDbName || null;

  const execute = async (conn) => {
    await verifyActualDbIdentity(conn, {
      expectedDbName,
      requireCatalogWrite: Boolean(apply),
    });
    if (apply) await lockCatalogMaintenance(conn);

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

    const modern = await readModernRoster(conn);
    const { showtimes: rawCandidates } = buildScheduleOccurrences({
      referenceDate: fromDate, days, startDayOffset: 0, includeHistoricalAndDraft: false,
      ...(modern ? { movies: modern } : {}),
    });
    const movieIds = [...new Set(rawCandidates.map((s) => s.movie_id))];
    let movieQuery = conn('movies').whereIn('id', movieIds).orderBy('id', 'asc');
    if (apply) movieQuery = movieQuery.forShare();
    const dbMovies = await movieQuery.select('id', 'duration_minutes', 'status', 'format', 'archived_at');
    const movieMap = new Map(dbMovies.map((m) => [m.id, m]));

    const {
      validCandidates,
      pricesByShowtimeId,
      skippedPast,
      skippedInactiveOrMissingMovie,
      skippedMissingRoomOrSeats,
    } = prepareScheduleCandidates({
      rawCandidates,
      movieMap,
      activeRoomIds,
      seatsByRoom,
      roomSpecById,
      nowMs,
      allowHistoricalCompleted: false,
    });

    // Include ALL existing showtime rows (even cancelled) so cancelled IDs are never re-targeted
    // while remaining non-blocking for other slots in overlap checks.
    const existingShowtimes = await conn('showtimes')
      .whereIn('room_id', sortedRoomIds)
      .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes', 'status');

    const { toInsert, overlaps, skippedExisting, skippedOverlap } = filterNonOverlappingOccurrences(
      validCandidates,
      existingShowtimes,
    );

    const plannedShowtimesCount = toInsert.length;
    const buildChildrenForShowtimes = (list) => {
      const prices = [];
      const showtimeSeats = [];
      for (const st of list) {
        prices.push(...(pricesByShowtimeId.get(st.id) || []));
        for (const seatId of seatsByRoom.get(st.room_id) || []) {
          showtimeSeats.push({ showtime_id: st.id, seat_id: seatId, status: 'available' });
        }
      }
      return { prices, showtimeSeats };
    };

    const plannedChildren = buildChildrenForShowtimes(toInsert);
    let insertedShowtimesCount = 0;
    let insertedPricesCount = 0;
    let insertedShowtimeSeatsCount = 0;

    if (apply && toInsert.length > 0) {
      const insertedShowtimeRows = await insertChunkedIgnore(conn, 'showtimes', toInsert, 'id', 'id');
      const actuallyInsertedIds = new Set(insertedShowtimeRows.map((r) => r.id));
      const insertedList = toInsert.filter((s) => actuallyInsertedIds.has(s.id));
      insertedShowtimesCount = insertedList.length;

      if (insertedList.length > 0) {
        const { prices: actualPrices, showtimeSeats: actualSeats } = buildChildrenForShowtimes(insertedList);
        const insertedPriceRows = await insertChunkedIgnore(
          conn,
          'prices',
          actualPrices,
          ['showtime_id', 'seat_type'],
          'id',
        );
        const insertedSeatRows = await insertChunkedIgnore(
          conn,
          'showtime_seats',
          actualSeats,
          ['showtime_id', 'seat_id'],
          'id',
        );
        insertedPricesCount = insertedPriceRows.length;
        insertedShowtimeSeatsCount = insertedSeatRows.length;
      }
    }

    return {
      datasetVersion: modern ? DATASET_VERSION : RETROSPECTIVE_VERSION,
      mode: apply ? 'apply' : 'dry-run',
      fromDate,
      days,
      candidates: rawCandidates.length,
      planned: {
        showtimes: plannedShowtimesCount,
        prices: plannedChildren.prices.length,
        showtimeSeats: plannedChildren.showtimeSeats.length,
      },
      plannedShowtimes: plannedShowtimesCount,
      plannedPrices: plannedChildren.prices.length,
      plannedShowtimeSeats: plannedChildren.showtimeSeats.length,
      insertedShowtimes: apply ? insertedShowtimesCount : 0,
      insertedPrices: apply ? insertedPricesCount : 0,
      insertedShowtimeSeats: apply ? insertedShowtimeSeatsCount : 0,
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
