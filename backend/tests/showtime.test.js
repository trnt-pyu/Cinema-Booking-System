import { setTimeout as delay } from 'node:timers/promises';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  listShowtimesQuerySchema,
  showtimeIdParamSchema,
  createShowtimeSchema,
  updateShowtimeSchema,
  updateShowtimeStatusSchema,
  createPriceSchema,
  updatePriceSchema,
} from '../src/modules/showtime/showtime.schema.js';
import { toShowtimeDto, toPriceDto } from '../src/modules/showtime/showtime.mapper.js';
import { ShowtimeService } from '../src/modules/showtime/showtime.service.js';
import { ShowtimeRepository } from '../src/modules/showtime/showtime.repository.js';
import { authTestDatabase, TEST_JWT_SECRET, bearer } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

const adminAuth = bearer({ role: 'admin' });

describe('Showtime & Price Schema Validation', () => {
  it('validates listShowtimesQuerySchema defaults', () => {
    const parsed = listShowtimesQuerySchema.parse({});
    expect(parsed.status).toBe('on_sale');

    const validFilter = listShowtimesQuerySchema.parse({
      cinemaId: '11111111-1111-4111-8111-111111111111',
      movieId: '22222222-2222-4222-8222-222222222222',
      date: '2026-11-20',
      status: 'draft',
    });
    expect(validFilter.status).toBe('draft');
    expect(validFilter.date).toBe('2026-11-20');

    const invalidDate = listShowtimesQuerySchema.safeParse({ date: '20-11-2026' });
    expect(invalidDate.success).toBe(false);
  });

  it('validates showtimeIdParamSchema', () => {
    const valid = showtimeIdParamSchema.safeParse({ id: '11111111-1111-4111-8111-111111111111' });
    expect(valid.success).toBe(true);
    const invalid = showtimeIdParamSchema.safeParse({ id: '123' });
    expect(invalid.success).toBe(false);
  });

  it('validates createShowtimeSchema constraints', () => {
    const valid = createShowtimeSchema.parse({
      movieId: '11111111-1111-4111-8111-111111111111',
      roomId: '22222222-2222-4222-8222-222222222222',
      startsAt: '2026-11-20T14:00:00+07:00',
      prices: [
        { seatType: 'standard', amountVnd: 85000 },
        { seatType: 'vip', amountVnd: 110000 },
      ],
    });
    expect(valid.cleaningBufferMinutes).toBe(15);
    expect(valid.status).toBe('draft');
    expect(valid.prices).toHaveLength(2);

    const negativePrice = createShowtimeSchema.safeParse({
      movieId: '11111111-1111-4111-8111-111111111111',
      roomId: '22222222-2222-4222-8222-222222222222',
      startsAt: '2026-11-20T14:00:00+07:00',
      prices: [{ seatType: 'standard', amountVnd: -5000 }],
    });
    expect(negativePrice.success).toBe(false);
  });

  it('validates updateShowtimeSchema & updateShowtimeStatusSchema', () => {
    const validUpdate = updateShowtimeSchema.parse({ startsAt: '2026-11-20T15:00:00Z' });
    expect(validUpdate.startsAt).toBe('2026-11-20T15:00:00Z');

    const validStatus = updateShowtimeStatusSchema.parse({ status: 'on_sale' });
    expect(validStatus.status).toBe('on_sale');

    const invalidStatus = updateShowtimeStatusSchema.safeParse({ status: 'unknown' });
    expect(invalidStatus.success).toBe(false);
  });

  it('validates createPriceSchema & updatePriceSchema', () => {
    const valid = createPriceSchema.parse({
      showtimeId: '11111111-1111-4111-8111-111111111111',
      seatType: 'couple',
      amountVnd: 160000,
    });
    expect(valid.amountVnd).toBe(160000);

    const updated = updatePriceSchema.parse({ amountVnd: 170000 });
    expect(updated.amountVnd).toBe(170000);
  });
});

