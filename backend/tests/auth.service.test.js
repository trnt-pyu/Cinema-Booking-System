import { freshRegistrationDatabase } from './helpers/fresh-registration-database.js';
import { duplicateRegistrationDatabase } from './helpers/registration-database.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import { createAuthService } from '../src/modules/auth/auth.service.js';

function databaseReturning(user) {
  return () => ({
    where() {
      return {
        first: async () => user,
      };
    },
  });
}

function verificationDatabase(whereCalls) {
  const salt = 'test-salt';
  const hash = crypto.scryptSync('Password1', salt, 64).toString('hex');
  const token = { id: 'token-1', used: false };
  const codeHash = crypto.createHmac('sha256', 'test-pepper').update('123456').digest('hex');
  const updateUser = vi.fn(async () => 1);
  const trx = (table) => {
    if (table === 'users') {
      return {
        where: () => ({
          forUpdate: () => ({ first: async () => ({ id: 'user-1', password_hash: `scrypt$${salt}$${hash}` }) }),
          update: updateUser,
        }),
      };
    }
    return {
      where(criteria) {
        whereCalls.push(criteria);
        return {
          where: () => ({
            orderBy: () => ({
              first: async () => criteria.code_hash === codeHash && !token.used ? token : undefined,
            }),
          }),
          update: async (patch) => {
            Object.assign(token, patch);
            return 1;
          },
        };
      },
    };
  };
  // verifyEmail checks the password before it opens the transaction (so the hash work never holds the users lock).
  const database = (table) => {
    if (table !== 'users') throw new Error('unexpected query outside transaction');
    return { where: () => ({ first: async () => ({ id: 'user-1', password_hash: `scrypt$${salt}$${hash}` }) }) };
  };
  database.transaction = async (callback) => callback(trx);
  const service = createAuthService(database, { verificationCodePepper: 'test-pepper' });
  return { service, token, updateUser };
}

