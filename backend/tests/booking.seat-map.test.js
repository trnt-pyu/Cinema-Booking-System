import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

function appWith(seatMapService) {
  const app = createApp();
  app.set('seatMapService', seatMapService);
  return app;
}

describe('Showtime seat map API', () => {
  it('returns the seat map snapshot without requiring authentication', async () => {
    const seatMapService = {
      getByShowtimeId: vi.fn().mockResolvedValue({
        data: [{
          seatId: '11111111-1111-4111-8111-111111111111',
          rowLabel: 'A',
          seatNumber: 1,
          seatType: 'standard',
          status: 'available',
          amountVnd: 85000,
          couplePairId: null,
        }],
      }),
    };

    const response = await request(appWith(seatMapService))
      .get('/api/v1/showtimes/22222222-2222-4222-8222-222222222222/seats');

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      seatId: '11111111-1111-4111-8111-111111111111',
      status: 'available',
      amountVnd: 85000,
    });
    expect(seatMapService.getByShowtimeId).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
    );
  });

  it('rejects invalid IDs before calling the service', async () => {
    const seatMapService = { getByShowtimeId: vi.fn() };
    const response = await request(appWith(seatMapService))
      .get('/api/v1/showtimes/not-a-uuid/seats');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(seatMapService.getByShowtimeId).not.toHaveBeenCalled();
  });

  it('returns a not-found response for an unknown showtime', async () => {
    const error = new Error('Suất chiếu không tồn tại.');
    error.code = 'RESOURCE_NOT_FOUND';
    const seatMapService = { getByShowtimeId: vi.fn().mockRejectedValue(error) };
    const response = await request(appWith(seatMapService))
      .get('/api/v1/showtimes/22222222-2222-4222-8222-222222222222/seats');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('returns a generic server error when the service fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const error = new Error('SELECT * FROM bookings; password=secret');
      error.code = 'secret-connection-detail';
      const response = await request(appWith({ getByShowtimeId: vi.fn().mockRejectedValue(error) }))
        .get('/api/v1/showtimes/22222222-2222-4222-8222-222222222222/seats');
      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('INTERNAL_SERVER_ERROR');
      expect(JSON.stringify(response.body)).not.toContain(error.message);
      expect(log).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledWith('seat_map_unexpected_error');
      expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
      expect(JSON.stringify(log.mock.calls)).not.toContain('SELECT');
    } finally {
      log.mockRestore();
    }
  });
});
