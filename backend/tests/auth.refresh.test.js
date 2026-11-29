import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { verifyAccessToken } from '../src/middleware/auth.middleware.js';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Minimal in-memory stand-in for the knex tables refresh() touches.
function makeDb({ user = { id: 'user-1', role: 'customer' }, assignments = [] } = {}) {
  const sessions = [];
  const users = [user];
  let seq = 0;
  const matches = (row, crit) => Object.entries(crit).every(([k, v]) => row[k] === v);
  const selected = (row, crit, nullCol) => matches(row, crit) && (nullCol ? row[nullCol] == null : true);
  function query(rows) {
    const crit = {};
    let nullCol = null;
    const orders = [];
    const api = {
      where(c) { Object.assign(crit, c); return api; },
      whereNull(col) { nullCol = col; return api; },
      orderBy(col, dir = 'asc') { orders.push([col, dir]); return api; },
      forUpdate() { return api; },
      async first() {
        const list = rows.filter((r) => selected(r, crit, nullCol));
        if (orders.length) {
          list.sort((a, b) => {
            for (const [col, dir] of orders) {
              if (a[col] === b[col]) continue;
              const cmp = a[col] > b[col] ? 1 : -1;
              return dir === 'desc' ? -cmp : cmp;
            }
            return 0;
          });
        }
        return list[0];
      },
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
  const tables = { refresh_sessions: sessions, users, staff_assignments: assignments };
  const db = (table) => {
    if (!tables[table]) throw new Error(`unexpected table ${table}`);
    return query(tables[table]);
  };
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

const service = (db) => createAuthService(db, { jwtSecret: 'test-secret', verificationCodePepper: 'pepper' });

describe('refresh rotation and reuse detection', () => {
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

  it('preserves cinemaId from staff_assignments when rotating a manager refresh token', async () => {
    const { db, sessions } = makeDb({
      user: { id: 'mgr-1', role: 'manager' },
      assignments: [
        { id: 1, user_id: 'mgr-1', cinema_id: 'cinema-10', role: 'manager', created_at: 10 },
        { id: 2, user_id: 'mgr-1', cinema_id: 'cinema-42', role: 'manager', created_at: 20 },
      ],
    });
    seedSession(sessions, 'mgr-refresh', { user_id: 'mgr-1' });
    const out = await service(db).refresh({ refreshToken: 'mgr-refresh', userId: 'mgr-1' });
    const claims = await verifyAccessToken(out.accessToken, 'test-secret');
    expect(claims).toEqual({ userId: 'mgr-1', role: 'manager', cinemaId: 'cinema-42' });
  });

  it('preserves cinemaId for staff and returns null when manager has no assignment', async () => {
    const staffDb = makeDb({
      user: { id: 'staff-1', role: 'staff' },
      assignments: [{ id: 1, user_id: 'staff-1', cinema_id: 'cinema-7', role: 'staff', created_at: 10 }],
    });
    seedSession(staffDb.sessions, 'staff-refresh', { user_id: 'staff-1' });
    const staffOut = await service(staffDb.db).refresh({ refreshToken: 'staff-refresh', userId: 'staff-1' });
    expect(await verifyAccessToken(staffOut.accessToken, 'test-secret')).toEqual({
      userId: 'staff-1',
      role: 'staff',
      cinemaId: 'cinema-7',
    });

    const unassignedDb = makeDb({ user: { id: 'mgr-2', role: 'manager' }, assignments: [] });
    seedSession(unassignedDb.sessions, 'mgr-none', { user_id: 'mgr-2' });
    const noneOut = await service(unassignedDb.db).refresh({ refreshToken: 'mgr-none', userId: 'mgr-2' });
    expect(await verifyAccessToken(noneOut.accessToken, 'test-secret')).toEqual({
      userId: 'mgr-2',
      role: 'manager',
      cinemaId: null,
    });
  });
});
