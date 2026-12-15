import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  listMoviesQuerySchema,
  searchMoviesQuerySchema,
  movieIdParamSchema,
  createMovieSchema,
  updateMovieSchema,
} from '../src/modules/movie/movie.schema.js';
import { toMovieDto, toMovieDb } from '../src/modules/movie/movie.mapper.js';
import { MovieService } from '../src/modules/movie/movie.service.js';
import { MovieRepository } from '../src/modules/movie/movie.repository.js';
import { isValidCalendarDate, vietnamDayBounds } from '../src/utils/vietnam-time.js';
import { authTestDatabase, TEST_JWT_SECRET, bearer } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

const adminAuth = bearer({ role: 'admin' });

describe('Movie Schema Validation', () => {
  it('validates listMoviesQuerySchema defaults and fields', () => {
    const parsedDefault = listMoviesQuerySchema.parse({});
    expect(parsedDefault.page).toBe(1);
    expect(parsedDefault.limit).toBe(10);

    const validFilter = listMoviesQuerySchema.parse({
      page: '2',
      limit: '20',
      status: 'now_showing',
      format: 'IMAX',
      date: '2026-11-15',
      timeSlot: 'evening',
      q: 'Mai',
    });
    expect(validFilter.page).toBe(2);
    expect(validFilter.limit).toBe(20);
    expect(validFilter.status).toBe('now_showing');
    expect(validFilter.format).toBe('IMAX');
    expect(validFilter.timeSlot).toBe('evening');

    const invalidDate = listMoviesQuerySchema.safeParse({ date: '15-11-2026' });
    expect(invalidDate.success).toBe(false);

    const invalidFormat = listMoviesQuerySchema.safeParse({ format: '4DX' });
    expect(invalidFormat.success).toBe(false);

    const invalidTimeSlot = listMoviesQuerySchema.safeParse({ timeSlot: 'midnight' });
    expect(invalidTimeSlot.success).toBe(false);
  });

  it('validates searchMoviesQuerySchema', () => {
    const valid = searchMoviesQuerySchema.parse({ q: 'dune', limit: '3' });
    expect(valid.q).toBe('dune');
    expect(valid.limit).toBe(3);

    const missingQ = searchMoviesQuerySchema.safeParse({});
    expect(missingQ.success).toBe(false);
  });

  it('validates movieIdParamSchema UUID', () => {
    const valid = movieIdParamSchema.safeParse({ id: '11111111-1111-4111-8111-111111111111' });
    expect(valid.success).toBe(true);

    const invalid = movieIdParamSchema.safeParse({ id: 'invalid-id' });
    expect(invalid.success).toBe(false);
  });

  it('validates createMovieSchema constraints', () => {
    const valid = createMovieSchema.parse({
      title: 'Godzilla x Kong',
      durationMinutes: 115,
      genre: 'Hành động',
      rating: 'T13',
      format: '3D',
    });
    expect(valid.title).toBe('Godzilla x Kong');
    expect(valid.durationMinutes).toBe(115);
    expect(valid.language).toBe('Phụ đề Tiếng Việt');

    const invalidDuration = createMovieSchema.safeParse({
      title: 'Invalid',
      durationMinutes: -10,
    });
    expect(invalidDuration.success).toBe(false);

    const missingTitle = createMovieSchema.safeParse({
      durationMinutes: 100,
    });
    expect(missingTitle.success).toBe(false);
  });

  it('validates updateMovieSchema allows partial updates', () => {
    const partial = updateMovieSchema.parse({ title: 'New Title' });
    expect(partial.title).toBe('New Title');
    expect(partial.durationMinutes).toBeUndefined();
  });
});

