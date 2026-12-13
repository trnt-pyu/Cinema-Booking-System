// Role D handoff for A16 post-commit OTP compensation. Pure selection only;
// callers must hold the user row lock, verify current identity and apply SQL
// changes with user ownership/expiry predicates. Never restore a known-unsent ID.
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
