import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('D-08 Core Helmet ownership', () => {
  it('keeps Helmet enabled by default for standalone Core', async () => {
    const response = await request(createApp()).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.headers['content-security-policy']).toBeTruthy();
    expect(response.headers['strict-transport-security']).toBeTruthy();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('does not duplicate outer staging Helmet when explicitly disabled', async () => {
    const response = await request(createApp({ helmetOptions: false })).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.headers['content-security-policy']).toBeUndefined();
    expect(response.headers['strict-transport-security']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBeUndefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
