import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import knex from 'knex';
import { verifySignedEvent, consumeSignedEvent } from '../../src/security/internal-security.js';
const connection = process.env.TEST_DATABASE_URL;
if (!connection || decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') throw new Error('Refusing to run outside cinema_test');
const secret = 'synthetic-test-secret-01234567890123456789';
function verified(eventId, value = 'ok') {
  const rawBody = Buffer.from(JSON.stringify({ value }));
  const source = 'd09qa'; const method = 'POST'; const path = '/internal/v1/qa'; const timestamp = String(Math.floor(Date.now()/1000));
  const signature = createHmac('sha256', secret).update(JSON.stringify(['cinema-internal-v1', source, eventId, timestamp, method, path, createHash('sha256').update(rawBody).digest('hex')])).digest('hex');
  return verifySignedEvent({ secret, source, eventId, timestamp, signature, method, path, rawBody });
}
test('D-09 durable replay receipt: concurrency, duplicate, payload conflict and rollback', async t => {
  const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
  const ids = [randomUUID(), randomUUID()];
  t.after(async () => { try { await db('internal_event_receipts').where('source','d09qa').whereIn('event_id',ids).del(); } finally { await db.destroy(); } });
  // Count committed receipts and callback invocations. No external network calls.
  let calls = 0;
  const run = event => consumeSignedEvent(db, event, async trx => { calls++; const row = await trx('internal_event_receipts').where({source:'d09qa',event_id:event.eventId}).first(); assert.ok(row); return 'ok'; });
  const results = await Promise.all([run(verified(ids[0])), run(verified(ids[0]))]);
  assert.equal(results.filter(x => !x.duplicate).length, 1);
  assert.equal(calls, 1);
  assert.equal((await run(verified(ids[0]))).duplicate, true);
  await assert.rejects(run(verified(ids[0], 'changed')), { code: 'IDEMPOTENCY_CONFLICT', status: 409 });
  assert.equal(calls, 1);
  await assert.rejects(consumeSignedEvent(db, verified(ids[1]), async () => { throw new Error('synthetic rollback'); }), /synthetic rollback/);
  assert.equal(await db('internal_event_receipts').where({ source:'d09qa', event_id:ids[1] }).first(), undefined);
  assert.equal((await run(verified(ids[1]))).duplicate, false);
});

test('D-09 receipt retention index is present without changing the replay key', async t => {
  const db = knex({ client: 'pg', connection, pool: { min: 0, max: 2 } });
  t.after(() => db.destroy());
  const index = await db('pg_indexes').where({ schemaname: 'public', tablename: 'internal_event_receipts', indexname: 'internal_event_receipts_received_at_idx' }).first('indexdef');
  assert.ok(index);
  assert.match(index.indexdef, /\(received_at\)/);
  const primary = await db('pg_indexes').where({ schemaname: 'public', tablename: 'internal_event_receipts', indexname: 'internal_event_receipts_pkey' }).first('indexdef');
  assert.ok(primary);
  assert.match(primary.indexdef, /\(source, event_id\)/);
});
