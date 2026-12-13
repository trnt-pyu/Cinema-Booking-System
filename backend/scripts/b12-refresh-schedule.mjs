// B-12 (#168) controlled future schedule refresh CLI.
// Appends future non-overlapping showtime occurrences with deterministic IDs, VND prices, and showtime_seats.
// Never shifts, updates, or deletes existing showtimes or bookings.

import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';

const require = createRequire(import.meta.url);
const {
  DATASET_VERSION,
  B12_ROOMS,
  B12_SEATS,
  buildScheduleOccurrences,
  isValidDateString,
  resolveVietnamToday,
} = require('../db/b12-dataset.cjs');

const CHUNK_SIZE = 500;

export function validateRefreshOptions({ fromDate, days = 14, apply = false } = {}) {
  const resolvedFrom = fromDate || resolveVietnamToday();
  if (!isValidDateString(resolvedFrom)) {
    throw new Error(`Invalid --from date (expected YYYY-MM-DD): ${String(fromDate)}`);
  }
  const parsedDays = Number(days);
  if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 30) {
    throw new Error(`Invalid --days value (expected integer 1..30): ${String(days)}`);
  }
  return { fromDate: resolvedFrom, days: parsedDays, apply: Boolean(apply) };
}

function intervalsOverlap(aStartMs, aEndWithBufferMs, bStartMs, bEndWithBufferMs) {
  return aStartMs < bEndWithBufferMs && bStartMs < aEndWithBufferMs;
}

export function filterNonOverlappingOccurrences(candidates = [], existingShowtimes = []) {
  const existingIds = new Set(existingShowtimes.map((s) => s.id));
  const byRoom = new Map();

  for (const row of existingShowtimes) {
    if (!byRoom.has(row.room_id)) byRoom.set(row.room_id, []);
    const startMs = Date.parse(row.starts_at);
    const endMs = Date.parse(row.ends_at);
    const bufferMs = Number(row.cleaning_buffer_minutes ?? 15) * 60_000;
    byRoom.get(row.room_id).push({ startMs, endWithBufferMs: endMs + bufferMs });
  }

  const toInsert = [];
  const overlaps = [];
  let skippedExisting = 0;
  let skippedOverlap = 0;

  for (const candidate of candidates) {
    if (existingIds.has(candidate.id)) {
      skippedExisting += 1;
      continue;
    }

    const startMs = Date.parse(candidate.starts_at);
    const endMs = Date.parse(candidate.ends_at);
    const bufferMs = Number(candidate.cleaning_buffer_minutes ?? 15) * 60_000;
    const roomSlots = byRoom.get(candidate.room_id) || [];

    const hasOverlap = roomSlots.some((slot) =>
      intervalsOverlap(startMs, endMs + bufferMs, slot.startMs, slot.endWithBufferMs),
    );
    if (hasOverlap) {
      skippedOverlap += 1;
      overlaps.push({
        showtimeId: candidate.id,
        roomId: candidate.room_id,
        startsAt: candidate.starts_at,
        reason: 'room_overlap',
      });
      continue;
    }

    toInsert.push(candidate);
    if (!byRoom.has(candidate.room_id)) byRoom.set(candidate.room_id, []);
    byRoom.get(candidate.room_id).push({ startMs, endWithBufferMs: endMs + bufferMs });
    existingIds.add(candidate.id);
  }

  return { toInsert, overlaps, skippedExisting, skippedOverlap };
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
  const { fromDate, days, apply } = validateRefreshOptions(rawOptions);
  if (typeof db?.transaction !== 'function') {
    throw new Error('Schedule refresh requires a Knex database instance with transaction support');
  }

  const { showtimes: candidates, prices: candidatePrices } = buildScheduleOccurrences({
    referenceDate: fromDate,
    days,
    includeHistoricalAndDraft: false,
  });

  const roomIds = B12_ROOMS.map((r) => r.id);

  const execute = async (conn) => {
    const existingShowtimes = await conn('showtimes')
      .whereIn('room_id', roomIds)
      .whereNot('status', 'cancelled')
      .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes');

    const { toInsert, skippedExisting, skippedOverlap } = filterNonOverlappingOccurrences(
      candidates,
      existingShowtimes,
    );

    const insertIds = new Set(toInsert.map((s) => s.id));
    const pricesToInsert = candidatePrices.filter((p) => insertIds.has(p.showtime_id));

    const seatsByRoom = new Map();
    for (const seat of B12_SEATS) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }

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
      candidates: candidates.length,
      insertedShowtimes: toInsert.length,
      insertedPrices: pricesToInsert.length,
      insertedShowtimeSeats: showtimeSeatsToInsert.length,
      skippedExisting,
      skippedOverlap,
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
  for (const arg of args) {
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg.startsWith('--from=')) fromDate = arg.slice('--from='.length);
    else if (arg.startsWith('--days=')) days = Number(arg.slice('--days='.length));
    else throw new Error(`Unknown CLI option: ${arg}`);
  }
  return { fromDate, days, apply };
}

async function main() {
  let db;
  try {
    if (process.env.D12_RUNTIME_ROLE !== undefined || process.env.D11_RUNTIME_ROLE !== undefined) {
      throw new Error('Schedule refresh must not run under a restricted runtime role');
    }
    if (!process.env.DATABASE_URL) {
      throw new Error('Explicit DATABASE_URL required for schedule refresh');
    }
    const opts = parseCliArgs(process.argv);
    db = knex({ client: 'pg', connection: process.env.DATABASE_URL, pool: { min: 0, max: 2 } });
    const report = await runScheduleRefresh(db, opts);
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(`B-12 schedule refresh failed: ${error?.message || 'Unknown error'}`);
    process.exitCode = 1;
  } finally {
    if (db) await db.destroy();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
