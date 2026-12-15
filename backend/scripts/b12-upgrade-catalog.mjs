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
  RETROSPECTIVE_VERSION,
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
  B12_NEW_MOVIES,
  MODERN_NEW_IDS,
  hasModernInstallation,
  B12_CINEMAS,
  B12_ROOMS,
  B12_SEATS,
  B12_COMBOS,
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

export { formatSafeCliError };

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

async function resolveUpgradeReferenceDate(conn, explicitDate, sortedRoomIds, now) {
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
  return { referenceDate: resolveVietnamToday(now), skipSchedule: false };
}

function mergeSkippedAdminModified(baseSkipped, extraSkippedMap) {
  const byId = new Map(baseSkipped.map((entry) => [entry.id, new Set(entry.fields)]));
  for (const [id, fields] of extraSkippedMap.entries()) {
    if (!byId.has(id)) byId.set(id, new Set());
    for (const f of fields) byId.get(id).add(f);
  }
  return [...byId.entries()].map(([id, set]) => ({ id, fields: [...set] }));
}

// Explicit opt-in for the original B12 demo. Existing showtimes and historical
// FK targets remain intact. Never overwrite a field changed by an operator.
async function upgradeOriginalMedia(conn, apply) {
  const original = require('../db/b12-original-media.json');
  const counts = { archived: 0, trailers: 0, products: 0, releases: 0 };
  const applyOrCount = async (query, patch) => apply
    ? query.update(patch)
    : (await query.select('id')).length;
  const archive = (where) => applyOrCount(
    conn('movies').where(where).whereNull('archived_at').whereRaw('created_at = updated_at'),
    { archived_at: conn.fn.now() },
  );
  counts.archived += await archive({ id: 'cccccccc-cccc-4ccc-cccc-cccccccccccc', title: 'Phim demo' });
  for (const row of original) {
    const movie = LEGACY_UPGRADED_MOVIES.find(item => item.id === row.id);
    if (!movie) {
      counts.archived += await archive(row);
      continue;
    }
    const unchanged = () => conn('movies').where({ id: row.id, title: row.title, trailer_url: row.trailer_url });
    if (movie.code === 'M05') {
      counts.releases += await applyOrCount(
        unchanged().where({ release_date: '2027-01-22', duration_minutes: 180, status: 'coming_soon' }),
        { release_date: movie.release_date, duration_minutes: movie.duration_minutes, status: movie.status },
      );
    }
    counts.trailers += await applyOrCount(unchanged(), { trailer_url: movie.trailer_url });
  }
  const products = [
    ...B12_COMBOS,
    { id: 'ffffffff-ffff-4fff-8fff-fffffffffff1', name: 'Combo bắp nước đơn', price_vnd: 79000,
      image_url: '/combos/8261565.jpg', description: '1 bắp rang và 1 nước ngọt.' },
    { id: 'ffffffff-ffff-4fff-8fff-fffffffffff2', name: 'Combo bắp nước đôi', price_vnd: 129000,
      image_url: '/combos/7234394.jpg', description: '1 bắp rang và 2 nước ngọt.' },
  ];
  for (const { id, name, price_vnd, image_url, description } of products) {
    const untouched = conn('products').where({ id, name, price_vnd, is_active: true })
      .whereNull('image_url').whereRaw('created_at = updated_at');
    if (id.startsWith('ffffffff-')) untouched.whereNull('description');
    else untouched.where({ description });
    counts.products += await applyOrCount(untouched, { image_url, description });
  }
  return counts;
}

