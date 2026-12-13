import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { readRefreshCookie } from '../src/modules/auth/auth.cookie.js';

const origin = 'http://localhost:5173';
function setup(options) {
  const app = createApp(options);
  const service = {
    login: vi.fn().mockResolvedValue({ accessToken: 'access', refreshToken: 'secret-refresh', expiresIn: 900, userId: '11111111-1111-4111-8111-111111111111' }),
    refresh: vi.fn().mockResolvedValue({ accessToken: 'next-access', refreshToken: 'next-refresh', expiresIn: 900, userId: '11111111-1111-4111-8111-111111111111' }),
    logout: vi.fn().mockResolvedValue({ loggedOut: true }),
  };
  app.locals.authService = service;
  return { app, service };
}
afterEach(() => vi.unstubAllEnvs());
describe('refresh cookie and CSRF protection', () => {
  it('sets an HttpOnly strict cookie, rotates it and clears it on logout', async () => {
    const { app, service } = setup();
    const login = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: 'user@example.com', password: 'Password1' });
    expect(login.status).toBe(200);
    expect(login.body.data).toEqual({ accessToken: 'access', expiresIn: 900, userId: '11111111-1111-4111-8111-111111111111' });
    expect(login.headers['cache-control']).toBe('no-store');
    const cookie = login.headers['set-cookie'][0];
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/api/v1/auth');
    expect(cookie).not.toContain('Secure');
    const refresh = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookie.split(';')[0]).set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(refresh.status).toBe(200);
    expect(service.refresh).toHaveBeenCalledWith({ refreshToken: 'secret-refresh', userId: '11111111-1111-4111-8111-111111111111' });
    expect(refresh.body.data).toEqual({ accessToken: 'next-access', expiresIn: 900, userId: '11111111-1111-4111-8111-111111111111' });
    const rotated = refresh.headers['set-cookie'][0];
    expect(rotated).toContain('next-refresh');
    const logout = await request(app).post('/api/v1/auth/logout').set('Origin', origin).set('Cookie', rotated.split(';')[0]).set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(logout.status).toBe(200);
    expect(service.logout).toHaveBeenCalledWith({ refreshToken: 'next-refresh', userId: '11111111-1111-4111-8111-111111111111' });
    expect(logout.headers['set-cookie'][0]).toContain('Expires=Thu, 01 Jan 1970');
  });
  it.each(['/login', '/refresh', '/logout'])('rejects untrusted or absent origin for %s', async (path) => {
    const { app, service } = setup();
    for (const value of [undefined, 'https://attacker.example', 'null', `${origin}.attacker.example`]) {
      let req = request(app).post(`/api/v1/auth${path}`).set('Cookie', 'cinema_refresh=secret-refresh');
      if (value) req = req.set('Origin', value);
      const res = await req.send({ email: 'user@example.com', password: 'Password1' });
      expect(res.status).toBe(403);
    }
    expect(service.login).not.toHaveBeenCalled();
    expect(service.refresh).not.toHaveBeenCalled();
    expect(service.logout).not.toHaveBeenCalled();
  });
  it.each(['/login', '/refresh', '/logout'])('rejects a missing Origin even with a trusted Referer for %s', async (path) => {
    const { app, service } = setup();
    const response = await request(app).post(`/api/v1/auth${path}`).set('Referer', `${origin}/profile`)
      .send({ email: 'user@example.com', password: 'Password1' });
    expect(response.status).toBe(403);
    expect(service.login).not.toHaveBeenCalled();
    expect(service.refresh).not.toHaveBeenCalled();
    expect(service.logout).not.toHaveBeenCalled();
  });
  it('fails closed for production HTTP even when local staging and forwarded HTTPS headers are supplied', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('STAGING_LOCAL', 'true');
    vi.stubEnv('FRONTEND_ORIGIN', origin);
    const { app, service } = setup({ proxyEnv: { NODE_ENV: 'test', FRONTEND_ORIGIN: origin } });
    const response = await request(app).post('/api/v1/auth/login').set('Origin', origin)
      .set('X-Forwarded-Proto', 'https').send({ email: 'user@example.com', password: 'Password1' });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('AUTH_NOT_CONFIGURED');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(service.login).not.toHaveBeenCalled();
  });
  it.each([
    ['missing', undefined],
    ['invalid', 'not a url'],
    ['HTTP', origin],
  ])('returns 503 without calling the service for a %s production FRONTEND_ORIGIN on all three cookie endpoints', async (_label, configured) => {
    vi.stubEnv('NODE_ENV', 'production');
    if (configured === undefined) vi.stubEnv('FRONTEND_ORIGIN', '');
    else vi.stubEnv('FRONTEND_ORIGIN', configured);
    const { app, service } = setup({ proxyEnv: { NODE_ENV: 'test', FRONTEND_ORIGIN: origin } });
    for (const path of ['/login', '/refresh', '/logout']) {
      const response = await request(app).post(`/api/v1/auth${path}`).set('Origin', origin).set('Cookie', 'cinema_refresh=secret-refresh')
        .send({ email: 'user@example.com', password: 'Password1' });
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('AUTH_NOT_CONFIGURED');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect(service.login).not.toHaveBeenCalled();
    expect(service.refresh).not.toHaveBeenCalled();
    expect(service.logout).not.toHaveBeenCalled();
  });
  it('sets a Secure cookie in production with a configured HTTPS origin', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FRONTEND_ORIGIN', 'https://cinema.example');
    const { app } = setup({ proxyEnv: { NODE_ENV: 'test', FRONTEND_ORIGIN: 'https://cinema.example' } });
    const response = await request(app).post('/api/v1/auth/login').set('Origin', 'https://cinema.example')
      .send({ email: 'user@example.com', password: 'Password1' });
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie'][0]).toContain('Secure');
  });
  it('clears an invalid session cookie but does not clear another account cookie', async () => {
    const { app, service } = setup();
    service.logout.mockResolvedValueOnce({ error: 'UNAUTHORIZED' }).mockResolvedValueOnce({ error: 'SESSION_MISMATCH' });
    const call = () => request(app).post('/api/v1/auth/logout').set('Origin', origin)
      .set('Cookie', 'cinema_refresh=secret-refresh').set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    const invalid = await call();
    expect(invalid.status).toBe(401);
    expect(invalid.headers['set-cookie'][0]).toContain('Expires=Thu, 01 Jan 1970');
    const mismatch = await call();
    expect(mismatch.status).toBe(401);
    expect(mismatch.headers['set-cookie']).toBeUndefined();
  });
  it.each(['cinema_refresh=first; cinema_refresh=second', 'cinema_refresh=%E0%A4%A'])('rejects duplicate or malformed cookies', async (cookie) => {
    const { app, service } = setup();
    const response = await request(app).post('/api/v1/auth/refresh').set('Origin', origin)
      .set('Cookie', cookie).set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(response.status).toBe(400);
    expect(service.refresh).not.toHaveBeenCalled();
  });
  it('does not trust a cookie-parser JSON cookie (j:) as a refresh token', async () => {
    const { app, service } = setup();
    const response = await request(app).post('/api/v1/auth/refresh').set('Origin', origin)
      .set('Cookie', 'cinema_refresh=j:{"token":"x"}').set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(response.status).toBe(400);
    expect(service.refresh).not.toHaveBeenCalled();
  });
  it('reads the refresh cookie through cookie-parser next to unrelated cookies and decodes percent-escapes', async () => {
    const { app, service } = setup();
    const response = await request(app).post('/api/v1/auth/refresh').set('Origin', origin)
      .set('Cookie', 'theme=dark; cinema_refresh=abc%2Bdef; other=1').set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(response.status).toBe(200);
    expect(service.refresh).toHaveBeenCalledWith({ refreshToken: 'abc+def', userId: '11111111-1111-4111-8111-111111111111' });
  });
  it('a lookalike cookie name is not the refresh cookie', async () => {
    const { app, service } = setup();
    const response = await request(app).post('/api/v1/auth/refresh').set('Origin', origin)
      .set('Cookie', 'x_cinema_refresh=nope; cinema_refresh_old=nope').set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(response.status).toBe(400);
    expect(service.refresh).not.toHaveBeenCalled();
  });
  it('sets Secure for an HTTPS frontend and rejects body-only refresh tokens', async () => {
    vi.stubEnv('FRONTEND_ORIGIN', 'https://cinema.example');
    const { app, service } = setup();
    const login = await request(app).post('/api/v1/auth/login').set('Origin', 'https://cinema.example').send({ email: 'user@example.com', password: 'Password1' });
    expect(login.headers['set-cookie'][0]).toContain('Secure');
    const refresh = await request(app).post('/api/v1/auth/refresh').set('Origin', 'https://cinema.example').send({ refreshToken: 'secret-refresh', userId: '11111111-1111-4111-8111-111111111111' });
    expect(refresh.status).toBe(400);
    expect(service.refresh).not.toHaveBeenCalled();
  });
});

describe('cookie parsing scope', () => {
  it('does not read cookie credentials from a direct call without the trusted Origin, even when already parsed', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('FRONTEND_ORIGIN', origin);
    for (const requestOrigin of [undefined, 'null', 'https://other.example', `${origin}.attacker.example`]) {
      const req = { headers: { origin: requestOrigin, cookie: 'cinema_refresh=fixture' }, cookies: { cinema_refresh: 'fixture' } };
      expect(readRefreshCookie(req)).toBeUndefined();
    }
    expect(readRefreshCookie({ headers: { origin, cookie: 'cinema_refresh=fixture' } })).toBe('fixture');
  });
});
