import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  revenueReportQuerySchema,
  occupancyReportQuerySchema,
} from '../src/modules/report/report.schema.js';
import { ReportService } from '../src/modules/report/report.service.js';
import { ReportRepository } from '../src/modules/report/report.repository.js';
import { authTestDatabase, TEST_JWT_SECRET, bearer } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

const adminAuth = bearer({ role: 'admin' });

describe('Report Schema Validation', () => {
  it('validates revenueReportQuerySchema valid and invalid filters', () => {
    const valid = revenueReportQuerySchema.parse({
      cinemaId: '11111111-1111-4111-8111-111111111111',
      movieId: '22222222-2222-4222-8222-222222222222',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
    });
    expect(valid.fromDate).toBe('2026-11-01');

    const invalidDate = revenueReportQuerySchema.safeParse({ fromDate: '01/11/2026' });
    expect(invalidDate.success).toBe(false);

    const invalidUuid = revenueReportQuerySchema.safeParse({ cinemaId: 'not-a-uuid' });
    expect(invalidUuid.success).toBe(false);
  });

  it('validates occupancyReportQuerySchema', () => {
    const valid = occupancyReportQuerySchema.parse({
      fromDate: '2026-11-15',
    });
    expect(valid.fromDate).toBe('2026-11-15');

    const invalid = occupancyReportQuerySchema.safeParse({ toDate: 'invalid-date' });
    expect(invalid.success).toBe(false);

    const reversedRange = revenueReportQuerySchema.safeParse({
      fromDate: '2026-11-30',
      toDate: '2026-11-01',
    });
    expect(reversedRange.success).toBe(false);
  });
});

