// Test-only helper. A configured restricted run must not silently use the fixture owner.
import assert from 'node:assert/strict';
import knex from 'knex';

export async function openD12RuntimePool(fixtureConnection, role) {
  if (process.env.D12_ROLE_QA !== '1') {
    if (process.env.D12_CORE_TEST_URL || process.env.D12_PAYMENT_TEST_URL) throw new Error('Restricted test configuration requires D12_ROLE_QA=1');
    return null;
  }
  const name = role === 'core' ? 'd12_core_runtime' : role === 'payment' ? 'd12_payment_runtime' : null;
  assert.ok(name, 'Known runtime role');
  const configured = process.env[role === 'core' ? 'D12_CORE_TEST_URL' : 'D12_PAYMENT_TEST_URL'];
  assert.ok(configured, 'Missing restricted runtime connection URL for ' + role);
  const target = new URL(configured), fixture = new URL(fixtureConnection);
  assert.ok(['127.0.0.1','localhost'].includes(target.hostname) && target.host === fixture.host && target.pathname === '/cinema_test' && fixture.pathname === target.pathname && target.username === name && fixture.username === 'd12_migrator', 'Dedicated role test database required');
  const pool = knex({client:'pg',connection:{connectionString:configured,statement_timeout:10000},pool:{min:0,max:5}});
  try {
    const row = (await pool.raw('SELECT current_user AS role, session_user AS login, current_setting(\'statement_timeout\') AS timeout')).rows[0];
    assert.equal(row.role,name);assert.equal(row.login,name);assert.equal(row.timeout,'10s');
    return pool;
  } catch { await pool.destroy(); throw new Error('Restricted runtime pool verification failed'); }
}
