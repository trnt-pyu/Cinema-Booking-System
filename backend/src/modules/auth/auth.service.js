import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { promisify, TextEncoder } from 'node:util';
import { SignJWT } from 'jose';
import { ACCESS_TOKEN_TTL_SECONDS, JWT_AUDIENCE, JWT_ISSUER } from '../../config/auth.js';

const scrypt = promisify(crypto.scrypt);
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

async function createAccessToken(user, secret, sessionId) {
  if (!secret) throw new Error('AUTH_JWT_SECRET is not configured');
  return new SignJWT({
    userId: user.id,
    role: user.role,
    cinemaId: user.cinema_id ?? null,
    authorizationVersion: Number(user.authorization_version || 0),
    sessionId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(new TextEncoder().encode(secret));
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
  const getSecret = () => (options.jwtSecret !== undefined ? options.jwtSecret : process.env.AUTH_JWT_SECRET);
  const getVerificationPepper = () =>
    options.verificationCodePepper || process.env.AUTH_VERIFICATION_PEPPER || getSecret();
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
    const activeSecret = getSecret();
    if (!activeSecret) return { error: 'AUTH_NOT_CONFIGURED' };
    const refreshToken = createRefreshToken();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const sessionId = crypto.randomUUID();
    const accessToken = await createAccessToken(user, activeSecret, sessionId);
    await trx('refresh_sessions').insert({
      id: sessionId,
      user_id: user.id,
      token_hash: hashToken(refreshToken),
      expires_at: expiresAt,
    });
    return {
      accessToken,
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      sessionId,
    };
  }

  return {
    async register({ email, password }) {
      if (!sendVerificationCode) return { error: 'NOTIFICATION_UNAVAILABLE' };
      const passwordHash = await hashPassword(password);
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const codeHash = hashVerificationCode(code, getVerificationPepper());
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
      if (!getSecret()) return { error: 'AUTH_NOT_CONFIGURED' };
      const user = await database('users').where({ email }).first();
      if (!user || !(await verifyPassword(password, user.password_hash))) {
        return { error: 'UNAUTHORIZED' };
      }
      if (!user.email_verified) return { error: 'EMAIL_NOT_VERIFIED' };
      const tokens = await issueSession(user);
      if (tokens.error) return tokens;
      return { ...withoutSessionId(tokens), userId: user.id };
    },

    async verifyEmail({ email, code }) {
      const user = await database('users').where({ email }).first();
      if (!user) return { error: 'INVALID_CODE' };
      const token = await database('email_verification_tokens')
        .where({
          user_id: user.id,
          code_hash: hashVerificationCode(code, getVerificationPepper()),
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

    async refresh({ refreshToken, userId }) {
      if (!getSecret()) return { error: 'AUTH_NOT_CONFIGURED' };
      const tokenHash = hashToken(refreshToken);
      return database.transaction(async (trx) => {
        const session = await trx('refresh_sessions').where({ token_hash: tokenHash }).forUpdate().first();
        if (!session || (userId && session.user_id !== userId)) return { error: 'UNAUTHORIZED' };
        if (session.revoked_at) {
          // Lock each descendant before inspecting it so concurrent rotations cannot
          // escape revocation. Independent login chains remain untouched.
          const visited = new Set([session.id]);
          let descendantId = session.replaced_by_session_id;
          while (descendantId && !visited.has(descendantId)) {
            visited.add(descendantId);
            const descendant = await trx('refresh_sessions').where({ id: descendantId }).forUpdate().first();
            if (!descendant) break;
            if (!descendant.revoked_at) {
              await trx('refresh_sessions').where({ id: descendant.id }).update({ revoked_at: new Date() });
            }
            descendantId = descendant.replaced_by_session_id;
          }
          return { error: 'UNAUTHORIZED' };
        }
        if (new Date(session.expires_at).getTime() <= Date.now()) return { error: 'UNAUTHORIZED' };
        const user = await trx('users').where({ id: session.user_id }).first();
        if (!user) return { error: 'UNAUTHORIZED' };
        await trx('refresh_sessions').where({ id: session.id }).update({ revoked_at: new Date() });
        const tokens = await issueSession(user, trx);
        if (tokens.error) return tokens;
        await trx('refresh_sessions')
          .where({ id: session.id })
          .update({ replaced_by_session_id: tokens.sessionId });
        return { ...withoutSessionId(tokens), userId: user.id };
      });
    },

    async logout({ refreshToken, userId }) {
      const session = await database('refresh_sessions').where({ token_hash: hashToken(refreshToken) }).first('user_id');
      if (session && userId && session.user_id !== userId) return { error: 'SESSION_MISMATCH' };
      const revoked = await database('refresh_sessions')
        .where({ token_hash: hashToken(refreshToken) })
        .modify((query) => { if (userId) query.where({ user_id: userId }); })
        .whereNull('revoked_at')
        .update({ revoked_at: new Date() });
      return revoked === 1 ? { loggedOut: true } : { error: 'UNAUTHORIZED' };
    },
  };
}
