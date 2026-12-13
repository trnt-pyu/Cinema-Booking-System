import crypto from 'node:crypto';
import { TextEncoder } from 'node:util';
import { SignJWT } from 'jose';
import { createPasswordHasher, PasswordConfigError } from './password.js';
import { ACCESS_TOKEN_TTL_SECONDS, isUserJwtSecretConfigured, JWT_AUDIENCE, JWT_ISSUER } from '../../config/auth.js';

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
  constructor(cause, { unconfirmed = false } = {}) {
    super('Verification code sender is not configured or unavailable', { cause });
    this.code = 'NOTIFICATION_UNAVAILABLE';
    this.unconfirmed = unconfirmed;
  }
}

// Notification REST: NOTIFICATION_DELIVERY_UNCONFIRMED means the mail may have left, and so does IDEMPOTENCY_CONFLICT (409):
// the receiver already holds an event with this ID, so an earlier attempt may have been sent. Every other failure (400/401/
// 403/413/415/429, invalid local input, legacy SMTP error) is rejected before sending, so the code/token it carried can be
// voided. An unconfirmed outcome is never retried, voided or restored: the user may request a new code.
const deliveryUnconfirmed = (error) => error?.code === 'NOTIFICATION_DELIVERY_UNCONFIRMED' || error?.code === 'IDEMPOTENCY_CONFLICT';

// Optional second argument carries the inbound server-generated Request ID to the signed Notification call (correlation).
const call = (sender, message, requestId) => (requestId ? sender(message, { requestId }) : sender(message));

// Compensation after a known non-delivery must never mask the original delivery error.
async function bestEffort(operation) {
  try { await operation(); } catch { /* the account/token stays; the user can request a new code */ }
}

