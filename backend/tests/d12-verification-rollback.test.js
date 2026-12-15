import { describe, expect, it } from 'vitest';
import { resolveReplacementRollback, resolveResendRollback } from '../src/modules/auth/verification-rollback.js';

const userId = 'user-1';
const snapshot = (time, authorizationVersion = 0, role = 'customer') => ({
  role, authorizationVersion, updatedAtMs: time,
});
const t0 = 1000, t1 = 2000, t2 = 3000, t3 = 4000;
const staff = snapshot(t0, 0, 'staff');
const entry = (account, fields = {}) => ({ userId, account, ...fields });
const resend = (retiredTokenIds, account = staff) => entry(account, { resend: { retiredTokenIds } });
const replacement = (newPasswordHash, previousPasswordHash, previousUpdatedAt, retiredTokenIds) => ({
  newPasswordHash, previousPasswordHash, previousUpdatedAt: new Date(previousUpdatedAt), retiredTokenIds,
});
const current = (restore, account = snapshot(t2)) => ({ userId, account, tokenId: 'B', restore });

describe('D12 privileged resend compensation selection', () => {
  it('walks through a superseded known-failed resend to its previously delivered code', () => {
    const knownUnsent = new Map([['A', resend(['old'])], ['B', resend(['A'])]]);
    expect(resolveResendRollback({ userId, account: staff, retiredTokenIds: ['A'], knownUnsent })).toEqual(['old']);
    // B settles first: A has not yet failed; once A fails, it restores old.
    expect(resolveResendRollback({ userId, account: staff, retiredTokenIds: ['A'], knownUnsent: new Map([['B', resend(['A'])]]) })).toEqual(['A']);
    expect(resolveResendRollback({ userId, account: staff, retiredTokenIds: ['old'], knownUnsent })).toEqual(['old']);
  });

  it.each([snapshot(t1, 0, 'staff'), snapshot(t0, 1, 'staff'), snapshot(t0, 0, 'manager')])('does not cross a changed account identity', changed => {
    expect(resolveResendRollback({ userId, account: changed, retiredTokenIds: ['A'], knownUnsent: new Map([['A', resend(['old'])]]) })).toEqual([]);
  });

  it('never returns known-unsent foreign IDs or loops on duplicate/cyclic metadata', () => {
    const knownUnsent = new Map([['A', resend(['B', 'old'])], ['B', resend(['A', 'old'])], ['foreign', { ...resend(['other']), userId: 'other' }]]);
    expect(resolveResendRollback({ userId, account: staff, retiredTokenIds: ['A', 'foreign', 'old'], knownUnsent })).toEqual(['old']);
  });
});

describe('D12 registration compensation selection', () => {
  it('walks an identity-consistent failed predecessor and returns the original hash and token', () => {
    const knownUnsent = new Map([['A', entry(snapshot(t1), { restore: replacement('hash-A', 'original', t0, ['old']) })]]);
    expect(resolveReplacementRollback({ delivery: current(replacement('hash-B', 'hash-A', t1, ['A'])), knownUnsent })).toEqual({
      previousPasswordHash: 'original', previousUpdatedAt: new Date(t0), neverSent: ['B', 'A'], reusableTokenIds: ['old'], freshKnownUnsent: false,
    });
  });

  it.each([snapshot(t3), snapshot(t1, 1), snapshot(t1, 0, 'staff')])('blocks walk-back across timestamp, authorization version or role changes', changed => {
    const knownUnsent = new Map([['A', entry(changed, { restore: replacement('hash-A', 'original', t0, ['old']) })]]);
    expect(resolveReplacementRollback({ delivery: current(replacement('hash-B', 'hash-A', t1, ['A'])), knownUnsent })).toEqual({
      previousPasswordHash: 'hash-A', previousUpdatedAt: new Date(t1), neverSent: ['B'], reusableTokenIds: [], freshKnownUnsent: false,
    });
  });

  it('permits removing a known-unsent fresh account only with exact saved identity and hash', () => {
    const delivery = current(replacement('hash-B', 'hash-A', t1, ['A']));
    const fresh = entry(snapshot(t1), { fresh: true, passwordHash: 'hash-A' });
    expect(resolveReplacementRollback({ delivery, knownUnsent: new Map([['A', fresh]]) }).freshKnownUnsent).toBe(true);
    for (const changed of [{ ...fresh, userId: 'another' }, { ...fresh, account: snapshot(t3) }, { ...fresh, passwordHash: 'different' }]) {
      expect(resolveReplacementRollback({ delivery, knownUnsent: new Map([['A', changed]]) }).freshKnownUnsent).toBe(false);
    }
  });
});
