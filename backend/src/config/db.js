import knex from 'knex';
import 'dotenv/config';
import { logger } from './security-logger.js';

const databaseUrl = process.env.DATABASE_URL ||
  'postgres://cinema:cinema_local_only@localhost:5433/cinema_dev';

export function readStatementTimeout(env = process.env) {
  const value = env.DB_STATEMENT_TIMEOUT_MS === undefined ? '10000' : env.DB_STATEMENT_TIMEOUT_MS;
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value) || Number(value) < 100 || Number(value) > 60000) {
    throw new Error('Invalid DB_STATEMENT_TIMEOUT_MS');
  }
  return Number(value);
}

export function createDatabase(serviceLogger = logger, { connectionString = databaseUrl, env = process.env } = {}) {
  // node-postgres passes statement_timeout as a startup session parameter on every pool connection.
  // Bound it independently of HTTP/request timeouts; never disable it with 0.
  return knex({
    client: 'pg',
    connection: { connectionString, statement_timeout: readStatementTimeout(env) },
    pool: { min: 0, max: 5 },
    log: {
      warn: () => serviceLogger.warn({ event: 'db_warning' }),
      error: () => serviceLogger.error({ event: 'db_error' }),
      deprecate: () => serviceLogger.warn({ event: 'db_deprecation' }),
      debug: () => {},
    },
  });
}

export const db = createDatabase();