// Deterministic UUIDv4-shaped ID, so a repeated slot maps to the same Notification event and the receiver dedupes it.
function stableEventId(pepper, label) {
  const bytes = crypto.createHmac('sha256', pepper).update(label).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashVerificationCode(code, pepper) {
  if (!pepper) throw new Error('A verification code pepper is not configured');
  return crypto.createHmac('sha256', pepper).update(String(code)).digest('hex');
}

// #139: an unknown email runs the same work as a known one (see password.js); #140: wrong codes are counted on the
// account's newest live code and this many voids it (the user must request a new one).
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
  // Read per call so a pepper provisioned after start-up (or stubbed in a test) is honoured; a missing pepper fails closed.
  const passwords = () => createPasswordHasher({
    pepper: options.passwordPepper !== undefined ? options.passwordPepper : process.env.AUTH_PASSWORD_PEPPER,
    read: options.passwordHashRead !== undefined ? options.passwordHashRead : process.env.AUTH_PASSWORD_HASH_READ,
    write: options.passwordHashWrite !== undefined ? options.passwordHashWrite : process.env.AUTH_PASSWORD_HASH_WRITE,
  });
  const getSecret = () => (options.jwtSecret !== undefined ? options.jwtSecret : process.env.AUTH_JWT_SECRET);
  const getVerificationPepper = () =>
    options.verificationCodePepper || process.env.AUTH_VERIFICATION_PEPPER || getSecret();
  const sendVerificationCode = options.sendVerificationCode;
  const sendAccountExistsNotice = options.sendAccountExistsNotice;
  const sendPasswordReset = options.sendPasswordReset;
  // Deliveries still in flight (post-commit sends, background reset mail). Shutdown awaits them through drain().
  const pending = new Set();
  const track = (promise) => {
    const tracked = Promise.resolve(promise);
    pending.add(tracked);
    const done = () => pending.delete(tracked);
    tracked.then(done, done);
    return tracked;
  };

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
      async resendStaffVerification() { return unavailable(); },
      async drain() {},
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
        .update({ password_hash: await passwords().hash(password), updated_at: new Date() });
    } catch (error) {
      try { options.onPasswordUpgradeFailure?.(error); } catch { /* logging must not break login */ }
    }
  }

  // Persist a new code inside the caller's transaction and return what to send. Nothing is mailed here: SMTP/REST latency
  // must never hold the row lock, and a code must be committed before it can be mailed (its token ID is the event ID).
  async function issueVerificationCode(trx, userId, email, issuedAt, previousTokens = []) {
    let code;
    let codeHash;
    do {
      code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      codeHash = hashVerificationCode(code, getVerificationPepper());
    } while (previousTokens.some((token) => token.code_hash === codeHash));

    const expiresAt = new Date(issuedAt + VERIFICATION_CODE_TTL_MS);
    const [token] = await trx('email_verification_tokens').insert({
      user_id: userId,
      code_hash: codeHash,
      created_at: new Date(issuedAt),
      expires_at: expiresAt,
    }).returning('id');
    return { userId, tokenId: token.id, email, code, expiresAt };
  }

  // Tokens whose delivery is a KNOWN non-delivery, so no compensation may ever bring them back to life or count them as a code the
  // user holds. shortcut: per process; a second instance does not see it. Entries expire with their code.
  const knownUnsent = new Map();
  function markUnsent(delivery) {
    const now = Date.now();
    for (const [id, entry] of knownUnsent) if (entry.expiresAt <= now) knownUnsent.delete(id);
    knownUnsent.set(delivery.tokenId, { fresh: Boolean(delivery.fresh), passwordHash: delivery.passwordHash, restore: delivery.restore, expiresAt: delivery.expiresAt.getTime() });
  }

  // Compensation acts only while the account is still exactly what this request left: an Admin update (role, authorization
  // version, or any write that bumps updated_at) during delivery makes the account theirs, so it is left alone and only our code is voided.
  const sameAccount = (user, account) => Boolean(account) && user.role === account.role
    && user.authorization_version === account.authorizationVersion && new Date(user.updated_at).getTime() === account.updatedAtMs;
  const accountOf = (user, updatedAt = user.updated_at) => ({ role: user.role, authorizationVersion: user.authorization_version, updatedAtMs: new Date(updatedAt).getTime() });
  const COMPENSATION_COLUMNS = ['id', 'email_verified', 'role', 'authorization_version', 'updated_at', 'password_hash'];
  const voidOwnCode = (trx, delivery) => trx('email_verification_tokens').where({ id: delivery.tokenId, used: false }).update({ used: true });

  // #110: an outage that is known to have sent nothing must leave an existing unverified account exactly as it was. Under the
  // user lock, only while this code is still the newest live one and the account unchanged since the replacement: put back the
  // previous password hash (compare-and-set) and the retired codes that were really delivered, and remove the never-sent code.
  // The result must not depend on which of two overlapping replacements fails first: if the state we would restore is itself the
  // product of an earlier replacement that is already a known non-delivery (A failed first and found itself superseded), keep
  // walking back through it to the state before it, so A-then-B and B-then-A both end at the original account and its delivered code.
  async function undoExistingAccountReplacement(delivery) {
    const { newPasswordHash } = delivery.restore;
    await database.transaction(async (trx) => {
      const user = await trx('users').where({ id: delivery.userId }).forUpdate().first(...COMPENSATION_COLUMNS);
      if (!user) return;
      const live = await trx('email_verification_tokens').where({ id: delivery.tokenId, used: false }).first('id');
      if (!live) return;
      if (!sameAccount(user, delivery.account) || user.password_hash !== newPasswordHash) {
        await voidOwnCode(trx, delivery);
        return;
      }
      let { previousPasswordHash, previousUpdatedAt, retiredTokenIds } = delivery.restore;
      const neverSent = [delivery.tokenId];
      for (let walked = true; walked;) {
        walked = false;
        for (const id of retiredTokenIds) {
          const earlier = knownUnsent.get(id)?.restore;
          if (earlier && earlier.newPasswordHash === previousPasswordHash) {
            ({ previousPasswordHash, previousUpdatedAt } = earlier);
            retiredTokenIds = [...retiredTokenIds.filter((other) => other !== id), ...earlier.retiredTokenIds];
            neverSent.push(id);
            walked = true;
            break;
          }
        }
      }
      await trx('users').where({ id: user.id }).update({ password_hash: previousPasswordHash, updated_at: previousUpdatedAt });
      await trx('email_verification_tokens').whereIn('id', neverSent).delete();
      const reusable = retiredTokenIds.filter((id) => !knownUnsent.has(id));
      if (reusable.length) {
        await trx('email_verification_tokens').whereIn('id', reusable).update({ used: false });
        return;
      }
      const leftBehind = retiredTokenIds.map((id) => knownUnsent.get(id)).some((entry) => entry?.fresh && entry.passwordHash === previousPasswordHash);
      const liveCodes = await trx('email_verification_tokens').where({ user_id: user.id, used: false }).count({ count: '*' }).first();
      if (leftBehind && !user.email_verified && Number(liveCodes?.count || 0) === 0) await trx('users').where({ id: user.id }).delete();
    });
  }

  // Known non-delivery of a fresh registration: remove the never-reachable account, but only under the user lock and only while
  // nothing has replaced or updated it (same password hash and identity, still unverified, our code the only and still-live one).
  // Otherwise just void our code: a concurrent re-registration or Admin update that took the account over keeps it.
  async function undoFreshRegistration(delivery) {
    await database.transaction(async (trx) => {
      const user = await trx('users').where({ id: delivery.userId }).forUpdate().first(...COMPENSATION_COLUMNS);
      if (!user) return;
      const tokens = await trx('email_verification_tokens').where({ user_id: user.id }).select('id', 'used');
      const onlyOurLiveCode = tokens.length === 1 && tokens[0].id === delivery.tokenId && !tokens[0].used;
      if (!user.email_verified && user.password_hash === delivery.passwordHash && onlyOurLiveCode && sameAccount(user, delivery.account)) {
        await trx('users').where({ id: user.id }).delete();
        return;
      }
      await voidOwnCode(trx, delivery);
    });
  }

  // Privileged resend: the new code was never sent, so the codes it retired that were really delivered (and have not expired)
  // become usable again, otherwise the Admin would lose a working code to an outage. Our code is voided, not deleted, so the
  // failed attempt still counts toward the quota.
  async function undoStaffResend(delivery) {
    await database.transaction(async (trx) => {
      const user = await trx('users').where({ id: delivery.userId }).forUpdate().first(...COMPENSATION_COLUMNS);
      if (!user) return;
      const live = await trx('email_verification_tokens').where({ id: delivery.tokenId, used: false }).first('id');
      if (!live) return;
      await voidOwnCode(trx, delivery);
      if (!sameAccount(user, delivery.account) || user.email_verified) return;
      const reusable = delivery.resend.retiredTokenIds.filter((id) => !knownUnsent.has(id));
      if (reusable.length) await trx('email_verification_tokens').whereIn('id', reusable).where('expires_at', '>', new Date()).update({ used: false });
    });
  }

  // After commit. A known failure compensates under the user lock; an unconfirmed one leaves everything (it may have been
  // delivered). The whole step, send and compensation, is tracked so shutdown drains it.
  function dispatchVerificationCode(delivery, { requestId } = {}) {
    return track((async () => {
      try {
        await call(sendVerificationCode, { email: delivery.email, code: delivery.code, expiresAt: delivery.expiresAt, eventId: delivery.tokenId }, requestId);
      } catch (error) {
        options.onDeliveryFailure?.(error);
        const unconfirmed = deliveryUnconfirmed(error);
        if (!unconfirmed) {
          markUnsent(delivery);
          const compensate = delivery.restore ? undoExistingAccountReplacement : delivery.resend ? undoStaffResend : undoFreshRegistration;
          await bestEffort(() => compensate(delivery));
        }
        throw new NotificationUnavailableError(error, { unconfirmed });
      }
    })());
  }

  // Policy: at most VERIFICATION_EMAIL_LIMIT account-exists notices per recipient in any sliding code-lifetime window for one
  // process (in-memory log), so register cannot mail-bomb a victim. Each slot's event ID is stable (HMAC of recipient, fixed
  // window, slot), so after a restart, or on a second instance, the same slot is the same Notification event and the receiver
  // dedupes it. Slots are not merged. shortcut: only a restart/second instance across a fixed-window boundary can send up to
  // twice the limit; move the log to a table if Core runs several instances.
  const noticeLog = new Map();
  function takeNoticeSlot(email, now = Date.now()) {
    for (const [key, times] of noticeLog) {
      if (times.every((time) => now - time >= VERIFICATION_CODE_TTL_MS)) noticeLog.delete(key);
    }
    const recent = (noticeLog.get(email) || []).filter((time) => now - time < VERIFICATION_CODE_TTL_MS);
    if (recent.length >= VERIFICATION_EMAIL_LIMIT) return null;
    const window = Math.floor(now / VERIFICATION_CODE_TTL_MS);
    const slot = recent.filter((time) => Math.floor(time / VERIFICATION_CODE_TTL_MS) === window).length;
    noticeLog.set(email, [...recent, now]);
    return stableEventId(getVerificationPepper(), `account-exists:v1:${email}:${window}:${slot}`);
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
  async function answerExistingAccount({ email, passwordHash }, { requestId } = {}) {
    let sendNotice = false;
    let delivery = null;
    try {
      await database.transaction(async (trx) => {
        const user = await trx('users').where({ email }).forUpdate().first('id', 'email_verified', 'role', 'password_hash', 'updated_at', 'authorization_version');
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

        const replacedAt = new Date();
        await trx('users').where({ id: user.id }).update({
          password_hash: passwordHash,
          updated_at: replacedAt,
        });
        const invalidated = await trx('email_verification_tokens')
          .where({ user_id: user.id, used: false })
          .update({ used: true })
          .returning(['id', 'code_hash']);
        delivery = await issueVerificationCode(trx, user.id, email, issuedAt, [...recentTokens, ...invalidated]);
        delivery.account = accountOf(user, replacedAt);
        delivery.restore = {
          newPasswordHash: passwordHash,
          previousPasswordHash: user.password_hash,
          previousUpdatedAt: user.updated_at,
          retiredTokenIds: invalidated.map((token) => token.id).filter(Boolean),
        };
      });
      if (delivery) await dispatchVerificationCode(delivery, { requestId });
    } catch (error) {
      if (error?.code === 'NOTIFICATION_UNAVAILABLE') return { error: 'NOTIFICATION_UNAVAILABLE' };
      throw error;
    }
    const noticeEventId = sendNotice ? takeNoticeSlot(email) : null;
    if (noticeEventId) {
      try {
        await track(sendAccountExistsNotice ? call(sendAccountExistsNotice, { email, eventId: noticeEventId }, requestId) : undefined);
      } catch (error) {
        options.onDeliveryFailure?.(error);
        return { error: 'NOTIFICATION_UNAVAILABLE' };
      }
    }
    return { accepted: true };
  }

  async function registerAccount({ email, password, role = 'customer', cinemaIds = [] }, { concealExisting = false, requestId } = {}) {
    if (!sendVerificationCode) return { error: 'NOTIFICATION_UNAVAILABLE' };
    const passwordHash = await passwords().hash(password);
    try {
      const delivery = await database.transaction(async (trx) => {
        const [user] = await trx('users').insert({
          email,
          password_hash: passwordHash,
          role,
          email_verified: false,
        }).returning(['id', 'role', 'authorization_version', 'updated_at']);
        if (role === 'staff' && cinemaIds.length) {
          const cinemas = await trx('cinemas').whereIn('id', cinemaIds).select('id');
          if (cinemas.length !== cinemaIds.length) {
            const error = new Error('Invalid cinema');
            error.code = 'INVALID_CINEMA';
            throw error;
          }
          await trx('staff_assignments').insert(cinemaIds.map((cinemaId) => ({ user_id: user.id, cinema_id: cinemaId, role })));
        }
        const issued = await issueVerificationCode(trx, user.id, email, Date.now());
        issued.fresh = true; // a known non-delivery removes the account again, but only if nothing has replaced or updated it meanwhile
        issued.account = accountOf(user);
        issued.passwordHash = passwordHash;
        return issued;
      });
      await dispatchVerificationCode(delivery, { requestId });
      return { userId: delivery.userId };
    } catch (error) {
      if (error?.code === '23505') {
        return concealExisting ? answerExistingAccount({ email, passwordHash }, { requestId }) : { error: 'CONFLICT' };
      }
      if (error?.code === 'INVALID_CINEMA') return { error: 'INVALID_CINEMA' };
      if (error?.code === 'NOTIFICATION_UNAVAILABLE') {
        return { error: 'NOTIFICATION_UNAVAILABLE' };
      }
      throw error;
    }
  }

  const service = {
    async register(input, { requestId } = {}) {
      const output = await registerAccount(input, { concealExisting: true, requestId });
      // A runtime SMTP outage must not make the public status depend on account state (#110): privileged and
      // quota-exhausted accounts never attempt delivery. A missing sender is configuration, the same for every account, so it keeps 503.
      if (output.error === 'NOTIFICATION_UNAVAILABLE' && sendVerificationCode) return { accepted: true };
      return output.error ? output : { accepted: true };
    },
    async createStaff(input, { requestId } = {}) { return registerAccount({ ...input, role: 'staff' }, { requestId }); },

    async login({ email, password }) {
      if (!isUserJwtSecretConfigured(getSecret())) return { error: 'AUTH_NOT_CONFIGURED' };
      // The hash is checked outside the lock. If it changed before the lock (a parallel login upgraded it, or the
      // password was reset), the proof no longer applies, so check again against the current hash instead of failing.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const user = await database('users').where({ email }).first();
        const passwordOk = await passwords().verify(password, user?.password_hash);
        if (!user || !passwordOk) return { error: 'UNAUTHORIZED' };
        if (!user.email_verified) return { error: 'EMAIL_NOT_VERIFIED' };
        const session = await database.transaction(async (trx) => {
          const current = await trx('users').where({ id: user.id }).forUpdate().first();
          if (!current || !current.email_verified) return { error: 'UNAUTHORIZED' };
          if (current.password_hash !== user.password_hash) return { stale: true };
          const tokens = await issueSession(current, trx);
          if (tokens.error) return tokens;
          return { ...withoutSessionId(tokens), userId: current.id };
        });
        if (session.stale) continue;
        if (!session.error && passwords().shouldUpgrade(user.password_hash)) await upgradeLegacyPasswordHash(user, password);
        return session;
      }
      return { error: 'UNAUTHORIZED' };
    },

    async verifyEmail({ email, code, password }) {
      const codeHash = hashVerificationCode(code, getVerificationPepper());
      // The password is checked first and outside the lock: only someone who knows it can spend attempts on the code
      // (#140 review), so an outsider who only knows the email cannot void a pending code, e.g. of an unverified
      // Staff account. An unknown email runs the same work. The hash work never holds the users row lock or a pool
      // connection; the hash is compared again under the lock below.
      const known = await database('users').where({ email }).first('id', 'password_hash');
      const passwordOk = await passwords().verify(password, known?.password_hash);
      if (!known || !passwordOk) return { error: 'INVALID_CODE' };
      const updated = await database.transaction(async (trx) => {
        const user = await trx('users').where({ id: known.id }).forUpdate().first('id', 'password_hash');
        if (!user || user.password_hash !== known.password_hash) return false; // the password changed meanwhile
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
    // Keep the previous link usable until the new one is accepted. The token ID is the Notification event ID and the
    // outcome is settled in the background; drain() lets shutdown wait for it.
    // shortcut: a restart before delivery settles leaves both links eligible until expiry or redemption.
    async requestPasswordReset({ email }, { requestId } = {}) {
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
        return { userId: user.id, token: newToken, tokenId: inserted.id, expiresAt: new Date(issuedAt + PASSWORD_RESET_TTL_MS) };
      });
      if (issued) {
        track(Promise.resolve()
          .then(() => call(sendPasswordReset, { email, token: issued.token, expiresAt: issued.expiresAt, eventId: issued.tokenId }, requestId))
          .then(
            () => settlePasswordResetDelivery(issued, true),
            (error) => {
              // Logged only: the HTTP answer is already decided and must not depend on the account.
              try { options.onPasswordResetDeliveryFailure?.(error); } catch { /* logging must not break settle */ }
              // Unconfirmed: the link may have been delivered, so neither void it nor retire the previous link; both stay
              // valid until they expire or one is redeemed (reset invalidates all of them).
              if (deliveryUnconfirmed(error)) return undefined;
              return settlePasswordResetDelivery(issued, false);
            },
          )
          .catch(() => {}));
      }
      return { accepted: true };
    },

    async resetPassword({ token, password }) {
      if (!getVerificationPepper()) return { error: 'AUTH_NOT_CONFIGURED' };
      const passwordHash = await passwords().hash(password);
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

    // Admin-only recovery for an unverified privileged (Staff/Manager/Admin) account: public sign-up can never touch these,
    // so a lost or failed first code would otherwise strand the account. Same quota and lock order as sign-up: the user
    // row is locked, the live codes are retired, and the new code is mailed only after it is committed.
    async resendStaffVerification({ userId }, { requestId } = {}) {
      if (!sendVerificationCode) return { error: 'NOTIFICATION_UNAVAILABLE' };
      if (!getVerificationPepper()) return { error: 'AUTH_NOT_CONFIGURED' };
      const delivery = await database.transaction(async (trx) => {
        const user = await trx('users').where({ id: userId }).forUpdate().first('id', 'email', 'role', 'email_verified', 'authorization_version', 'updated_at');
        if (!user || user.role === 'customer' || user.email_verified) return { error: 'NOT_FOUND' };
        const issuedAt = Date.now();
        const recentTokens = await trx('email_verification_tokens')
          .where({ user_id: user.id })
          .where('created_at', '>', new Date(issuedAt - VERIFICATION_CODE_TTL_MS))
          .limit(VERIFICATION_EMAIL_LIMIT)
          .select('code_hash');
        if (recentTokens.length >= VERIFICATION_EMAIL_LIMIT) return { error: 'RATE_LIMITED' };
        const invalidated = await trx('email_verification_tokens')
          .where({ user_id: user.id, used: false })
          .update({ used: true })
          .returning(['id', 'code_hash']);
        const issued = await issueVerificationCode(trx, user.id, user.email, issuedAt, [...recentTokens, ...invalidated]);
        issued.account = accountOf(user);
        issued.resend = { retiredTokenIds: invalidated.map((token) => token.id).filter(Boolean) };
        return issued;
      });
      if (delivery.error) return delivery;
      try {
        await dispatchVerificationCode(delivery, { requestId });
      } catch (error) {
        if (error?.code === 'NOTIFICATION_UNAVAILABLE') return { error: 'NOTIFICATION_UNAVAILABLE', unconfirmed: error.unconfirmed };
        throw error;
      }
      return { accepted: true, expiresAt: delivery.expiresAt };
    },

    // Waits for deliveries still in flight (background reset mail). Called by Core shutdown after HTTP has closed.
    async drain() {
      while (pending.size) await Promise.allSettled([...pending]);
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
  // An invalid password configuration fails closed for every method that hashes or verifies a password, before any
  // database access and the same for every email, so it cannot tell accounts apart.
  for (const name of ['register', 'createStaff', 'login', 'verifyEmail', 'resetPassword']) {
    const method = service[name];
    service[name] = async (...args) => {
      try {
        passwords().assertReady();
        return await method(...args);
      } catch (error) {
        if (error instanceof PasswordConfigError) return { error: 'AUTH_NOT_CONFIGURED' };
        throw error;
      }
    };
  }
  return service;
}