export async function runControlledUpgrade(
  db,
  { apply = false, confirm = false, referenceDate, expectedDbName = null, now = new Date(), fromB12 = false } = {},
) {
  if (apply && !confirm) {
    throw safeCliError('Applying controlled upgrade requires explicit --confirm');
  }
  if (typeof db?.transaction !== 'function') {
    throw safeCliError('Controlled upgrade requires a Knex database instance with transaction support');
  }
  const clockNow = now instanceof Date ? now : new Date();
  const nowMs = clockNow.getTime();
  const roomSpecById = new Map(B12_ROOMS.map((r) => [r.id, r]));

  const execute = async (conn) => {
    await verifyActualDbIdentity(conn, {
      expectedDbName,
      requireCatalogWrite: Boolean(apply),
    });
    if (apply) await lockCatalogMaintenance(conn);

    // Serialize maintenance in room -> movie order (same order as refresh).
    if (apply) await conn('rooms').whereIn('id', B12_ROOMS.map(room => room.id).sort()).orderBy('id', 'asc').forUpdate().select('id');
    if (await hasModernInstallation(conn) || await conn('movies').whereIn('id', MODERN_NEW_IDS).first('id')) {
      throw safeCliError('Modern catalogue already present; use S08 modern upgrade or schedule refresh');
    }
    const media = fromB12 ? await upgradeOriginalMedia(conn, apply) : null;
    const sortedLegacyIds = LEGACY_UPGRADED_MOVIES.map((m) => m.id).sort();
    let legacyQuery = conn('movies')
      .whereIn('id', sortedLegacyIds)
      .orderBy('id', 'asc');
    if (apply) legacyQuery = legacyQuery.forUpdate();
    const existingLegacy = await legacyQuery.select('id', 'poster_url', 'trailer_url');
    const legacyPlan = planLegacyMovieUpgrades(existingLegacy);

    const newMovieIds = B12_NEW_MOVIES.map((m) => m.id);
    const sortedRoomIds = B12_ROOMS.map((r) => r.id).sort();
    const sortedCinemaIds = B12_CINEMAS.map((c) => c.id).sort();
    const sortedComboIds = B12_COMBOS.map((p) => p.id).sort();

    // Measure pre-apply inventory BEFORE inserting so planned & skipped counts match reality
    const preExistingNewMovies = new Set(
      (await conn('movies').whereIn('id', newMovieIds).select('id')).map((r) => r.id),
    );
    const preExistingCinemas = new Set(
      (await conn('cinemas').whereIn('id', sortedCinemaIds).select('id')).map((r) => r.id),
    );
    const preExistingRooms = new Set(
      (await conn('rooms').whereIn('id', sortedRoomIds).select('id')).map((r) => r.id),
    );
    const preExistingCombos = new Set(
      (await conn('products').whereIn('id', sortedComboIds).select('id')).map((r) => r.id),
    );

    let insertedLegacyCount = 0;
    let insertedNewMoviesCount = 0;
    let insertedCinemasCount = 0;
    let insertedRoomsCount = 0;
    let insertedSeatsCount = 0;
    let insertedCombosCount = 0;

    // Rooms eligible to receive default seat provisioning are STRICTLY rooms not pre-existing before this run
    let targetSeatRoomIds = new Set(sortedRoomIds.filter((id) => !preExistingRooms.has(id)));

    if (apply) {
      if (legacyPlan.missing.length > 0) {
        const missingSet = new Set(legacyPlan.missing);
        const rows = await insertChunkedIgnore(
          conn,
          'movies',
          LEGACY_UPGRADED_MOVIES.filter((m) => missingSet.has(m.id)).map(toMovieRow),
          'id',
          'id',
        );
        insertedLegacyCount = rows.length;
      }
      insertedNewMoviesCount = (
        await insertChunkedIgnore(conn, 'movies', B12_NEW_MOVIES.map(toMovieRow), 'id', 'id')
      ).length;
      insertedCinemasCount = (
        await insertChunkedIgnore(
          conn,
          'cinemas',
          B12_CINEMAS.map((c) => ({ id: c.id, name: c.name, address: c.address })),
          'id',
          'id',
        )
      ).length;
      const insertedRoomRows = await insertChunkedIgnore(
        conn,
        'rooms',
        B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name })),
        'id',
        'id',
      );
      insertedRoomsCount = insertedRoomRows.length;
      targetSeatRoomIds = new Set(insertedRoomRows.map((r) => r.id));

      // Lock all B-12 rooms deterministically after room inserts
      await conn('rooms')
        .whereIn('id', sortedRoomIds)
        .orderBy('id', 'asc')
        .forUpdate()
        .select('id');
    }

    const dbRoomsAfter = await conn('rooms').whereIn('id', sortedRoomIds).select('id');
    const activeRoomIds = apply
      ? new Set(dbRoomsAfter.map((r) => r.id))
      : new Set([...dbRoomsAfter.map((r) => r.id), ...sortedRoomIds]);

    const seatsToSeed = B12_SEATS.filter((s) => targetSeatRoomIds.has(s.room_id));
    if (apply) {
      if (seatsToSeed.length > 0) {
        const insertedSeatRows = await insertChunkedIgnore(
          conn,
          'seats',
          seatsToSeed.map((s) => ({
            id: s.id,
            room_id: s.room_id,
            row_label: s.row_label,
            seat_number: s.seat_number,
            seat_type: s.seat_type,
            couple_pair_id: null,
          })),
          'id',
          'id',
        );
        insertedSeatsCount = insertedSeatRows.length;
        for (const seat of seatsToSeed) {
          if (seat.couple_pair_id) {
            await conn('seats')
              .where({ id: seat.id, seat_type: 'couple' })
              .whereNull('couple_pair_id')
              .update({ couple_pair_id: seat.couple_pair_id });
          }
        }
      }
      insertedCombosCount = (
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
          'id',
        )
      ).length;
    }

    // Read actual DB movie metadata & actual DB seats per room for schedule validation
    const dbMoviesRows = await conn('movies')
      .whereIn('id', [...sortedLegacyIds, ...newMovieIds])
      .select('id', 'duration_minutes', 'status', 'format', 'archived_at');
    const dbMovieMap = new Map(dbMoviesRows.map((m) => [m.id, m]));
    if (!apply) {
      // In dry-run, only supply planned metadata for B-12 movies not yet in DB; existing DB movies use real DB values
      for (const plannedMovie of [...LEGACY_UPGRADED_MOVIES, ...B12_NEW_MOVIES]) {
        if (!dbMovieMap.has(plannedMovie.id)) {
          dbMovieMap.set(plannedMovie.id, {
            id: plannedMovie.id,
            duration_minutes: plannedMovie.duration_minutes,
            status: plannedMovie.status,
            format: plannedMovie.format,
          });
        }
      }
    }

    const dbSeatsRows = await conn('seats').whereIn('room_id', sortedRoomIds).select('id', 'room_id');
    const seatsByRoom = new Map();
    for (const seat of dbSeatsRows) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }
    if (!apply) {
      for (const seat of seatsToSeed) {
        if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
        seatsByRoom.get(seat.room_id).push(seat.id);
      }
    }

    const emptyExistingRooms = sortedRoomIds.filter(
      (roomId) => preExistingRooms.has(roomId) && (seatsByRoom.get(roomId)?.length || 0) === 0,
    );

    const { referenceDate: resolvedDate, skipSchedule } = await resolveUpgradeReferenceDate(
      conn,
      referenceDate,
      sortedRoomIds,
      clockNow,
    );
    let showtimesToInsert = [];
    let pricesByShowtimeId = new Map();
    let conflicts = [];
    let skippedPast = 0;
    let skippedInactiveOrMissingMovie = 0;
    let skippedMissingRoomOrSeats = 0;
    let skippedExistingShowtimes = 0;
    let skippedOverlapShowtimes = 0;

    if (!skipSchedule) {
      const { showtimes: rawCandidates } = buildScheduleOccurrences({
        referenceDate: resolvedDate,
        days: 10,
        includeHistoricalAndDraft: true,
      });

      const prepared = prepareScheduleCandidates({
        rawCandidates,
        movieMap: dbMovieMap,
        activeRoomIds,
        seatsByRoom,
        roomSpecById,
        nowMs,
        allowHistoricalCompleted: true,
      });
      pricesByShowtimeId = prepared.pricesByShowtimeId;
      skippedPast = prepared.skippedPast;
      skippedInactiveOrMissingMovie = prepared.skippedInactiveOrMissingMovie;
      skippedMissingRoomOrSeats = prepared.skippedMissingRoomOrSeats;

      // Include ALL existing showtime rows (including cancelled) so cancelled IDs are never re-targeted
      const existingRoomShowtimes = await conn('showtimes')
        .whereIn('room_id', sortedRoomIds)
        .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes', 'status');

      const filtered = filterNonOverlappingOccurrences(prepared.validCandidates, existingRoomShowtimes);
      showtimesToInsert = filtered.toInsert;
      conflicts = filtered.overlaps;
      skippedExistingShowtimes = filtered.skippedExisting;
      skippedOverlapShowtimes = filtered.skippedOverlap;
    }

    const buildScheduleChildren = (list) => {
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

    const plannedChildren = buildScheduleChildren(showtimesToInsert);

    const planned = {
      legacyMovies: legacyPlan.missing.length,
      newMovies: newMovieIds.length - preExistingNewMovies.size,
      cinemas: B12_CINEMAS.length - preExistingCinemas.size,
      rooms: B12_ROOMS.length - preExistingRooms.size,
      seats: seatsToSeed.length,
      combos: B12_COMBOS.length - preExistingCombos.size,
      showtimes: showtimesToInsert.length,
      prices: plannedChildren.prices.length,
      showtimeSeats: plannedChildren.showtimeSeats.length,
    };

    let actualUpdated = legacyPlan.toUpdate.map((u) => ({ id: u.id, fields: Object.keys(u.patch) }));
    const casSkippedMap = new Map();
    let insertedShowtimesCount = 0;
    let insertedPricesCount = 0;
    let insertedShowtimeSeatsCount = 0;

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
        const insertedShowtimeRows = await insertChunkedIgnore(conn, 'showtimes', showtimesToInsert, 'id', 'id');
        const actuallyInsertedIds = new Set(insertedShowtimeRows.map((r) => r.id));
        const insertedShowtimeList = showtimesToInsert.filter((s) => actuallyInsertedIds.has(s.id));
        insertedShowtimesCount = insertedShowtimeList.length;

        if (insertedShowtimeList.length > 0) {
          const { prices: actualPrices, showtimeSeats: actualSeats } = buildScheduleChildren(insertedShowtimeList);
          insertedPricesCount = (
            await insertChunkedIgnore(conn, 'prices', actualPrices, ['showtime_id', 'seat_type'], 'id')
          ).length;
          insertedShowtimeSeatsCount = (
            await insertChunkedIgnore(conn, 'showtime_seats', actualSeats, ['showtime_id', 'seat_id'], 'id')
          ).length;
        }
      }
    }

    const inserted = apply
      ? {
        legacyMovies: insertedLegacyCount,
        newMovies: insertedNewMoviesCount,
        cinemas: insertedCinemasCount,
        rooms: insertedRoomsCount,
        seats: insertedSeatsCount,
        combos: insertedCombosCount,
        showtimes: insertedShowtimesCount,
        prices: insertedPricesCount,
        showtimeSeats: insertedShowtimeSeatsCount,
      }
      : {
        legacyMovies: 0,
        newMovies: 0,
        cinemas: 0,
        rooms: 0,
        seats: 0,
        combos: 0,
        showtimes: 0,
        prices: 0,
        showtimeSeats: 0,
      };

    return {
      ...(media && { media }),
      datasetVersion: RETROSPECTIVE_VERSION,
      mode: apply ? 'apply' : 'dry-run',
      referenceDate: resolvedDate,
      planned,
      inserted,
      skipped: {
        existingNewMovies: preExistingNewMovies.size,
        existingCinemas: preExistingCinemas.size,
        existingRooms: preExistingRooms.size,
        seatsSkippedExistingRooms: B12_SEATS.length - seatsToSeed.length,
        emptyExistingRooms,
        existingCombos: preExistingCombos.size,
        pastShowtimes: skippedPast,
        ineligibleShowtimes: skippedInactiveOrMissingMovie,
        missingRoomOrSeatsShowtimes: skippedMissingRoomOrSeats,
        existingShowtimes: skippedExistingShowtimes,
        overlapShowtimes: skippedOverlapShowtimes,
      },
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
  let fromB12 = false;
  for (const arg of args) {
    if (arg === '--apply') apply = true;
    else if (arg === '--from-b12') fromB12 = true;
    else if (arg === '--confirm') confirm = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg.startsWith('--reference-date=')) referenceDate = arg.slice('--reference-date='.length);
    else throw safeCliError(`Unknown CLI option: ${arg}`);
  }
  return { apply, confirm, referenceDate, fromB12 };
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
