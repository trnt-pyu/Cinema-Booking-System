import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { promisify, TextEncoder } from 'node:util';
import bcrypt from 'bcrypt';
import { SignJWT } from 'jose';
import { ACCESS_TOKEN_TTL_SECONDS, isUserJwtSecretConfigured, JWT_AUDIENCE, JWT_ISSUER } from '../../config/auth.js';

const scrypt = promisify(crypto.scrypt);
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFICATION_CODE_TTL_MS = 15 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
// A second request inside this window sends no new email (limits mail flooding of one inbox).
const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
// At most this many reset emails per account per window, so forgot-password cannot mail-bomb a victim.
const PASSWORD_RESET_EMAIL_LIMIT = 3;
const PASSWORD_RESET_EMAIL_WINDOW_MS = 60 * 60 * 1000;
const VERIFICATION_EMAIL_LIMIT = 3;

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

// #158: new hashes are bcrypt. bcrypt reads only the first 72 bytes, so the password is pre-hashed with SHA-256 first:
// a long or non-ASCII password (the schema allows 128 characters) keeps every byte significant, and the input is a
// fixed 44-character base64 string without NUL bytes. The SHA-256 here is only that pre-step: the stored value is the
// bcrypt hash (cost 12, random salt); SHA-256 output is never stored or compared. CodeQL js/insufficient-password-hash
// flags this pattern; it needs an owner triage (false positive), see the A-16 section in docs/testing.md.
const BCRYPT_COST = 12;
const bcryptInput = (password) => crypto.createHash('sha256').update(String(password), 'utf8').digest('base64');

async function hashPassword(password) {
  return bcrypt.hash(bcryptInput(password), BCRYPT_COST);
}

// Hashes written before #158 are `scrypt$salt$hash`. They keep verifying, and login upgrades them to bcrypt.
const isLegacyScryptHash = (storedHash) => String(storedHash).startsWith('scrypt$');

async function verifyLegacyScrypt(password, storedHash) {
  const [, salt, hash] = String(storedHash).split('$');
  if (!salt || !hash) return false;
  const derivedKey = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey);
}

async function verifyPassword(password, storedHash) {
  if (isLegacyScryptHash(storedHash)) return verifyLegacyScrypt(password, storedHash);
  return bcrypt.compare(bcryptInput(password), String(storedHash));
}

// #139: an unknown email verifies against this fixed placeholder hash (same bcrypt cost as real hashes), so it runs
// exactly one bcrypt compare like a known email. It is constant on purpose: no lazy build, so no cold-start double
// work and no cached failure. Its plaintext was random and thrown away: it belongs to no account and an unknown
// email never gets a session.
// shortcut: this narrows the timing gap, it does not make timing constant; accounts still on a legacy scrypt hash
// take the scrypt path until their next login, and the benchmark is in-process only.
const MISSING_USER_PASSWORD_HASH = '$2b$12$s/MMRayMuUaa1wdmEjGFs.c8f9/9asOvmf1KT3eiN3sBljxbYGFGm';
// #140: wrong codes are counted on the account's newest live code; this many voids it (user must request a new one).
const MAX_VERIFICATION_ATTEMPTS = 5;

