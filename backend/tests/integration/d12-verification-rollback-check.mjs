// Independent Role D PostgreSQL regression. Runs only in the disposable
// D12 QA cluster with the actual non-owner Core login; no Auth caller needed.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, after } from 'node:test';
import knex from 'knex';
import { compensateExistingVerification, compensatePrivilegedResend, rememberKnownUnsent } from '../../src/modules/auth/verification-rollback.js';

assert.ok(process.env.CI === 'true' && process.env.D12_ROLE_QA === '1', 'Dedicated D12 CI only');
const url = new URL(process.env.TEST_DATABASE_URL);
assert.ok(url.protocol === 'postgres:' && url.hostname === '127.0.0.1'
  && url.pathname === '/cinema_test' && url.username === 'd12_core_runtime' && !url.search && !url.hash);
const db = knex({ client: 'pg', connection: url.href, pool: { min: 0, max: 2 } });
after(() => db.destroy());
const snapshot = (user, updatedAt = user.updated_at) => ({
  role: user.role, authorizationVersion: user.authorization_version, updatedAtMs: new Date(updatedAt).getTime(),
});
const hash = () => randomUUID();

async function fixture(role, operation, { expired = false, exhausted = false } = {}) {
  const base = Date.now() - 10_000;
  const t0 = new Date(base), t1 = new Date(base + 1000), t2 = new Date(base + 2000);
  const expiry = new Date(Date.now() + 300_000);
  const email = 'd12-rollback-' + randomUUID() + '@example.invalid';
  const [user] = await db('users').insert({
    email, role, email_verified: false, password_hash: 'fixture-hash-0', updated_at: t0,
  }).returning(['id','role','authorization_version','updated_at']);
  try {
    const token = async (used, createdAt, expiresAt = expiry, failedAttempts = 0) => {
      const [row] = await db('email_verification_tokens').insert({
        user_id: user.id, code_hash: hash(), used, created_at: createdAt, expires_at: expiresAt, failed_attempts: failedAttempts,
      }).returning('id');
      return row.id;
    };
    const old = await token(true, t0, expired ? new Date(base + 3000) : expiry, exhausted ? 5 : 4);
    const a = await token(true, t1), b = await token(false, t2);
    const common = { userId: user.id, expiresAt: expiry };
    let A, B;
    if (role === 'staff') {
      A = { ...common, tokenId: a, account: snapshot(user), resend: { retiredTokenIds: [old] } };
      B = { ...common, tokenId: b, account: snapshot(user), resend: { retiredTokenIds: [a] } };
    } else {
      A = { ...common, tokenId: a, account: snapshot(user, t1),
        restore: { newPasswordHash: 'fixture-hash-A', previousPasswordHash: 'fixture-hash-0', previousUpdatedAt: t0, retiredTokenIds: [old] } };
      B = { ...common, tokenId: b, account: snapshot(user, t2),
        restore: { newPasswordHash: 'fixture-hash-B', previousPasswordHash: 'fixture-hash-A', previousUpdatedAt: t1, retiredTokenIds: [a] } };
      await db('users').where({ id: user.id }).update({ password_hash: 'fixture-hash-B', updated_at: t2 });
    }
    const knownUnsent = new Map();
    async function settle(delivery) {
      rememberKnownUnsent(knownUnsent, delivery);
      await (role === 'staff' ? compensatePrivilegedResend : compensateExistingVerification)(db, delivery, knownUnsent);
    }
    const rows = async () => db('email_verification_tokens').where({ user_id: user.id }).select('id','used','failed_attempts');
    const state = async () => db('users').where({ id: user.id }).first('password_hash','authorization_version','role','updated_at');
    await operation({ user, A, B, old, a, b, t0, t1, t2, settle, rows, state });
  } finally {
    await db('users').where({ id: user.id }).delete();
  }
}

for (const order of ['AB','BA']) {
  test('privileged known non-delivery in both settlement orders retains quota and original OTP: ' + order, async () => {
    await fixture('staff', async ({ A, B, old, a, b, settle, rows }) => {
      await settle(order === 'AB' ? A : B);
      await settle(order === 'AB' ? B : A);
      const actual = await rows();
      assert.equal(actual.length, 3);
      assert.deepEqual(actual.filter(row => !row.used).map(row => row.id), [old]);
      assert.equal(actual.find(row => row.id === old).failed_attempts, 4);
      assert.ok(actual.filter(row => [a,b].includes(row.id)).every(row => row.used));
    });
  });
  test('registration failed replacements restore original hash and code in both orders: ' + order, async () => {
    await fixture('customer', async ({ A, B, old, t0, settle, rows, state }) => {
      await settle(order === 'AB' ? A : B);
      await settle(order === 'AB' ? B : A);
      assert.deepEqual(await rows(), [{ id: old, used: false, failed_attempts: 4 }]);
      const actual = await state();
      assert.equal(actual.password_hash, 'fixture-hash-0');
      assert.equal(actual.updated_at.getTime(), t0.getTime());
    });
  });
}

test('expired or exhausted old privileged code is never restored; both failed attempts stay counted', async () => {
  for (const options of [{ expired: true }, { exhausted: true }]) {
    await fixture('staff', async ({ A, B, settle, rows }) => {
      await settle(A); await settle(B);
      const actual = await rows();
      assert.equal(actual.length, 3);
      assert.ok(actual.every(row => row.used));
    }, options);
  }
});

test('privileged resend does not walk across an intervening Admin identity update', async () => {
  await fixture('staff', async ({ user, A, B, settle, rows, state }) => {
    await settle(A);
    const updatedAt = new Date(Date.now() + 1000);
    await db('users').where({ id: user.id }).update({ role: 'manager', authorization_version: 1, updated_at: updatedAt });
    B.account = { role: 'manager', authorizationVersion: 1, updatedAtMs: updatedAt.getTime() };
    await settle(B);
    const actual = await rows();
    assert.equal(actual.length, 3);
    assert.ok(actual.every(row => row.used));
    assert.equal((await state()).role, 'manager');
    assert.equal((await state()).authorization_version, 1);
  });
});

test('registration rollback does not cross the identity state saved after an intervening Admin update', async () => {
  await fixture('customer', async ({ user, A, B, t1, t2, settle, rows, state }) => {
    await settle(A);
    const adminUpdatedAt = new Date(t1.getTime() + 500);
    await db('users').where({ id: user.id }).update({ authorization_version: 1 });
    B.account = { role: 'customer', authorizationVersion: 1, updatedAtMs: t2.getTime() };
    B.restore.previousUpdatedAt = adminUpdatedAt;
    await settle(B);
    const actual = await state();
    assert.equal(actual.authorization_version, 1);
    assert.equal(actual.password_hash, 'fixture-hash-A');
    assert.equal(actual.updated_at.getTime(), adminUpdatedAt.getTime());
    assert.ok((await rows()).every(row => row.used));
  });
});
