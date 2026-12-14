'use strict';

// B-12 (#168) idempotent demo catalog seed:
// 19 new movies (24 quality total with 01_movie_catalog.cjs), 4 fictional CineNova cinemas,
// 8 rooms, 448 seats (32 bidirectional couple pairs), 104 non-overlapping showtimes (96 on_sale,
// 4 draft, 4 completed), 312 VND price rows, full showtime_seats inventory, and 6 new combos.
// Never inserts users/credentials, never writes Payment/Notification tables, never overwrites existing rows,
// never restores edited/unpaired seats, and locks target rooms before schedule checks.

const {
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
} = require('../b12-dataset.cjs');

const CHUNK_SIZE = 500;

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

async function insertChunkedIgnore(trx, table, rows, conflictColumns) {
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    if (chunk.length > 0) {
      await trx(table).insert(chunk).onConflict(conflictColumns).ignore();
    }
  }
}

exports.seed = async function seedB12DemoDataset(knex) {
  const run = async (trx) => {
    // 1. Movies (19 new fictional movies; 5 legacy upgraded in 01_movie_catalog.cjs)
    await insertChunkedIgnore(trx, 'movies', B12_NEW_MOVIES.map(toMovieRow), 'id');

    // 2. Cinemas (4 fictional CineNova clusters)
    await insertChunkedIgnore(
      trx,
      'cinemas',
      B12_CINEMAS.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      'id',
    );

    // 3. Rooms (8 rooms)
    await insertChunkedIgnore(
      trx,
      'rooms',
      B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name })),
      'id',
    );

    // Lock B-12 rooms in deterministic ID order to serialize against concurrent Admin room/showtime edits
    const sortedRoomIds = B12_ROOMS.map((r) => r.id).sort();
    await trx('rooms')
      .whereIn('id', sortedRoomIds)
      .orderBy('id', 'asc')
      .forUpdate()
      .select('id');

    // 4. Seats — only seed rooms that currently have 0 seats so Admin edits/deletions/unpairings are never restored
    const roomsWithSeats = new Set(
      (await trx('seats').whereIn('room_id', sortedRoomIds).distinct('room_id').select('room_id'))
        .map((r) => r.room_id),
    );
    const seatsToSeed = B12_SEATS.filter((s) => !roomsWithSeats.has(s.room_id));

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
    );

    // 6. Showtimes, VND prices, and full showtime_seats inventory
    const { referenceDate, skipSchedule } = await resolveSeedReferenceDate(trx, sortedRoomIds);
    if (skipSchedule) {
      return;
    }

    const { showtimes: rawCandidates, prices: candidatePrices } = buildScheduleOccurrences({
      referenceDate,
      days: 10,
      includeHistoricalAndDraft: true,
    });

    // Align ends_at & eligibility against actual DB movie metadata and actual DB room seats
    const dbMovies = await trx('movies')
      .whereIn('id', [...new Set(rawCandidates.map((s) => s.movie_id))])
      .select('id', 'duration_minutes', 'status');
    const movieMap = new Map(dbMovies.map((m) => [m.id, m]));

    const dbSeats = await trx('seats').whereIn('room_id', sortedRoomIds).select('id', 'room_id');
    const seatsByRoom = new Map();
    for (const seat of dbSeats) {
      if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
      seatsByRoom.get(seat.room_id).push(seat.id);
    }

    const adjustedCandidates = [];
    for (const cand of rawCandidates) {
      const movie = movieMap.get(cand.movie_id);
      if (!movie || (seatsByRoom.get(cand.room_id)?.length || 0) === 0) continue;
      if (cand.status === 'on_sale' && movie.status !== 'now_showing') continue;
      if (cand.status === 'draft' && movie.status !== 'coming_soon') continue;
      const startMs = Date.parse(cand.starts_at);
      adjustedCandidates.push({
        ...cand,
        ends_at: formatVietnamIsoFromMs(startMs + Number(movie.duration_minutes) * 60_000),
      });
    }

    const existingRoomShowtimes = await trx('showtimes')
      .whereIn('room_id', sortedRoomIds)
      .whereNot('status', 'cancelled')
      .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes');

    const { toInsert: showtimes } = filterNonOverlappingOccurrences(adjustedCandidates, existingRoomShowtimes);
    if (showtimes.length === 0) {
      return;
    }

    const showtimeIdSet = new Set(showtimes.map((s) => s.id));
    const prices = candidatePrices.filter((p) => showtimeIdSet.has(p.showtime_id));

    await insertChunkedIgnore(trx, 'showtimes', showtimes, 'id');
    await insertChunkedIgnore(trx, 'prices', prices, ['showtime_id', 'seat_type']);

    const showtimeSeats = [];
    for (const showtime of showtimes) {
      const roomSeatIds = seatsByRoom.get(showtime.room_id) || [];
      for (const seatId of roomSeatIds) {
        showtimeSeats.push({
          showtime_id: showtime.id,
          seat_id: seatId,
          status: 'available',
        });
      }
    }
    await insertChunkedIgnore(trx, 'showtime_seats', showtimeSeats, ['showtime_id', 'seat_id']);
  };

  if (typeof knex?.transaction === 'function') {
    await knex.transaction(run);
  } else {
    await run(knex);
  }
};
