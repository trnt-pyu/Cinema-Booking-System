'use strict';

// B-12 (#168) idempotent demo catalog seed:
// 19 new movies (24 quality total with 01_movie_catalog.cjs), 4 fictional CineNova cinemas,
// 8 rooms, 448 seats (32 bidirectional couple pairs), 104 non-overlapping showtimes (96 on_sale,
// 4 draft, 4 completed), 312 VND price rows, full showtime_seats inventory, and 6 new combos.
// Never inserts users/credentials, never writes Payment/Notification tables, never overwrites existing rows.

const {
  B12_NEW_MOVIES,
  B12_CINEMAS,
  B12_ROOMS,
  B12_SEATS,
  B12_COMBOS,
  buildScheduleOccurrences,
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

async function resolveSeedReferenceDate(knex, roomIds) {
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
  const existing = await knex('showtimes')
    .whereIn('room_id', roomIds)
    .first('id');

  if (existing) {
    return { referenceDate: null, skipSchedule: true };
  }

  return { referenceDate: resolveVietnamToday(), skipSchedule: false };
}

function intervalsOverlap(aStartMs, aEndWithBufferMs, bStartMs, bEndWithBufferMs) {
  return aStartMs < bEndWithBufferMs && bStartMs < aEndWithBufferMs;
}

function filterNonOverlappingShowtimes(candidates, existingShowtimes) {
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
  for (const candidate of candidates) {
    if (existingIds.has(candidate.id)) continue;
    const startMs = Date.parse(candidate.starts_at);
    const endMs = Date.parse(candidate.ends_at);
    const bufferMs = Number(candidate.cleaning_buffer_minutes ?? 15) * 60_000;
    const roomSlots = byRoom.get(candidate.room_id) || [];
    if (roomSlots.some((slot) => intervalsOverlap(startMs, endMs + bufferMs, slot.startMs, slot.endWithBufferMs))) {
      continue;
    }
    toInsert.push(candidate);
    if (!byRoom.has(candidate.room_id)) byRoom.set(candidate.room_id, []);
    byRoom.get(candidate.room_id).push({ startMs, endWithBufferMs: endMs + bufferMs });
    existingIds.add(candidate.id);
  }
  return toInsert;
}

async function insertChunkedIgnore(knex, table, rows, conflictColumns) {
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    if (chunk.length > 0) {
      await knex(table).insert(chunk).onConflict(conflictColumns).ignore();
    }
  }
}

exports.seed = async function seedB12DemoDataset(knex) {
  // 1. Movies (19 new fictional movies; 5 legacy upgraded in 01_movie_catalog.cjs)
  await insertChunkedIgnore(knex, 'movies', B12_NEW_MOVIES.map(toMovieRow), 'id');

  // 2. Cinemas (4 fictional CineNova clusters)
  await insertChunkedIgnore(
    knex,
    'cinemas',
    B12_CINEMAS.map((c) => ({ id: c.id, name: c.name, address: c.address })),
    'id',
  );

  // 3. Rooms (8 rooms)
  await insertChunkedIgnore(
    knex,
    'rooms',
    B12_ROOMS.map((r) => ({ id: r.id, cinema_id: r.cinema_id, name: r.name })),
    'id',
  );

  // 4. Seats (448 positions) — two-phase insert for self-referential couple_pair_id FK safety
  await insertChunkedIgnore(
    knex,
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
      await knex('seats')
        .where({ id: seat.id })
        .whereNull('couple_pair_id')
        .update({ couple_pair_id: seat.couple_pair_id });
    }
  }

  // 5. Products / Combos (6 new active combos -> 8 active total with 00_demo_catalog.cjs)
  await insertChunkedIgnore(
    knex,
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
  const roomIds = B12_ROOMS.map((r) => r.id);
  const { referenceDate, skipSchedule } = await resolveSeedReferenceDate(knex, roomIds);
  if (skipSchedule) {
    return;
  }

  const { showtimes: candidates, prices: candidatePrices } = buildScheduleOccurrences({
    referenceDate,
    days: 10,
    includeHistoricalAndDraft: true,
  });

  const existingRoomShowtimes = await knex('showtimes')
    .whereIn('room_id', roomIds)
    .whereNot('status', 'cancelled')
    .select('id', 'room_id', 'starts_at', 'ends_at', 'cleaning_buffer_minutes');

  const showtimes = filterNonOverlappingShowtimes(candidates, existingRoomShowtimes);
  if (showtimes.length === 0) {
    return;
  }

  const showtimeIdSet = new Set(showtimes.map((s) => s.id));
  const prices = candidatePrices.filter((p) => showtimeIdSet.has(p.showtime_id));

  await insertChunkedIgnore(knex, 'showtimes', showtimes, 'id');
  await insertChunkedIgnore(knex, 'prices', prices, ['showtime_id', 'seat_type']);

  const seatsByRoom = new Map();
  for (const seat of B12_SEATS) {
    if (!seatsByRoom.has(seat.room_id)) seatsByRoom.set(seat.room_id, []);
    seatsByRoom.get(seat.room_id).push(seat.id);
  }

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
  await insertChunkedIgnore(knex, 'showtime_seats', showtimeSeats, ['showtime_id', 'seat_id']);
};
