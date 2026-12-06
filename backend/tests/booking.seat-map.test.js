import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Writable } from 'node:stream';
import { createApp } from '../src/app.js';
import { createSecurityLogger } from '../src/config/security-logger.js';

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
    const lines = [];
    const logger = createSecurityLogger(new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    }));
    const error = new Error('SELECT * FROM bookings; password=secret');
    error.code = 'secret-connection-detail';
    const app = createApp({ logger });
    app.set('seatMapService', { getByShowtimeId: vi.fn().mockRejectedValue(error) });
    const response = await request(app)
      .get('/api/v1/showtimes/22222222-2222-4222-8222-222222222222/seats');
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(response.headers['cache-control']).toBe('no-store');
    const requestId = response.headers['x-request-id'];
    expect(requestId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
    const raw = lines.join('');
    const records = raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const moduleErrors = records.filter(record => record.event === 'seat_map_unexpected_error');
    expect(moduleErrors).toHaveLength(1);
    expect(moduleErrors[0]).toMatchObject({ reqId: requestId, level: 50 });
    const httpLogs = records.filter(record => record.event === 'http_request');
    expect(httpLogs).toHaveLength(1);
    expect(httpLogs[0]).toMatchObject({
      reqId: requestId,
      route: '/api/v1/showtimes/:id/seats',
      statusCode: 500,
    });
    const body = JSON.stringify(response.body);
    expect(body).not.toContain(error.message);
    for (const sensitive of ['secret', 'SELECT', error.code]) {
      expect(raw).not.toContain(sensitive);
      expect(body).not.toContain(sensitive);
    }
  });
});
