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
  return new SignJWT({ userId: 'user-1', role: 'admin', cinemaId: null, ...claims })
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
      userId: 'user-1', role: 'manager', cinemaId: 'cn-1',
    });
  });

  it('returns the session identifier when the access token is session-bound', async () => {
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const token = await makeToken({ sessionId });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toEqual({
      userId: 'user-1',
      role: 'admin',
      cinemaId: null,
      sessionId,
    });
  });

  it('rejects an expired token', async () => {
    const token = await makeToken({}, { exp: Math.floor(Date.now() / 1000) - 10 });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects a signed token without an expiration', async () => {
    const token = await new SignJWT({ userId: 'user-1', role: 'admin' })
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
      userId: 'user-1', role: 'admin', iss: JWT_ISSUER, aud: JWT_AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 900,
    })}.`;
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });

  it('rejects a token without a role', async () => {
    const token = await makeToken({ role: undefined });
    await expect(verifyAccessToken(token, TEST_JWT_SECRET)).resolves.toBeNull();
  });
});

describe('authenticate + requireRole (RBAC at the backend)', () => {
  function app() {
    const a = express();
    a.locals.jwtSecret = TEST_JWT_SECRET;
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
    const res = await request(app()).post('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('allows a valid admin token', async () => {
    const token = await makeToken({ role: 'admin' });
    const res = await request(app()).post('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user.userId).toBe('user-1');
  });

  it('rejects an expired token at the endpoint', async () => {
    const token = await makeToken({ role: 'admin' }, { exp: Math.floor(Date.now() / 1000) - 10 });
    const res = await request(app()).post('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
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