describe('authentication service', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects login after valid credentials when email is unverified', async () => {
    const salt = 'test-salt';
    const passwordHash = crypto.scryptSync('Password1', salt, 64).toString('hex');
    const database = databaseReturning({
      id: 'user-1',
      email: 'customer@example.com',
      email_verified: false,
      password_hash: `scrypt$${salt}$${passwordHash}`,
    });

    await expect(
      createAuthService(database, { jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes' }).login({
        email: 'customer@example.com',
        password: 'Password1',
      }),
    ).resolves.toEqual({ error: 'EMAIL_NOT_VERIFIED' });
  });

  it.each(['IDEMPOTENCY_CONFLICT', 'NOTIFICATION_DELIVERY_UNCONFIRMED'])('keeps a fresh account and token on %s without retry', async (code) => {
    const { database, state } = freshRegistrationDatabase();
    const send = vi.fn(async () => { throw Object.assign(new Error(code), { code }); });
    const service = createAuthService(database, { verificationCodePepper: 'test-pepper', sendVerificationCode: send });
    await expect(service.register({ email: 'a@example.com', password: 'Password1' })).resolves.toEqual({ accepted: true });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toHaveLength(1);
    expect(state.users).toHaveLength(1);
    expect(state.tokens).toEqual([expect.objectContaining({ used: false })]);
    expect(state.locks).toEqual([]);
  });

  it.each(['NOTIFICATION_RATE_LIMITED', 'NOTIFICATION_VALIDATION_ERROR'])('voids only our code on %s when the account has been replaced', async (code) => {
    const { database, state } = freshRegistrationDatabase();
    const send = vi.fn(async () => {
      state.users[0].password_hash = 'replacement-hash';
      throw Object.assign(new Error(code), { code });
    });
    const service = createAuthService(database, { verificationCodePepper: 'test-pepper', sendVerificationCode: send });
    await service.register({ email: 'a@example.com', password: 'Password1' });
    expect(state.users).toEqual([expect.objectContaining({ password_hash: 'replacement-hash' })]);
    expect(state.tokens).toEqual([expect.objectContaining({ id: 'token-1', used: true })]);
    expect(state.locks).toEqual([{ table: 'users', criteria: { id: 'user-1' } }]);
    expect(state.tokenReads).toEqual([{ user_id: 'user-1' }]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps an account with another token and voids only the failed token', async () => {
    const { database, state } = freshRegistrationDatabase();
    const service = createAuthService(database, { verificationCodePepper: 'test-pepper', sendVerificationCode: async () => {
      state.tokens.push({ id: 'newer', user_id: 'user-1', used: false });
      throw new Error('delivery rejected');
    } });
    await service.register({ email: 'a@example.com', password: 'Password1' });
    expect(state.users).toHaveLength(1);
    expect(state.tokens.map(({ id, used }) => ({ id, used }))).toEqual([{ id: 'token-1', used: true }, { id: 'newer', used: false }]);
    expect(state.locks).toHaveLength(1);
    expect(state.tokenReads).toEqual([{ user_id: 'user-1' }]);
  });

  it('drain waits for slow verification compensation', async () => {
    const { database, state } = freshRegistrationDatabase();
    const transaction = database.transaction;
    let release, entered;
    const gate = new Promise((resolve) => { release = resolve; });
    const started = new Promise((resolve) => { entered = resolve; });
    let count = 0;
    database.transaction = async (callback) => {
      count += 1;
      if (count === 2) { entered(); await gate; }
      return transaction(callback);
    };
    const service = createAuthService(database, { verificationCodePepper: 'test-pepper', sendVerificationCode: async () => { throw new Error('rejected'); } });
    const registration = service.register({ email: 'a@example.com', password: 'Password1' });
    await started;
    let drained = false;
    const draining = service.drain().then(() => { drained = true; });
    await Promise.resolve();
    expect(drained).toBe(false);
    expect(state.users).toHaveLength(1);
    release();
    await expect(registration).resolves.toEqual({ accepted: true });
    await draining;
    expect(drained).toBe(true);
    expect(state.users).toEqual([]);
    expect(state.tokens).toEqual([]);
  });

  it('delivers the verification code but stores only its hash', async () => {
    const { database, state } = freshRegistrationDatabase();
    const delivered = [];
    const service = createAuthService(database, {
      jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes',
      verificationCodePepper: 'test-pepper',
      sendVerificationCode: async (payload) => { expect(state.committed).toBe(true); delivered.push(payload); },
    });

    await expect(
      service.register({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ accepted: true });

    expect(state.committed).toBe(true);
    expect(delivered).toHaveLength(1);
    expect(delivered[0].email).toBe('customer@example.com');
    expect(delivered[0].code).toMatch(/^\d{6}$/);
    expect(delivered[0].eventId).toBe(state.tokens[0].id);
    expect(delivered[0].expiresAt.getTime()).toBe(state.tokens[0].created_at.getTime() + 15 * 60 * 1000);
    expect(state.tokens).toHaveLength(1);
    expect(state.tokens[0]).not.toHaveProperty('code');
    expect(state.tokens[0].code_hash).toBe(
      crypto.createHmac('sha256', 'test-pepper').update(delivered[0].code).digest('hex'),
    );
  });

  describe('registering an email that already has an account (#110)', () => {
    const input = { email: 'customer@example.com', password: 'Password1' };
    const options = { jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes', verificationCodePepper: 'test-pepper' };

    it('sends a notice, not a code, to a verified owner and reports the same result as a new account', async () => {
      const { database, state } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
      const notices = [];
      const codes = [];
      const service = createAuthService(database, {
        ...options,
        sendVerificationCode: async (payload) => codes.push(payload),
        sendAccountExistsNotice: async (payload) => notices.push(payload),
      });

      await expect(service.register(input)).resolves.toEqual({ accepted: true });
      expect(notices).toEqual([{ email: 'customer@example.com', eventId: expect.any(String) }]);
      expect(codes).toHaveLength(0);
      expect(state.tokens).toHaveLength(0);
      expect(state.user.password_hash).toBe('original-hash');
    });

    it('sends the notice only after the user row lock is released', async () => {
      const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
      const run = database.transaction;
      let open = false;
      database.transaction = async (callback) => {
        open = true;
        try { return await run(callback); } finally { open = false; }
      };
      const openDuringNotice = [];
      const service = createAuthService(database, {
        ...options,
        sendVerificationCode: async () => {},
        sendAccountExistsNotice: async () => openDuringNotice.push(open),
      });

      await service.register(input);
      expect(openDuringNotice).toEqual([false]);
    });

    it('caps notices per recipient while every attempt still gets the same answer', async () => {
      const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
      const notices = [];
      const service = createAuthService(database, {
        ...options,
        sendVerificationCode: async () => {},
        sendAccountExistsNotice: async (p) => notices.push(p),
      });

      for (let i = 0; i < 5; i += 1) {
        await expect(service.register(input)).resolves.toEqual({ accepted: true });
      }
      expect(notices).toHaveLength(3);
      await expect(service.register({ ...input, email: 'other@example.com' })).resolves.toEqual({ accepted: true });
    });

    it('uses stable distinct window slots and enforces the sliding limit across a boundary', async () => {
      vi.useFakeTimers();
      try {
        const windowMs = 15 * 60 * 1000;
        const boundary = Math.floor(Date.now() / windowMs) * windowMs + windowMs;
        vi.setSystemTime(boundary - 1000);
        const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
        const notices = [];
        const make = () => createAuthService(database, { ...options, sendVerificationCode: async () => {}, sendAccountExistsNotice: async (message) => notices.push(message.eventId) });
        const first = make();
        await first.register(input);
        await first.register(input);
        const restarted = make();
        await restarted.register(input);
        // The v1 receipt key must remain byte-identical through the security refactor.
        const window = Math.floor((boundary - 1000) / windowMs);
        const bytes = crypto.createHmac('sha256', 'test-pepper')
          .update(`account-exists:v1:customer@example.com:${window}:0`).digest().subarray(0, 16);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = bytes.toString('hex');
        expect(notices[0]).toBe(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`);
        expect(notices[2]).toBe(notices[0]);
        expect(notices[1]).not.toBe(notices[0]);
        vi.setSystemTime(boundary + 1000);
        await first.register(input);
        expect(new Set([notices[0], notices[1], notices[3]]).size).toBe(3);
        await first.register(input);
        expect(notices).toHaveLength(4);
        vi.setSystemTime(boundary + windowMs + 1000);
        await first.register(input);
        expect(notices).toHaveLength(5);
      } finally { vi.useRealTimers(); }
    });

    it('sends exactly three notices for four concurrent registrations', async () => {
      const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
      const sendAccountExistsNotice = vi.fn(async () => {});
      const service = createAuthService(database, { ...options, sendVerificationCode: async () => {}, sendAccountExistsNotice });
      const results = await Promise.all(Array.from({ length: 4 }, () => service.register(input)));
      expect(results).toEqual(Array(4).fill({ accepted: true }));
      expect(sendAccountExistsNotice).toHaveBeenCalledTimes(3);
      expect(new Set(sendAccountExistsNotice.mock.calls.map(([message]) => message.eventId)).size).toBe(3);
    });

    it('replaces the unverified password and invalidates older codes when sending a fresh code', async () => {
      const oldToken = { used: false, code_hash: 'old-code-hash' };
      const { database, state } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: false }, [oldToken]);
      const codes = [];
      const service = createAuthService(database, {
        ...options,
        sendVerificationCode: async (payload) => codes.push(payload),
      });

      await expect(service.register(input)).resolves.toEqual({ accepted: true });
      expect(codes).toHaveLength(1);
      expect(state.tokens).toHaveLength(2);
      expect(state.tokens[0]).toEqual({ ...oldToken, used: true });
      expect(state.tokens[1].user_id).toBe('user-9');
      expect(state.tokens[1].code_hash).toBe(
        crypto.createHmac('sha256', 'test-pepper').update(codes[0].code).digest('hex'),
      );
      expect(state.user.password_hash).toMatch(/^scrypt\$/);
      const [, salt, digest] = state.user.password_hash.split('$');
      expect(crypto.scryptSync(input.password, salt, 64).toString('hex')).toBe(digest);
    });

    it.each(['staff', 'manager', 'admin'])('leaves an unverified %s account untouched and answers the same', async (role) => {
      const tokens = [{ used: false, code_hash: 'old-code-hash' }];
      const { database, state } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: false, role }, tokens);
      const sendVerificationCode = vi.fn();
      const service = createAuthService(database, { ...options, sendVerificationCode });

      await expect(service.register(input)).resolves.toEqual({ accepted: true });
      expect(sendVerificationCode).not.toHaveBeenCalled();
      expect(state.user.password_hash).toBe('original-hash');
      expect(state.tokens).toEqual(tokens);
    });

    it('returns the same result at the recipient limit without sending or changing state', async () => {
      const tokens = [{ used: true }, { used: true }, { used: false }];
      const { database, state } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: false }, tokens);
      const sendVerificationCode = vi.fn();
      const service = createAuthService(database, { ...options, sendVerificationCode });

      await expect(service.register(input)).resolves.toEqual({ accepted: true });
      expect(sendVerificationCode).not.toHaveBeenCalled();
      expect(state.user.password_hash).toBe('original-hash');
      expect(state.tokens).toEqual(tokens);
    });

    it.each([true, false])('answers an SMTP outage with the public 202 outcome and logs it (verified=%s)', async (verified) => {
      const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: verified });
      const fail = async () => { throw new Error('SMTP unavailable'); };
      const onDeliveryFailure = vi.fn();
      const service = createAuthService(database, { ...options, sendVerificationCode: fail, sendAccountExistsNotice: fail, onDeliveryFailure });

      await expect(service.register(input)).resolves.toEqual({ accepted: true });
      expect(onDeliveryFailure).toHaveBeenCalledOnce();
    });

    it('still lets an admin see the conflict when creating a staff account', async () => {
      const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
      const service = createAuthService(database, { ...options, sendVerificationCode: async () => {} });

      await expect(service.createStaff(input)).resolves.toEqual({ error: 'CONFLICT' });
    });
  });

  it('fails registration instead of silently skipping verification delivery', async () => {
    const { database, state } = freshRegistrationDatabase();
    const service = createAuthService(database, {
      jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes',
      verificationCodePepper: 'test-pepper',
    });

    await expect(
      service.register({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE' });
    expect(state.committed).toBe(false);
  });

  it('keeps 503 on an SMTP outage when an Admin creates Staff, since that caller is already authorised', async () => {
    const { database, state } = freshRegistrationDatabase();
    const service = createAuthService(database, {
      jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes',
      verificationCodePepper: 'test-pepper',
      sendVerificationCode: async () => { throw new Error('SMTP unavailable'); },
    });

    await expect(service.createStaff({ email: 'staff@example.com', password: 'Password1' })).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE' });
    expect(state.committed).toBe(true);
    expect(state.users).toEqual([]);
    expect(state.tokens).toEqual([]);
    expect(state.locks).toEqual([{ table: 'users', criteria: { id: 'user-1' } }]);
    expect(state.tokenReads).toEqual([{ user_id: 'user-1' }]);
  });

  it('compensates a new registration on SMTP failure but still answers 202', async () => {
    const { database, state } = freshRegistrationDatabase();
    const service = createAuthService(database, {
      jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes',
      verificationCodePepper: 'test-pepper',
      sendVerificationCode: async () => {
        throw new Error('SMTP unavailable');
      },
    });

    await expect(
      service.register({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ accepted: true });
    expect(state.committed).toBe(true);
    expect(state.users).toEqual([]);
    expect(state.tokens).toEqual([]);
    expect(state.locks).toEqual([{ table: 'users', criteria: { id: 'user-1' } }]);
    expect(state.tokenReads).toEqual([{ user_id: 'user-1' }]);
  });

  it('keeps a fresh user and live code when delivery is unconfirmed', async () => {
    const { database, state } = freshRegistrationDatabase();
    const service = createAuthService(database, {
      verificationCodePepper: 'test-pepper',
      sendVerificationCode: async () => { throw Object.assign(new Error('uncertain'), { code: 'NOTIFICATION_DELIVERY_UNCONFIRMED' }); },
    });
    await expect(service.register({ email: 'customer@example.com', password: 'Password1' })).resolves.toEqual({ accepted: true });
    expect(state.committed).toBe(true);
    expect(state.users).toHaveLength(1);
    expect(state.tokens[0].used).toBe(false);
  });

  it('uses stable, distinct notice event IDs per window and slot across restarts', async () => {
    const { database } = duplicateRegistrationDatabase({ id: 'user-9', email_verified: true });
    const notices = [];
    const make = () => createAuthService(database, { verificationCodePepper: 'test-pepper', sendVerificationCode: async () => {}, sendAccountExistsNotice: async (p) => notices.push(p) });
    const first = make();
    const input = { email: 'customer@example.com', password: 'Password1' };
    for (let i = 0; i < 4; i += 1) await first.register(input);
    expect(notices).toHaveLength(3);
    await make().register(input);
    expect(notices[3].eventId).toBe(notices[0].eventId);
    expect(new Set(notices.slice(0, 3).map((notice) => notice.eventId)).size).toBe(3);
    for (const notice of notices) expect(notice.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('verifies email with the correct code hash and password', async () => {
    const whereCalls = [];
    const { service, token, updateUser } = verificationDatabase(whereCalls);

    await expect(
      service.verifyEmail({ email: 'customer@example.com', code: '123456', password: 'Password1' }),
    ).resolves.toEqual({ email: 'customer@example.com', emailVerified: true });
    expect(token.used).toBe(true);
    expect(updateUser).toHaveBeenCalledWith(expect.objectContaining({ email_verified: true }));

    expect(whereCalls[0]).toEqual({
      user_id: 'user-1',
      code_hash: crypto.createHmac('sha256', 'test-pepper').update('123456').digest('hex'),
      used: false,
    });
    expect(whereCalls[0]).not.toHaveProperty('code');
  });

  it.each([
    ['correct code and different password', '123456', 'Different1Password'],
    ['wrong code and correct password', '654321', 'Password1'],
  ])('rejects %s without using the token', async (_scenario, code, password) => {
    const { service, token, updateUser } = verificationDatabase([]);

    await expect(service.verifyEmail({ email: 'customer@example.com', code, password }))
      .resolves.toEqual({ error: 'INVALID_CODE' });
    expect(token.used).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('returns AUTH_NOT_CONFIGURED without inserting a refresh session when AUTH_JWT_SECRET is missing', async () => {
    vi.stubEnv('AUTH_JWT_SECRET', '');
    const salt = 'test-salt';
    const passwordHash = crypto.scryptSync('Password1', salt, 64).toString('hex');
    const insertedSessions = [];
    const database = (table) => {
      if (table === 'users') {
        return {
          where: () => ({
            first: async () => ({
              id: 'user-1',
              email: 'customer@example.com',
              role: 'customer',
              email_verified: true,
              password_hash: `scrypt$${salt}$${passwordHash}`,
            }),
          }),
        };
      }
      if (table === 'refresh_sessions') {
        return {
          insert(values) {
            insertedSessions.push(values);
            return { returning: async () => [{ id: 'sess-1' }] };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    };
    const service = createAuthService(database, {
      verificationCodePepper: 'test-pepper',
    });

    await expect(
      service.login({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ error: 'AUTH_NOT_CONFIGURED' });
    expect(insertedSessions).toHaveLength(0);
  });
});
