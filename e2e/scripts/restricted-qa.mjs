import assert from 'node:assert/strict';

// Reuse the reviewed D13 bootstrap, never provision a competing role/grant matrix.
export function selectQaTopology(hasOverride, hasBootstrap, hasSecrets) {
  if (hasOverride && hasBootstrap && hasSecrets) return 'restricted';
  if (!hasOverride && !hasBootstrap && !hasSecrets) return 'foundation';
  throw new Error('Incomplete integrated bootstrap; refusing legacy fallback');
}
export const restrictedComposeFiles = Object.freeze([
  'docker-compose.yml', 'docker-compose.override.yml', 'docker-compose.e2e-integrated.yml',
]);

const names = ['DATABASE_URL','NOTIFICATION_DATABASE_URL','AUTH_JWT_SECRET',
  'AUTH_PASSWORD_PEPPER','AUTH_VERIFICATION_PEPPER','D12_CORE_PRIVATE_KEY',
  'D12_PAYMENT_PRIVATE_KEY','D11_RECEIPT_SECRET','INTERNAL_API_KEY','INTERNAL_HMAC_SECRET'];
const roleSpec = Object.freeze([
  ['backend','d12_core_runtime','cinema_dev','DATABASE_URL',10000,'SELECT * FROM public.payments'],
  ['payment-service','d12_payment_runtime','cinema_dev','DATABASE_URL',10000,'SELECT * FROM public.users'],
  ['notification-service','d12_notification_runtime','cinema_notification','NOTIFICATION_DATABASE_URL',5000,
    'DELETE FROM public.notification_receipts WHERE false'],
]);

export function assertRuntimeMounts(container, project, volume = null) {
  const mounts=container.Mounts || [];
  if (volume) {
    assert.equal(mounts.length,1);
    assert.deepEqual(mounts.map(m=>[m.Type,m.Name,m.Destination,m.RW]),
      [['volume',project+'_'+volume,'/run/d13',false]]);
  } else assert.equal(mounts.length,0);
  for(const item of container.Config.Env || []) assert.ok(!names.includes(item.split('=')[0]));
}

export async function verifyRestrictedQa(docker, inspect, project) {
  for(const name of ['demo-secrets','bootstrap']) {
    const c=await inspect(name,true);
    assert.equal(c.Config.Labels['com.docker.compose.project'],project);
    assert.equal(c.State.Running,false);
    assert.equal(c.State.ExitCode,0);
    assert.ok(Object.values(c.NetworkSettings.Ports || {}).every(v=>v===null));
    for(const m of c.Mounts.filter(m=>m.Type==='volume')) assert.ok(m.Name.startsWith(project+'_'));
  }
  for(const [name,volume] of [['backend','core_runtime'],['payment-service','payment_runtime'],
    ['notification-service','notification_runtime'],['frontend',null]]) {
    assertRuntimeMounts(await inspect(name),project,volume);
  }
  // Inspect the real restricted connections in their own containers. No credentials or
  // database URL may leave the container; only a fixed success marker is returned.
  for(const [service,role,dbName,urlKey,timeout,denied] of roleSpec) {
    const probe=`import assert from 'node:assert/strict';
import pg from 'pg';
import {verifyRestrictedRuntime} from './src/config/db-runtime-role.js';
const role=${JSON.stringify(role)}, dbName=${JSON.stringify(dbName)}, urlKey=${JSON.stringify(urlKey)};
const client=new pg.Client({connectionString:process.env[urlKey],statement_timeout:${timeout},connectionTimeoutMillis:5000});
try{
  await client.connect();
  await verifyRestrictedRuntime(client,role,${timeout});
  assert.equal((await client.query('SELECT current_database() AS db')).rows[0].db,dbName);
  await assert.rejects(client.query(${JSON.stringify(denied)}),error=>error.code==='42501');
  console.log('D10_RESTRICTED_OK');
}catch{process.exitCode=1}
finally{await client.end().catch(()=>{})}`;
    const out=await docker(['exec','-T',service,'node','--env-file=/run/d13/runtime.env','--input-type=module','-e',probe]);
    assert.equal(out,'D10_RESTRICTED_OK');
  }
}
