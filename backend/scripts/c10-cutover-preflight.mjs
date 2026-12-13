import knex from 'knex';
import { inspectCancellationCutover } from '../src/modules/booking/cancellation-cutover.js';

if (!process.env.DATABASE_URL) {
  console.error('C10 preflight requires the Core DATABASE_URL.');
  process.exitCode = 1;
} else {
  const db = knex({ client: 'pg', connection: process.env.DATABASE_URL, pool: { min: 0, max: 1 } });
  try {
    const inventory = await inspectCancellationCutover(db);
    console.log(JSON.stringify(inventory));
    if (!inventory.ready) process.exitCode = 1;
  } catch {
    console.error('C10 preflight could not inspect the cancellation inventory.');
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