describe('Movie Mapper (toMovieDto & toMovieDb)', () => {
  it('maps db row to camelCase DTO correctly', () => {
    const dbRow = {
      id: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
      title: 'Phim Test',
      duration_minutes: '120',
      poster_url: 'https://example.com/poster.jpg',
      description: 'Mô tả phim',
      genre: 'Hài hước',
      director: 'Đạo diễn A',
      cast: 'Diễn viên B',
      release_date: '2026-05-01T00:00:00.000Z',
      rating: 'P',
      format: '2D',
      language: 'Tiếng Việt',
      trailer_url: 'https://example.com/trailer',
      status: 'now_showing',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-02T00:00:00.000Z',
    };

    const dto = toMovieDto(dbRow);
    expect(dto.id).toBe(dbRow.id);
    expect(dto.title).toBe('Phim Test');
    expect(dto.durationMinutes).toBe(120);
    expect(dto.releaseDate).toBe('2026-05-01');
    expect(dto.trailerUrl).toBe('https://example.com/trailer');
  });

  it('formats Date release_date using Asia/Ho_Chi_Minh timezone without shift', () => {
    // 2026-05-01T18:00:00Z -> 2026-05-02 01:00 in +07:00
    const dateObj = new Date('2026-05-01T18:00:00.000Z');
    const dto = toMovieDto({
      id: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
      title: 'Phim Date',
      duration_minutes: 90,
      release_date: dateObj,
    });
    expect(dto.releaseDate).toBe('2026-05-02');
  });

  it('maps camelCase DTO to snake_case db columns', () => {
    const payload = {
      title: 'Phim Mới',
      durationMinutes: 90,
      posterUrl: 'https://img.com/p.jpg',
      releaseDate: '2026-06-15',
    };

    const dbRow = toMovieDb(payload);
    expect(dbRow.title).toBe('Phim Mới');
    expect(dbRow.duration_minutes).toBe(90);
    expect(dbRow.poster_url).toBe('https://img.com/p.jpg');
    expect(dbRow.release_date).toBe('2026-06-15');
    expect(dbRow.genre).toBeUndefined();
  });
});

describe('MovieService domain logic', () => {
  let mockRepo;
  let service;

  beforeEach(() => {
    mockRepo = {
      movies: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Mai',
          duration_minutes: 131,
          poster_url: 'https://img.com/mai.jpg',
          genre: 'Tâm lý',
          rating: 'T18',
          format: '2D',
          status: 'now_showing',
          created_at: new Date(),
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          title: 'Dune 2',
          duration_minutes: 166,
          poster_url: 'https://img.com/dune2.jpg',
          genre: 'Sci-Fi',
          rating: 'T16',
          format: 'IMAX',
          status: 'now_showing',
          created_at: new Date(),
        },
      ],
      showtimes: [
        {
          showtime_id: 'st-01',
          cinema_id: 'c-01',
          cinema_name: 'CGV Vincom',
          room_id: 'r-01',
          room_name: 'Cinema 1',
          starts_at: '2026-11-20T10:00:00+07:00',
          ends_at: '2026-11-20T12:15:00+07:00',
          status: 'on_sale',
        },
      ],
      async findMany({ page = 1, limit = 10 }) {
        const rows = mockRepo.movies.slice((page - 1) * limit, page * limit);
        return { rows, total: mockRepo.movies.length };
      },
      async search({ q, limit = 5 }) {
        return mockRepo.movies
          .filter((m) => m.title.toLowerCase().includes(q.toLowerCase()))
          .slice(0, limit);
      },
      async findById(id) {
        return mockRepo.movies.find((m) => m.id === id) || null;
      },
      async findShowtimesByMovieId(movieId) {
        return movieId === '11111111-1111-4111-8111-111111111111' ? mockRepo.showtimes : [];
      },
      async create(data) {
        const movie = { id: '33333333-3333-4333-8333-333333333333', ...data };
        mockRepo.movies.push(movie);
        return movie;
      },
      async update(id, data) {
        const idx = mockRepo.movies.findIndex((m) => m.id === id);
        if (idx === -1) return null;
        mockRepo.movies[idx] = { ...mockRepo.movies[idx], ...data };
        return mockRepo.movies[idx];
      },
      async delete(id) {
        const idx = mockRepo.movies.findIndex((m) => m.id === id);
        if (idx !== -1) mockRepo.movies.splice(idx, 1);
        return 1;
      },
    };
    service = new MovieService(mockRepo);
  });

  it('lists movies with pagination metadata', async () => {
    const result = await service.listMovies({ page: 1, limit: 1 });
    expect(result.data).toHaveLength(1);
    expect(result.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
  });

  it('searches movies for autocomplete suggestions', async () => {
    const result = await service.searchMovies({ q: 'dune', limit: 5 });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].title).toBe('Dune 2');
  });

  it('gets movie detail with attached showtimes', async () => {
    const result = await service.getMovieDetail('11111111-1111-4111-8111-111111111111');
    expect(result.data.title).toBe('Mai');
    expect(result.data.showtimes).toHaveLength(1);
    expect(result.data.showtimes[0].showtimeId).toBe('st-01');
    expect(result.data.showtimes[0].cinemaName).toBe('CGV Vincom');
  });

  it('throws 404 RESOURCE_NOT_FOUND when movie does not exist', async () => {
    await expect(service.getMovieDetail('00000000-0000-0000-0000-000000000000')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
      status: 404,
    });
  });

  it('creates, updates and deletes a movie', async () => {
    const createRes = await service.createMovie({
      title: 'Lật Mặt 7',
      durationMinutes: 138,
      rating: 'K',
    });
    expect(createRes.data.title).toBe('Lật Mặt 7');

    const updateRes = await service.updateMovie(createRes.data.id, { title: 'Lật Mặt 7 (Updated)' });
    expect(updateRes.data.title).toBe('Lật Mặt 7 (Updated)');

    const deleteRes = await service.deleteMovie(createRes.data.id);
    expect(deleteRes.message).toContain('Đã xóa phim thành công');
  });

  it('rejects deleting a movie that still has showtimes with 409 RESOURCE_IN_USE', async () => {
    mockRepo.countShowtimesByMovieId = async (id) => (id === '11111111-1111-4111-8111-111111111111' ? 2 : 0);
    await expect(service.deleteMovie('11111111-1111-4111-8111-111111111111')).rejects.toMatchObject({
      code: 'RESOURCE_IN_USE',
      status: 409,
    });
  });
});