describe('Showtime & Price Mappers', () => {
  it('maps showtime and prices to DTOs', () => {
    const showtimeRow = {
      id: 'st-01',
      movie_id: 'mv-01',
      movie_title: 'Mai',
      cinema_id: 'cn-01',
      cinema_name: 'CGV Vincom',
      room_id: 'rm-01',
      room_name: 'Cinema 1',
      starts_at: '2026-11-20T10:00:00.000Z',
      ends_at: '2026-11-20T12:11:00.000Z',
      cleaning_buffer_minutes: 15,
      status: 'on_sale',
    };

    const pricesRows = [
      { id: 'pr-01', showtime_id: 'st-01', seat_type: 'standard', amount_vnd: 90000 },
      { id: 'pr-02', showtime_id: 'st-01', seat_type: 'vip', amount_vnd: 120000 },
    ];

    const dto = toShowtimeDto(showtimeRow, pricesRows);
    expect(dto.id).toBe('st-01');
    expect(dto.movieTitle).toBe('Mai');
    expect(dto.roomName).toBe('Cinema 1');
    expect(dto.cleaningBufferMinutes).toBe(15);
    expect(dto.prices).toHaveLength(2);
    expect(dto.prices[0].amountVnd).toBe(90000);
  });

  it('maps price row to DTO', () => {
    const priceRow = {
      id: 'pr-01',
      showtime_id: 'st-01',
      seat_type: 'couple',
      amount_vnd: '180000',
    };
    const dto = toPriceDto(priceRow);
    expect(dto.id).toBe('pr-01');
    expect(dto.amountVnd).toBe(180000);
    expect(dto.seatType).toBe('couple');
  });
});

