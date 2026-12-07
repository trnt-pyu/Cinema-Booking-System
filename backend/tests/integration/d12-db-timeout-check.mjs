import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase, readStatementTimeout, db } from '../../src/config/db.js';
test('D12 statement timeout validation fails closed and defaults to 10s', () => {
  assert.equal(readStatementTimeout({}), 10000);
  for (const v of ['100','10000','60000']) assert.equal(readStatementTimeout({DB_STATEMENT_TIMEOUT_MS:v}),Number(v));
  for (const v of ['0','99','60001','-1','100.5',' 100','',100,null,'abc','999999']) {
    assert.throws(() => readStatementTimeout({DB_STATEMENT_TIMEOUT_MS:v}), {message:'Invalid DB_STATEMENT_TIMEOUT_MS'});
  }
});
test('D12 runtime DB pool enforces PostgreSQL server-side timeout and recovers', async t => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== '/cinema_test') throw new Error('Dedicated cinema_test database required');
  const silent = {warn(){},error(){}};
  const database = createDatabase(silent,{connectionString,env:{DB_STATEMENT_TIMEOUT_MS:'100'}});
  t.after(async()=>{await database.destroy();await db.destroy()});
  const result=await database.raw('SHOW statement_timeout');
  assert.equal(result.rows[0].statement_timeout,'100ms');
  const outcomes=await Promise.allSettled([database.raw('SELECT pg_sleep(?)',[0.35]),database.raw('SELECT pg_sleep(?)',[0.35])]);
  for(const o of outcomes) assert.ok(o.status==='rejected'&&o.reason?.code==='57014','PostgreSQL must cancel the statement');
  assert.equal((await database.raw('SELECT 1 AS value')).rows[0].value,1);
});
