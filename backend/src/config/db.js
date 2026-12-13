import knex from 'knex';
import 'dotenv/config';
import { logger } from './security-logger.js';
import { validateExpectedRuntimeRole, verifyRestrictedRuntime, readRestrictedRuntimeRole } from './db-runtime-role.js';

const databaseUrl = process.env.DATABASE_URL ||
  'postgres://cinema:cinema_local_only@localhost:5433/cinema_dev';

export function readStatementTimeout(env = process.env) {
  const value = env.DB_STATEMENT_TIMEOUT_MS === undefined ? '10000' : env.DB_STATEMENT_TIMEOUT_MS;
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value) || Number(value) < 100 || Number(value) > 60000) {
    throw new Error('Invalid DB_STATEMENT_TIMEOUT_MS');
  }
  return Number(value);
}

export function createDatabase(serviceLogger = logger, { connectionString = databaseUrl, env = process.env, runtimeRole } = {}) {
  const timeoutMs = readStatementTimeout(env);
  if (runtimeRole !== undefined) validateExpectedRuntimeRole(runtimeRole, timeoutMs);
  // node-postgres passes statement_timeout as a startup session parameter on every pool connection.
  // Bound it independently of HTTP/request timeouts; never disable it with 0.
  return knex({
    client: 'pg',
    connection: { connectionString, statement_timeout: timeoutMs,
      ...(runtimeRole===undefined?{}:{application_name:runtimeRole}) },
    pool: {
      min: 0, max: 5,
      ...(runtimeRole===undefined?{}:{acquireTimeoutMillis:10000}),
      // Explicit opt-in by composition root only. No runtime-role rollout on this baseline.
      ...(runtimeRole === undefined ? {} : {
        afterCreate(connection, done) {
          void verifyRestrictedRuntime(connection, runtimeRole, timeoutMs)
            .then(() => done(null, connection), error => done(error, connection));
        },
      }),
    },
    log: {
      warn: () => serviceLogger.warn({ event: 'db_warning' }),
      error: () => serviceLogger.error({ event: 'db_error' }),
      deprecate: () => serviceLogger.warn({ event: 'db_deprecation' }),
      debug: () => {},
    },
  });
}

// Repository fallback pools must also use the guarded login when opt-in is active.
export const db = createDatabase(undefined,{runtimeRole:readRestrictedRuntimeRole()});
