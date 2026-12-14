// B-12 (#168) controlled staging / existing-DB catalog upgrade CLI.
// Default mode is --dry-run (read-only inventory report). Applying requires --apply --confirm.
// Verifies actual PG DB identity, acquires room/movie row locks, uses CAS updates to protect concurrent
// Admin edits, never restores edited/unpaired seats, and reports room-overlap conflicts cleanly.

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
  formatVietnamIsoFromMs,
  isValidDateString,
  resolveVietnamToday,
  safeCliError,
  formatSafeCliError,
  validateMaintenanceCliGuard,
  verifyActualDbIdentity,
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
  return validateMaintenanceCliGuard(env, { apply, confirm, operation: 'catalog upgrade' });
}

async function insertChunkedIgnore(trx, table, rows, conflictColumns) {
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    if (chunk.length > 0) {
      await trx(table).insert(chunk).onConflict(conflictColumns).ignore();
    }
  }
}

async function resolveUpgradeReferenceDate(conn, explicitDate, sortedRoomIds) {
  if (explicitDate) {
    if (!isValidDateString(explicitDate)) {
      throw safeCliError(`Invalid referenceDate: ${explicitDate}`);
    }
    return { referenceDate: explicitDate, skipSchedule: false };
  }
  const existing = await conn('showtimes')
    .whereIn('room_id', sortedRoomIds)
    .first('id');
  if (existing) {
    return { referenceDate: null, skipSchedule: true };
  }
  return { referenceDate: resolveVietnamToday(), skipSchedule: false };
}

function mergeSkippedAdminModified(baseSkipped, extraSkippedMap) {
  const byId = new Map(baseSkipped.map((entry) => [entry.id, new Set(entry.fields)]));
  for (const [id, fields] of extraSkippedMap.entries()) {
    if (!byId.has(id)) byId.set(id, new Set());
    for (const f of fields) byId.get(id).add(f);
  }
  return [...byId.entries()].map(([id, set]) => ({ id, fields: [...set] }));
}

