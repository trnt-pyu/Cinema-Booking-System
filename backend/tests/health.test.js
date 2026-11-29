import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp({ database: { raw: async () => [{ '?column?': 1 }] } });

describe('Foundation API', () => {
  it('GET /api/v1/health returns 200', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'core-service' });
  });

  it('GET /api/v1/ready returns 200 when database replies', async () => {
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('connected');
  });

  it('GET /api/v1/ready returns 503 without database', async () => {
    const res = await request(createApp()).get('/api/v1/ready');
    expect(res.status).toBe(503);
  });

  it('unimplemented endpoint returns explicit 501', async () => {
    const res = await request(app).post('/api/v1/bookings').send({});
    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe('NOT_IMPLEMENTED');
    expect(res.body.error.details).toBeNull();
  });

  it('mounts auth endpoints under the public auth prefix', async () => {
    const prefixed = await request(app).post('/api/v1/auth/register');
    expect(prefixed.status).toBe(400);
    expect(prefixed.body.error.code).toBe('VALIDATION_ERROR');

    const unprefixed = await request(app).post('/api/v1/register');
    expect(unprefixed.status).toBe(404);
    expect(unprefixed.body.error.code).toBe('RESOURCE_NOT_FOUND');
    expect(unprefixed.body.error.details).toBeNull();
  });
});
