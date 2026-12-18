import { test, expect } from '@playwright/test';
import { BACKEND, ORIGIN } from '../fixtures/qa.js';

test('D10-F01 Core health, database readiness and same-origin proxy', async ({ request }) => {
  for (const base of [BACKEND, ORIGIN]) {
    const health = await request.get(`${base}/api/v1/health`);
    expect(health.status()).toBe(200);
    expect((await health.json()).status).toBe('ok');
    const ready = await request.get(`${base}/api/v1/ready`);
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toMatchObject({ status: 'ready', database: 'connected' });
  }
});

test('D10-F02 Guest cannot read profile or mutate movie catalog', async ({ request }) => {
  const profile = await request.get('/api/v1/users/me');
  expect(profile.status()).toBe(401);
  const mutation = await request.post('/api/v1/movies', { data: {} });
  expect(mutation.status()).toBe(401);
});

test('D10-F03 legacy ticket lookup cannot disclose ticket data', async ({ request }) => {
  const response = await request.get('/api/v1/tickets/lookup', { params: { bookingCode: 'D10-NONEXISTENT' } });
  expect(response.status()).toBe(410);
  const body = await response.json();
  expect(body.error?.code).toBe('LOOKUP_VERIFICATION_REQUIRED');
  expect(body.data).toBeUndefined();
  expect(response.headers()['cache-control']).toContain('no-store');
});

test('D10-F04 foreign-origin auth write rejected before credentials are processed', async ({ request }) => {
  const response = await request.post('/api/v1/auth/login', {
    headers: { Origin: 'https://foreign.example.test' },
    data: {},
  });
  expect(response.status()).toBe(403);
  expect((await response.json()).error?.code).toBe('FORBIDDEN_ORIGIN');
});
