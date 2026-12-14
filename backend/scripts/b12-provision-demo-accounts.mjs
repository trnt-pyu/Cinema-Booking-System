// B-12 (#168) opt-in out-of-Git demo account provisioning CLI.
// Strictly separated from public catalog seeding (catalog-seeds.cjs).
// Verifies actual PG DB identity, validates existing account ID/role/email_verified/cinema scope
// before inserting assignments, reuses A-16 createPasswordHasher (bcrypt-hmac-sha384$v1$ + scrypt),
// and never commits or logs passwords, hashes, peppers, JWTs, or database credentials.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { createPasswordHasher } from '../src/modules/auth/password.js';

const require = createRequire(import.meta.url);
const {
  B12_CINEMAS,
  deterministicUuid,
  safeCliError,
  formatSafeCliError,
  verifyActualDbIdentity,
} = require('../db/b12-dataset.cjs');

export { formatSafeCliError };

const CINEMA_BY_CODE = Object.fromEntries(B12_CINEMAS.map((c) => [c.code, c.id]));
const PASSWORD_POLICY_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,128}$/;
const PLACEHOLDER_PEPPER_RE = /^replace-with/i;

export const DEMO_ACCOUNTS_SPEC = Object.freeze([
  Object.freeze({
    key: 'admin',
    envVar: 'B12_DEMO_ADMIN_PASSWORD',
    id: deterministicUuid('demo-user', 'admin@cinenova-demo.example.invalid'),
    email: 'admin@cinenova-demo.example.invalid',
    role: 'admin',
    cinemaIds: Object.freeze([]),
  }),
  Object.freeze({
    key: 'manager_sg',
    envVar: 'B12_DEMO_MANAGER_SG_PASSWORD',
    id: deterministicUuid('demo-user', 'manager.sg@cinenova-demo.example.invalid'),
    email: 'manager.sg@cinenova-demo.example.invalid',
    role: 'manager',
    cinemaIds: Object.freeze([CINEMA_BY_CODE.SG, CINEMA_BY_CODE.TD]),
  }),
  Object.freeze({
    key: 'manager_hn',
    envVar: 'B12_DEMO_MANAGER_HN_PASSWORD',
    id: deterministicUuid('demo-user', 'manager.hn@cinenova-demo.example.invalid'),
    email: 'manager.hn@cinenova-demo.example.invalid',
    role: 'manager',
    cinemaIds: Object.freeze([CINEMA_BY_CODE.HN]),
  }),
  Object.freeze({
    key: 'staff_sg',
    envVar: 'B12_DEMO_STAFF_SG_PASSWORD',
    id: deterministicUuid('demo-user', 'staff.sg@cinenova-demo.example.invalid'),
    email: 'staff.sg@cinenova-demo.example.invalid',
    role: 'staff',
    cinemaIds: Object.freeze([CINEMA_BY_CODE.SG]),
  }),
  Object.freeze({
    key: 'staff_hn',
    envVar: 'B12_DEMO_STAFF_HN_PASSWORD',
    id: deterministicUuid('demo-user', 'staff.hn@cinenova-demo.example.invalid'),
    email: 'staff.hn@cinenova-demo.example.invalid',
    role: 'staff',
    cinemaIds: Object.freeze([CINEMA_BY_CODE.HN]),
  }),
  Object.freeze({
    key: 'customer',
    envVar: 'B12_DEMO_CUSTOMER_PASSWORD',
    id: deterministicUuid('demo-user', 'customer@cinenova-demo.example.invalid'),
    email: 'customer@cinenova-demo.example.invalid',
    role: 'customer',
    cinemaIds: Object.freeze([]),
  }),
]);

function readExternalPasswordSource(env) {
  if (env.B12_DEMO_ACCOUNT_PASSWORD_FILE) {
    let raw;
    try {
      raw = JSON.parse(readFileSync(env.B12_DEMO_ACCOUNT_PASSWORD_FILE, 'utf8'));
    } catch {
      throw safeCliError('Failed to read or parse B12_DEMO_ACCOUNT_PASSWORD_FILE');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw safeCliError('Invalid B12_DEMO_ACCOUNT_PASSWORD_FILE JSON object');
    }
    return raw;
  }
  return null;
}

export function validateProvisioningEnv(env = process.env) {
  if (env.NODE_ENV === 'production' || env.B12_DEMO_ACCOUNTS_ENABLE !== '1') {
    throw safeCliError('Explicit non-production opt-in (B12_DEMO_ACCOUNTS_ENABLE=1) required');
  }
  let url;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    throw safeCliError('Valid local demo DATABASE_URL required');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', 'db'].includes(url.hostname)
    || !['/cinema_dev', '/cinema_test'].includes(url.pathname)
    || !url.username
    || !url.password
  ) {
    throw safeCliError('Demo account provisioning is restricted to local cinema_dev/cinema_test databases');
  }

  const hashSettings = {
    pepper: env.AUTH_PASSWORD_PEPPER || undefined,
    read: env.AUTH_PASSWORD_HASH_READ,
    write: env.AUTH_PASSWORD_HASH_WRITE,
  };
  if (hashSettings.pepper && PLACEHOLDER_PEPPER_RE.test(hashSettings.pepper)) {
    throw safeCliError('AUTH_PASSWORD_PEPPER must not use an example placeholder value');
  }
  if (
    hashSettings.pepper
    && [env.AUTH_JWT_SECRET, env.AUTH_VERIFICATION_PEPPER, env.TICKET_LOOKUP_SECRET].includes(hashSettings.pepper)
  ) {
    throw safeCliError('AUTH_PASSWORD_PEPPER must be independent from JWT, OTP, and ticket secrets');
  }
  // Fail closed using reviewed A-16 hasher configuration check
  try {
    createPasswordHasher(hashSettings).assertReady();
  } catch {
    throw safeCliError('Invalid A-16 password hasher configuration (check AUTH_PASSWORD_PEPPER and hash read/write modes)');
  }

  const fileSource = readExternalPasswordSource(env);
  const passwords = new Map();
  for (const spec of DEMO_ACCOUNTS_SPEC) {
    const rawPassword = fileSource ? (fileSource[spec.key] ?? fileSource[spec.envVar]) : env[spec.envVar];
    if (typeof rawPassword !== 'string' || !PASSWORD_POLICY_RE.test(rawPassword)) {
      throw safeCliError(`Missing or weak out-of-Git password for demo role "${spec.key}" (need 10-128 chars with upper/lower/digit)`);
    }
    passwords.set(spec.key, rawPassword);
  }

  return {
    connection: url.href,
    expectedDbName: decodeURIComponent(url.pathname.slice(1)),
    passwords,
    hashSettings,
  };
}

