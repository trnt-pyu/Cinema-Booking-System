import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { SignJWT } from 'jose';
import { TextEncoder } from 'node:util';
import { Buffer } from 'node:buffer';
import { authenticate, optionalAuthenticate, requireRole, verifyAccessToken } from '../src/middleware/auth.middleware.js';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/config/auth.js';
import { TEST_JWT_SECRET } from './helpers/auth-token.js';

const key = (secret) => new TextEncoder().encode(secret);

async function makeToken(claims = {}, options = {}) {
  const {
    secret = TEST_JWT_SECRET,
    issuer = JWT_ISSUER,
    audience = JWT_AUDIENCE,
    exp = Math.floor(Date.now() / 1000) + 900,
  } = options;
  return new SignJWT({ userId: '11111111-1111-4111-8111-111111111111', role: 'admin', cinemaId: null, ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime(exp)
    .sign(key(secret));
}

describe('verifyAccessToken (jose: signature, alg, iss, aud, exp)', () => {
  it('accepts a well-formed token and returns the user', async () => {
    const token = await makeToken({ role: 'manager', cinemaId: 'cn-1' });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toEqual({
      userId: '11111111-1111-4111-8111-111111111111', role: 'manager', cinemaId: 'cn-1', authVersion: 0,
    });
  });

  it('rejects an expired token', async () => {
    const token = await makeToken({}, { exp: Math.floor(Date.now() / 1000) - 10 });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects a signed token without an expiration', async () => {
    const token = await new SignJWT({ userId: '11111111-1111-4111-8111-111111111111', role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .sign(key(TEST_JWT_SECRET));
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects a token signed with the wrong secret', async () => {
    const token = await makeToken({}, { secret: 'a-different-secret' });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects a wrong issuer', async () => {
    const token = await makeToken({}, { issuer: 'someone-else' });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects a wrong audience', async () => {
    const token = await makeToken({}, { audience: 'another-api' });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects alg=none', async () => {
    const encode = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
      userId: '11111111-1111-4111-8111-111111111111', role: 'admin', iss: JWT_ISSUER, aud: JWT_AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 900,
    })}.`;
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects invalid user IDs, roles and authorization versions', async () => {
    for (const claims of [{ userId: 'not-a-uuid' }, { role: 'owner' }, { authVersion: -1 }, { authVersion: '0' }]) {
      expect(await verifyAccessToken(await makeToken(claims), TEST_JWT_SECRET)).toBeNull();
    }
  });

  it('rejects a token without a role', async () => {
    const token = await makeToken({ role: undefined });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });
});

describe('authenticate + requireRole (RBAC at the backend)', () => {
  function app(role = 'admin') {
    const a = express();
    a.locals.jwtSecret = TEST_JWT_SECRET;
    a.locals.db = () => ({
      where: () => ({
        first: async () => ({ role, email_verified: true, authorization_version: 0 }),
      }),
    });
    a.post('/admin-only', authenticate, requireRole('admin'), (req, res) => res.json({ ok: true, user: req.user }));
    return a;
  }

  it('rejects a request with no token', async () => {
    const res = await request(app()).post('/admin-only');
    expect(res.status).toBe(401);
  });

  it('ignores a spoofed x-user-role header without a token', async () => {
    const res = await request(app()).post('/admin-only').set('x-user-role', 'admin');
    expect(res.status).toBe(401);
  });

  it('forbids a customer from an admin endpoint', async () => {
    const token = await makeToken({ role: 'customer' });
    const res = await request(app('customer')).post('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('allows a valid admin token', async () => {
    const token = await makeToken({ role: 'admin' });
    const res = await request(app()).post('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user.userId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('rejects an expired token at the endpoint', async () => {
    const token = await makeToken({ role: 'admin' }, { exp: Math.floor(Date.now() / 1000) - 10 });
    const res = await request(app()).post('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects a valid token when the database is not configured', async () => {
    const a = app();
    a.locals.db = null;
    const res = await request(a).post('/admin-only').set('Authorization', `Bearer ${await makeToken()}`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_DATABASE_UNAVAILABLE');
  });

  it('rejects a valid token for an unverified account', async () => {
    const a = express();
    a.locals.jwtSecret = TEST_JWT_SECRET;
    a.locals.db = () => ({
      where: () => ({
        first: async () => ({
          role: 'admin',
          email_verified: false,
          authorization_version: 0,
        }),
      }),
    });
    a.post('/admin-only', authenticate, requireRole('admin'), (_req, res) => res.json({ ok: true }));
    const token = await makeToken({ role: 'admin' });
    const response = await request(a)
      .post('/admin-only')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 503 if the account lookup fails', async () => {
    const a = app();
    a.locals.db = () => ({ where: () => ({ first: async () => { throw new Error('database offline'); } }) });
    const res = await request(a).post('/admin-only').set('Authorization', `Bearer ${await makeToken()}`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_DATABASE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('database offline');
  });

  it('returns 503 if assignment lookup fails', async () => {
    const a = app('manager');
    a.locals.db = (table) => table === 'users'
      ? {
        where: () => ({
          first: async () => ({
            role: 'manager',
            email_verified: true,
            authorization_version: 0,
          }),
        }),
      }
      : { where: () => ({ orderBy: () => ({ select: async () => { throw new Error('database offline'); } }) }) };
    const res = await request(a).post('/admin-only').set('Authorization', `Bearer ${await makeToken({ role: 'manager' })}`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_DATABASE_UNAVAILABLE');
  });
});


describe('optionalAuthenticate', () => {
  it('allows absent credentials but rejects invalid credentials instead of downgrading to guest', async () => {
    const app = express();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.db = () => ({
      where: () => ({
        first: async () => ({
          role: 'customer',
          email_verified: true,
          authorization_version: 1,
        }),
      }),
    });
    app.get('/optional', optionalAuthenticate, (req, res) => res.json({ role: req.user?.role ?? 'guest' }));
    expect((await request(app).get('/optional')).body.role).toBe('guest');
    expect((await request(app).get('/optional').set('Authorization', 'Bearer invalid')).status).toBe(401);
    expect((await request(app).get('/optional').set('Authorization', `Bearer ${await makeToken({ role: 'customer' })}`)).status).toBe(401);
    expect((await request(app).get('/optional').set('Authorization', `Bearer ${await makeToken({ role: 'customer', authVersion: 1 })}`)).body.role).toBe('customer');
  });

  it('rejects malformed Bearer headers even when the token itself is valid', async () => {
    const app = express();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.db = () => ({ where: () => ({ first: async () => ({ role: 'customer', authorization_version: 1 }) }) });
    app.get('/optional', optionalAuthenticate, (req, res) => res.json({ role: req.user?.role ?? 'guest' }));
    const token = await makeToken({ role: 'customer', authVersion: 1 });
    for (const header of [`Bearer ${token} extra`, `bearer ${token}`, `Bearer  ${token}`, 'Bearer', '']) {
      expect((await request(app).get('/optional').set('Authorization', header)).status).toBe(401);
    }
  });
});


describe('optionalAuthenticate (Guest fallback rules)', () => {
  function optionalApp() {
    const a = express();
    a.locals.jwtSecret = TEST_JWT_SECRET;
    a.get('/optional', optionalAuthenticate, (req, res) => {
      res.json({ role: req.user?.role ?? 'guest' });
    });
    return a;
  }

  it('allows Guest only when Authorization is absent', async () => {
    const response = await request(optionalApp()).get('/optional');
    expect(response.status).toBe(200);
    expect(response.body.role).toBe('guest');
  });

  it('rejects an empty Authorization header instead of downgrading to Guest', async () => {
    const response = await request(optionalApp()).get('/optional').set('Authorization', '');
    expect(response.status).toBe(401);
  });

  it('rejects malformed and invalid Bearer credentials instead of downgrading to Guest', async () => {
    for (const authorization of ['Basic abc', 'Bearer', 'Bearer invalid']) {
      const response = await request(optionalApp()).get('/optional').set('Authorization', authorization);
      expect(response.status).toBe(401);
    }
  });
});

describe('strict Bearer header parsing', () => {
  it('rejects extra parts, lowercase schemes and extra whitespace', async () => {
    const app = express();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.db = () => ({
      where: () => ({
        first: async () => ({
          role: 'customer',
          email_verified: true,
          authorization_version: 1,
        }),
      }),
    });
    app.get('/optional', optionalAuthenticate, (req, res) => {
      res.json({ role: req.user?.role ?? 'guest' });
    });
    const token = await makeToken({ role: 'customer', authVersion: 1 });
    for (const header of [`Bearer ${token} extra`, `bearer ${token}`, `Bearer  ${token}`, 'Bearer', '']) {
      expect((await request(app).get('/optional').set('Authorization', header)).status).toBe(401);
    }
  });
});


describe('optionalAuthenticate (Guest fallback rules)', () => {
  function optionalApp() {
    const app = express();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.post('/booking', optionalAuthenticate, (req, res) => {
      res.json({ role: req.user?.role ?? 'guest' });
    });
    return app;
  }

  it('allows Guest only when Authorization is absent', async () => {
    const response = await request(optionalApp()).post('/booking');
    expect(response.status).toBe(200);
    expect(response.body.role).toBe('guest');
  });

  it('rejects an empty Authorization header instead of downgrading to Guest', async () => {
    const response = await request(optionalApp()).post('/booking').set('Authorization', '');
    expect(response.status).toBe(401);
  });

  it('rejects malformed and invalid Bearer credentials instead of downgrading to Guest', async () => {
    for (const authorization of ['Basic abc', 'Bearer', 'Bearer invalid']) {
      const response = await request(optionalApp()).post('/booking').set('Authorization', authorization);
      expect(response.status).toBe(401);
    }
  });
});
