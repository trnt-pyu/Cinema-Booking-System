require('dotenv').config();

const config = {
  client: 'pg',
  connection: process.env.DATABASE_URL || 'postgres://cinema:cinema_local_only@localhost:5433/cinema_dev',
  pool: { min: 0, max: 5 },
  migrations: { directory: './db/migrations', loadExtensions: ['.cjs'] },
  seeds: { directory: './db/seeds', loadExtensions: ['.cjs'] },
};

module.exports = { development: config, test: config, production: config };
