import crypto from 'node:crypto';
import { setImmediate } from 'node:timers';
import express from 'express';
import request from 'supertest';
import nodemailer from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createPasswordResetRouter } from '../src/modules/auth/auth.routes.js';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { createPasswordResetSender } from '../src/modules/notification/email.sender.js';

// Records every query. With a tokens array, also applies reset-token queries to that state.
function recordingDatabase(rows = {}) {
  const ops = [];
  const reads = [];
  const matchingTokens = (table, filters) => {
    if (table !== 'password_reset_tokens') return undefined;
    return rows.tokens?.filter((row) =>
      filters.every(([column, operator, value]) => {
        if (typeof column === 'object') {
          return Object.entries(column).every(([key, expected]) => row[key] === expected);
        }
        if (operator === '>') return row[column] > value;
        if (operator === '<') return row[column] < value;
        if (Array.isArray(operator)) return operator.includes(row[column]);
        return row[column] === operator;
      }));
  };
  const writable = (value, returned) => Object.assign(Promise.resolve(value), { returning: async () => returned });
  const chain = (table, inTransaction, filters = [], locked = false, ordered = false) => ({
    where: (...args) => chain(table, inTransaction, [...filters, args], locked, ordered),
    whereIn: (...args) => chain(table, inTransaction, [...filters, args], locked, ordered),
    forUpdate: () => chain(table, inTransaction, filters, true, ordered),
    orderBy: () => chain(table, inTransaction, filters, locked, true),
    count: () => ({ first: async () => rows.quota ?? { count: String(matchingTokens(table, filters)?.length ?? 0) } }),
    whereNull: (column) => chain(table, inTransaction, [...filters, [column, null]], locked, ordered),
    first: async () => {
      reads.push({ table, inTransaction, locked, filters });
      const matches = matchingTokens(table, filters);
      if (matches) {
        if (ordered) matches.sort((a, b) => b.created_at - a.created_at);
        return matches[0] && { ...matches[0] };
      }
      return ordered ? rows.newestToken : rows[table];
    },
    update: (values) => {
      ops.push({ table, op: 'update', filters, values });
      const matches = matchingTokens(table, filters);
      matches?.forEach((row) => Object.assign(row, values));
      return writable(matches?.length ?? 1, matches ?? []);
    },
    insert: (values) => {
      ops.push({ table, op: 'insert', values });
      const id = rows.tokens ? `token-${ops.length}` : 'token-new';
      if (table === 'password_reset_tokens') rows.tokens?.push({ ...values, id, used: false });
      return writable([1], [{ id }]);
    },
    del: async () => {
      ops.push({ table, op: 'delete', filters });
      const matches = matchingTokens(table, filters);
      matches?.forEach((row) => rows.tokens.splice(rows.tokens.indexOf(row), 1));
      return matches?.length ?? 1;
    },
  });
  const database = (table) => chain(table, false);
  database.transaction = async (callback) => callback(Object.assign((table) => chain(table, true), { raw: (sql) => ({ raw: sql }) }));
  return { database, ops, reads };
}
const options = { jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes', verificationCodePepper: 'test-pepper' };
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('requestPasswordReset (#109)', () => {
  it('stores only the hash of a fresh token and emails the token for a verified account', async () => {
    const { database, ops } = recordingDatabase({ users: { id: 'u1', email_verified: true }, tokens: [] });
    const sendPasswordReset = vi.fn(async () => {});
    const service = createAuthService(database, { ...options, sendPasswordReset });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();

    const inserted = ops.find((op) => op.op === 'insert').values;
    const { token } = sendPasswordReset.mock.calls[0][0];
    expect(sendPasswordReset).toHaveBeenCalledWith({ email: 'a@example.com', token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), eventId: 'token-1', expiresAt: inserted.expires_at });
    expect(inserted.token_hash).toBe(crypto.createHmac('sha256', 'test-pepper').update(token).digest('hex'));
    expect(JSON.stringify(inserted)).not.toContain(token);
    expect(inserted.expires_at.getTime()).toBeGreaterThan(Date.now() + 29 * 60 * 1000);
    // Older links stop working when the new delivery succeeds.
    expect(ops.find((op) => op.op === 'update').values).toEqual({ used: true });
  });

  it.each([
    ['an unknown email', undefined],
    ['an unverified account', { id: 'u2', email_verified: false }],
  ])('answers the same and sends nothing for %s', async (_name, user) => {
    const { database, ops } = recordingDatabase({ users: user });
    const sendPasswordReset = vi.fn();
    const service = createAuthService(database, { ...options, sendPasswordReset });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();
    expect(sendPasswordReset).not.toHaveBeenCalled();
    expect(ops).toEqual([]);
  });

  it.each(['success', 'failure'])('uses REST for password reset without SMTP fallback on %s', async (outcome) => {
    const sendMail = vi.fn();
    const transport = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    try {
      const { database } = recordingDatabase({ users: { id: 'u1', email_verified: true }, tokens: [] });
      const sendPasswordReset = vi.fn(async () => { if (outcome === 'failure') throw new Error('REST failed'); });
      const app = createApp({ database });
      app.locals.jwtSecret = options.jwtSecret;
      app.locals.businessNotifications = { sendPasswordReset };
      const response = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'a@example.com' });
      expect(response.status).toBe(202);
      await app.locals.authService.drain();
      expect(sendPasswordReset).toHaveBeenCalledWith(expect.objectContaining({ email: 'a@example.com', eventId: 'token-1', expiresAt: expect.any(Date), token: expect.any(String) }), { requestId: expect.any(String) });
      expect(sendMail).not.toHaveBeenCalled();
    } finally { transport.mockRestore(); }
  });

  it('locks the user row before checking the cooldown', async () => {
    const { database, ops, reads } = recordingDatabase({
      users: { id: 'u1', email_verified: true },
      password_reset_tokens: { id: 'recent' },
    });
    const sendPasswordReset = vi.fn();
    const service = createAuthService(database, { ...options, sendPasswordReset });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();
    expect(sendPasswordReset).not.toHaveBeenCalled();
    expect(ops).toEqual([]);
    expect(reads.map(({ table, locked, inTransaction }) => [table, locked, inTransaction])).toEqual([
      ['users', false, false],
      ['users', true, true],
      ['password_reset_tokens', false, true],
    ]);
    expect(reads[1].filters).toEqual([[{ id: 'u1' }]]);
  });

  it('does not let a failing mailer change the answer', async () => {
    const { database } = recordingDatabase({ users: { id: 'u1', email_verified: true } });
    const service = createAuthService(database, { ...options, sendPasswordReset: async () => { throw new Error('SMTP down'); } });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();
  });

  it('sends nothing and changes nothing once the recipient has used the hourly quota', async () => {
    const { database, ops } = recordingDatabase({ users: { id: 'u1', email_verified: true }, quota: { count: '3' } });
    const sendPasswordReset = vi.fn();
    const service = createAuthService(database, { ...options, sendPasswordReset });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();
    expect(sendPasswordReset).not.toHaveBeenCalled();
    expect(ops).toEqual([]);
  });

  function deliveryFixture() {
    const tokens = [];
    const deliveries = [];
    const { database, ops } = recordingDatabase({ users: { id: 'u1', email_verified: true }, tokens });
    const service = createAuthService(database, {
      ...options,
      sendPasswordReset: ({ token }) => new Promise((resolve, reject) => deliveries.push({
        token,
        succeed: resolve,
        fail: () => reject(new Error('SMTP down')),
      })),
    });
    return {
      tokens,
      ops,
      async issue({ age = true } = {}) {
        if (age) tokens.forEach((row) => { row.created_at = new Date(+row.created_at - 120_000); });
        const before = deliveries.length;
        await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
        await tick();
        return deliveries[before];
      },
      reset: ({ token }) => service.resetPassword({ token, password: 'NewPassw0rd' }),
    };
  }

  it('preserves both reset links on an unconfirmed delivery', async () => {
    const tokens = [{ id: 'old', user_id: 'u1', used: false, created_at: new Date(Date.now() - 120_000) }];
    const { database } = recordingDatabase({ users: { id: 'u1', email_verified: true }, tokens });
    const service = createAuthService(database, { ...options, sendPasswordReset: async () => { throw Object.assign(new Error('uncertain'), { code: 'NOTIFICATION_DELIVERY_UNCONFIRMED' }); } });
    await service.requestPasswordReset({ email: 'a@example.com' });
    await service.drain();
    expect(tokens.map(({ used }) => used)).toEqual([false, false]);
  });

  it('drains only after a background delivery and settlement finish', async () => {
    const tokens = [];
    const { database } = recordingDatabase({ users: { id: 'u1', email_verified: true }, tokens });
    let finish;
    const service = createAuthService(database, { ...options, sendPasswordReset: () => new Promise((resolve) => { finish = resolve; }) });
    await service.requestPasswordReset({ email: 'a@example.com' });
    await tick();
    let drained = false;
    const draining = service.drain().then(() => { drained = true; });
    await tick();
    expect(drained).toBe(false);
    finish();
    await draining;
    expect(drained).toBe(true);
  });

  it('marks both failed links used and keeps the previous delivered link usable', async () => {
    const { issue, reset, tokens } = deliveryFixture();
    const first = await issue();
    first.succeed();
    await tick();
    const second = await issue();
    const third = await issue();
    second.fail();
    await tick();
    third.fail();
    await tick();

    expect(tokens.map(({ used }) => used)).toEqual([false, true, true]);
    await expect(reset(second)).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
    await expect(reset(third)).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
    await expect(reset(first)).resolves.toEqual({ passwordReset: true });
  });

  it.each([
    ['reports', () => vi.fn()],
    ['survives a throwing logger while it reports', () => vi.fn(() => { throw new Error('log sink down'); })],
  ])('%s a failed reset delivery to onPasswordResetDeliveryFailure and still voids the link', async (_label, makeHook) => {
    const hook = makeHook();
    const tokens = [];
    const deliveries = [];
    const { database } = recordingDatabase({ users: { id: 'u1', email_verified: true }, tokens });
    const service = createAuthService(database, {
      ...options,
      onPasswordResetDeliveryFailure: hook,
      sendPasswordReset: () => new Promise((_resolve, reject) => deliveries.push(() => reject(new Error('SMTP down')))),
    });
    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();
    deliveries[0]();
    await tick();

    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook.mock.calls[0][0].message).toBe('SMTP down');
    expect(tokens.map(({ used }) => used)).toEqual([true]);
  });

  it('enforces the cooldown after each consecutive SMTP failure', async () => {
    const { issue, reset } = deliveryFixture();
    const first = await issue();
    first.succeed();
    await tick();

    for (let i = 0; i < 2; i += 1) {
      const failed = await issue();
      failed.fail();
      await tick();
      expect(await issue({ age: false })).toBeUndefined();
    }

    await expect(reset(first)).resolves.toEqual({ passwordReset: true });
  });

  it('counts consecutive SMTP failures toward the hourly quota after the cooldown', async () => {
    const { issue, reset } = deliveryFixture();
    const first = await issue();
    first.succeed();
    await tick();

    for (let i = 0; i < 2; i += 1) {
      const failed = await issue();
      failed.fail();
      await tick();
    }

    expect(await issue()).toBeUndefined();
    await expect(reset(first)).resolves.toEqual({ passwordReset: true });
  });

  it('can reset with the delivered link while a replacement is pending', async () => {
    const { issue, reset } = deliveryFixture();
    const first = await issue();
    first.succeed();
    await tick();
    const pending = await issue();

    try {
      await expect(reset(first)).resolves.toEqual({ passwordReset: true });
    } finally {
      pending.fail();
      await tick();
    }
    await expect(reset(pending)).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
  });

  it('does not revive a used token when its pending delivery fails', async () => {
    const { issue, reset, tokens } = deliveryFixture();
    const first = await issue();
    first.succeed();
    await tick();
    const pending = await issue();
    try {
      await expect(reset(pending)).resolves.toEqual({ passwordReset: true });
    } finally {
      pending.fail();
      await tick();
    }

    expect(tokens.map(({ used }) => used)).toEqual([true, true]);
    await expect(reset(first)).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
    await expect(reset(pending)).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
  });

  it.each(['a newer link was delivered', 'the newer link was redeemed'])(
    'does not reactivate a superseded link after a pending delivery fails when %s',
    async (reason) => {
      const { issue, reset, ops } = deliveryFixture();
      const first = await issue();
      const newer = await issue();
      if (reason === 'the newer link was redeemed') {
        await expect(reset(newer)).resolves.toEqual({ passwordReset: true });
      }
      newer.succeed();
      await tick();
      first.fail();
      await tick();
      expect(ops.some((op) => op.op === 'delete')).toBe(false);
      expect(ops.filter((op) => op.op === 'update' && op.table === 'password_reset_tokens')
        .every((op) => op.values.used === true)).toBe(true);
      await expect(reset(first)).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
      await expect(reset(newer)).resolves.toEqual(
        reason === 'the newer link was redeemed' ? { error: 'INVALID_RESET_TOKEN' } : { passwordReset: true },
      );
    },
  );

  it('fails closed the same way for every email when no pepper or JWT secret is configured', async () => {
    vi.stubEnv('AUTH_VERIFICATION_PEPPER', '');
    vi.stubEnv('AUTH_JWT_SECRET', '');
    try {
      const sendPasswordReset = vi.fn();
      for (const user of [undefined, { id: 'u2', email_verified: false }, { id: 'u1', email_verified: true }]) {
        const { database, ops } = recordingDatabase({ users: user });
        const service = createAuthService(database, { jwtSecret: '', sendPasswordReset });
        await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ error: 'AUTH_NOT_CONFIGURED' });
        await expect(service.resetPassword({ token: 'x'.repeat(43), password: 'Password1' })).resolves.toEqual({ error: 'AUTH_NOT_CONFIGURED' });
        expect(ops).toEqual([]);
      }
      expect(sendPasswordReset).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reports a missing mailer the same way for every email', async () => {
    const { database } = recordingDatabase();
    const service = createAuthService(database, options);

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE' });
  });
});

