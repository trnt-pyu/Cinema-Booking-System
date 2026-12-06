import knex from 'knex';
import 'dotenv/config';
import { logger } from './security-logger.js';

const databaseUrl = process.env.DATABASE_URL ||
  'postgres://cinema:cinema_local_only@localhost:5433/cinema_dev';

export function createDatabase(serviceLogger = logger) {
  return knex({
    client: 'pg',
    connection: databaseUrl,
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
