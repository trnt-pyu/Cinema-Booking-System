import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('authentication API contract', () => {
  it.each(['/register', '/login', '/verify-email', '/refresh', '/logout'])(
    'exposes POST /api/v1/auth%s',
    async (path) => {
      const response = await request(createApp()).post(`/api/v1/auth${path}`).set('Origin', 'http://localhost:5173').send({});

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    },
  );
});
