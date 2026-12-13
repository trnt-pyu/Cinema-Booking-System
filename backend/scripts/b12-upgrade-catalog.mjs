// B-12 (#168) controlled staging / existing-DB catalog upgrade CLI.
// Default mode is --dry-run (read-only inventory report). Applying requires --apply --confirm.
// Upgrades ONLY unmodified legacy v1 seed-owned media fields (matched by exact v1 fingerprint),
// preserves all Admin-edited rows and business data (bookings/payments/tickets), and inserts missing B-12 v2 entities.

import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';

const require = createRequire(import.meta.url);
const {
  DATASET_VERSION,
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
  B12_NEW_MOVIES,
  B12_CINEMAS,
  B12_ROOMS,
  B12_SEATS,
  B12_COMBOS,
  buildScheduleOccurrences,
  filterNonOverlappingOccurrences,
  isValidDateString,
  resolveVietnamToday,
  safeCliError,
  formatSafeCliError,
} = require('../db/b12-dataset.cjs');

export { formatSafeCliError };

const CHUNK_SIZE = 500;
const TRACKED_LEGACY_FIELDS = ['poster_url', 'trailer_url'];

function toMovieRow(movie) {
  return {
    id: movie.id,
    title: movie.title,
    duration_minutes: movie.duration_minutes,
    poster_url: movie.poster_url,
    description: movie.description,
    genre: movie.genre,
    director: movie.director,
    cast: movie.cast,
    release_date: movie.release_date,
    rating: movie.rating,
    format: movie.format,
    language: movie.language,
    trailer_url: movie.trailer_url,
    status: movie.status,
  };
}

export function planLegacyMovieUpgrades(existingRows = []) {
  const byId = new Map(existingRows.map((row) => [row.id, row]));
  const toUpdate = [];
  const skippedAdminModified = [];
  const skippedAlreadyCurrent = [];
  const missing = [];

  for (const target of LEGACY_UPGRADED_MOVIES) {
    const current = byId.get(target.id);
    if (!current) {
      missing.push(target.id);
      continue;
    }

    const v1 = LEGACY_V1_MOVIE_FINGERPRINTS[target.id];
    const patch = {};
    const adminModifiedFields = [];

    for (const field of TRACKED_LEGACY_FIELDS) {
      if (current[field] === target[field]) {
        continue;
      }
      if (v1 && current[field] === v1[field]) {
        patch[field] = target[field];
      } else {
        adminModifiedFields.push(field);
      }
    }

    if (Object.keys(patch).length > 0) {
      toUpdate.push({ id: target.id, patch });
    }
    if (adminModifiedFields.length > 0) {
      skippedAdminModified.push({ id: target.id, fields: adminModifiedFields });
    } else if (Object.keys(patch).length === 0) {
      skippedAlreadyCurrent.push(target.id);
    }
  }

  return { toUpdate, skippedAdminModified, skippedAlreadyCurrent, missing };
}

export function validateUpgradeGuard(env = process.env, { apply = false, confirm = false } = {}) {
  if (env.D12_RUNTIME_ROLE !== undefined || env.D11_RUNTIME_ROLE !== undefined) {
    throw safeCliError('Controlled catalog upgrade must not run under a restricted runtime role');
  }
  if (apply && !confirm) {
    throw safeCliError('Applying controlled upgrade requires explicit --confirm');
  }
  if (env.NODE_ENV === 'production' && env.B12_ALLOW_CONTROLLED_UPGRADE !== '1') {
    throw safeCliError('Production/staging upgrade requires explicit B12_ALLOW_CONTROLLED_UPGRADE=1 operator approval');
  }
  if (!env.DATABASE_URL) {
    throw safeCliError('Explicit DATABASE_URL required for controlled catalog upgrade');
  }
  let parsed;
  try {
    parsed = new URL(env.DATABASE_URL);
  } catch {
    throw safeCliError('Invalid DATABASE_URL');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw safeCliError('DATABASE_URL must use postgres:// or postgresql://');
  }
  return parsed.href;
}