describe('ShowtimeService Domain Logic (Overlap Conflict & Creation)', () => {
  let mockRepo;
  let service;

  const movieId = '11111111-1111-4111-8111-111111111111';
  const roomId = '22222222-2222-4222-8222-222222222222';
  const existingShowtimeId = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    mockRepo = {
      movies: [
        { id: movieId, title: 'Mai', duration_minutes: 120 },
      ],
      rooms: [
        { id: roomId, name: 'Phòng 1', cinema_id: 'cn-01', cinema_name: 'CGV' },
      ],
      seats: [
        { id: 's-01', room_id: roomId, seat_type: 'standard' },
        { id: 's-02', room_id: roomId, seat_type: 'vip' },
      ],
      showtimes: [
        {
          id: existingShowtimeId,
          movie_id: movieId,
          room_id: roomId,
          movie_title: 'Mai',
          room_name: 'Phòng 1',
          cinema_id: 'cn-01',
          cinema_name: 'CGV',
          starts_at: new Date('2026-11-20T14:00:00+07:00'),
          ends_at: new Date('2026-11-20T16:00:00+07:00'),
          cleaning_buffer_minutes: 15,
          status: 'on_sale',
        },
      ],
      prices: [
        { id: 'p-01', showtime_id: existingShowtimeId, seat_type: 'standard', amount_vnd: 80000 },
      ],
      async findMany({ page = 1, limit = 100 } = {}) {
        const start = (page - 1) * limit;
        const rows = mockRepo.showtimes.slice(start, start + limit);
        const ids = new Set(rows.map((r) => r.id));
        const prices = mockRepo.prices.filter((p) => ids.has(p.showtime_id));
        return { rows, prices, total: mockRepo.showtimes.length };
      },
      async findById(id) {
        const row = mockRepo.showtimes.find((s) => s.id === id);
        if (!row) return null;
        const prices = mockRepo.prices.filter((p) => p.showtime_id === id);
        return { row, prices };
      },
      async findMovieById(id) {
        return mockRepo.movies.find((m) => m.id === id) || null;
      },
      async findRoomById(id) {
        return mockRepo.rooms.find((r) => r.id === id) || null;
      },
      async findSeatsByRoomId(id) {
        return mockRepo.seats.filter((s) => s.room_id === id);
      },
      async checkOverlap({ roomId: checkRoomId, startsAt, endsAt, bufferMinutes = 15, excludeId = null }) {
        const checkStart = new Date(startsAt).getTime();
        const checkEnd = new Date(endsAt).getTime();
        const checkBufferMs = bufferMinutes * 60 * 1000;

        for (const existing of mockRepo.showtimes) {
          if (existing.room_id !== checkRoomId) continue;
          if (excludeId && existing.id === excludeId) continue;

          const existStart = new Date(existing.starts_at).getTime();
          const existEnd = new Date(existing.ends_at).getTime();
          const existBufferMs = (existing.cleaning_buffer_minutes ?? 15) * 60 * 1000;

          // Conflict condition: S_new < E_exist + B_exist && E_new + B_new > S_exist
          const overlaps = checkStart < (existEnd + existBufferMs) && (checkEnd + checkBufferMs) > existStart;
          if (overlaps) {
            return existing;
          }
        }
        return null;
      },
      async createShowtimeWithSeatsAndPrices({ showtimeData, prices }) {
        const newShowtime = {
          id: '44444444-4444-4444-8444-444444444444',
          ...showtimeData,
        };
        mockRepo.showtimes.push(newShowtime);

        const createdPrices = (prices || []).map((p, idx) => ({
          id: `p-${idx + 10}`,
          showtime_id: newShowtime.id,
          seat_type: p.seatType,
          amount_vnd: p.amountVnd,
        }));
        mockRepo.prices.push(...createdPrices);

        return { row: newShowtime, prices: createdPrices };
      },
      async update(id, data) {
        const idx = mockRepo.showtimes.findIndex((s) => s.id === id);
        if (idx === -1) return null;
        mockRepo.showtimes[idx] = { ...mockRepo.showtimes[idx], ...data };
        return mockRepo.showtimes[idx];
      },
      async updateStatus(id, status) {
        const idx = mockRepo.showtimes.findIndex((s) => s.id === id);
        if (idx === -1) return null;
        mockRepo.showtimes[idx].status = status;
        return mockRepo.showtimes[idx];
      },
      async findPrices({ showtimeId } = {}) {
        if (showtimeId) return mockRepo.prices.filter((p) => p.showtime_id === showtimeId);
        return mockRepo.prices;
      },
      async findPriceById(id) {
        return mockRepo.prices.find((p) => p.id === id) || null;
      },
      async createPrice(data) {
        const p = { id: 'p-new', ...data };
        mockRepo.prices.push(p);
        return p;
      },
      async updatePrice(id, amountVnd) {
        const idx = mockRepo.prices.findIndex((p) => p.id === id);
        if (idx === -1) return null;
        mockRepo.prices[idx].amount_vnd = amountVnd;
        return mockRepo.prices[idx];
      },
    };

    service = new ShowtimeService(mockRepo);
  });

  it('throws 404 if movie or room does not exist when creating showtime', async () => {
    await expect(service.createShowtime({
      movieId: '00000000-0000-0000-0000-000000000000',
      roomId,
      startsAt: '2026-11-20T17:00:00+07:00',
    })).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });

    await expect(service.createShowtime({
      movieId,
      roomId: '00000000-0000-0000-0000-000000000000',
      startsAt: '2026-11-20T17:00:00+07:00',
    })).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });
  });

  it('rejects creating a showtime for an archived film, including drafts', async () => {
    mockRepo.movies[0].archived_at = new Date('2026-11-19T00:00:00Z');
    for (const status of ['draft', 'on_sale']) {
      await expect(service.createShowtime({
        movieId, roomId, startsAt: '2026-11-20T17:00:00+07:00', status,
      })).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });
    }
    expect(mockRepo.showtimes).toHaveLength(1);
  });

  it('rejects opening sales for an archived film but allows historical status progression', async () => {
    const row = mockRepo.showtimes[0];
    row.movie_archived_at = new Date('2026-11-19T00:00:00Z');
    row.status = 'draft';
    await expect(service.updateShowtimeStatus(existingShowtimeId, 'on_sale'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
    expect(row.status).toBe('draft');
    row.status = 'on_sale';
    expect((await service.updateShowtimeStatus(existingShowtimeId, 'started')).data.status).toBe('started');
    expect((await service.updateShowtimeStatus(existingShowtimeId, 'completed')).data.status).toBe('completed');
  });

  it('rejects assigning an archived film or replacing the identity of an archived screening', async () => {
    const archivedId = '99999999-9999-4999-8999-999999999999';
    mockRepo.movies.push({ id: archivedId, title: 'Archived film', duration_minutes: 100, archived_at: new Date() });
    await expect(service.updateShowtime(existingShowtimeId, { movieId: archivedId }))
      .rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });
    mockRepo.showtimes[0].movie_archived_at = new Date();
    await expect(service.updateShowtime(existingShowtimeId, { cleaningBufferMinutes: 20 }))
      .rejects.toMatchObject({ status: 404, code: 'RESOURCE_NOT_FOUND' });
    await expect(service.updateShowtime(existingShowtimeId, { movieId: archivedId }))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
    expect(mockRepo.showtimes[0].movie_id).toBe(movieId);
  });

  it('rejects conflicting showtime in same room within 15min cleaning buffer with 409 SHOWTIME_OVERLAP', async () => {
    // Existing showtime is 14:00 - 16:00 (+15m buffer -> 16:15).
    // Attempting 15:30 -> overlaps existing
    await expect(service.createShowtime({
      movieId,
      roomId,
      startsAt: '2026-11-20T15:30:00+07:00',
    })).rejects.toMatchObject({ code: 'SHOWTIME_OVERLAP', status: 409 });

    // Attempting 16:10 -> still inside the 15-minute cleaning buffer (16:00 + 15m = 16:15)
    await expect(service.createShowtime({
      movieId,
      roomId,
      startsAt: '2026-11-20T16:10:00+07:00',
    })).rejects.toMatchObject({ code: 'SHOWTIME_OVERLAP', status: 409 });
  });

  it('successfully creates showtime when scheduled after cleaning buffer (16:20)', async () => {
    // Existing ends at 16:00 (+15m buffer -> 16:15). 16:20 is clean!
    const result = await service.createShowtime({
      movieId,
      roomId,
      startsAt: '2026-11-20T16:20:00+07:00',
      prices: [
        { seatType: 'standard', amountVnd: 85000 },
        { seatType: 'vip', amountVnd: 110000 },
      ],
    });

    expect(result.data.movieTitle).toBe('Mai');
    expect(result.data.roomName).toBe('Phòng 1');
    expect(result.data.prices).toHaveLength(2);
    // starts 16:20 + 120min = 18:20
    const startObj = new Date(result.data.startsAt);
    const endObj = new Date(result.data.endsAt);
    expect(endObj.getTime() - startObj.getTime()).toBe(120 * 60 * 1000);
  });

  it('updates showtime status step-by-step and updates price', async () => {
    // existingShowtimeId starts as 'on_sale': must move on_sale -> started -> completed
    const startedRes = await service.updateShowtimeStatus(existingShowtimeId, 'started');
    expect(startedRes.data.status).toBe('started');

    const completedRes = await service.updateShowtimeStatus(existingShowtimeId, 'completed');
    expect(completedRes.data.status).toBe('completed');

    const priceRes = await service.updatePrice('p-01', { amountVnd: 95000 });
    expect(priceRes.data.amountVnd).toBe(95000);
  });

  it('enforces strict status transition flow draft -> on_sale -> started -> completed', async () => {
    // Create a draft showtime after buffer
    const created = await service.createShowtime({
      movieId,
      roomId,
      startsAt: '2026-11-20T17:00:00+07:00',
      status: 'draft',
    });
    const draftId = created.data.id;

    // Skipping steps from draft -> started or draft -> completed must fail with 422
    await expect(service.updateShowtimeStatus(draftId, 'started'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
    await expect(service.updateShowtimeStatus(draftId, 'completed'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
    // Repeating same status must fail
    await expect(service.updateShowtimeStatus(draftId, 'draft'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });

    // Valid step: draft -> on_sale
    const onSale = await service.updateShowtimeStatus(draftId, 'on_sale');
    expect(onSale.data.status).toBe('on_sale');

    // Skipping on_sale -> completed or going backwards on_sale -> draft must fail
    await expect(service.updateShowtimeStatus(draftId, 'completed'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
    await expect(service.updateShowtimeStatus(draftId, 'draft'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });

    // Valid steps: on_sale -> started -> completed
    await service.updateShowtimeStatus(draftId, 'started');
    await service.updateShowtimeStatus(draftId, 'completed');

    // Terminal state 'completed' cannot transition anywhere
    await expect(service.updateShowtimeStatus(draftId, 'started'))
      .rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
  });

  it('prevents double-booking when concurrent requests schedule overlapping showtimes in the same room', async () => {
    // Inject artificial async delay into checkOverlap & insert to expose race conditions if unserialized
    const origCheck = mockRepo.checkOverlap;
    const origCreate = mockRepo.createShowtimeWithSeatsAndPrices;
    mockRepo.checkOverlap = async (args) => {
      await delay(15);
      return origCheck(args);
    };
    mockRepo.createShowtimeWithSeatsAndPrices = async (args) => {
      await delay(15);
      return origCreate(args);
    };

    const results = await Promise.allSettled([
      service.createShowtime({
        movieId,
        roomId,
        startsAt: '2026-11-20T18:00:00+07:00',
      }),
      service.createShowtime({
        movieId,
        roomId,
        startsAt: '2026-11-20T18:30:00+07:00',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ code: 'SHOWTIME_OVERLAP', status: 409 });
  });

  it('validates movie and room existence on updateShowtime and blocks room change when on_sale or seats are held/sold', async () => {
    await expect(service.updateShowtime(existingShowtimeId, {
      movieId: '00000000-0000-0000-0000-000000000000',
    })).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });

    // existingShowtimeId is 'on_sale' => changing room must be rejected with 409 ROOM_CHANGE_NOT_ALLOWED
    await expect(service.updateShowtime(existingShowtimeId, {
      roomId: '00000000-0000-0000-0000-000000000000',
    })).rejects.toMatchObject({ code: 'ROOM_CHANGE_NOT_ALLOWED', status: 409 });

    // Draft showtime: unknown target room returns 404, active seats/bookings returns 409
    const draft = await service.createShowtime({
      movieId,
      roomId,
      startsAt: '2026-11-20T21:00:00+07:00',
      status: 'draft',
    });
    await expect(service.updateShowtime(draft.data.id, {
      roomId: '00000000-0000-0000-0000-000000000000',
    })).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });

    const room2Id = '77777777-7777-4777-8777-777777777777';
    mockRepo.rooms.push({ id: room2Id, name: 'Phòng 2', cinema_id: 'cn-01', cinema_name: 'CGV' });
    mockRepo.hasActiveSeatsOrBookings = async () => true;
    await expect(service.updateShowtime(draft.data.id, {
      roomId: room2Id,
    })).rejects.toMatchObject({ code: 'ROOM_CHANGE_NOT_ALLOWED', status: 409 });
  });
});

describe('Showtime & Pricing HTTP API (Integration via Supertest)', () => {
  let app;
  const movieId = '11111111-1111-4111-8111-111111111111';
  const roomId = '22222222-2222-4222-8222-222222222222';
  const showtimeId = '33333333-3333-4333-8333-333333333333';
  const priceId = '44444444-4444-4444-8444-444444444444';

  beforeEach(() => {
    const mockRepo = {
      showtimes: [
        {
          id: showtimeId,
          movie_id: movieId,
          room_id: roomId,
          movie_title: 'Mai',
          room_name: 'Phòng 1',
          cinema_id: 'cn-01',
          cinema_name: 'CGV Vincom',
          starts_at: '2026-11-20T14:00:00+07:00',
          ends_at: '2026-11-20T16:00:00+07:00',
          cleaning_buffer_minutes: 15,
          status: 'on_sale',
        },
      ],
      prices: [
        {
          id: priceId,
          showtime_id: showtimeId,
          seat_type: 'standard',
          amount_vnd: 85000,
        },
      ],
      async findMany({ page = 1, limit = 100 } = {}) {
        const start = (page - 1) * limit;
        const rows = mockRepo.showtimes.slice(start, start + limit);
        const ids = new Set(rows.map((r) => r.id));
        const prices = mockRepo.prices.filter((p) => ids.has(p.showtime_id));
        return { rows, prices, total: mockRepo.showtimes.length };
      },
      async findById(id) {
        const row = mockRepo.showtimes.find((s) => s.id === id);
        if (!row) return null;
        const prices = mockRepo.prices.filter((p) => p.showtime_id === id);
        return { row, prices };
      },
      async findMovieById(id) {
        if (id === movieId) return { id: movieId, title: 'Mai', duration_minutes: 120 };
        return null;
      },
      async findRoomById(id) {
        if (id === roomId) return { id: roomId, name: 'Phòng 1', cinema_name: 'CGV Vincom' };
        return null;
      },
      async findSeatsByRoomId() {
        return [{ id: 'seat-01', seat_type: 'standard' }];
      },
      async checkOverlap({ startsAt, endsAt, bufferMinutes = 15, excludeId }) {
        const checkStart = new Date(startsAt).getTime();
        const checkEnd = new Date(endsAt).getTime();
        const checkBufferMs = bufferMinutes * 60 * 1000;

        for (const existing of mockRepo.showtimes) {
          if (excludeId && existing.id === excludeId) continue;
          const existStart = new Date(existing.starts_at).getTime();
          const existEnd = new Date(existing.ends_at).getTime();
          const existBufferMs = (existing.cleaning_buffer_minutes ?? 15) * 60 * 1000;

          if (checkStart < (existEnd + existBufferMs) && (checkEnd + checkBufferMs) > existStart) {
            return existing;
          }
        }
        return null;
      },
      async createShowtimeWithSeatsAndPrices({ showtimeData, prices }) {
        const newShowtime = { id: '55555555-5555-4555-8555-555555555555', ...showtimeData };
        mockRepo.showtimes.push(newShowtime);
        const createdPrices = (prices || []).map((p, i) => ({
          id: `p-${i}`,
          showtime_id: newShowtime.id,
          seat_type: p.seatType,
          amount_vnd: p.amountVnd,
        }));
        return { row: newShowtime, prices: createdPrices };
      },
      async update(id, data) {
        const row = mockRepo.showtimes.find((s) => s.id === id);
        if (!row) return null;
        Object.assign(row, data);
        return row;
      },
      async updateStatus(id, status) {
        const row = mockRepo.showtimes.find((s) => s.id === id);
        if (!row) return null;
        row.status = status;
        return row;
      },
      async findPrices({ showtimeId: sId } = {}) {
        if (sId) return mockRepo.prices.filter((p) => p.showtime_id === sId);
        return mockRepo.prices;
      },
      async findPriceById(id) {
        return mockRepo.prices.find((p) => p.id === id) || null;
      },
      async createPrice(data) {
        const p = { id: 'pr-new', ...data };
        mockRepo.prices.push(p);
        return p;
      },
      async updatePrice(id, amountVnd) {
        const p = mockRepo.prices.find((pr) => pr.id === id);
        if (!p) return null;
        p.amount_vnd = amountVnd;
        return p;
      },
    };

    const showtimeService = new ShowtimeService(mockRepo);
    app = createApp({ database: createAuthDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.db = authTestDatabase();
    app.set('showtimeService', showtimeService);
  });

  it('GET /api/v1/showtimes returns 200 with showtimes list', async () => {
    const res = await request(app).get('/api/v1/showtimes');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].movieTitle).toBe('Mai');
    expect(res.body.data[0].prices).toHaveLength(1);
  });

  it('GET /api/v1/showtimes/:id returns 200 with showtime detail and prices', async () => {
    const res = await request(app).get(`/api/v1/showtimes/${showtimeId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(showtimeId);
    expect(res.body.data.movieTitle).toBe('Mai');
    expect(res.body.data.prices[0].amountVnd).toBe(85000);
  });

  it('GET /api/v1/showtimes/:id returns 404 for non-existent showtime', async () => {
    const res = await request(app).get('/api/v1/showtimes/00000000-0000-0000-0000-000000000000');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('POST /api/v1/showtimes returns 409 SHOWTIME_OVERLAP when time conflicts with 15min buffer', async () => {
    // Existing is 14:00 - 16:00 (+15m buffer -> 16:15)
    // Starting at 15:30 -> overlap!
    const res = await request(app)
      .post('/api/v1/showtimes')
      .set('Authorization', adminAuth)
      .send({
        movieId,
        roomId,
        startsAt: '2026-11-20T15:30:00+07:00',
      });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SHOWTIME_OVERLAP');
    expect(res.body.error.message).toContain('trùng thời gian');
  });

  it('POST /api/v1/showtimes returns 201 when scheduled cleanly after buffer', async () => {
    // 16:20 is after 16:00 + 15m cleaning buffer
    const res = await request(app)
      .post('/api/v1/showtimes')
      .set('Authorization', adminAuth)
      .send({
        movieId,
        roomId,
        startsAt: '2026-11-20T16:20:00+07:00',
        prices: [
          { seatType: 'standard', amountVnd: 85000 },
          { seatType: 'vip', amountVnd: 110000 },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.data.movieTitle).toBe('Mai');
    expect(res.body.data.prices).toHaveLength(2);
  });

  it('PATCH /api/v1/showtimes/:id/status updates status', async () => {
    const res = await request(app)
      .patch(`/api/v1/showtimes/${showtimeId}/status`)
      .set('Authorization', adminAuth)
      .send({ status: 'started' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('started');
  });

  it('GET /api/v1/prices returns prices list', async () => {
    const res = await request(app).get(`/api/v1/prices?showtimeId=${showtimeId}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].amountVnd).toBe(85000);
  });

  it('POST /api/v1/prices creates new price tier', async () => {
    const res = await request(app)
      .post('/api/v1/prices')
      .set('Authorization', adminAuth)
      .send({
        showtimeId,
        seatType: 'vip',
        amountVnd: 120000,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.amountVnd).toBe(120000);
  });

  it('PATCH /api/v1/prices/:id updates price amount', async () => {
    const res = await request(app)
      .patch(`/api/v1/prices/${priceId}`)
      .set('Authorization', adminAuth)
      .send({ amountVnd: 90000 });

    expect(res.status).toBe(200);
    expect(res.body.data.amountVnd).toBe(90000);
  });

  it('enforces JWT authentication, role check, manager cinema scope, and status flow', async () => {
    const noToken = await request(app).post('/api/v1/showtimes').send({});
    expect(noToken.status).toBe(401);

    const customer = await request(app)
      .post('/api/v1/showtimes')
      .set('Authorization', bearer({ role: 'customer' }))
      .send({});
    expect(customer.status).toBe(403);
    expect(customer.body.error.code).toBe('FORBIDDEN_ROLE');

    // Manager of cinema cn-other cannot mutate showtime in cn-01
    const otherManager = bearer({ role: 'manager', cinemaId: 'cn-other' });
    const crossCinema = await request(app)
      .patch(`/api/v1/showtimes/${showtimeId}/status`)
      .set('Authorization', otherManager)
      .send({ status: 'started' });
    expect(crossCinema.status).toBe(403);
    expect(crossCinema.body.error.code).toBe('FORBIDDEN_CINEMA_SCOPE');

    // Manager of cn-01 cannot move an on_sale showtime backwards to draft or skip to completed
    const ownManager = bearer({ role: 'manager', cinemaId: 'cn-01' });
    const backward = await request(app)
      .patch(`/api/v1/showtimes/${showtimeId}/status`)
      .set('Authorization', ownManager)
      .send({ status: 'draft' });
    expect(backward.status).toBe(422);
    expect(backward.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const skipped = await request(app)
      .patch(`/api/v1/showtimes/${showtimeId}/status`)
      .set('Authorization', ownManager)
      .send({ status: 'completed' });
    expect(skipped.status).toBe(422);
    expect(skipped.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('POST /api/v1/showtimes handles concurrent overlapping requests with exactly one 201 and one 409 SHOWTIME_OVERLAP', async () => {
    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/v1/showtimes')
        .set('Authorization', adminAuth)
        .send({
          movieId,
          roomId,
          startsAt: '2026-11-20T19:00:00+07:00',
        }),
      request(app)
        .post('/api/v1/showtimes')
        .set('Authorization', adminAuth)
        .send({
          movieId,
          roomId,
          startsAt: '2026-11-20T19:30:00+07:00',
        }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const conflictRes = res1.status === 409 ? res1 : res2;
    expect(conflictRes.body.error.code).toBe('SHOWTIME_OVERLAP');
  });

  it('rejects impossible calendar dates on GET /api/v1/showtimes with 400 VALIDATION_ERROR', async () => {
    for (const badDate of ['2026-99-99', '2026-02-30']) {
      const res = await request(app).get(`/api/v1/showtimes?date=${badDate}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('uses UTC+7 boundaries in ShowtimeRepository.findMany and rejects invalid date direct calls', async () => {
    const rangeCalls = [];
    const chain = {
      clone() { return this; },
      count() { return this; },
      first() { return Promise.resolve({ count: '0' }); },
      join() { return this; },
      select() { return this; },
      whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
      where(col, op, val) {
        if (op !== undefined) rangeCalls.push([col, op, val]);
        return this;
      },
      andWhere(col, op, val) { rangeCalls.push([col, op, val]); return this; },
      orderBy() { return this; },
      offset() { return this; },
      limit() { return this; },
      then(resolve) { return Promise.resolve([]).then(resolve); },
    };
    const repo = new ShowtimeRepository(() => chain);
    await repo.findMany({ date: '2026-11-25' });
    expect(rangeCalls).toEqual([
      ['showtimes.starts_at', '>=', '2026-11-24T17:00:00.000Z'],
      ['showtimes.starts_at', '<', '2026-11-25T17:00:00.000Z'],
    ]);
    await expect(repo.findMany({ date: '2026-02-30' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
    });
  });

  it('supports backward-compatible bounded pagination on GET /api/v1/showtimes and rejects limit > 100 or page < 1 (Review Focus #3)', async () => {
    expect(listShowtimesQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(listShowtimesQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(listShowtimesQuerySchema.parse({ page: '2', limit: '5' })).toMatchObject({ page: 2, limit: 5 });

    const invalidLimit = await request(app).get('/api/v1/showtimes?limit=101');
    expect(invalidLimit.status).toBe(400);
    expect(invalidLimit.body.error.code).toBe('VALIDATION_ERROR');

    const invalidPage = await request(app).get('/api/v1/showtimes?page=0');
    expect(invalidPage.status).toBe(400);
    expect(invalidPage.body.error.code).toBe('VALIDATION_ERROR');

    const okDefault = await request(app).get('/api/v1/showtimes');
    expect(okDefault.status).toBe(200);
    expect(Array.isArray(okDefault.body.data)).toBe(true);
    expect(okDefault.body.pagination).toMatchObject({
      page: 1,
      limit: 100,
    });
    expect(typeof okDefault.body.pagination.total).toBe('number');

    const okPaged = await request(app).get('/api/v1/showtimes?page=2&limit=1');
    expect(okPaged.status).toBe(200);
    expect(okPaged.body.pagination).toMatchObject({ page: 2, limit: 1, total: 1, totalPages: 1 });
    expect(okPaged.body.data).toHaveLength(0);
  });

  it('exercises ShowtimeRepository.findMany .clone().count() and .offset().limit() pagination SQL path with starts_at + id tie-breaker', async () => {
    const paginationCalls = { offset: null, limit: null, counted: false, orderBys: [] };
    const sampleRow = { id: 'st-page-2', movie_id: 'm1', room_id: 'r1' };
    const makeChain = () => {
      const c = {
        join() { return c; },
        whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
        where() { return c; },
        andWhere() { return c; },
        select() { return c; },
        orderBy(col, dir) { paginationCalls.orderBys.push([col, dir]); return c; },
        offset(val) { paginationCalls.offset = val; return c; },
        limit(val) { paginationCalls.limit = val; return c; },
        clone() { return makeChain(); },
        count() {
          paginationCalls.counted = true;
          return { first: async () => ({ count: '7' }) };
        },
        then(resolve) { return Promise.resolve([sampleRow]).then(resolve); },
      };
      return c;
    };
    const db = (table) => {
      if (table === 'prices') {
        return { whereIn: async () => [{ id: 'p1', showtime_id: 'st-page-2', seat_type: 'standard', amount_vnd: 90000 }] };
      }
      return makeChain();
    };
    const repo = new ShowtimeRepository(db);
    const result = await repo.findMany({ status: 'on_sale', page: 2, limit: 3 });
    expect(paginationCalls).toEqual({
      offset: 3,
      limit: 3,
      counted: true,
      orderBys: [['showtimes.starts_at', 'asc'], ['showtimes.id', 'asc']],
    });
    expect(result.total).toBe(7);
    expect(result.rows).toHaveLength(1);
    expect(result.prices).toHaveLength(1);
  });

  it('paginates >100 showtimes across page 1 and page 2 without duplicates or missing rows', async () => {
    const allShowtimes = Array.from({ length: 105 }, (_, idx) => ({
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
      movie_id: '11111111-1111-4111-8111-111111111111',
      movie_title: 'Phim Test',
      room_id: 'room-1',
      room_name: 'Phòng 1',
      cinema_id: 'cinema-1',
      cinema_name: 'Rạp 1',
      starts_at: '2026-12-20T10:00:00.000Z',
      ends_at: '2026-12-20T12:00:00.000Z',
      cleaning_buffer_minutes: 15,
      status: idx < 103 ? 'on_sale' : 'draft',
    }));
    const repo = {
      async findMany({ status, page = 1, limit = 100 } = {}) {
        const filtered = allShowtimes.filter((s) => !status || s.status === status);
        const start = (page - 1) * limit;
        const rows = filtered.slice(start, start + limit);
        return { rows, prices: [], total: filtered.length };
      },
    };
    const service = new ShowtimeService(repo);
    const page1 = await service.listShowtimes({ status: 'on_sale', page: 1, limit: 100 });
    const page2 = await service.listShowtimes({ status: 'on_sale', page: 2, limit: 100 });

    expect(page1.data).toHaveLength(100);
    expect(page2.data).toHaveLength(3);
    expect(page1.pagination).toEqual({ page: 1, limit: 100, total: 103, totalPages: 2 });
    expect(page2.pagination).toEqual({ page: 2, limit: 100, total: 103, totalPages: 2 });
    const combinedIds = new Set([...page1.data, ...page2.data].map((item) => item.id));
    expect(combinedIds.size).toBe(103);
  });
});
