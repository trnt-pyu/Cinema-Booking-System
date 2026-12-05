import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { replaceSeatsSchema } from '../src/modules/cinema/cinema.schema.js';
import { authTestDatabase, bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

function appWith(service) {
  const app = createApp({ database: createAuthDatabase() });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  app.locals.db = authTestDatabase();
  app.set('cinemaService', service);
  return app;
}

describe('cinema API contract', () => {
  it('rejects duplicate seats in the same room before calling the service', () => {
    const parsed = replaceSeatsSchema.safeParse({
      seats: [
        { rowLabel: 'A', seatNumber: 1 },
        { rowLabel: 'A', seatNumber: 1, seatType: 'vip' },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('requires reciprocal, distinct couple seat IDs in the same payload', () => {
    const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const first = { id: a, rowLabel: 'A', seatNumber: 1, seatType: 'couple', couplePairId: b };
    const second = { id: b, rowLabel: 'A', seatNumber: 2, seatType: 'couple', couplePairId: a };
    expect(replaceSeatsSchema.safeParse({ seats: [first, second] }).success).toBe(true);
    expect(replaceSeatsSchema.safeParse({ seats: [first] }).success).toBe(false);
    expect(replaceSeatsSchema.safeParse({ seats: [first, { ...second, couplePairId: b }] }).success).toBe(false);
    expect(replaceSeatsSchema.safeParse({ seats: [first, { ...second, id: a.toUpperCase() }] }).success).toBe(false);
    expect(replaceSeatsSchema.safeParse({ seats: [{ ...first, seatType: 'standard' }] }).success).toBe(false);
  });

  it('lists cinemas with pagination', async () => {
    const service = {
      listCinemas: vi.fn().mockResolvedValue({
        data: [{ id: 'c1', name: 'Cinema', address: 'Address' }],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      }),
    };
    const res = await request(appWith(service)).get('/api/v1/cinemas?q=Cinema');
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBe(1);
    expect(service.listCinemas).toHaveBeenCalledWith(expect.objectContaining({ q: 'Cinema' }));
  });

  it('serves the legacy rooms query for the admin frontend', async () => {
    const cinemaId = '11111111-1111-4111-8111-111111111111';
    const service = { listRooms: vi.fn().mockResolvedValue({ data: [{ id: 'room-1' }] }) };
    const res = await request(appWith(service)).get(`/api/v1/rooms?cinemaId=${cinemaId}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(service.listRooms).toHaveBeenCalledWith(cinemaId);
    expect((await request(appWith(service)).get('/api/v1/rooms?cinemaId=invalid')).status).toBe(400);
  });

  it('accepts both POST and PUT seat replacement for admins', async () => {
    const service = { replaceSeats: vi.fn().mockResolvedValue({ data: [] }) };
    const url = '/api/v1/rooms/11111111-1111-4111-8111-111111111111/seats';
    for (const method of ['post', 'put']) {
      const res = await request(appWith(service))[method](url).set('Authorization', bearer({ role: 'admin' }))
        .send({ seats: [{ rowLabel: 'A', seatNumber: 1 }] });
      expect(res.status).toBe(200);
    }
    expect(service.replaceSeats).toHaveBeenCalledTimes(2);
  });

  it('requires an access token for management endpoints', async () => {
    const service = { createCinema: vi.fn() };
    const res = await request(appWith(service)).post('/api/v1/cinemas').send({ name: 'X', address: 'Y' });
    expect(res.status).toBe(401);
    expect(service.createCinema).not.toHaveBeenCalled();
  });

  it('forbids non-admin roles', async () => {
    const service = { createCinema: vi.fn() };
    const res = await request(appWith(service))
      .post('/api/v1/cinemas')
      .set('Authorization', bearer({ role: 'customer' }))
      .send({ name: 'X', address: 'Y' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('creates a cinema for admin', async () => {
    const service = {
      createCinema: vi.fn().mockResolvedValue({ data: { id: 'c1', name: 'X', address: 'Y' } }),
    };
    const res = await request(appWith(service))
      .post('/api/v1/cinemas')
      .set('Authorization', bearer({ role: 'admin' }))
      .send({ name: 'X', address: 'Y' });
    expect(res.status).toBe(201);
    expect(service.createCinema).toHaveBeenCalledWith({ name: 'X', address: 'Y' });
  });

  it('maps referenced-resource conflicts to 409', async () => {
    const error = new Error('Không thể xóa cụm rạp đang có phòng chiếu.');
    error.code = 'RESOURCE_IN_USE';
    error.status = 409;
    const service = { deleteCinema: vi.fn().mockRejectedValue(error) };
    const res = await request(appWith(service))
      .delete('/api/v1/cinemas/11111111-1111-4111-8111-111111111111')
      .set('Authorization', bearer({ role: 'admin' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RESOURCE_IN_USE');
  });

  it('rejects empty update bodies', async () => {
    const service = { updateCinema: vi.fn() };
    const res = await request(appWith(service))
      .patch('/api/v1/cinemas/11111111-1111-4111-8111-111111111111')
      .set('Authorization', bearer({ role: 'admin' }))
      .send({});
    expect(res.status).toBe(400);
    expect(service.updateCinema).not.toHaveBeenCalled();
  });

  it('rejects invalid UUID path parameters', async () => {
    const service = { getCinema: vi.fn() };
    const res = await request(appWith(service)).get('/api/v1/cinemas/not-a-uuid');
    expect(res.status).toBe(400);
    expect(service.getCinema).not.toHaveBeenCalled();
  });
});

describe('cinema API with a fake database', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  function appWithDatabase(cinema) {
    const authDatabase = createAuthDatabase();
    const database = (table) => {
      if (table === 'cinemas') return { where: () => ({ first: async () => cinema }) };
      if (table === 'rooms') return { where: () => ({ count: () => ({ first: async () => ({ count: '1' }) }) }) };
      return authDatabase(table);
    };
    const app = createApp({ database });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    return app;
  }

  it('returns 404 for an unknown cinema', async () => {
    const res = await request(appWithDatabase()).get(`/api/v1/cinemas/${id}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'RESOURCE_NOT_FOUND', details: null });
  });

  it('returns 409 when deleting a cinema with rooms', async () => {
    const res = await request(appWithDatabase({ id }))
      .delete(`/api/v1/cinemas/${id}`)
      .set('Authorization', bearer({ role: 'admin' }));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'RESOURCE_IN_USE', details: null });
  });

  it('returns 400 when replacing seats with duplicate positions', async () => {
    const res = await request(appWithDatabase())
      .put(`/api/v1/rooms/${id}/seats`)
      .set('Authorization', bearer({ role: 'admin' }))
      .send({ seats: [{ rowLabel: 'A', seatNumber: 1 }, { rowLabel: 'A', seatNumber: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'seats.1' }),
    ]));
  });
});