export async function runControlledUpgrade(db, { apply = false, confirm = false, referenceDate, expectedDbName = null } = {}) {
  if (apply && !confirm) {
    throw safeCliError('Applying controlled upgrade requires explicit --confirm');
  }
  if (typeof db?.transaction !== 'function') {
    throw safeCliError('Controlled upgrade requires a Knex database instance with transaction support');
  }

  const execute = async (conn) => {
    await verifyActualDbIdentity(conn, {
      expectedDbName,
      requireCatalogWrite: Boolean(apply),
    });

    const sortedLegacyIds = LEGACY_UPGRADED_MOVIES.map((m) => m.id).sort();
    let legacyQuery = conn('movies')
      .whereIn('id', sortedLegacyIds)
      .orderBy('id', 'asc');
    if (apply) legacyQuery = legacyQuery.forUpdate();
    const existingLegacy = await legacyQuery.select('id', 'poster_url', 'trailer_url');
    const legacyPlan = planLegacyMovieUpgrades(existingLegacy);

    const newMovieIds = B12_NEW_MOVIES.map((m) => m.id);
    const sortedRoomIds = B12_ROOMS.map((r) => r.id).sort();

    // Insert cinemas & rooms first on apply so room rows exist to lock deterministically
    if (apply) {
      if (legacyPlan.missing.length > 0) {
        const missingSet = new Set(legacyPlan.missing);
        await insertChunkedIgnore(
          conn,
          'movies',
          LEGACY_UPGRADED_MOVIES.filter((m) => missingSet.has(m.id)).map(toMovieRow),
          'id',
        );
      }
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
      await conn('rooms')
        .whereIn('id', sortedRoomIds)
        .orderBy('id', 'asc')
        .forUpdate()
        .select('id');
    }

    const existingNewMovies = new Set(
      (await conn('movies').whereIn('id', newMovieIds).select('id')).map((r) => r.id),
    );
    const existingCinemas = new Set(
      (await conn('cinemas').whereIn('id', B12_CINEMAS.map((c) => c.id)).select('id')).map((r) => r.id),
    );
    const existingRooms = new Set(
      (await conn('rooms').whereIn('id', sortedRoomIds).select('id')).map((r) => r.id),
    );
    const roomsWithSeats = new Set(
      (await conn('seats').whereIn('room_id', sortedRoomIds).distinct('room_id').select('room_id'))
        .map((r) => r.room_id),
    );
    // Only seed rooms that currently have 0 seats so edited/unpaired room layouts are never restored
    const seatsToInsert = B12_SEATS.filter((s) => !roomsWithSeats.has(s.room_id));

    const existingCombos = new Set(
      (await conn('products').whereIn('id', B12_COMBOS.map((p) => p.id)).select('id')).map((r) => r.id),
    );

    if (apply) {
      if (seatsToInsert.length > 0) {
        await insertChunkedIgnore(
          conn,
          'seats',
          seatsToInsert.map((s) => ({
            id: s.id,
            room_id: s.room_id,
            row_label: s.row_label,
            seat_number: s.seat_number,
            seat_type: s.seat_type,
            couple_pair_id: null,
          })),
          'id',
        );
        for (const seat of seatsToInsert) {
          if (seat.couple_pair_id) {
            await conn('seats')
              .where({ id: seat.id, seat_type: 'couple' })
              .whereNull('couple_pair_id')
              .update({ couple_pair_id: seat.couple_pair_id });
          }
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
    }

    // Read actual DB movie metadata & actual DB seats per room for schedule validation
    const dbMoviesRows = await conn('movies')
      .whereIn('id', [...sortedLegacyIds, ...newMovieIds])
      .select('id', 'duration_minutes', 'status', 'format');
    const dbMovieMap = new Map(dbMoviesRows.map((m) => [m.id, m]));
    for (const fallback of [...LEGACY_UPGRADED_MOVIES, ...B12_NEW_MOVIES]) {
      if (!dbMovieMap.has(fallback.id)) {
        dbMovieMap.set(fallback.id, {
          id: fallback.id,
          duration_minutes: fallback.duration_minutes,
          status: fallback.status,
          format: fallback.format,
        });
      }
    }

    const dbSeatsRows = await conn('seats').whereIn('room_id', sortedRoomIds).select('id', 'room_id');
    const seatsByRoom = new Map();
    for (const seat of dbSeatsRows) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }
    if (!apply) {
      for (const seat of seatsToInsert) {
        if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
        seatsByRoom.get(seat.room_id).push(seat.id);
      }
    }

    const { referenceDate: resolvedDate, skipSchedule } = await resolveUpgradeReferenceDate(
      conn,
      referenceDate,
      sortedRoomIds,
    );
    let showtimesToInsert = [];
    let pricesToInsert = [];
    let conflicts = [];

    if (!skipSchedule) {
      const { showtimes: rawCandidates, prices: candidatePrices } = buildScheduleOccurrences({
        referenceDate: resolvedDate,
        days: 10,
        includeHistoricalAndDraft: true,
      });

      const adjustedCandidates = [];
      for (const cand of rawCandidates) {
        const movie = dbMovieMap.get(cand.movie_id);
        if (!movie) continue;
        if (cand.status === 'on_sale' && movie.status !== 'now_showing') continue;
        if (cand.status === 'draft' && movie.status !== 'coming_soon') continue;
        const startMs = Date.parse(cand.starts_at);
        adjustedCandidates.push({
          ...cand,
          ends_at: formatVietnamIsoFromMs(startMs + Number(movie.duration_minutes) * 60_000),
        });
      }

      const existingRoomShowtimes = await conn('showtimes')
        .whereIn('room_id', sortedRoomIds)
        .whereNot('status', 'cancelled')
        .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes');

      const filtered = filterNonOverlappingOccurrences(adjustedCandidates, existingRoomShowtimes);
      showtimesToInsert = filtered.toInsert;
      conflicts = filtered.overlaps;

      const insertIdSet = new Set(showtimesToInsert.map((s) => s.id));
      pricesToInsert = candidatePrices.filter((p) => insertIdSet.has(p.showtime_id));
    }

    const showtimeSeatsToInsert = [];
    for (const st of showtimesToInsert) {
      for (const seatId of seatsByRoom.get(st.room_id) || []) {
        showtimeSeatsToInsert.push({ showtime_id: st.id, seat_id: seatId, status: 'available' });
      }
    }

    const inserted = {
      legacyMovies: legacyPlan.missing.length,
      newMovies: apply ? 0 : (newMovieIds.length - existingNewMovies.size),
      cinemas: apply ? 0 : (B12_CINEMAS.length - existingCinemas.size),
      rooms: apply ? 0 : (B12_ROOMS.length - existingRooms.size),
      seats: seatsToInsert.length,
      combos: B12_COMBOS.length - existingCombos.size,
      showtimes: showtimesToInsert.length,
      prices: pricesToInsert.length,
      showtimeSeats: showtimeSeatsToInsert.length,
    };

    let actualUpdated = legacyPlan.toUpdate.map((u) => ({ id: u.id, fields: Object.keys(u.patch) }));
    const casSkippedMap = new Map();

    if (apply) {
      // Compare-and-swap per field against exact v1 fingerprint so concurrent Admin edits are never overwritten
      actualUpdated = [];
      for (const item of legacyPlan.toUpdate) {
        const appliedFields = [];
        const v1 = LEGACY_V1_MOVIE_FINGERPRINTS[item.id];
        for (const [field, nextValue] of Object.entries(item.patch)) {
          const updatedCount = await conn('movies')
            .where({ id: item.id, [field]: v1[field] })
            .update({ [field]: nextValue, updated_at: conn.fn.now() });
          if (Number(updatedCount) > 0) {
            appliedFields.push(field);
          } else {
            if (!casSkippedMap.has(item.id)) casSkippedMap.set(item.id, []);
            casSkippedMap.get(item.id).push(field);
          }
        }
        if (appliedFields.length > 0) {
          actualUpdated.push({ id: item.id, fields: appliedFields });
        }
      }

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
      updatedLegacyMovies: actualUpdated,
      skippedAdminModified: mergeSkippedAdminModified(legacyPlan.skippedAdminModified, casSkippedMap),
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
    const { connection, expectedDbName } = validateUpgradeGuard(process.env, opts);
    db = knex({ client: 'pg', connection, pool: { min: 0, max: 2 } });
    const report = await runControlledUpgrade(db, { ...opts, expectedDbName });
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
