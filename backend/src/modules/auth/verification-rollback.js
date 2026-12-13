// Role D handoff for A16 post-commit OTP compensation. The pure selectors
// are also used by the transactional entrypoints below. Never restore a
// known-unsent ID or bypass the user-row lock.
function sameSnapshot(a, b) {
  return Boolean(a && b && typeof a.role === 'string' && Number.isSafeInteger(a.authorizationVersion)
    && Number.isFinite(a.updatedAtMs) && a.role === b.role
    && a.authorizationVersion === b.authorizationVersion && a.updatedAtMs === b.updatedAtMs);
}

function previousSnapshot(account, updatedAt) {
  return { ...account, updatedAtMs: new Date(updatedAt).getTime() };
}

function belongs(entry, userId, snapshot) {
  return entry?.userId === userId && sameSnapshot(entry.account, snapshot);
}

// Every failed resend retains its DB row (quota), but a superseded known-failed
// resend can lead back to the genuinely delivered predecessor. Do not cross an
// Admin update or another user's identity, even if IDs/hashes appear consistent.
export function resolveResendRollback({ userId, account, retiredTokenIds, knownUnsent }) {
  const seen = new Set();
  const reusable = [];
  const todo = [...retiredTokenIds];
  while (todo.length) {
    const id = todo.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const failed = knownUnsent.get(id);
    if (!failed) reusable.push(id);
    else if (belongs(failed, userId, account) && Array.isArray(failed.resend?.retiredTokenIds)) {
      todo.push(...failed.resend.retiredTokenIds);
    }
  }
  return reusable;
}

// Registration replacements change updated_at/password. Walk a failed earlier
// replacement only when its POST-issuance snapshot exactly matches the state
// this replacement saved BEFORE its own write; password equality alone is not
// sufficient. Never re-enable a known-unsent token across an identity change.
export function resolveReplacementRollback({ delivery, knownUnsent }) {
  const { userId, account, tokenId, restore } = delivery;
  let { previousPasswordHash, previousUpdatedAt } = restore;
  let retiredTokenIds = [...new Set(restore.retiredTokenIds)];
  const neverSent = new Set([tokenId]);
  for (;;) {
    const expected = previousSnapshot(account, previousUpdatedAt);
    const earlierId = retiredTokenIds.find(id => {
      if (neverSent.has(id)) return false;
      const failed = knownUnsent.get(id);
      return belongs(failed, userId, expected)
        && failed.restore?.newPasswordHash === previousPasswordHash
        && Array.isArray(failed.restore.retiredTokenIds);
    });
    if (earlierId === undefined) break;
    const earlier = knownUnsent.get(earlierId).restore;
    neverSent.add(earlierId);
    previousPasswordHash = earlier.previousPasswordHash;
    previousUpdatedAt = earlier.previousUpdatedAt;
    retiredTokenIds = [...new Set([...retiredTokenIds.filter(id => id !== earlierId), ...earlier.retiredTokenIds])];
  }
  const expected = previousSnapshot(account, previousUpdatedAt);
  return {
    previousPasswordHash,
    previousUpdatedAt,
    neverSent: [...neverSent],
    reusableTokenIds: retiredTokenIds.filter(id => !neverSent.has(id) && !knownUnsent.has(id)),
    freshKnownUnsent: retiredTokenIds.some(id => {
      const failed = knownUnsent.get(id);
      return belongs(failed, userId, expected) && failed.fresh === true && failed.passwordHash === previousPasswordHash;
    }),
  };
}

const accountOf = user => ({
  role: user.role, authorizationVersion: user.authorization_version,
  updatedAtMs: new Date(user.updated_at).getTime(),
});
const columns = ['id', 'email_verified', 'role', 'authorization_version', 'updated_at', 'password_hash'];
const tokens = (trx, userId) => trx('email_verification_tokens').where({ user_id: userId });
const voidOwn = (trx, delivery) => tokens(trx, delivery.userId).where({ id: delivery.tokenId, used: false }).update({ used: true });
const lockedUser = (trx, userId) => trx('users').where({ id: userId }).forUpdate().first(...columns);

// Same per-process lifetime as A16. Capture the identity and retired-token
// chain before settlement; the map contains only IDs/hashes, never the OTP.
export function rememberKnownUnsent(knownUnsent, delivery, now = Date.now()) {
  for (const [id, value] of knownUnsent) if (value.expiresAt <= now) knownUnsent.delete(id);
  knownUnsent.set(delivery.tokenId, {
    userId: delivery.userId, account: delivery.account ? { ...delivery.account } : undefined,
    fresh: Boolean(delivery.fresh), passwordHash: delivery.passwordHash,
    restore: delivery.restore ? { ...delivery.restore, retiredTokenIds: [...delivery.restore.retiredTokenIds] } : undefined,
    resend: delivery.resend ? { retiredTokenIds: [...delivery.resend.retiredTokenIds] } : undefined,
    expiresAt: new Date(delivery.expiresAt).getTime(),
  });
}

async function restoreEligible(trx, userId, ids) {
  if (!ids.length) return;
  await tokens(trx, userId).where({ used: true }).whereIn('id', ids)
    .where('expires_at', '>', new Date()).where('failed_attempts', '<', 5).update({ used: false });
}

// Only called for a definitive non-delivery, never for an ambiguous outcome.
// Every resend attempt stays in the database for quota accounting.
export async function compensatePrivilegedResend(database, delivery, knownUnsent) {
  await database.transaction(async trx => {
    const user = await lockedUser(trx, delivery.userId);
    if (!user) return;
    const live = await tokens(trx, user.id).where({ id: delivery.tokenId, used: false }).first('id');
    if (!live) return;
    await voidOwn(trx, delivery);
    if (user.email_verified || user.role === 'customer' || !sameSnapshot(accountOf(user), delivery.account)) return;
    const reusable = resolveResendRollback({
      userId: user.id, account: delivery.account,
      retiredTokenIds: delivery.resend.retiredTokenIds, knownUnsent,
    });
    await restoreEligible(trx, user.id, reusable);
  });
}

// Restore a failed unverified registration replacement, including its
// predecessor chain, only within the same identity snapshot. Preserve the
// existing #110 policy: never-sent replacement rows are removed, not counted.
export async function compensateExistingVerification(database, delivery, knownUnsent) {
  await database.transaction(async trx => {
    const user = await lockedUser(trx, delivery.userId);
    if (!user) return;
    const live = await tokens(trx, user.id).where({ id: delivery.tokenId, used: false }).first('id');
    if (!live) return;
    if (user.email_verified || user.role !== 'customer' || !sameSnapshot(accountOf(user), delivery.account)
      || user.password_hash !== delivery.restore.newPasswordHash) {
      await voidOwn(trx, delivery);
      return;
    }
    const result = resolveReplacementRollback({ delivery, knownUnsent });
    await trx('users').where({ id: user.id }).update({
      password_hash: result.previousPasswordHash, updated_at: result.previousUpdatedAt,
    });
    await tokens(trx, user.id).whereIn('id', result.neverSent).delete();
    await restoreEligible(trx, user.id, result.reusableTokenIds);
    if (result.reusableTokenIds.length || !result.freshKnownUnsent) return;
    const remaining = await tokens(trx, user.id).where({ used: false }).count({ count: '*' }).first();
    if (Number(remaining?.count || 0) === 0) await trx('users').where({ id: user.id }).delete();
  });
}
