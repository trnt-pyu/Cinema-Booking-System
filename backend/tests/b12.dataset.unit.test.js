import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { createMovieSchemas } from '../../shared/validation/movie.js';
import { createCinemaSchemas } from '../../shared/validation/cinema.js';
import { createPriceSchemas } from '../../shared/validation/price.js';
import { createProductSchemas } from '../../shared/validation/product.js';
import { replaceSeatsSchema } from '../src/modules/cinema/cinema.schema.js';

const require = createRequire(import.meta.url);
const dataset = require('../db/b12-dataset.cjs');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('B-12 deterministic demo dataset invariants', () => {
  it('exposes dataset version and 24 rich movies (14 now_showing, 7 coming_soon, 3 ended)', () => {
    expect(dataset.DATASET_VERSION).toBe('2026.12-s08.2');
    expect(dataset.RETROSPECTIVE_VERSION).toBe('2026.12-s08.1');
    expect(dataset.CLEANING_BUFFER_MINUTES).toBe(15);
    expect(dataset.LEGACY_UPGRADED_MOVIES).toHaveLength(5);
    expect(dataset.B12_NEW_MOVIES).toHaveLength(19);
    expect(dataset.ALL_B12_QUALITY_MOVIES).toHaveLength(24);

    const byStatus = dataset.ALL_B12_QUALITY_MOVIES.reduce((acc, movie) => {
      acc[movie.status] = (acc[movie.status] || 0) + 1;
      return acc;
    }, {});
    expect(byStatus.now_showing).toBe(14);
    expect(byStatus.coming_soon).toBe(7);
    expect(byStatus.ended).toBe(3);

    const ids = dataset.ALL_B12_QUALITY_MOVIES.map((m) => m.id);
    expect(new Set(ids).size).toBe(24);
    for (const id of ids) {
      expect(id).toMatch(UUID_RE);
    }
    expect(ids).not.toContain('cccccccc-cccc-4ccc-cccc-cccccccccccc');
  });

  it('covers >= 5 genre groups, all formats (2D/3D/IMAX), and passes shared movie validation with zero placeholder media', () => {
    const { createMovieSchema } = createMovieSchemas(z);
    const genres = new Set();
    const formats = new Set();
    const posterPaths = new Set();

    for (const m of dataset.ALL_B12_QUALITY_MOVIES) {
      const parsed = createMovieSchema.safeParse({
        title: m.title,
        durationMinutes: m.duration_minutes,
        posterUrl: m.poster_url,
        description: m.description,
        genre: m.genre,
        director: m.director,
        cast: m.cast,
        releaseDate: m.release_date,
        rating: m.rating,
        format: m.format,
        language: m.language,
        trailerUrl: m.trailer_url,
        status: m.status,
      });
      expect(parsed.success, `movie ${m.title}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      expect(m.description.length).toBeGreaterThanOrEqual(40);
      expect(m.director.length).toBeGreaterThanOrEqual(2);
      expect(m.cast.length).toBeGreaterThanOrEqual(5);
      expect(m.poster_url).toMatch(/^\/posters\/(?:b12-movie-0[1-5]\.svg|s08-(?:bunny|[6-9]|1\d|2[0-4])\.(?:jpg|png))$/);
      expect(m.poster_url).not.toMatch(/unsplash|placeholder/i);
      expect(m.trailer_url).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/);
      expect(m.trailer_url).not.toMatch(/demo_/i);
      posterPaths.add(m.poster_url);
      m.genre.split(',').map((g) => g.trim()).forEach((g) => genres.add(g));
      formats.add(m.format);
    }

    expect(posterPaths.size).toBe(24);
    expect(genres.size).toBeGreaterThanOrEqual(5);
    expect([...formats].sort()).toEqual(['2D', '3D', 'IMAX']);
  });

  it('defines 4 fictional Vietnamese cinemas, 8 rooms, and 448 seats passing replaceSeatsSchema with valid couple pairs', () => {
    const { createCinemaSchema, createRoomSchema } = createCinemaSchemas(z);
    expect(dataset.B12_CINEMAS).toHaveLength(4);
    expect(dataset.B12_ROOMS).toHaveLength(8);
    expect(dataset.B12_SEATS).toHaveLength(448);

    const cinemaNames = new Set();
    for (const c of dataset.B12_CINEMAS) {
      expect(c.id).toMatch(UUID_RE);
      expect(createCinemaSchema.safeParse({ name: c.name, address: c.address }).success).toBe(true);
      expect(c.name).not.toMatch(/CGV|Lotte|BHD|Galaxy|Beta|Mega GS/i);
      cinemaNames.add(c.name);
    }
    expect(cinemaNames.size).toBe(4);

    let totalCouplePairs = 0;
    for (const r of dataset.B12_ROOMS) {
      expect(r.id).toMatch(UUID_RE);
      expect(createRoomSchema.safeParse({ name: r.name }).success).toBe(true);
      const roomSeats = dataset.B12_SEATS.filter((s) => s.room_id === r.id);
      expect(roomSeats.length).toBeGreaterThanOrEqual(40);
      expect(roomSeats.length).toBeLessThanOrEqual(80);

      const coupleSeats = roomSeats.filter((s) => s.seat_type === 'couple');
      expect(coupleSeats.length).toBeGreaterThanOrEqual(4);
      expect(coupleSeats.length % 2).toBe(0);
      totalCouplePairs += coupleSeats.length / 2;

      const parsed = replaceSeatsSchema.safeParse({
        seats: roomSeats.map((s) => ({
          id: s.id,
          rowLabel: s.row_label,
          seatNumber: s.seat_number,
          seatType: s.seat_type,
          ...(s.couple_pair_id ? { couplePairId: s.couple_pair_id } : {}),
        })),
      });
      expect(parsed.success, `room ${r.name}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
    }
    expect(totalCouplePairs).toBe(32);
  });

  it('generates 104 deterministic non-overlapping showtimes (96 on_sale, 4 draft, 4 completed) with 3 VND prices each', () => {
    const { priceItemSchema } = createPriceSchemas(z);
    const run1 = dataset.buildScheduleOccurrences({ referenceDate: '2026-12-14', days: 10 });
    const run2 = dataset.buildScheduleOccurrences({ referenceDate: '2026-12-14', days: 10 });
    expect(run1).toEqual(run2);
    expect(run1.referenceDate).toBe('2026-12-14');
    expect(run1.showtimes).toHaveLength(104);

    const onSale = run1.showtimes.filter((s) => s.status === 'on_sale');
    const draft = run1.showtimes.filter((s) => s.status === 'draft');
    const completed = run1.showtimes.filter((s) => s.status === 'completed');
    expect(onSale).toHaveLength(96);
    expect(draft).toHaveLength(4);
    expect(completed).toHaveLength(4);

    // Every now_showing movie has >= 2 future on_sale showtimes; coming_soon/ended have 0 on_sale
    const movieById = new Map(dataset.ALL_B12_QUALITY_MOVIES.map((m) => [m.id, m]));
    const roomById = new Map(dataset.B12_ROOMS.map((r) => [r.id, r]));

    for (const m of dataset.ALL_B12_QUALITY_MOVIES) {
      const count = onSale.filter((s) => s.movie_id === m.id).length;
      if (m.status === 'now_showing') expect(count, m.title).toBeGreaterThanOrEqual(2);
      else expect(count, m.title).toBe(0);
    }

    // Every cinema and every room has future on_sale showtimes
    const cinemasWithOnSale = new Set(onSale.map((s) => roomById.get(s.room_id).cinema_id));
    expect(cinemasWithOnSale.size).toBe(4);
    const roomsWithOnSale = new Set(onSale.map((s) => s.room_id));
    expect(roomsWithOnSale.size).toBe(8);

    // Zero room overlaps respecting duration + 15m cleaning buffer, and valid format compatibility
    const byRoom = new Map();
    for (const s of run1.showtimes) {
      expect(s.id).toMatch(UUID_RE);
      expect(s.starts_at).toMatch(/\+07:00$/);
      expect(s.ends_at).toMatch(/\+07:00$/);
      const movie = movieById.get(s.movie_id);
      const room = roomById.get(s.room_id);
      expect(room.supportedFormats).toContain(movie.format);
      const startMs = Date.parse(s.starts_at);
      const endMs = Date.parse(s.ends_at);
      expect(endMs - startMs).toBe(movie.duration_minutes * 60_000);
      expect(s.cleaning_buffer_minutes).toBe(15);

      if (!byRoom.has(s.room_id)) byRoom.set(s.room_id, []);
      byRoom.get(s.room_id).push({ startMs, endMs, bufferMs: s.cleaning_buffer_minutes * 60_000, id: s.id });
    }

    for (const [roomId, list] of byRoom.entries()) {
      list.sort((a, b) => a.startMs - b.startMs);
      for (let i = 1; i < list.length; i += 1) {
        expect(list[i].startMs, `overlap in room ${roomId}`)
          .toBeGreaterThanOrEqual(list[i - 1].endMs + list[i - 1].bufferMs);
      }
    }

    // All 3 seat types priced per showtime with standard < vip < couple
    expect(run1.prices).toHaveLength(run1.showtimes.length * 3);
    for (const s of run1.showtimes) {
      const sp = run1.prices.filter((p) => p.showtime_id === s.id);
      expect(sp.map((p) => p.seat_type).sort()).toEqual(['couple', 'standard', 'vip']);
      const map = Object.fromEntries(sp.map((p) => [p.seat_type, p.amount_vnd]));
      for (const p of sp) {
        expect(priceItemSchema.safeParse({ seatType: p.seat_type, amountVnd: p.amount_vnd }).success).toBe(true);
      }
      expect(map.standard).toBeLessThan(map.vip);
      expect(map.vip).toBeLessThan(map.couple);
    }
  });

  it('supports schedule refresh window without draft/completed records and rejects invalid reference dates', () => {
    const refreshOnly = dataset.buildScheduleOccurrences({
      referenceDate: '2026-12-25',
      days: 3,
      includeHistoricalAndDraft: false,
    });
    expect(refreshOnly.showtimes.every((s) => s.status === 'on_sale')).toBe(true);
    expect(refreshOnly.showtimes.length).toBeGreaterThan(0);

    expect(() => dataset.buildScheduleOccurrences({ referenceDate: '2026-02-30', days: 3 })).toThrow();
    expect(() => dataset.buildScheduleOccurrences({ referenceDate: 'not-a-date', days: 3 })).toThrow();
    expect(dataset.isValidDateString('2026-12-14')).toBe(true);
    expect(dataset.isValidDateString('2026-02-30')).toBe(false);
    expect(dataset.resolveVietnamToday(new Date('2026-12-13T18:00:00Z'))).toBe('2026-12-14');
  });

  it('defines 6 valid B-12 combos matching shared product validation and 5 legacy v1 fingerprints', () => {
    const { createProductSchema } = createProductSchemas(z);
    expect(dataset.B12_COMBOS).toHaveLength(6);
    for (const combo of dataset.B12_COMBOS) {
      expect(combo.id).toMatch(UUID_RE);
      const parsed = createProductSchema.safeParse({
        name: combo.name,
        priceVnd: combo.price_vnd,
        description: combo.description,
        imageUrl: combo.image_url,
        isActive: combo.is_active,
      });
      expect(parsed.success, combo.name).toBe(true);
    }

    expect(Object.keys(dataset.LEGACY_V1_MOVIE_FINGERPRINTS)).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444',
      '55555555-5555-4555-8555-555555555555',
    ]);
  });
});