export async function provisionDemoAccounts(db, { passwords, hashSettings, expectedDbName = null }) {
  if (typeof db?.transaction !== 'function') {
    throw safeCliError('Demo account provisioning requires a Knex database instance with transaction support');
  }
  const hasher = createPasswordHasher(hashSettings);
  try {
    hasher.assertReady();
  } catch {
    throw safeCliError('Invalid A-16 password hasher configuration');
  }

  // Pre-hash outside the DB transaction so bcrypt cost-12 work does not hold DB locks
  const hashedByKey = new Map();
  for (const spec of DEMO_ACCOUNTS_SPEC) {
    const password = passwords.get(spec.key);
    if (typeof password !== 'string' || !PASSWORD_POLICY_RE.test(password)) {
      throw safeCliError(`Invalid password for demo role "${spec.key}"`);
    }
    hashedByKey.set(spec.key, await hasher.hash(password));
  }

  return db.transaction(async (trx) => {
    await verifyActualDbIdentity(trx, {
      expectedDbName,
      forbiddenRoles: ['d12_payment_runtime', 'd12_notification_runtime'],
      allowedDbNames: ['cinema_dev', 'cinema_test'],
      requireUserProvisionWrite: true,
    });

    // Verify all target B-12 cinemas exist in DB before assigning staff/managers
    const requiredCinemaIds = [...new Set(DEMO_ACCOUNTS_SPEC.flatMap((s) => s.cinemaIds))];
    if (requiredCinemaIds.length > 0) {
      const existingCinemas = await trx('cinemas').whereIn('id', requiredCinemaIds).select('id');
      const foundIds = new Set(existingCinemas.map((c) => c.id));
      if (requiredCinemaIds.some((id) => !foundIds.has(id))) {
        throw safeCliError('Required B-12 cinemas are missing; run catalog seed before demo account provisioning');
      }
    }

    let createdUsers = 0;
    let existingUsers = 0;
    let createdAssignments = 0;
    let existingAssignments = 0;

    for (const spec of DEMO_ACCOUNTS_SPEC) {
      const matchedUsers = await trx('users')
        .where({ email: spec.email })
        .orWhere({ id: spec.id })
        .forUpdate()
        .select('id', 'email', 'role', 'email_verified');

      if (matchedUsers.length > 1) {
        throw safeCliError(`Existing demo account identity conflict for role "${spec.key}"`);
      }

      const existing = matchedUsers[0] || null;
      if (existing) {
        if (existing.id !== spec.id) {
          throw safeCliError(`Existing demo account ID mismatch for role "${spec.key}"`);
        }
        if (existing.email !== spec.email) {
          throw safeCliError(`Existing demo account email mismatch for role "${spec.key}"`);
        }
        if (existing.role !== spec.role) {
          throw safeCliError(`Existing demo account role mismatch for "${spec.key}"`);
        }
        if (existing.email_verified !== true) {
          throw safeCliError(`Existing demo account "${spec.key}" is not email_verified`);
        }

        const currentAssignments = await trx('staff_assignments')
          .where({ user_id: existing.id })
          .forUpdate()
          .select('cinema_id', 'role');
        const allowedCinemas = new Set(spec.cinemaIds);
        for (const assignment of currentAssignments) {
          if (assignment.role !== spec.role || !allowedCinemas.has(assignment.cinema_id)) {
            throw safeCliError(`Existing demo account cinema scope mismatch for "${spec.key}"`);
          }
        }
        existingUsers += 1;
      } else {
        await trx('users')
          .insert({
            id: spec.id,
            email: spec.email,
            password_hash: hashedByKey.get(spec.key),
            role: spec.role,
            email_verified: true,
          })
          .onConflict('email')
          .ignore();
        createdUsers += 1;
      }

      if (spec.cinemaIds.length > 0) {
        for (const cinemaId of spec.cinemaIds) {
          const assigned = await trx('staff_assignments')
            .insert({
              user_id: spec.id,
              cinema_id: cinemaId,
              role: spec.role,
            })
            .onConflict(['user_id', 'cinema_id'])
            .ignore()
            .returning('id');

          if (assigned.length > 0) createdAssignments += 1;
          else existingAssignments += 1;
        }
      }
    }

    return { createdUsers, existingUsers, createdAssignments, existingAssignments };
  });
}

async function main() {
  let db;
  try {
    const validated = validateProvisioningEnv(process.env);
    db = knex({ client: 'pg', connection: validated.connection, pool: { min: 0, max: 2 } });
    const summary = await provisionDemoAccounts(db, validated);
    console.log(JSON.stringify({ status: 'ok', ...summary }));
  } catch (error) {
    console.error(`B-12 demo account provisioning rejected: ${formatSafeCliError(error)}`);
    process.exitCode = 1;
  } finally {
    if (db) await db.destroy();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
