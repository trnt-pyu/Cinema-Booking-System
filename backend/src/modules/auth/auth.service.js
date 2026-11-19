import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const ACCESS_TOKEN_TTL_SECONDS = 900;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFICATION_CODE_TTL_MS = 15 * 60 * 1000;

class NotificationUnavailableError extends Error {
  constructor(cause) {
    super('Verification code sender is not configured or unavailable', { cause });
    this.code = 'NOTIFICATION_UNAVAILABLE';
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashVerificationCode(code, pepper) {
  if (!pepper) throw new Error('A verification code pepper is not configured');
  return crypto.createHmac('sha256', pepper).update(String(code)).digest('hex');
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derivedKey.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const [, salt, hash] = String(storedHash).split('$');
  if (!salt || !hash) return false;
  const derivedKey = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey);
}

function createAccessToken(user, secret) {
  if (!secret) throw new Error('AUTH_JWT_SECRET is not configured');
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    userId: user.id,
    role: user.role,
    cinemaId: user.cinema_id ?? null,
    exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS,
  });
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function createRefreshToken() {
  return crypto.randomBytes(48).toString('base64url');
}

function unavailable() {
  return { error: 'UNAVAILABLE' };
}

function withoutSessionId(tokens) {
  const publicTokens = { ...tokens };
  delete publicTokens.sessionId;
  return publicTokens;
}

export function createAuthService(database, options = {}) {
  const secret = options.jwtSecret || process.env.AUTH_JWT_SECRET;
  const verificationPepper =
    options.verificationCodePepper || process.env.AUTH_VERIFICATION_PEPPER || secret;
  const sendVerificationCode = options.sendVerificationCode;

  if (!database) {
    return {
      async register() { return unavailable(); },
      async login() { return unavailable(); },
      async verifyEmail() { return unavailable(); },
      async refresh() { return unavailable(); },
      async logout() { return unavailable(); },
    };
  }

  async function issueSession(user, trx = database) {
    const refreshToken = createRefreshToken();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const [session] = await trx('refresh_sessions').insert({
      user_id: user.id,
      token_hash: hashToken(refreshToken),
      expires_at: expiresAt,
    }).returning(['id']);
    return {
      accessToken: createAccessToken(user, secret),
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      sessionId: session.id,
    };
  }

  return {
    async register({ email, password }) {
      if (!sendVerificationCode) return { error: 'NOTIFICATION_UNAVAILABLE' };
      const passwordHash = await hashPassword(password);
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const codeHash = hashVerificationCode(code, verificationPepper);
      try {
        return await database.transaction(async (trx) => {
          const [user] = await trx('users').insert({
            email,
            password_hash: passwordHash,
            role: 'customer',
            email_verified: false,
          }).returning(['id']);
          await trx('email_verification_tokens').insert({
            user_id: user.id,
            code_hash: codeHash,
            expires_at: new Date(Date.now() + VERIFICATION_CODE_TTL_MS),
          });
          try {
            await sendVerificationCode({ email, code });
          } catch (error) {
            throw new NotificationUnavailableError(error);
          }
          return { userId: user.id };
        });
      } catch (error) {
        if (error?.code === '23505') return { error: 'CONFLICT' };
        if (error?.code === 'NOTIFICATION_UNAVAILABLE') {
          return { error: 'NOTIFICATION_UNAVAILABLE' };
        }
        throw error;
      }
    },

    async login({ email, password }) {
      const user = await database('users').where({ email }).first();
      if (!user || !(await verifyPassword(password, user.password_hash))) {
        return { error: 'UNAUTHORIZED' };
      }
      if (!user.email_verified) return { error: 'EMAIL_NOT_VERIFIED' };
      return withoutSessionId(await issueSession(user));
    },

    async verifyEmail({ email, code }) {
      const user = await database('users').where({ email }).first();
      if (!user) return { error: 'INVALID_CODE' };
      const token = await database('email_verification_tokens')
        .where({
          user_id: user.id,
          code_hash: hashVerificationCode(code, verificationPepper),
          used: false,
        })
        .where('expires_at', '>', new Date())
        .orderBy('created_at', 'desc')
        .first();
      if (!token) return { error: 'INVALID_CODE' };
      const updated = await database.transaction(async (trx) => {
        const count = await trx('email_verification_tokens')
          .where({ id: token.id, used: false })
          .update({ used: true });
        if (count !== 1) return false;
        await trx('users').where({ id: user.id }).update({
          email_verified: true,
          updated_at: new Date(),
        });
        return true;
      });
      return updated ? { email, emailVerified: true } : { error: 'INVALID_CODE' };
    },

    async refresh({ refreshToken }) {
      const tokenHash = hashToken(refreshToken);
      const session = await database('refresh_sessions')
        .where({ token_hash: tokenHash })
        .whereNull('revoked_at')
        .where('expires_at', '>', new Date())
        .first();
      if (!session) return { error: 'UNAUTHORIZED' };
      const user = await database('users').where({ id: session.user_id }).first();
      if (!user) return { error: 'UNAUTHORIZED' };
      return database.transaction(async (trx) => {
        const updated = await trx('refresh_sessions')
          .where({ id: session.id })
          .whereNull('revoked_at')
          .update({ revoked_at: new Date() });
        if (updated !== 1) return { error: 'UNAUTHORIZED' };
        const tokens = await issueSession(user, trx);
        await trx('refresh_sessions')
          .where({ id: session.id })
          .update({ replaced_by_session_id: tokens.sessionId });
        return withoutSessionId(tokens);
      });
    },

    async logout({ refreshToken }) {
      const revoked = await database('refresh_sessions')
        .where({ token_hash: hashToken(refreshToken) })
        .whereNull('revoked_at')
        .update({ revoked_at: new Date() });
      return revoked === 1 ? { loggedOut: true } : { error: 'UNAUTHORIZED' };
    },
  };
}