describe('resetPassword (#109)', () => {
  const token = 'A'.repeat(43);

  it('rejects an unknown, used or expired token without changing anything', async () => {
    const { database, ops } = recordingDatabase({ password_reset_tokens: undefined });
    const service = createAuthService(database, options);

    await expect(service.resetPassword({ token, password: 'NewPassw0rd' })).resolves.toEqual({ error: 'INVALID_RESET_TOKEN' });
    expect(ops).toEqual([]);
  });

  it('changes the password, bumps the authorization version and revokes every session', async () => {
    const { database, ops, reads } = recordingDatabase({
      users: { id: 'u1' },
      password_reset_tokens: { id: 't1', user_id: 'u1' },
    });
    const service = createAuthService(database, options);

    await expect(service.resetPassword({ token, password: 'NewPassw0rd' })).resolves.toEqual({ passwordReset: true });

    expect(reads.map(({ table, locked, inTransaction }) => [table, locked, inTransaction])).toEqual([
      ['password_reset_tokens', false, true],
      ['users', true, true],
      ['password_reset_tokens', true, true],
    ]);
    expect(reads[1].filters).toEqual([[{ id: 'u1' }]]);

    const byTable = (table) => ops.filter((op) => op.table === table && op.op === 'update');
    const userUpdate = byTable('users')[0].values;
    expect(userUpdate.password_hash).toMatch(/^scrypt\$/);
    expect(userUpdate.password_hash).not.toContain('NewPassw0rd');
    expect(userUpdate.authorization_version).toEqual({ raw: 'authorization_version + 1' });
    expect(byTable('refresh_sessions')[0].values).toHaveProperty('revoked_at');
    // The claimed token and every other outstanding token are spent.
    expect(byTable('password_reset_tokens').map((op) => op.values)).toEqual([{ used: true }, { used: true }]);
  });
});

