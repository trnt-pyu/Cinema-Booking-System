'use strict';

// B-12 (#168) idempotent demo catalog seed:
// 19 new movies (24 quality total with 01_movie_catalog.cjs), 4 fictional CineNova cinemas,
// 8 rooms, 448 seats (32 bidirectional couple pairs), 104 non-overlapping showtimes (96 on_sale,
// 4 draft, 4 completed), 312 VND price rows, full showtime_seats inventory, and 6 new combos.
// Never inserts users/credentials, never writes Payment/Notification tables, never overwrites existing rows,
// never restores edited/unpaired seats, and locks target rooms before schedule checks.

const {
  B12_NEW_MOVIES,
  MODERN_NEW_IDS,
  lockCatalogMaintenance,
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
} = require('../b12-dataset.cjs');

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

async function resolveSeedReferenceDate(trx, sortedRoomIds) {
  const explicit = process.env.B12_DEMO_REFERENCE_DATE;
  if (explicit !== undefined && explicit !== '') {
    if (!isValidDateString(explicit)) {
      throw new Error('Invalid B12_DEMO_REFERENCE_DATE (expected YYYY-MM-DD)');
    }
    return { referenceDate: explicit, skipSchedule: false };
  }

  // If ANY showtime already exists in B-12 rooms, skip schedule re-seeding completely on rerun.
  // This guarantees SHA-256 snapshot invariance across midnight, aging showtimes (started/completed),
  // and Admin-added early showtimes. Use scripts/b12-refresh-schedule.mjs for controlled future additions.
  const existing = await trx('showtimes')
    .whereIn('room_id', sortedRoomIds)
    .first('id');

  if (existing) {
    return { referenceDate: null, skipSchedule: true };
  }

  return { referenceDate: resolveVietnamToday(), skipSchedule: false };
}

exports.seed = async function seedB12DemoDataset(knex) {
  const run = async (trx) => {
    await lockCatalogMaintenance(trx);
    // Existing B12 rooms require the controlled upgrade and schedule refresh.
    // A normal restart must not mix two catalogs or move an existing screening.
    // Never resurrect the retrospective catalogue after a modern import, even if a modern title is archived.
    if (await trx('movies').whereIn('id', MODERN_NEW_IDS).first('id')) return;
    const previousIds = require('../b12-original-media.json').slice(5).map(movie => movie.id);
    if (await trx('movies').whereIn('id', previousIds).whereNull('archived_at').first('id')) return;

    // 1. Movies (19 retrospective titles; 5 legacy upgraded in 01_movie_catalog.cjs)
    await insertChunkedIgnore(trx, 'movies', B12_NEW_MOVIES.map(toMovieRow), 'id', 'id');

    // 2. Cinemas (4 fictional CineNova clusters)
    await insertChunkedIgnore(
      trx,
      'cinemas',
      B12_CINEMAS.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      'id',
      'id',
    );

    // 3. Rooms (8 rooms) — capture ONLY rooms newly created in THIS seed run before locking
    const newlyCreatedRoomRows = await insertChunkedIgnore(
      trx,
      'rooms',
      B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name })),
      'id',
      'id',
    );
    const newlyCreatedRoomIds = new Set(newlyCreatedRoomRows.map((r) => r.id));

    // Lock B-12 rooms in deterministic ID order to serialize against concurrent Admin room/showtime edits
    const sortedRoomIds = B12_ROOMS.map((r) => r.id).sort();
    const lockedRooms = await trx('rooms')
      .whereIn('id', sortedRoomIds)
      .orderBy('id', 'asc')
      .forUpdate()
      .select('id');
    const activeRoomIds = new Set(lockedRooms.map((r) => r.id));

    // 4. Seats — only provision layout for newly created rooms; never restore seats into pre-existing rooms
    // (even if Admin deleted 100% of seats in an existing B-12 room).
    const seatsToSeed = B12_SEATS.filter((s) => newlyCreatedRoomIds.has(s.room_id));

    if (seatsToSeed.length > 0) {
      await insertChunkedIgnore(
        trx,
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

      for (const seat of seatsToSeed) {
        if (seat.couple_pair_id) {
          await trx('seats')
            .where({ id: seat.id, seat_type: 'couple' })
            .whereNull('couple_pair_id')
            .update({ couple_pair_id: seat.couple_pair_id });
        }
      }
    }

    // 5. Products / Combos (6 new active combos -> 8 active total with 00_demo_catalog.cjs)
    await insertChunkedIgnore(
      trx,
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
    );

    // 6. Showtimes, VND prices, and full showtime_seats inventory
    const { referenceDate, skipSchedule } = await resolveSeedReferenceDate(trx, sortedRoomIds);
    if (skipSchedule) {
      return;
    }

    const { showtimes: rawCandidates } = buildScheduleOccurrences({
      referenceDate,
      days: 10,
      includeHistoricalAndDraft: true,
    });

    // Align ends_at, prices & eligibility against actual DB movie metadata and actual DB room seats
    const dbMovies = await trx('movies')
      .whereIn('id', [...new Set(rawCandidates.map((s) => s.movie_id))])
      .orderBy('id').forShare().select('id', 'duration_minutes', 'status', 'format', 'archived_at');
    const movieMap = new Map(dbMovies.map((m) => [m.id, m]));

    const dbSeats = await trx('seats').whereIn('room_id', sortedRoomIds).select('id', 'room_id');
    const seatsByRoom = new Map();
    for (const seat of dbSeats) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }

    const { validCandidates, pricesByShowtimeId } = prepareScheduleCandidates({
      rawCandidates,
      movieMap,
      activeRoomIds,
      seatsByRoom,
      nowMs: Date.now(),
      allowHistoricalCompleted: true,
    });

    // Fetch ALL showtimes (including cancelled) so cancelled IDs are never re-targeted while remaining non-blocking for overlaps
    const existingRoomShowtimes = await trx('showtimes')
      .whereIn('room_id', sortedRoomIds)
      .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes', 'status');

    const { toInsert: showtimes } = filterNonOverlappingOccurrences(validCandidates, existingRoomShowtimes);
    if (showtimes.length === 0) {
      return;
    }

    const insertedShowtimeRows = await insertChunkedIgnore(trx, 'showtimes', showtimes, 'id', 'id');
    const actuallyInsertedIds = new Set(insertedShowtimeRows.map((r) => r.id));
    const insertedShowtimes = showtimes.filter((s) => actuallyInsertedIds.has(s.id));
    if (insertedShowtimes.length === 0) {
      return;
    }

    const prices = [];
    const showtimeSeats = [];
    for (const showtime of insertedShowtimes) {
      prices.push(...(pricesByShowtimeId.get(showtime.id) || []));
      const roomSeatIds = seatsByRoom.get(showtime.room_id) || [];
      for (const seatId of roomSeatIds) {
        showtimeSeats.push({
          showtime_id: showtime.id,
          seat_id: seatId,
          status: 'available',
        });
      }
    }
    await insertChunkedIgnore(trx, 'prices', prices, ['showtime_id', 'seat_type'], 'id');
    await insertChunkedIgnore(trx, 'showtime_seats', showtimeSeats, ['showtime_id', 'seat_id'], 'id');
  };

  if (typeof knex?.transaction === 'function') {
    await knex.transaction(run);
  } else {
    await run(knex);
  }
};
