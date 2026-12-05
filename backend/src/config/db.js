import knex from 'knex';
import 'dotenv/config';
import { logger } from './security-logger.js';

const databaseUrl = process.env.DATABASE_URL ||
  'postgres://cinema:cinema_local_only@localhost:5433/cinema_dev';

export const db = knex({
  client: 'pg',
  connection: databaseUrl,
  pool: { min: 0, max: 5 },
  log: {
    warn: () => logger.warn({ event: 'db_warning' }),
    error: () => logger.error({ event: 'db_error' }),
    deprecate: () => logger.warn({ event: 'db_deprecation' }),
    debug: () => {},
  },
});