describe('password reset routes (#109)', () => {
  const post = (service, path, body) => {
    const app = createApp({ database: () => { throw new Error('unexpected query'); } });
    app.locals.authService = service;
    return request(app).post(`/api/v1/auth/${path}`).send(body);
  };

  // The per-route express-rate-limit in auth.routes.js is what CodeQL js/missing-rate-limiting can see; the
  // pre-parser guard in app.js stays as the edge budget. Both use the same limit, so the effective quota is
  // 5 (forgot) / 10 (reset) per 15 minutes per IP. These tests prove the limits at runtime.
  describe('password reset rate limits (#133 review)', () => {
    const token = 'A'.repeat(43);
    const validForgot = { email: 'a@example.com' };
    const validReset = { token, password: 'NewPassw0rd' };
    const newApp = (service, securityOptions) => {
      const app = createApp({ database: () => { throw new Error('unexpected query'); }, securityOptions });
      app.locals.authService = service;
      return app;
    };
    const hit = (app, path, body, headers = {}) => request(app).post(`/api/v1/auth/${path}`).set(headers).send(body);

    it('lets 5 valid forgot-password requests reach the handler and blocks the 6th', async () => {
      const requestPasswordReset = vi.fn(async () => ({ accepted: true }));
      const app = newApp({ requestPasswordReset });
      for (let i = 0; i < 5; i += 1) expect((await hit(app, 'forgot-password', validForgot)).status).toBe(202);
      const blocked = await hit(app, 'forgot-password', validForgot);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect(blocked.headers['cache-control']).toBe('no-store');
      expect(requestPasswordReset).toHaveBeenCalledTimes(5);
    });

    it('lets 10 valid reset-password requests reach the handler and blocks the 11th', async () => {
      const resetPassword = vi.fn(async () => ({ error: 'INVALID_RESET_TOKEN' }));
      const app = newApp({ resetPassword });
      for (let i = 0; i < 10; i += 1) expect((await hit(app, 'reset-password', validReset)).status).toBe(400);
      const blocked = await hit(app, 'reset-password', validReset);
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect(blocked.headers['cache-control']).toBe('no-store');
      expect(resetPassword).toHaveBeenCalledTimes(10);
    });

    it('counts invalid bodies without reaching the handler', async () => {
      const resetPassword = vi.fn();
      const app = newApp({ resetPassword });
      for (let i = 0; i < 10; i += 1) expect((await hit(app, 'reset-password', {})).status).toBe(400);
      expect((await hit(app, 'reset-password', validReset)).status).toBe(429);
      expect(resetPassword).not.toHaveBeenCalled();
    });

    it('the route-level limiter blocks on its own and ignores a spoofed X-Forwarded-For', async () => {
      // Bare Express app without the app.js edge guard, so only the limiter in the route chain can answer 429.
      const requestPasswordReset = vi.fn(async () => ({ accepted: true }));
      const bare = express();
      bare.locals.authService = { requestPasswordReset };
      bare.use(express.json());
      bare.use('/api/v1/auth', createPasswordResetRouter({ forgotPassword: { limit: 2 } }));
      const statuses = [];
      for (let i = 0; i < 4; i += 1) statuses.push((await hit(bare, 'forgot-password', validForgot, { 'X-Forwarded-For': `203.0.113.${i}` })).status);
      expect(statuses).toEqual([202, 202, 429, 429]);
      expect(requestPasswordReset).toHaveBeenCalledTimes(2);
    });

    it('starts a new window after windowMs', async () => {
      const requestPasswordReset = vi.fn(async () => ({ accepted: true }));
      const app = newApp({ requestPasswordReset }, { forgotPassword: { limit: 1, windowMs: 300 } });
      expect((await hit(app, 'forgot-password', validForgot)).status).toBe(202);
      expect((await hit(app, 'forgot-password', validForgot)).status).toBe(429);
      await new Promise((resolve) => setTimeout(resolve, 450));
      expect((await hit(app, 'forgot-password', validForgot)).status).toBe(202);
    });

    it('keeps counters per app instance', async () => {
      const requestPasswordReset = vi.fn(async () => ({ accepted: true }));
      const first = newApp({ requestPasswordReset });
      const second = newApp({ requestPasswordReset });
      for (let i = 0; i < 5; i += 1) await hit(first, 'forgot-password', validForgot);
      expect((await hit(first, 'forgot-password', validForgot)).status).toBe(429);
      expect((await hit(second, 'forgot-password', validForgot)).status).toBe(202);
    });
  });

  it('forgot-password answers 202 with one body for any email', async () => {
    const requestPasswordReset = vi.fn(async () => ({ accepted: true }));
    const first = await post({ requestPasswordReset }, 'forgot-password', { email: 'A@Example.com ' });
    const second = await post({ requestPasswordReset }, 'forgot-password', { email: 'other@example.com' });

    expect(first.status).toBe(202);
    expect(second.body).toEqual(first.body);
    expect(requestPasswordReset).toHaveBeenNthCalledWith(1, { email: 'a@example.com' }, { requestId: expect.any(String) });
    expect(JSON.stringify(first.body)).not.toMatch(/userId|token|exist/i);
    expect(first.headers['cache-control']).toBe('no-store');
  });

  it('forgot-password validates input and reports a missing mailer as 503', async () => {
    expect((await post({}, 'forgot-password', { email: 'invalid' })).status).toBe(400);
    const service = { requestPasswordReset: async () => ({ error: 'NOTIFICATION_UNAVAILABLE' }) };
    for (const email of ['a@example.com', 'other@example.com']) {
      const unavailable = await post(service, 'forgot-password', { email });
      expect(unavailable.status).toBe(503);
      expect(unavailable.body.error).toEqual({
        code: 'NOTIFICATION_UNAVAILABLE',
        message: 'Email could not be sent. Please try again later.',
        details: null,
      });
    }
  });

  it.each([
    [{ token: 'short', password: 'NewPassw0rd' }],
    [{ token: 'A'.repeat(43), password: 'weak' }],
    [{ token: 'A'.repeat(43), password: 'x'.repeat(129) }],
    [{ token: 'A'.repeat(43) }],
    [{ token: ['A'.repeat(43)], password: 'NewPassw0rd' }],
  ])('reset-password rejects invalid input %j before calling the service', async (body) => {
    const resetPassword = vi.fn();
    const response = await post({ resetPassword }, 'reset-password', body);
    expect(response.status).toBe(400);
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('reset-password maps results to 200 and 400 without echoing the token', async () => {
    const token = 'A'.repeat(43);
    const ok = await post({ resetPassword: async () => ({ passwordReset: true }) }, 'reset-password', { token, password: 'NewPassw0rd' });
    const bad = await post({ resetPassword: async () => ({ error: 'INVALID_RESET_TOKEN' }) }, 'reset-password', { token, password: 'NewPassw0rd' });

    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ data: { passwordReset: true } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_RESET_TOKEN');
    expect(JSON.stringify(bad.body)).not.toContain(token);
  });
});

describe('password reset sender (#109)', () => {
  const smtp = { SMTP_HOST: 'smtp.test', SMTP_FROM: 'no-reply@cinema.local' };

  it('stays disabled without SMTP config', () => {
    expect(createPasswordResetSender({})).toBeNull();
  });

  it('puts the token in the URL fragment of the trusted frontend origin', async () => {
    const sendMail = vi.fn();
    const createTransport = vi.fn(() => ({ sendMail }));
    const sender = createPasswordResetSender({ ...smtp, FRONTEND_ORIGIN: 'https://cinema.example.test' }, createTransport);
    await sender({ email: 'a@example.com', token: 'TOKEN_123' });

    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    }));
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: 'a@example.com', from: 'no-reply@cinema.local' });
    expect(sendMail.mock.calls[0][0].text).toContain('https://cinema.example.test/reset-password#token=TOKEN_123');
    expect(sendMail.mock.calls[0][0].text).not.toContain('?token=');
  });

  it.each(['', 'javascript:alert(1)', 'not a url'])('falls back to the bare token when FRONTEND_ORIGIN is %j', async (origin) => {
    const sendMail = vi.fn();
    const sender = createPasswordResetSender({ ...smtp, FRONTEND_ORIGIN: origin }, () => ({ sendMail }));
    await sender({ email: 'a@example.com', token: 'TOKEN_123' });

    expect(sendMail.mock.calls[0][0].text).toContain('TOKEN_123');
    expect(sendMail.mock.calls[0][0].text).not.toMatch(/javascript:|https?:/);
  });
});