describe('Movie HTTP API (Integration via Supertest)', () => {
  let app;
  const existingMovieId = '11111111-1111-4111-8111-111111111111';

  beforeEach(() => {
    const mockRepo = {
      movies: [
        {
          id: existingMovieId,
          title: 'Mai',
          duration_minutes: 131,
          poster_url: 'https://img.com/mai.jpg',
          genre: 'Tâm lý, Tình cảm',
          director: 'Trấn Thành',
          rating: 'T18',
          format: '2D',
          status: 'now_showing',
          created_at: new Date(),
        },
      ],
      showtimes: [
        {
          showtime_id: 'st-01',
          cinema_id: 'c-01',
          cinema_name: 'CGV Vincom',
          room_id: 'r-01',
          room_name: 'Cinema 1',
          starts_at: '2026-11-20T10:00:00+07:00',
          ends_at: '2026-11-20T12:15:00+07:00',
          status: 'on_sale',
        },
      ],
      async findMany({ page = 1, limit = 10, q }) {
        let rows = [...mockRepo.movies];
        if (q) rows = rows.filter((m) => m.title.toLowerCase().includes(q.toLowerCase()));
        const paginated = rows.slice((page - 1) * limit, page * limit);
        return { rows: paginated, total: rows.length };
      },
      async search({ q, limit = 5 }) {
        return mockRepo.movies
          .filter((m) => m.title.toLowerCase().includes(q.toLowerCase()))
          .slice(0, limit);
      },
      async findById(id) {
        return mockRepo.movies.find((m) => m.id === id) || null;
      },
      async findShowtimesByMovieId(movieId) {
        return movieId === existingMovieId ? mockRepo.showtimes : [];
      },
      async create(data) {
        const movie = { id: '22222222-2222-4222-8222-222222222222', ...data };
        mockRepo.movies.push(movie);
        return movie;
      },
      async update(id, data) {
        const idx = mockRepo.movies.findIndex((m) => m.id === id);
        if (idx === -1) return null;
        mockRepo.movies[idx] = { ...mockRepo.movies[idx], ...data };
        return mockRepo.movies[idx];
      },
      async delete(id) {
        const idx = mockRepo.movies.findIndex((m) => m.id === id);
        if (idx !== -1) mockRepo.movies.splice(idx, 1);
        return 1;
      },
    };

    const movieService = new MovieService(mockRepo);
    app = createApp({ database: createAuthDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.db = authTestDatabase();
    app.set('movieService', movieService);
  });

  it('GET /api/v1/movies returns 200 with data and pagination', async () => {
    const res = await request(app).get('/api/v1/movies?page=1&limit=10');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('pagination');
    expect(res.body.pagination.page).toBe(1);
    expect(res.body.data[0].title).toBe('Mai');
  });

  it('GET /api/v1/movies returns 400 VALIDATION_ERROR for invalid cinemaId UUID', async () => {
    const res = await request(app).get('/api/v1/movies?cinemaId=not-a-uuid');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/v1/movies returns 400 VALIDATION_ERROR for invalid query', async () => {
    const res = await request(app).get('/api/v1/movies?limit=999');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toBeInstanceOf(Array);
  });

  it('GET /api/v1/movies/search returns 200 with autocomplete results', async () => {
    const res = await request(app).get('/api/v1/movies/search?q=Mai');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].title).toBe('Mai');
  });

  it('GET /api/v1/movies/search returns 400 when q is missing', async () => {
    const res = await request(app).get('/api/v1/movies/search');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/v1/movies/:id returns 200 with showtimes list', async () => {
    const res = await request(app).get(`/api/v1/movies/${existingMovieId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(existingMovieId);
    expect(res.body.data.title).toBe('Mai');
    expect(res.body.data.showtimes).toHaveLength(1);
    expect(res.body.data.showtimes[0].showtimeId).toBe('st-01');
  });

  it('GET /api/v1/movies/:id returns 400 for invalid UUID', async () => {
    const res = await request(app).get('/api/v1/movies/not-a-uuid');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/v1/movies/:id returns 404 RESOURCE_NOT_FOUND when not found', async () => {
    const res = await request(app).get('/api/v1/movies/00000000-0000-0000-0000-000000000000');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('POST /api/v1/movies returns 201 for valid movie input', async () => {
    const res = await request(app)
      .post('/api/v1/movies')
      .set('Authorization', adminAuth)
      .send({
        title: 'Dune: Part Two',
        durationMinutes: 166,
        genre: 'Khoa học viễn tưởng',
        director: 'Denis Villeneuve',
        rating: 'T16',
        format: 'IMAX',
        status: 'now_showing',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.title).toBe('Dune: Part Two');
    expect(res.body.data.durationMinutes).toBe(166);
    expect(res.body.data.format).toBe('IMAX');
  });

  it('POST /api/v1/movies returns 400 VALIDATION_ERROR when required fields are missing', async () => {
    const res = await request(app)
      .post('/api/v1/movies')
      .set('Authorization', adminAuth)
      .send({
        genre: 'Hành động',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('PATCH /api/v1/movies/:id returns 200 for valid partial update', async () => {
    const res = await request(app)
      .patch(`/api/v1/movies/${existingMovieId}`)
      .set('Authorization', adminAuth)
      .send({
        status: 'ended',
      });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ended');
  });

  it('PATCH /api/v1/movies/:id returns 400 when body is empty', async () => {
    const res = await request(app)
      .patch(`/api/v1/movies/${existingMovieId}`)
      .set('Authorization', adminAuth)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('PATCH /api/v1/movies/:id returns 404 when movie not found', async () => {
    const res = await request(app)
      .patch('/api/v1/movies/00000000-0000-0000-0000-000000000000')
      .set('Authorization', adminAuth)
      .send({ title: 'New' });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('DELETE /api/v1/movies/:id returns 200 when movie deleted', async () => {
    const res = await request(app)
      .delete(`/api/v1/movies/${existingMovieId}`)
      .set('Authorization', adminAuth);
    expect(res.status).toBe(200);
    expect(res.body.message).toContain('thành công');
  });

  it('DELETE /api/v1/movies/:id returns 404 when movie not found', async () => {
    const res = await request(app)
      .delete('/api/v1/movies/00000000-0000-0000-0000-000000000000')
      .set('Authorization', adminAuth);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  describe('Admin-only protection (JWT/RBAC)', () => {
    const validBody = { title: 'Phim Mới', durationMinutes: 100 };

    it('returns 401 UNAUTHORIZED when no access token is provided', async () => {
      const post = await request(app).post('/api/v1/movies').send(validBody);
      const patch = await request(app).patch(`/api/v1/movies/${existingMovieId}`).send({ status: 'ended' });
      const del = await request(app).delete(`/api/v1/movies/${existingMovieId}`);
      for (const res of [post, patch, del]) {
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('UNAUTHORIZED');
      }
    });

    it('ignores spoofed x-user-role header and still returns 401', async () => {
      const res = await request(app)
        .post('/api/v1/movies')
        .set('x-user-role', 'admin')
        .send(validBody);
      expect(res.status).toBe(401);
    });

    it('returns 401 for an expired token', async () => {
      const res = await request(app)
        .post('/api/v1/movies')
        .set('Authorization', bearer({ role: 'admin' }, { expiresInSeconds: -10 }))
        .send(validBody);
      expect(res.status).toBe(401);
    });

    it('returns 401 for a token signed with a different secret', async () => {
      const res = await request(app)
        .post('/api/v1/movies')
        .set('Authorization', bearer({ role: 'admin' }, { secret: 'attacker-secret' }))
        .send(validBody);
      expect(res.status).toBe(401);
    });

    it('returns 403 FORBIDDEN_ROLE for customer, staff and manager', async () => {
      for (const role of ['customer', 'staff', 'manager']) {
        const res = await request(app)
          .post('/api/v1/movies')
          .set('Authorization', bearer({ role, cinemaId: 'cn-01' }))
          .send(validBody);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
      }
    });

    it('keeps public catalog endpoints accessible without a token', async () => {
      const res = await request(app).get('/api/v1/movies');
      expect(res.status).toBe(200);
    });
  });

  describe('Vietnam Timezone Bounds & Multi-field Search Query', () => {
    it('computes half-open UTC bounds for Asia/Ho_Chi_Minh calendar dates and rejects invalid dates', () => {
      expect(isValidCalendarDate('2024-02-29')).toBe(true);
      expect(isValidCalendarDate('2026-02-30')).toBe(false);
      expect(isValidCalendarDate('2026-99-99')).toBe(false);
      expect(vietnamDayBounds('2026-11-25')).toEqual({
        startIso: '2026-11-24T17:00:00.000Z',
        nextStartIso: '2026-11-25T17:00:00.000Z',
      });
      expect(vietnamDayBounds('2026-02-30')).toBeNull();
      expect(vietnamDayBounds('2026-99-99')).toBeNull();
    });

    it('rejects impossible calendar dates on GET /api/v1/movies with 400 VALIDATION_ERROR', async () => {
      for (const badDate of ['2026-99-99', '2026-02-30']) {
        const res = await request(app).get(`/api/v1/movies?date=${badDate}`);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('applies UTC+7 day boundaries and on_sale status when filtering movies by showtime date', async () => {
      const whereCalls = [];
      const countChain = { first: () => Promise.resolve({ count: '0' }) };
      const rowsChain = {
        select() { return this; },
        orderBy() { return this; },
        offset() { return this; },
        limit() { return Promise.resolve([]); },
      };
      const queryBuilder = {
        whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
        whereExists(fn) {
          const sub = {
            select() { return this; },
            from() { return this; },
            whereRaw() { return this; },
            where(...args) { whereCalls.push(args); return this; },
            andWhere(...args) { whereCalls.push(args); return this; },
          };
          fn.call(sub);
          return this;
        },
        clone() {
          return {
            count() { return countChain; },
            ...rowsChain,
          };
        },
      };
      const repo = new MovieRepository(() => queryBuilder);
      await repo.findMany({ date: '2026-11-25' });
      expect(whereCalls).toContainEqual(['showtimes.status', 'on_sale']);
      expect(whereCalls).toContainEqual(['showtimes.starts_at', '>=', '2026-11-24T17:00:00.000Z']);
      expect(whereCalls).toContainEqual(['showtimes.starts_at', '<', '2026-11-25T17:00:00.000Z']);
    });

    it('filters showtimes by on_sale status when filtering movies by cinemaId', async () => {
      const cinemaId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
      const joinCalls = [];
      const whereCalls = [];
      const countChain = { first: () => Promise.resolve({ count: '0' }) };
      const rowsChain = {
        select() { return this; },
        orderBy() { return this; },
        offset() { return this; },
        limit() { return Promise.resolve([]); },
      };
      const queryBuilder = {
        whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
        whereExists(fn) {
          const sub = {
            select() { return this; },
            from() { return this; },
            join(...args) { joinCalls.push(args); return this; },
            whereRaw() { return this; },
            where(...args) { whereCalls.push(args); return this; },
            andWhere(...args) { whereCalls.push(args); return this; },
          };
          fn.call(sub);
          return this;
        },
        clone() {
          return {
            count() { return countChain; },
            ...rowsChain,
          };
        },
      };
      const repo = new MovieRepository(() => queryBuilder);
      await repo.findMany({ cinemaId });
      expect(joinCalls).toEqual([['rooms', 'rooms.id', 'showtimes.room_id']]);
      expect(whereCalls).toContainEqual(['showtimes.status', 'on_sale']);
      expect(whereCalls).toContainEqual(['rooms.cinema_id', cinemaId]);
    });

    it('excludes movies that only have draft, started, or completed showtimes when filtering by cinemaId or date', async () => {
      const cinemaA = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
      const roomA = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
      const moviesTable = [
        { id: 'm-draft', title: 'Phim demo', created_at: '2026-01-01T00:00:00Z' },
        { id: 'm-started', title: 'Phim đã chiếu', created_at: '2026-01-02T00:00:00Z' },
        { id: 'm-mixed', title: 'Phim đang mở bán', created_at: '2026-01-03T00:00:00Z' },
      ];
      const roomsTable = [{ id: roomA, cinema_id: cinemaA }];
      const showtimesTable = [
        { id: 's-1', movie_id: 'm-draft', room_id: roomA, status: 'draft', starts_at: '2027-01-01T05:00:00.000Z' },
        { id: 's-2', movie_id: 'm-started', room_id: roomA, status: 'started', starts_at: '2027-01-01T06:00:00.000Z' },
        { id: 's-3', movie_id: 'm-mixed', room_id: roomA, status: 'draft', starts_at: '2027-01-01T07:00:00.000Z' },
        { id: 's-4', movie_id: 'm-mixed', room_id: roomA, status: 'on_sale', starts_at: '2027-01-01T08:00:00.000Z' },
        { id: 's-5', movie_id: 'm-mixed', room_id: roomA, status: 'on_sale', starts_at: '2027-01-01T10:00:00.000Z' },
      ];

      const makeSubBuilder = () => {
        let joinedRooms = false;
        const predicates = [];
        const sub = {
          select() { return this; },
          from() { return this; },
          join(table) {
            if (table === 'rooms') joinedRooms = true;
            return this;
          },
          whereRaw(raw) {
            if (raw.includes('showtimes.movie_id = movies.id')) {
              predicates.push((st, movie) => st.movie_id === movie.id);
            }
            return this;
          },
          where(col, opOrVal, maybeVal) {
            const hasOp = maybeVal !== undefined;
            const op = hasOp ? opOrVal : '=';
            const val = hasOp ? maybeVal : opOrVal;
            predicates.push((st) => {
              if (col === 'showtimes.status' && op === '=') return st.status === val;
              if (col === 'rooms.cinema_id' && op === '=') {
                if (!joinedRooms) return false;
                const room = roomsTable.find((r) => r.id === st.room_id);
                return room?.cinema_id === val;
              }
              if (col === 'showtimes.starts_at' && op === '>=') return st.starts_at >= val;
              return true;
            });
            return this;
          },
          andWhere(col, op, val) {
            predicates.push((st) => {
              if (col === 'showtimes.starts_at' && op === '<') return st.starts_at < val;
              return true;
            });
            return this;
          },
          matches(movie) {
            return showtimesTable.some((st) => predicates.every((fn) => fn(st, movie)));
          },
        };
        return sub;
      };

      const makeMainBuilder = (initialRows = [...moviesTable]) => {
        let currentRows = [...initialRows];
        const builder = {
          whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
          whereExists(fn) {
            const sub = makeSubBuilder();
            fn.call(sub);
            currentRows = currentRows.filter((m) => sub.matches(m));
            return this;
          },
          clone() {
            const snapshot = [...currentRows];
            return {
              count() {
                return { first: () => Promise.resolve({ count: String(snapshot.length) }) };
              },
              select() { return this; },
              orderBy() { return this; },
              offset(n) { currentRows = snapshot.slice(n); return this; },
              limit(n) { return Promise.resolve(currentRows.slice(0, n)); },
            };
          },
        };
        return builder;
      };

      const repo = new MovieRepository(() => makeMainBuilder());

      const byCinema = await repo.findMany({ cinemaId: cinemaA });
      expect(byCinema.total).toBe(1);
      expect(byCinema.rows.map((m) => m.id)).toEqual(['m-mixed']);

      const byDate = await repo.findMany({ date: '2027-01-01' });
      expect(byDate.total).toBe(1);
      expect(byDate.rows.map((m) => m.id)).toEqual(['m-mixed']);
    });

    it('filters on_sale showtimes by Vietnam timeSlot (morning/afternoon/evening)', async () => {
      const rawCalls = [];
      const whereCalls = [];
      const countChain = { first: () => Promise.resolve({ count: '0' }) };
      const rowsChain = {
        select() { return this; },
        orderBy() { return this; },
        offset() { return this; },
        limit() { return Promise.resolve([]); },
      };
      const queryBuilder = {
        whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
        whereExists(fn) {
          const sub = {
            select() { return this; },
            from() { return this; },
            whereRaw(sql) { rawCalls.push(sql); return this; },
            where(col, val) { whereCalls.push([col, val]); return this; },
          };
          fn.call(sub);
          return this;
        },
        clone() {
          return {
            count() { return countChain; },
            ...rowsChain,
          };
        },
      };
      const repo = new MovieRepository(() => queryBuilder);
      await repo.findMany({ timeSlot: 'evening' });
      expect(whereCalls).toContainEqual(['showtimes.status', 'on_sale']);
      expect(rawCalls.some((sql) => sql.includes("Asia/Ho_Chi_Minh") && sql.includes('>= 18'))).toBe(true);
    });

    it('builds ILIKE filters across title, genre, director, and cast in search()', async () => {
      const calls = [];
      const builder = {
        select() { return this; },
        whereNull(column) { expect(column).toBe('movies.archived_at'); return this; },
        where(fn) {
          const group = {
            whereILike(col, pat) { calls.push(['whereILike', col, pat]); return this; },
            orWhereILike(col, pat) { calls.push(['orWhereILike', col, pat]); return this; },
          };
          fn.call(group);
          return this;
        },
        orderBy() { return this; },
        limit() { return Promise.resolve([]); },
      };
      const repo = new MovieRepository(() => builder);
      await repo.search({ q: 'Trấn Thành', limit: 5 });
      expect(calls).toEqual([
        ['whereILike', 'movies.title', '%Trấn Thành%'],
        ['orWhereILike', 'movies.genre', '%Trấn Thành%'],
        ['orWhereILike', 'movies.director', '%Trấn Thành%'],
        ['orWhereILike', 'movies.cast', '%Trấn Thành%'],
      ]);
    });
  });
});