async function insertChunkedIgnore(trx, table, rows, conflictColumns) {
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    if (chunk.length > 0) {
      await trx(table).insert(chunk).onConflict(conflictColumns).ignore();
    }
  }
}

async function resolveUpgradeReferenceDate(conn, explicitDate) {
  if (explicitDate) {
    if (!isValidDateString(explicitDate)) {
      throw safeCliError(`Invalid referenceDate: ${explicitDate}`);
    }
    return { referenceDate: explicitDate, skipSchedule: false };
  }
  const roomIds = B12_ROOMS.map((r) => r.id);
  const existing = await conn('showtimes')
    .whereIn('room_id', roomIds)
    .first('id');
  if (existing) {
    return { referenceDate: null, skipSchedule: true };
  }
  return { referenceDate: resolveVietnamToday(), skipSchedule: false };
}

export async function runControlledUpgrade(db, { apply = false, confirm = false, referenceDate } = {}) {
  if (apply && !confirm) {
    throw safeCliError('Applying controlled upgrade requires explicit --confirm');
  }
  if (typeof db?.transaction !== 'function') {
    throw safeCliError('Controlled upgrade requires a Knex database instance with transaction support');
  }

  const execute = async (conn) => {
    const legacyIds = LEGACY_UPGRADED_MOVIES.map((m) => m.id);
    const existingLegacy = await conn('movies')
      .whereIn('id', legacyIds)
      .select('id', 'poster_url', 'trailer_url');
    const legacyPlan = planLegacyMovieUpgrades(existingLegacy);

    const newMovieIds = B12_NEW_MOVIES.map((m) => m.id);
    const existingNewMovies = new Set(
      (await conn('movies').whereIn('id', newMovieIds).select('id')).map((r) => r.id),
    );
    const existingCinemas = new Set(
      (await conn('cinemas').whereIn('id', B12_CINEMAS.map((c) => c.id)).select('id')).map((r) => r.id),
    );
    const existingRooms = new Set(
      (await conn('rooms').whereIn('id', B12_ROOMS.map((r) => r.id)).select('id')).map((r) => r.id),
    );
    const existingSeats = new Set(
      (await conn('seats').whereIn('id', B12_SEATS.map((s) => s.id)).select('id')).map((r) => r.id),
    );
    const existingCombos = new Set(
      (await conn('products').whereIn('id', B12_COMBOS.map((p) => p.id)).select('id')).map((r) => r.id),
    );

    const { referenceDate: resolvedDate, skipSchedule } = await resolveUpgradeReferenceDate(conn, referenceDate);
    let showtimesToInsert = [];
    let pricesToInsert = [];
    let conflicts = [];

    if (!skipSchedule) {
      const { showtimes: candidates, prices: candidatePrices } = buildScheduleOccurrences({
        referenceDate: resolvedDate,
        days: 10,
        includeHistoricalAndDraft: true,
      });
      const roomIds = B12_ROOMS.map((r) => r.id);
      const existingRoomShowtimes = await conn('showtimes')
        .whereIn('room_id', roomIds)
        .whereNot('status', 'cancelled')
        .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes');

      const filtered = filterNonOverlappingOccurrences(candidates, existingRoomShowtimes);
      showtimesToInsert = filtered.toInsert;
      conflicts = filtered.overlaps;

      const insertIdSet = new Set(showtimesToInsert.map((s) => s.id));
      pricesToInsert = candidatePrices.filter((p) => insertIdSet.has(p.showtime_id));
    }

    const seatsByRoom = new Map();
    for (const seat of B12_SEATS) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }

    const showtimeSeatsToInsert = [];
    for (const st of showtimesToInsert) {
      for (const seatId of seatsByRoom.get(st.room_id) || []) {
        showtimeSeatsToInsert.push({ showtime_id: st.id, seat_id: seatId, status: 'available' });
      }
    }

    const inserted = {
      legacyMovies: legacyPlan.missing.length,
      newMovies: newMovieIds.length - existingNewMovies.size,
      cinemas: B12_CINEMAS.length - existingCinemas.size,
      rooms: B12_ROOMS.length - existingRooms.size,
      seats: B12_SEATS.length - existingSeats.size,
      combos: B12_COMBOS.length - existingCombos.size,
      showtimes: showtimesToInsert.length,
      prices: pricesToInsert.length,
      showtimeSeats: showtimeSeatsToInsert.length,
    };

    if (apply) {
      // 1. Insert any missing legacy movies & patch ONLY exact-match unmodified v1 media fields
      if (legacyPlan.missing.length > 0) {
        const missingSet = new Set(legacyPlan.missing);
        await insertChunkedIgnore(
          conn,
          'movies',
          LEGACY_UPGRADED_MOVIES.filter((m) => missingSet.has(m.id)).map(toMovieRow),
          'id',
        );
      }
      for (const item of legacyPlan.toUpdate) {
        await conn('movies')
          .where({ id: item.id })
          .update({ ...item.patch, updated_at: conn.fn.now() });
      }

      // 2. Insert missing B-12 v2 entities non-destructively
      await insertChunkedIgnore(conn, 'movies', B12_NEW_MOVIES.map(toMovieRow), 'id');
      await insertChunkedIgnore(
        conn,
        'cinemas',
        B12_CINEMAS.map((c) => ({ id: c.id, name: c.name, address: c.address })),
        'id',
      );
      await insertChunkedIgnore(
        conn,
        'rooms',
        B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name })),
        'id',
      );
      await insertChunkedIgnore(
        conn,
        'seats',
        B12_SEATS.map((s) => ({
          id: s.id,
          room_id: s.room_id,
          row_label: s.row_label,
          seat_number: s.seat_number,
          seat_type: s.seat_type,
          couple_pair_id: null,
        })),
        'id',
      );
      for (const seat of B12_SEATS) {
        if (seat.couple_pair_id) {
          await conn('seats')
            .where({ id: seat.id, seat_type: 'couple' })
            .whereNull('couple_pair_id')
            .update({ couple_pair_id: seat.couple_pair_id });
        }
      }
      await insertChunkedIgnore(
        conn,
        'products',
        B12_COMBOS.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          price_vnd: p.price_vnd,
          image_url: p.image_url,
          is_active: p.is_active,
        })),
        'id',
      );
      if (showtimesToInsert.length > 0) {
        await insertChunkedIgnore(conn, 'showtimes', showtimesToInsert, 'id');
        await insertChunkedIgnore(conn, 'prices', pricesToInsert, ['showtime_id', 'seat_type']);
        await insertChunkedIgnore(conn, 'showtime_seats', showtimeSeatsToInsert, ['showtime_id', 'seat_id']);
      }
    }

    return {
      datasetVersion: DATASET_VERSION,
      mode: apply ? 'apply' : 'dry-run',
      referenceDate: resolvedDate,
      inserted,
      updatedLegacyMovies: legacyPlan.toUpdate.map((u) => ({ id: u.id, fields: Object.keys(u.patch) })),
      skippedAdminModified: legacyPlan.skippedAdminModified,
      skippedAlreadyCurrent: legacyPlan.skippedAlreadyCurrent,
      conflicts,
    };
  };

  if (apply) {
    return db.transaction(execute);
  }
  return execute(db);
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let apply = false;
  let confirm = false;
  let referenceDate;
  for (const arg of args) {
    if (arg === '--apply') apply = true;
    else if (arg === '--confirm') confirm = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg.startsWith('--reference-date=')) referenceDate = arg.slice('--reference-date='.length);
    else throw safeCliError(`Unknown CLI option: ${arg}`);
  }
  return { apply, confirm, referenceDate };
}

async function main() {
  let db;
  try {
    const opts = parseCliArgs(process.argv);
    const connection = validateUpgradeGuard(process.env, opts);
    db = knex({ client: 'pg', connection, pool: { min: 0, max: 2 } });
    const report = await runControlledUpgrade(db, opts);
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(`B-12 controlled upgrade rejected: ${formatSafeCliError(error)}`);
    process.exitCode = 1;
  } finally {
    if (db) await db.destroy();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