describe('ReportService Domain Logic & RBAC', () => {
  let mockRepo;
  let service;

  const cinema1 = '11111111-1111-4111-8111-111111111111';
  const cinema2 = '22222222-2222-4222-8222-222222222222';
  const movieMai = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    mockRepo = {
      revenueData: [
        {
          booking_id: 'b-01',
          total_amount_vnd: 200000,
          tickets_sold: 2,
          booking_created_at: '2026-11-20T10:00:00.000Z',
          showtime_id: 'st-01',
          movie_id: movieMai,
          movie_title: 'Mai',
          cinema_id: cinema1,
          cinema_name: 'CGV Vincom',
        },
        {
          booking_id: 'b-02',
          total_amount_vnd: 300000,
          tickets_sold: 3,
          booking_created_at: '2026-11-20T14:00:00.000Z',
          showtime_id: 'st-02',
          movie_id: movieMai,
          movie_title: 'Mai',
          cinema_id: cinema1,
          cinema_name: 'CGV Vincom',
        },
      ],
      occupancyData: [
        {
          showtime_id: 'st-01',
          movie_id: movieMai,
          movie_title: 'Mai',
          cinema_id: cinema1,
          cinema_name: 'CGV Vincom',
          room_id: 'rm-01',
          room_name: 'Cinema 1',
          starts_at: '2026-11-20T10:00:00.000Z',
          total_seats: 100,
          booked_seats: 80,
        },
        {
          showtime_id: 'st-02',
          movie_id: movieMai,
          movie_title: 'Mai',
          cinema_id: cinema1,
          cinema_name: 'CGV Vincom',
          room_id: 'rm-02',
          room_name: 'Cinema 2',
          starts_at: '2026-11-20T14:00:00.000Z',
          total_seats: 50,
          booked_seats: 25,
        },
      ],
      async getRevenueData({ cinemaIds }) {
        if (cinemaIds) {
          return mockRepo.revenueData.filter((r) => cinemaIds.includes(r.cinema_id));
        }
        return mockRepo.revenueData;
      },
      async getOccupancyData({ cinemaIds }) {
        if (cinemaIds) {
          return mockRepo.occupancyData.filter((r) => cinemaIds.includes(r.cinema_id));
        }
        return mockRepo.occupancyData;
      },
    };

    service = new ReportService(mockRepo);
  });

  it('calculates revenue summary and breakdowns correctly', async () => {
    const res = await service.getRevenueReport({}, { role: 'admin' });
    expect(res.data.summary.totalRevenueVnd).toBe(500000);
    expect(res.data.summary.ticketsSold).toBe(5);
    expect(res.data.summary.confirmedBookings).toBe(2);

    expect(res.data.byMovie).toHaveLength(1);
    expect(res.data.byMovie[0].movieTitle).toBe('Mai');
    expect(res.data.byCinema).toHaveLength(1);
    expect(res.data.byDate).toHaveLength(1);
    expect(res.data.byDate[0].date).toBe('2026-11-20');
  });

  it('groups revenue byDate in Asia/Ho_Chi_Minh (UTC+7) around midnight boundaries', async () => {
    mockRepo.revenueData = [
      {
        booking_id: 'b-before-vn-midnight',
        total_amount_vnd: 100000,
        tickets_sold: 1,
        booking_created_at: new Date('2026-11-20T16:59:59.999Z'), // 2026-11-20 23:59:59.999+07:00
        showtime_id: 'st-01',
        movie_id: movieMai,
        movie_title: 'Mai',
        cinema_id: cinema1,
        cinema_name: 'CGV Vincom',
      },
      {
        booking_id: 'b-at-vn-midnight',
        total_amount_vnd: 150000,
        tickets_sold: 1,
        booking_created_at: new Date('2026-11-20T17:00:00.000Z'), // 2026-11-21 00:00:00.000+07:00
        showtime_id: 'st-01',
        movie_id: movieMai,
        movie_title: 'Mai',
        cinema_id: cinema1,
        cinema_name: 'CGV Vincom',
      },
      {
        booking_id: 'b-after-vn-midnight-str',
        total_amount_vnd: 200000,
        tickets_sold: 2,
        booking_created_at: '2026-11-20T18:30:00.000Z', // 2026-11-21 01:30:00.000+07:00
        showtime_id: 'st-02',
        movie_id: movieMai,
        movie_title: 'Mai',
        cinema_id: cinema1,
        cinema_name: 'CGV Vincom',
      },
    ];

    const res = await service.getRevenueReport({}, { role: 'admin' });
    expect(res.data.byDate).toEqual([
      {
        date: '2026-11-20',
        totalRevenueVnd: 100000,
        ticketsSold: 1,
        confirmedBookings: 1,
      },
      {
        date: '2026-11-21',
        totalRevenueVnd: 350000,
        ticketsSold: 3,
        confirmedBookings: 2,
      },
    ]);
  });

  it('sorts revenue byDate chronologically even if repository returns unordered rows', async () => {
    mockRepo.revenueData = [
      {
        booking_id: 'b-later',
        total_amount_vnd: 200000,
        tickets_sold: 2,
        booking_created_at: '2026-11-22T10:00:00.000Z',
        showtime_id: 'st-02',
        movie_id: movieMai,
        movie_title: 'Mai',
        cinema_id: cinema1,
        cinema_name: 'CGV Vincom',
      },
      {
        booking_id: 'b-earlier',
        total_amount_vnd: 100000,
        tickets_sold: 1,
        booking_created_at: '2026-11-20T10:00:00.000Z',
        showtime_id: 'st-01',
        movie_id: movieMai,
        movie_title: 'Mai',
        cinema_id: cinema1,
        cinema_name: 'CGV Vincom',
      },
    ];

    const res = await service.getRevenueReport({}, { role: 'admin' });
    expect(res.data.byDate.map((entry) => entry.date)).toEqual(['2026-11-20', '2026-11-22']);
  });

  it('calculates occupancy percentage correctly across showtimes, cinema and movie', async () => {
    const res = await service.getOccupancyReport({}, { role: 'admin' });
    expect(res.data.summary.totalSeats).toBe(150);
    expect(res.data.summary.bookedSeats).toBe(105);
    // 105 / 150 = 70.0%
    expect(res.data.summary.occupancyRatePercent).toBe(70.0);

    expect(res.data.byShowtime).toHaveLength(2);
    expect(res.data.byShowtime[0].occupancyRatePercent).toBe(80.0);
    expect(res.data.byShowtime[1].occupancyRatePercent).toBe(50.0);
  });

  it('rejects manager accessing another cinema with 403 FORBIDDEN_CINEMA_SCOPE', async () => {
    // Manager of cinema1 tries to access cinema2
    await expect(service.getRevenueReport(
      { cinemaId: cinema2 },
      { role: 'manager', cinemaId: cinema1 },
    )).rejects.toMatchObject({
      code: 'FORBIDDEN_CINEMA_SCOPE',
      status: 403,
    });

    await expect(service.getOccupancyReport(
      { cinemaId: cinema2 },
      { role: 'manager', cinemaId: cinema1 },
    )).rejects.toMatchObject({
      code: 'FORBIDDEN_CINEMA_SCOPE',
      status: 403,
    });
  });

  it('automatically defaults manager scope to their assigned cinema', async () => {
    const res = await service.getRevenueReport({}, { role: 'manager', cinemaId: cinema1 });
    expect(res.data.summary.confirmedBookings).toBe(2);
  });

  it('scopes both reports to all assignments or an explicit cinema', async () => {
    const seen = [];
    const scoped = new ReportService({
      getRevenueData: async (filters) => { seen.push(filters.cinemaIds); return []; },
      getOccupancyData: async (filters) => { seen.push(filters.cinemaIds); return []; },
    });
    const manager = { role: 'manager', cinemaIds: [cinema1, cinema2] };
    await scoped.getRevenueReport({}, manager);
    await scoped.getOccupancyReport({}, manager);
    await scoped.getRevenueReport({ cinemaId: cinema2 }, manager);
    expect(seen).toEqual([[cinema1, cinema2], [cinema1, cinema2], [cinema2]]);
    await expect(scoped.getOccupancyReport({}, { role: 'manager', cinemaIds: [] })).rejects.toMatchObject({ status: 403 });
  });

  it('rejects missing scope or unassigned manager (never defaults to admin)', async () => {
    await expect(service.getRevenueReport({}, undefined)).rejects.toMatchObject({
      code: 'FORBIDDEN_CINEMA_SCOPE',
      status: 403,
    });
    await expect(service.getRevenueReport({}, { role: 'manager', cinemaId: null })).rejects.toMatchObject({
      code: 'FORBIDDEN_CINEMA_SCOPE',
      status: 403,
    });
    await expect(service.getOccupancyReport({}, { role: 'customer' })).rejects.toMatchObject({
      code: 'FORBIDDEN_CINEMA_SCOPE',
      status: 403,
    });
  });
});

