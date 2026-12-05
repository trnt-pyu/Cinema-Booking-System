import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const trusted = 'https://cinema.example';
const untrusted = ['https://attacker.example', `${trusted}.attacker.example`, 'http://cinema.example', 'null'];
// FRONTEND_ORIGIN is read when the app is created.
function app() {
  vi.stubEnv('FRONTEND_ORIGIN', trusted);
  return createApp();
}
const preflight = (target, origin) => request(target).options('/api/v1/auth/refresh')
  .set('Origin', origin)
  .set('Access-Control-Request-Method', 'POST')
  .set('Access-Control-Request-Headers', 'authorization,x-session-user');

afterEach(() => vi.unstubAllEnvs());

describe('CORS', () => {
  it('allows credentialed requests and preflight from the configured frontend', async () => {
    const target = app();
    const response = await preflight(target, trusted);
    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(trusted);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    const health = await request(target).get('/api/v1/health').set('Origin', trusted);
    expect(health.headers['access-control-allow-origin']).toBe(trusted);
  });

  // The header may be absent or name the trusted origin; both make the browser block the caller.
  it.each(untrusted)('never grants %s access', async (origin) => {
    const target = app();
    for (const response of [await preflight(target, origin), await request(target).get('/api/v1/health').set('Origin', origin)]) {
      expect(response.headers['access-control-allow-origin']).not.toBe(origin);
      expect(response.headers['access-control-allow-origin']).not.toBe('*');
    }
  });
});
