import crypto from 'node:crypto';
import { setImmediate } from 'node:timers';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { createPasswordResetSender } from '../src/modules/notification/email.sender.js';

// Records every query. `rows` maps a table to the row `first()` returns for it.
function recordingDatabase(rows = {}) {
  const ops = [];
  const reads = [];
  // update() and insert() are awaitable and also support .returning(), like knex.
  const writable = (value, returned) => Object.assign(Promise.resolve(value), { returning: async () => returned });
  const chain = (table, inTransaction, filters = [], locked = false, ordered = false) => ({
    where: (...args) => chain(table, inTransaction, [...filters, args], locked, ordered),
    whereIn: (...args) => chain(table, inTransaction, [...filters, args], locked, ordered),
    forUpdate: () => chain(table, inTransaction, filters, true, ordered),
    orderBy: () => chain(table, inTransaction, filters, locked, true),
    count: () => ({ first: async () => rows.quota ?? { count: '0' } }),
    whereNull: (column) => chain(table, inTransaction, [...filters, [column, null]], locked, ordered),
    first: async () => {
      reads.push({ table, inTransaction, locked, filters });
      return ordered ? rows.newestToken : rows[table];
    },
    update: (values) => { ops.push({ table, op: 'update', filters, values }); return writable(1, rows.superseded ?? []); },
    insert: (values) => { ops.push({ table, op: 'insert', values }); return writable([1], [{ id: 'token-new' }]); },
    del: async () => { ops.push({ table, op: 'delete', filters }); return 1; },
  });
  const database = (table) => chain(table, false);
  database.transaction = async (callback) => callback(Object.assign((table) => chain(table, true), { raw: (sql) => ({ raw: sql }) }));
  return { database, ops, reads };
}
const options = { jwtSecret: 'test-secret', verificationCodePepper: 'test-pepper' };
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('requestPasswordReset (#109)', () => {
  it('stores only the hash of a fresh token and emails the token for a verified account', async () => {
    const { database, ops } = recordingDatabase({ users: { id: 'u1', email_verified: true } });
    const sendPasswordReset = vi.fn(async () => {});
    const service = createAuthService(database, { ...options, sendPasswordReset });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();

    const inserted = ops.find((op) => op.op === 'insert').values;
    const { token } = sendPasswordReset.mock.calls[0][0];
    expect(sendPasswordReset).toHaveBeenCalledWith({ email: 'a@example.com', token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    expect(inserted.token_hash).toBe(crypto.createHmac('sha256', 'test-pepper').update(token).digest('hex'));
    expect(JSON.stringify(inserted)).not.toContain(token);
    expect(inserted.expires_at.getTime()).toBeGreaterThan(Date.now() + 29 * 60 * 1000);
    // Older links stop working when a new one is issued.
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

  it('withdraws the unsent link and revives the replaced ones when delivery fails', async () => {
    const { database, ops } = recordingDatabase({
      users: { id: 'u1', email_verified: true },
      superseded: [{ id: 'old-1' }, { id: 'old-2' }],
      newestToken: { id: 'token-new', used: false },
    });
    const service = createAuthService(database, { ...options, sendPasswordReset: async () => { throw new Error('SMTP down'); } });

    await expect(service.requestPasswordReset({ email: 'a@example.com' })).resolves.toEqual({ accepted: true });
    await tick();
    await tick();
    const removed = ops.find((op) => op.op === 'delete');
    expect(removed.filters).toEqual([[{ id: 'token-new' }]]);
    const revived = ops.filter((op) => op.op === 'update').at(-1);
    expect(revived.values).toEqual({ used: false });
    expect(revived.filters[0]).toEqual(['id', ['old-1', 'old-2']]);
  });

  it.each([
    ['a newer link exists', { id: 'later', used: false }],
    ['the link was already redeemed', { id: 'token-new', used: true }],
  ])('leaves the links alone when delivery fails but %s', async (_name, newestToken) => {
    const { database, ops } = recordingDatabase({
      users: { id: 'u1', email_verified: true },
      superseded: [{ id: 'old-1' }],
      newestToken,
    });
    const service = createAuthService(database, { ...options, sendPasswordReset: async () => { throw new Error('SMTP down'); } });

    await service.requestPasswordReset({ email: 'a@example.com' });
    await tick();
    await tick();
    expect(ops.some((op) => op.op === 'delete')).toBe(false);
    expect(ops.filter((op) => op.op === 'update').every((op) => op.values.used === true)).toBe(true);
  });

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

  it('forgot-password answers 202 with one body for any email', async () => {
    const requestPasswordReset = vi.fn(async () => ({ accepted: true }));
    const first = await post({ requestPasswordReset }, 'forgot-password', { email: 'A@Example.com ' });
    const second = await post({ requestPasswordReset }, 'forgot-password', { email: 'other@example.com' });

    expect(first.status).toBe(202);
    expect(second.body).toEqual(first.body);
    expect(requestPasswordReset).toHaveBeenNthCalledWith(1, { email: 'a@example.com' });
    expect(JSON.stringify(first.body)).not.toMatch(/userId|token|exist/i);
    expect(first.headers['cache-control']).toBe('no-store');
  });

  it('forgot-password validates input and reports a missing mailer as 503', async () => {
    expect((await post({}, 'forgot-password', { email: 'invalid' })).status).toBe(400);
    const unavailable = await post({ requestPasswordReset: async () => ({ error: 'NOTIFICATION_UNAVAILABLE' }) }, 'forgot-password', { email: 'a@example.com' });
    expect(unavailable.status).toBe(503);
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
    const sender = createPasswordResetSender({ ...smtp, FRONTEND_ORIGIN: 'https://cinema.example.test' }, () => ({ sendMail }));
    await sender({ email: 'a@example.com', token: 'TOKEN_123' });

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
