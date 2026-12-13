import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { trustedOrigin } from '../src/middleware/api-hardening.js';

// One FRONTEND_ORIGIN policy for startup, CORS and the Auth cookie endpoints: the same configuration must give the same answer in all three.
const USER = '11111111-1111-4111-8111-111111111111';
function authApp(proxyEnv) {
  const app = createApp({ proxyEnv });
  app.locals.authService = {
    login: vi.fn().mockResolvedValue({ accessToken: 'access', refreshToken: 'secret-refresh', expiresIn: 900, userId: USER }),
    refresh: vi.fn(), logout: vi.fn(),
  };
  return app;
}
// Production also needs the (unchanged) D09 verified-ingress policy before public Auth answers at all.
const INGRESS = { D09_PROXY_MODE: 'trusted', D09_TRUSTED_PROXY_IPS: '10.0.0.1', D09_PUBLIC_AUTH_ENABLED: 'true' };
const login = (app, origin) => {
  const req = request(app).post('/api/v1/auth/login');
  return (origin ? req.set('Origin', origin) : req).send({ email: 'user@example.com', password: 'Password1' });
};

afterEach(() => vi.unstubAllEnvs());

const table = [
  // label, env, starts, origin used by the browser, expected login status, Secure cookie
  ['development default', { NODE_ENV: 'development' }, true, 'http://localhost:5173', 200, false],
  ['development explicit origin', { NODE_ENV: 'development', FRONTEND_ORIGIN: 'http://localhost:5180' }, true, 'http://localhost:5180', 200, false],
  ['development malformed', { NODE_ENV: 'development', FRONTEND_ORIGIN: 'not a url' }, false, 'http://localhost:5173', 403, false],
  ['development trailing slash', { NODE_ENV: 'development', FRONTEND_ORIGIN: 'http://localhost:5173/' }, false, 'http://localhost:5173', 403, false],
  ['development wildcard', { NODE_ENV: 'development', FRONTEND_ORIGIN: '*' }, false, 'http://localhost:5173', 403, false],
  ['production HTTPS', { NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://cinema.example', ...INGRESS }, true, 'https://cinema.example', 200, true],
  ['production HTTPS trailing slash', { NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://cinema.example/' }, false, 'https://cinema.example', 503, false],
  ['production HTTP', { NODE_ENV: 'production', FRONTEND_ORIGIN: 'http://cinema.example' }, false, 'http://cinema.example', 503, false],
  ['production missing', { NODE_ENV: 'production' }, false, 'https://cinema.example', 503, false],
  ['production isolated loopback staging', { NODE_ENV: 'production', STAGING_LOCAL: 'true', FRONTEND_ORIGIN: 'http://localhost:5580', ...INGRESS }, true, 'http://localhost:5580', 503, false],
];

describe('one exact FRONTEND_ORIGIN policy for startup, CORS and Auth cookies', () => {
  it.each(table)('%s', async (_label, env, starts, browserOrigin, loginStatus, secure) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    if (!env.FRONTEND_ORIGIN) vi.stubEnv('FRONTEND_ORIGIN', '');
    const configured = (() => { try { return trustedOrigin(env); } catch { return null; } })();
    expect(Boolean(configured)).toBe(starts);

    if (starts) {
      const app = authApp(env);
      const preflight = await request(app).options('/api/v1/auth/login').set('Origin', browserOrigin).set('Access-Control-Request-Method', 'POST');
      expect(preflight.headers['access-control-allow-origin']).toBe(browserOrigin);
      const foreign = await request(app).options('/api/v1/auth/login').set('Origin', 'https://attacker.example').set('Access-Control-Request-Method', 'POST');
      expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
      const response = await login(app, browserOrigin);
      expect(response.status).toBe(loginStatus);
      if (loginStatus === 503) expect(response.body.error.code).toBe('AUTH_NOT_CONFIGURED');
      expect((await login(app, 'https://attacker.example')).status).toBe(loginStatus === 503 ? 503 : 403);
      if (loginStatus === 200) {
        const cookie = response.headers['set-cookie'][0];
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('SameSite=Strict');
        expect(cookie).toContain('Path=/api/v1/auth');
        expect(/;\s*Secure/.test(cookie)).toBe(secure);
      } else expect(response.headers['set-cookie']).toBeUndefined();
    } else {
      expect(() => createApp({ proxyEnv: env })).toThrow();
      // The same bad value reaching the cookie endpoints some other way never trusts any origin and never sets a cookie.
      const app = authApp({ NODE_ENV: 'development' });
      const response = await login(app, browserOrigin);
      expect(response.status).toBe(loginStatus);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(app.locals.authService.login).not.toHaveBeenCalled();
    }
  });
});
