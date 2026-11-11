import knex from 'knex';
import 'dotenv/config';

const databaseUrl = process.env.DATABASE_URL ||
  'postgres://cinema:cinema_local_only@localhost:5433/cinema_dev';

export const db = knex({
  client: 'pg',
  connection: databaseUrl,
  pool: { min: 0, max: 5 },
});