async function createAccessToken(user, secret) {
  if (!isUserJwtSecretConfigured(secret)) throw new Error('AUTH_JWT_SECRET is not configured');
  return new SignJWT({
    userId: user.id,
    role: user.role,
    authVersion: user.authorization_version ?? 0,
    cinemaId: user.cinema_id ?? null,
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
  const sendAccountExistsNotice = options.sendAccountExistsNotice;
  const sendPasswordReset = options.sendPasswordReset;

  if (!database) {
    return {
      async register() { return unavailable(); },
      async createStaff() { return unavailable(); },
      async login() { return unavailable(); },
      async verifyEmail() { return unavailable(); },
      async refresh() { return unavailable(); },
      async logout() { return unavailable(); },
      async requestPasswordReset() { return unavailable(); },
      async resetPassword() { return unavailable(); },
    };
  }

  async function issueSession(user, trx = database) {
    const activeSecret = getSecret();
    if (!isUserJwtSecretConfigured(activeSecret)) return { error: 'AUTH_NOT_CONFIGURED' };
    const refreshToken = createRefreshToken();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const accessToken = await createAccessToken(user, activeSecret);
    const [session] = await trx('refresh_sessions').insert({
      user_id: user.id,
      token_hash: hashToken(refreshToken),
      expires_at: expiresAt,
    }).returning(['id']);
    return {
      accessToken,
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      sessionId: session.id,
    };
  }

  // Best effort and compare-and-set on the old hash: the scrypt hash keeps working, so a failure here must not fail a
  // login that already succeeded, and a password changed in the meantime is never overwritten. Retried at the next login.
  async function upgradeLegacyPasswordHash(user, password) {
    try {
      await database('users')
        .where({ id: user.id, password_hash: user.password_hash })
        .update({ password_hash: await hashPassword(password), updated_at: new Date() });
    } catch (error) {
      try { options.onPasswordUpgradeFailure?.(error); } catch { /* logging must not break login */ }
    }
  }

  async function deliverVerificationCode(trx, userId, email, issuedAt, previousTokens = []) {
    let code;
    let codeHash;
    do {
      code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      codeHash = hashVerificationCode(code, getVerificationPepper());
    } while (previousTokens.some((token) => token.code_hash === codeHash));

    await trx('email_verification_tokens').insert({
      user_id: userId,
      code_hash: codeHash,
      created_at: new Date(issuedAt),
      expires_at: new Date(issuedAt + VERIFICATION_CODE_TTL_MS),
    });
    try {
      await sendVerificationCode({ email, code });
    } catch (error) {
      options.onDeliveryFailure?.(error);
      throw new NotificationUnavailableError(error);
    }
  }

  // At most VERIFICATION_EMAIL_LIMIT account-exists notices per recipient per code lifetime, so register cannot mail-bomb a victim.
  // shortcut: in-memory per process, resets on restart and is not shared across instances; move to a table when Core runs more than one instance.
  const noticeLog = new Map();
  function takeNoticeSlot(email, now = Date.now()) {
    for (const [key, times] of noticeLog) {
      if (times.every((time) => now - time >= VERIFICATION_CODE_TTL_MS)) noticeLog.delete(key);
    }
    const recent = (noticeLog.get(email) || []).filter((time) => now - time < VERIFICATION_CODE_TTL_MS);
    if (recent.length >= VERIFICATION_EMAIL_LIMIT) return false;
    noticeLog.set(email, [...recent, now]);
    return true;
  }

  // Settle delivery under the same user lock as issuance and redemption.
  async function settlePasswordResetDelivery({ userId, tokenId }, delivered) {
    await database.transaction(async (trx) => {
      await trx('users').where({ id: userId }).forUpdate().first('id');
      const token = await trx('password_reset_tokens').where({ id: tokenId, used: false }).first('created_at');
      if (!token) return; // A reset or newer delivery already invalidated this token.
      if (!delivered) {
        await trx('password_reset_tokens').where({ id: tokenId }).update({ used: true });
        return;
      }
      await trx('password_reset_tokens')
        .where({ user_id: userId, used: false })
        .where('created_at', '<', token.created_at)
        .update({ used: true });
    });
  }

  // Serialize replacements and verification on the user row before touching tokens.
  async function answerExistingAccount({ email, passwordHash }) {
    let sendNotice = false;
    try {
      await database.transaction(async (trx) => {
        const user = await trx('users').where({ email }).forUpdate().first('id', 'email_verified', 'role');
        if (!user) return;
        if (user.email_verified) {
          sendNotice = true; // sent after the row lock is released, so SMTP latency never holds it
          return;
        }
        // Public sign-up must never touch credentials of an admin-created Staff/Manager/Admin account.
        if (user.role !== 'customer') return;
        const issuedAt = Date.now();
        const recentTokens = await trx('email_verification_tokens')
          .where({ user_id: user.id })
          .where('created_at', '>', new Date(issuedAt - VERIFICATION_CODE_TTL_MS))
          .limit(VERIFICATION_EMAIL_LIMIT)
          .select('code_hash');
        if (recentTokens.length >= VERIFICATION_EMAIL_LIMIT) return;

        await trx('users').where({ id: user.id }).update({
          password_hash: passwordHash,
          updated_at: new Date(),
        });
        const invalidated = await trx('email_verification_tokens')
          .where({ user_id: user.id, used: false })
          .update({ used: true })
          .returning('code_hash');
        await deliverVerificationCode(trx, user.id, email, issuedAt, [...recentTokens, ...invalidated]);
      });
    } catch (error) {
      if (error?.code === 'NOTIFICATION_UNAVAILABLE') return { error: 'NOTIFICATION_UNAVAILABLE' };
      throw error;
    }
    if (sendNotice && takeNoticeSlot(email)) {
      try {
        await sendAccountExistsNotice?.({ email });
      } catch (error) {
        options.onDeliveryFailure?.(error);
        return { error: 'NOTIFICATION_UNAVAILABLE' };
      }
    }
    return { accepted: true };
  }

  async function registerAccount({ email, password, role = 'customer', cinemaIds = [] }, { concealExisting = false } = {}) {
    if (!sendVerificationCode) return { error: 'NOTIFICATION_UNAVAILABLE' };
    const passwordHash = await hashPassword(password);
    try {
      return await database.transaction(async (trx) => {
        const [user] = await trx('users').insert({
          email,
          password_hash: passwordHash,
          role,
          email_verified: false,
        }).returning(['id']);
        if (role === 'staff' && cinemaIds.length) {
          const cinemas = await trx('cinemas').whereIn('id', cinemaIds).select('id');
          if (cinemas.length !== cinemaIds.length) {
            const error = new Error('Invalid cinema');
            error.code = 'INVALID_CINEMA';
            throw error;
          }
          await trx('staff_assignments').insert(cinemaIds.map((cinemaId) => ({ user_id: user.id, cinema_id: cinemaId, role })));
        }
        const issuedAt = Date.now();
        await deliverVerificationCode(trx, user.id, email, issuedAt);
        return { userId: user.id };
      });
    } catch (error) {
      if (error?.code === '23505') {
        return concealExisting ? answerExistingAccount({ email, passwordHash }) : { error: 'CONFLICT' };
      }
      if (error?.code === 'INVALID_CINEMA') return { error: 'INVALID_CINEMA' };
      if (error?.code === 'NOTIFICATION_UNAVAILABLE') {
        return { error: 'NOTIFICATION_UNAVAILABLE' };
      }
      throw error;
    }
  }

  return {
    async register(input) {
      const output = await registerAccount(input, { concealExisting: true });
      // A runtime SMTP outage must not make the public status depend on account state (#110): privileged and
      // quota-exhausted accounts never attempt delivery. A missing sender is configuration, the same for every account, so it keeps 503.
      if (output.error === 'NOTIFICATION_UNAVAILABLE' && sendVerificationCode) return { accepted: true };
      return output.error ? output : { accepted: true };
    },
    async createStaff(input) { return registerAccount({ ...input, role: 'staff' }); },

    async login({ email, password }) {
      if (!isUserJwtSecretConfigured(getSecret())) return { error: 'AUTH_NOT_CONFIGURED' };
      const user = await database('users').where({ email }).first();
      const passwordOk = await verifyPassword(password, user ? user.password_hash : MISSING_USER_PASSWORD_HASH);
      if (!user || !passwordOk) {
        return { error: 'UNAUTHORIZED' };
      }
      if (!user.email_verified) return { error: 'EMAIL_NOT_VERIFIED' };
      const session = await database.transaction(async (trx) => {
        const current = await trx('users').where({ id: user.id }).forUpdate().first();
        if (!current || current.password_hash !== user.password_hash || !current.email_verified) return { error: 'UNAUTHORIZED' };
        const tokens = await issueSession(current, trx);
        if (tokens.error) return tokens;
        return { ...withoutSessionId(tokens), userId: current.id };
      });
      if (!session.error && isLegacyScryptHash(user.password_hash)) await upgradeLegacyPasswordHash(user, password);
      return session;
    },

    async verifyEmail({ email, code, password }) {
      const codeHash = hashVerificationCode(code, getVerificationPepper());
      const updated = await database.transaction(async (trx) => {
        const user = await trx('users').where({ email }).forUpdate().first('id', 'password_hash');
        if (!user) {
          // Same single scrypt as a known email, so unknown and known emails cost the same (#163 review).
          await verifyPassword(password, MISSING_USER_PASSWORD_HASH);
          return false;
        }
        // The password comes first: only someone who knows it can spend attempts on the code (#140 review), so an
        // outsider who only knows the email cannot void a pending code, e.g. of an unverified Staff account.
        if (!(await verifyPassword(password, user.password_hash))) return false;
        const token = await trx('email_verification_tokens')
          .where({ user_id: user.id, code_hash: codeHash, used: false })
          .where('expires_at', '>', new Date())
          .orderBy('created_at', 'desc')
          .first();
        if (!token) {
          // Counted under the user row lock taken above, so parallel guesses cannot skip the limit.
          const newest = await trx('email_verification_tokens')
            .where({ user_id: user.id, used: false })
            .where('expires_at', '>', new Date())
            .orderBy('created_at', 'desc')
            .first('id');
          if (newest) {
            await trx('email_verification_tokens').where({ id: newest.id }).update({
              failed_attempts: trx.raw('failed_attempts + 1'),
              used: trx.raw('failed_attempts + 1 >= ?', [MAX_VERIFICATION_ATTEMPTS]),
            });
          }
          return false;
        }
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

    // Always answers { accepted: true } so the caller cannot tell whether the email has an account.
    // Only verified accounts get a link. The email is sent after the answer is decided and its failure is
    // swallowed on purpose: awaiting or reporting it would make existing and unknown emails distinguishable.
    // Keep the previous link usable until SMTP accepts its replacement.
    // shortcut: a restart before delivery settles leaves both links eligible until expiry or redemption.
    // Use a durable delivery queue when delivery must survive restarts (D-11).
    async requestPasswordReset({ email }) {
      // Misconfiguration must look the same for every email, so check it before touching the database.
      if (!sendPasswordReset) return { error: 'NOTIFICATION_UNAVAILABLE' };
      if (!getVerificationPepper()) return { error: 'AUTH_NOT_CONFIGURED' };
      const candidate = await database('users').where({ email }).first('id', 'email_verified');
      if (!candidate?.email_verified) return { accepted: true };
      const issued = await database.transaction(async (trx) => {
        const user = await trx('users').where({ id: candidate.id }).forUpdate().first('id', 'email_verified');
        if (!user?.email_verified) return null;
        const issuedAt = Date.now();
        const recent = await trx('password_reset_tokens')
          .where({ user_id: user.id })
          .where('created_at', '>', new Date(issuedAt - PASSWORD_RESET_COOLDOWN_MS))
          .first('id');
        if (recent) return null;
        const quota = await trx('password_reset_tokens')
          .where({ user_id: user.id })
          .where('created_at', '>', new Date(issuedAt - PASSWORD_RESET_EMAIL_WINDOW_MS))
          .count({ count: '*' })
          .first();
        if (Number(quota?.count || 0) >= PASSWORD_RESET_EMAIL_LIMIT) return null;
        const newToken = crypto.randomBytes(32).toString('base64url');
        const [inserted] = await trx('password_reset_tokens').insert({
          user_id: user.id,
          token_hash: hashVerificationCode(newToken, getVerificationPepper()),
          created_at: new Date(issuedAt),
          expires_at: new Date(issuedAt + PASSWORD_RESET_TTL_MS),
        }).returning('id');
        return { userId: user.id, token: newToken, tokenId: inserted.id };
      });
      if (issued) {
        Promise.resolve()
          .then(() => sendPasswordReset({ email, token: issued.token }))
          .then(
            () => settlePasswordResetDelivery(issued, true),
            (error) => {
              // Logged only: the HTTP answer is already decided and must not depend on the account.
              try { options.onPasswordResetDeliveryFailure?.(error); } catch { /* logging must not break settle */ }
              return settlePasswordResetDelivery(issued, false);
            },
          )
          .catch(() => {});
      }
      return { accepted: true };
    },

    async resetPassword({ token, password }) {
      if (!getVerificationPepper()) return { error: 'AUTH_NOT_CONFIGURED' };
      const passwordHash = await hashPassword(password);
      const tokenHash = hashVerificationCode(token, getVerificationPepper());
      return database.transaction(async (trx) => {
        // The lookup takes no row lock. Lock the user before claiming any token,
        // matching issuance, then recheck validity in case another request won.
        const candidate = await trx('password_reset_tokens').where({ token_hash: tokenHash }).first('user_id');
        if (!candidate) return { error: 'INVALID_RESET_TOKEN' };
        const user = await trx('users').where({ id: candidate.user_id }).forUpdate().first('id');
        if (!user) return { error: 'INVALID_RESET_TOKEN' };
        const row = await trx('password_reset_tokens')
          .where({ user_id: user.id, token_hash: tokenHash, used: false })
          .where('expires_at', '>', new Date())
          .forUpdate()
          .first();
        if (!row) return { error: 'INVALID_RESET_TOKEN' };
        const claimed = await trx('password_reset_tokens').where({ id: row.id, used: false }).update({ used: true });
        if (claimed !== 1) return { error: 'INVALID_RESET_TOKEN' };
        await trx('password_reset_tokens').where({ user_id: row.user_id, used: false }).update({ used: true });
        // Bumping authorization_version also kills access tokens that are still within their 15 minutes.
        await trx('users').where({ id: row.user_id }).update({
          password_hash: passwordHash,
          authorization_version: trx.raw('authorization_version + 1'),
          updated_at: new Date(),
        });
        await trx('refresh_sessions').where({ user_id: row.user_id }).whereNull('revoked_at').update({ revoked_at: new Date() });
        return { passwordReset: true };
      });
    },

    async refresh({ refreshToken, userId }) {
      if (!isUserJwtSecretConfigured(getSecret())) return { error: 'AUTH_NOT_CONFIGURED' };
      const tokenHash = hashToken(refreshToken);
      return database.transaction(async (trx) => {
        const candidate = await trx('refresh_sessions').where({ token_hash: tokenHash }).first('user_id');
        if (!candidate || (userId && candidate.user_id !== userId)) return { error: 'UNAUTHORIZED' };
        const user = await trx('users').where({ id: candidate.user_id }).forUpdate().first();
        if (!user) return { error: 'UNAUTHORIZED' };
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
