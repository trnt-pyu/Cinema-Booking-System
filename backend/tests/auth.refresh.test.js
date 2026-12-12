import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import { createAuthService } from '../src/modules/auth/auth.service.js';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Minimal in-memory stand-in for the knex tables refresh() touches.
function makeDb() {
  const sessions = [];
  const users = [{ id: 'user-1', role: 'customer', cinema_id: null }];
  let seq = 0;
  const matches = (row, crit) => Object.entries(crit).every(([k, v]) => row[k] === v);
  const selected = (row, crit, nullCol) => matches(row, crit) && (nullCol ? row[nullCol] == null : true);
  function query(rows) {
    const crit = {};
    let nullCol = null;
    const api = {
      where(c) { Object.assign(crit, c); return api; },
      whereNull(col) { nullCol = col; return api; },
      forUpdate() { return api; },
      async first() { return rows.find((r) => selected(r, crit, nullCol)); },
      async update(patch) {
        let n = 0;
        for (const r of rows) if (selected(r, crit, nullCol)) { Object.assign(r, patch); n += 1; }
        return n;
      },
      insert(values) {
        const row = { id: `gen-${(seq += 1)}`, ...values };
        rows.push(row);
        return { returning: async () => [{ id: row.id }] };
      },
    };
    return api;
  }
  const db = (table) => query(table === 'refresh_sessions' ? sessions : users);
  db.transaction = async (cb) => cb(db);
  return { db, sessions };
}

function seedSession(sessions, token, overrides = {}) {
  sessions.push({
    id: 's1',
    user_id: 'user-1',
    token_hash: sha256(token),
    expires_at: new Date(Date.now() + 3600_000),
    revoked_at: null,
    replaced_by_session_id: null,
    ...overrides,
  });
}

const service = (db) => createAuthService(db, { jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes', verificationCodePepper: 'pepper' });

describe('refresh rotation and reuse detection', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rotates a valid refresh token and revokes the old session', async () => {
    const { db, sessions } = makeDb();
    seedSession(sessions, 'refresh-A');
    const out = await service(db).refresh({ refreshToken: 'refresh-A' });
    expect(out.refreshToken).toBeTruthy();
    expect(out.accessToken).toBeTruthy();
    const old = sessions.find((s) => s.id === 's1');
    expect(old.revoked_at).toBeTruthy();
    expect(old.replaced_by_session_id).toBeTruthy();
  });

  it('detects reuse and revokes only that token\'s rotation family, not other logins', async () => {
    const { db, sessions } = makeDb();
    seedSession(sessions, 'refresh-A');
    seedSession(sessions, 'refresh-B', { id: 's-other' }); // independent login, same user
    const first = await service(db).refresh({ refreshToken: 'refresh-A' });
    expect(first.refreshToken).toBeTruthy();

    const reuse = await service(db).refresh({ refreshToken: 'refresh-A' });
    expect(reuse).toEqual({ error: 'UNAUTHORIZED' });

    // The legitimately rotated token in the compromised chain is dead.
    const after = await service(db).refresh({ refreshToken: first.refreshToken });
    expect(after).toEqual({ error: 'UNAUTHORIZED' });

    // The unrelated login was untouched by the reuse revoke and can still refresh.
    expect(sessions.find((s) => s.id === 's-other').revoked_at).toBeFalsy();
    const other = await service(db).refresh({ refreshToken: 'refresh-B' });
    expect(other.refreshToken).toBeTruthy();
  });

  it('revokes the active descendant even after more than 1000 rotations', async () => {
    const { db, sessions } = makeDb();
    for (let i = 0; i <= 1001; i += 1) {
      seedSession(sessions, `token-${i}`, {
        id: `chain-${i}`,
        revoked_at: i < 1001 ? new Date() : null,
        replaced_by_session_id: i < 1001 ? `chain-${i + 1}` : null,
      });
    }
    await expect(service(db).refresh({ refreshToken: 'token-0' })).resolves.toEqual({ error: 'UNAUTHORIZED' });
    expect(sessions[1001].revoked_at).toBeTruthy();
  });

  it('rejects an expired refresh token', async () => {
    const { db, sessions } = makeDb();
    seedSession(sessions, 'refresh-expired', { expires_at: new Date(Date.now() - 1000) });
    await expect(service(db).refresh({ refreshToken: 'refresh-expired' })).resolves.toEqual({ error: 'UNAUTHORIZED' });
  });

  it('rejects an unknown refresh token', async () => {
    const { db } = makeDb();
    await expect(service(db).refresh({ refreshToken: 'does-not-exist' })).resolves.toEqual({ error: 'UNAUTHORIZED' });
  });

  it('returns AUTH_NOT_CONFIGURED without revoking or inserting refresh sessions when AUTH_JWT_SECRET is missing', async () => {
    vi.stubEnv('AUTH_JWT_SECRET', '');
    const { db, sessions } = makeDb();
    seedSession(sessions, 'refresh-valid');
    const unconfiguredService = createAuthService(db, { verificationCodePepper: 'pepper' });

    await expect(
      unconfiguredService.refresh({ refreshToken: 'refresh-valid', userId: 'user-1' }),
    ).resolves.toEqual({ error: 'AUTH_NOT_CONFIGURED' });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].revoked_at).toBeNull();
    expect(sessions[0].replaced_by_session_id).toBeNull();
  });
});