describe('Report HTTP API (Integration via Supertest)', () => {
  let app;
  const cinema1 = '11111111-1111-4111-8111-111111111111';
  const cinema2 = '22222222-2222-4222-8222-222222222222';

  beforeEach(() => {
    const mockRepo = {
      async getRevenueData({ cinemaId }) {
        if (cinemaId === cinema2) return [];
        return [
          {
            booking_id: 'b-01',
            total_amount_vnd: 250000,
            tickets_sold: 2,
            booking_created_at: '2026-11-20T10:00:00.000Z',
            showtime_id: 'st-01',
            movie_id: 'mv-01',
            movie_title: 'Mai',
            cinema_id: cinema1,
            cinema_name: 'CGV Vincom',
          },
        ];
      },
      async getOccupancyData({ cinemaId }) {
        if (cinemaId === cinema2) return [];
        return [
          {
            showtime_id: 'st-01',
            movie_id: 'mv-01',
            movie_title: 'Mai',
            cinema_id: cinema1,
            cinema_name: 'CGV Vincom',
            room_id: 'rm-01',
            room_name: 'Cinema 1',
            starts_at: '2026-11-20T10:00:00.000Z',
            total_seats: 100,
            booked_seats: 85,
          },
        ];
      },
    };

    const reportService = new ReportService(mockRepo);
    app = createApp({ database: createAuthDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.db = authTestDatabase();
    app.set('reportService', reportService);
  });

  it('GET /api/v1/reports/revenue returns 200 with summary and breakdown', async () => {
    const res = await request(app)
      .get('/api/v1/reports/revenue')
      .set('Authorization', adminAuth);
    expect(res.status).toBe(200);
    expect(res.body.data.summary.totalRevenueVnd).toBe(250000);
    expect(res.body.data.summary.ticketsSold).toBe(2);
    expect(res.body.data.byMovie[0].movieTitle).toBe('Mai');
  });

  it('GET /api/v1/reports/revenue returns 400 VALIDATION_ERROR for invalid date', async () => {
    const res = await request(app)
      .get('/api/v1/reports/revenue?fromDate=not-a-date')
      .set('Authorization', adminAuth);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/v1/reports/revenue returns 403 FORBIDDEN_CINEMA_SCOPE when manager requests another cinema', async () => {
    const res = await request(app)
      .get(`/api/v1/reports/revenue?cinemaId=${cinema2}`)
      .set('Authorization', bearer({ role: 'manager', cinemaId: cinema1 }));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_CINEMA_SCOPE');
    expect(res.body.error.message).toContain('rạp được phân công');
  });

  it('GET /api/v1/reports/occupancy returns 200 with occupancy stats and percent', async () => {
    const res = await request(app)
      .get('/api/v1/reports/occupancy')
      .set('Authorization', adminAuth);
    expect(res.status).toBe(200);
    expect(res.body.data.summary.totalSeats).toBe(100);
    expect(res.body.data.summary.bookedSeats).toBe(85);
    expect(res.body.data.summary.occupancyRatePercent).toBe(85.0);
    expect(res.body.data.byShowtime[0].occupancyRatePercent).toBe(85.0);
  });

  it('GET /api/v1/reports/occupancy returns 403 FORBIDDEN_CINEMA_SCOPE when manager requests another cinema', async () => {
    const res = await request(app)
      .get(`/api/v1/reports/occupancy?cinemaId=${cinema2}`)
      .set('Authorization', bearer({ role: 'manager', cinemaId: cinema1 }));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_CINEMA_SCOPE');
  });

  it('rejects unauthenticated requests and ignores spoofed x-user-role / x-cinema-id headers', async () => {
    const noAuth = await request(app).get('/api/v1/reports/revenue');
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.error.code).toBe('UNAUTHORIZED');

    const spoofed = await request(app)
      .get('/api/v1/reports/revenue')
      .set('x-user-role', 'admin')
      .set('x-cinema-id', cinema1);
    expect(spoofed.status).toBe(401);
    expect(spoofed.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 403 FORBIDDEN_ROLE for customer and staff tokens', async () => {
    for (const role of ['customer', 'staff']) {
      const res = await request(app)
        .get('/api/v1/reports/revenue')
        .set('Authorization', bearer({ role, cinemaId: cinema1 }));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
    }
  });

  it('rejects impossible calendar dates on revenue and occupancy report endpoints with 400 VALIDATION_ERROR', async () => {
    for (const query of [
      'fromDate=2026-99-99',
      'toDate=2026-02-30',
      'fromDate=2026-02-29',
    ]) {
      const rev = await request(app)
        .get(`/api/v1/reports/revenue?${query}`)
        .set('Authorization', adminAuth);
      expect(rev.status).toBe(400);
      expect(rev.body.error.code).toBe('VALIDATION_ERROR');

      const occ = await request(app)
        .get(`/api/v1/reports/occupancy?${query}`)
        .set('Authorization', adminAuth);
      expect(occ.status).toBe(400);
      expect(occ.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('applies UTC+7 boundaries in ReportRepository and rejects invalid dates on direct calls', async () => {
    const revCalls = [];
    const orderCalls = [];
    const revChain = {
      join() { return this; },
      select() { return this; },
      where(col, op, val) {
        if (op !== undefined && val !== undefined) revCalls.push([col, op, val]);
        return this;
      },
      orderBy(...args) {
        orderCalls.push(args);
        return this;
      },
      then(resolve) { return Promise.resolve([]).then(resolve); },
    };
    const repo = new ReportRepository(() => revChain);
    await repo.getRevenueData({ fromDate: '2026-11-25', toDate: '2026-11-26' });
    expect(revCalls).toEqual([
      ['bookings.created_at', '>=', '2026-11-24T17:00:00.000Z'],
      ['bookings.created_at', '<', '2026-11-26T17:00:00.000Z'],
    ]);
    expect(orderCalls).toEqual([['bookings.created_at', 'asc']]);
    await expect(repo.getRevenueData({ fromDate: '2026-99-99' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
    });
    await expect(repo.getOccupancyData({ toDate: '2026-02-30' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
    });
  });

  it('defaults tickets_sold to 0 instead of 1 when booking has no booking_seats rows', async () => {
    const db = (table) => {
      if (table === 'bookings') {
        const chain = {
          join() { return chain; },
          where() { return chain; },
          select() { return chain; },
          orderBy() { return chain; },
          then(resolve) {
            return Promise.resolve([{
              booking_id: 'b-empty-seats',
              total_amount_vnd: 100000,
              booking_created_at: '2026-11-20T10:00:00Z',
              showtime_id: 'st-1',
              showtime_starts_at: '2026-11-20T12:00:00Z',
              movie_id: 'm-1',
              movie_title: 'Mai',
              cinema_id: 'c-1',
              cinema_name: 'CGV',
            }]).then(resolve);
          },
        };
        return chain;
      }
      if (table === 'booking_seats') {
        return {
          whereIn() { return this; },
          groupBy() { return this; },
          select() { return this; },
          count() { return Promise.resolve([]); },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    };
    const repo = new ReportRepository(db);
    const rows = await repo.getRevenueData({});
    expect(rows).toHaveLength(1);
    expect(rows[0].tickets_sold).toBe(0);
  });
});
