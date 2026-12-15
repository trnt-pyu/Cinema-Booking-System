import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePorts,execute,sanitizeLogs } from './qa-utils.mjs';
test('distinct loopback ports',async()=>{const p=await choosePorts(3);assert.equal(new Set(p).size,3);for(const n of p)assert.ok(n>0&&n<65536)});
test('log projection excludes secret text',()=>{
  const raw='backend-1 | {"event":"http_request","statusCode":401,"password":"fixture-password-not-for-logs","msg":"OTP 123456"}\nnotification-service-1 | {"event":"notification_smtp_accepted","email":"private@example.test"}\ndb-1 | postgres://foo:bar@db/x\nbackend-1 | {"event":"secret-text"}';
  const out=sanitizeLogs(raw),encoded=JSON.stringify(out);
  assert.equal(out.backend.events.http_request,1);assert.equal(out.backend.httpStatus[401],1);
  assert.equal(out['notification-service'].events.notification_smtp_accepted,1);assert.equal(out.db.unparsed,1);assert.equal(out.backend.unparsed,1);
  for(const s of ['fixture-password-not-for-logs','secret-text','"password"','123456','private@example.test','postgres://'])assert.ok(!encoded.includes(s));
});
test('nonzero child status fails closed',async()=>{assert.equal((await execute(process.execPath,['-e','process.exit(7)'])).status,7)});
test('abort terminates long-lived child',async()=>{const ctl=new AbortController();const pending=execute(process.execPath,['-e','setInterval(()=>{},1000)'],{signal:ctl.signal,timeout:10000});setTimeout(()=>ctl.abort(),100);const r=await pending;assert.equal(r.status,1);assert.equal(r.aborted,true)});

test('one-shot diagnostics preserve counts but never raw bootstrap text',()=>{
  const out=sanitizeLogs('demo-secrets-1 | private credential text\nbootstrap-1 | {"event":"server_started","secret":"do-not-copy"}\nunknown-1 | arbitrary text');
  assert.equal(out['demo-secrets'].unparsed,1);
  assert.equal(out.bootstrap.events.server_started,1);
  assert.equal(Object.hasOwn(out,'unknown'),false);
  assert.ok(!JSON.stringify(out).includes('do-not-copy'));
});

import { selectQaTopology, assertRuntimeMounts } from './restricted-qa.mjs';
test('integrated topology never silently falls back on incomplete bootstrap',()=>{
  assert.equal(selectQaTopology(true,true,true),'restricted');assert.equal(selectQaTopology(false,false,false),'foundation');
  for(const bits of [[true,false,false],[false,true,true],[true,true,false],[false,false,true]])assert.throws(()=>selectQaTopology(...bits));
});
test('runtime volume must be project-owned, read-only and isolated; no credentials in container env',()=>{
  const project='cinema-d10-e2e-0123456789ab';
  const good={Mounts:[{Type:'volume',Name:project+'_core_runtime',Destination:'/run/d13',RW:false}],Config:{Env:['NODE_ENV=development']}};
  assert.doesNotThrow(()=>assertRuntimeMounts(good,project,'core_runtime'));
  assert.throws(()=>assertRuntimeMounts({...good,Mounts:[{...good.Mounts[0],RW:true}]},project,'core_runtime'));
  assert.throws(()=>assertRuntimeMounts(good,project,'payment_runtime'));
  assert.throws(()=>assertRuntimeMounts({...good,Config:{Env:['DATABASE_URL=not-for-logs']}},project,'core_runtime'));
  assert.throws(()=>assertRuntimeMounts(good,project,null));
});

import { assertPlaywrightSummary, foundationCases, caseId } from './report-contract.mjs';
test('mandatory browser report requires exact IDs and no skip, expected failure, retry or missing test',()=>{
  const cases=Object.entries(foundationCases).flatMap(([id,n])=>Array.from({length:n},()=>({id,expected:'passed',status:'passed',attempts:1})));
  const summary={status:'passed',globalErrors:0,cases};
  assert.equal(assertPlaywrightSummary(summary),11);
  assert.equal(caseId('D10-F07 mobile'), 'D10-F07');assert.equal(caseId('private value'),'UNCLASSIFIED');
  for(const row of [{status:'skipped'},{expected:'failed'},{attempts:2},{id:'UNCLASSIFIED'}])assert.throws(()=>assertPlaywrightSummary({...summary,cases:[{...cases[0],...row},...cases.slice(1)]}));
  assert.throws(()=>assertPlaywrightSummary({...summary,cases:cases.slice(1)}));
  assert.throws(()=>assertPlaywrightSummary({...summary,globalErrors:1}));
});


test('full integrated report requires all five distinct flows in addition to eleven Foundation cases',async()=>{
  const {integratedCases,assertPlaywrightSummary}=await import('./report-contract.mjs');
  const cases=Object.entries(integratedCases).flatMap(([id,n])=>Array.from({length:n},()=>({id,status:'passed',expected:'passed',attempts:1})));
  const report={status:'passed',globalErrors:0,cases};
  assert.equal(assertPlaywrightSummary(report,integratedCases),16);
  for(const id of ['D10-E2E-01','D10-E2E-02','D10-E2E-03','D10-E2E-04','D10-E2E-05']){
    assert.throws(()=>assertPlaywrightSummary({...report,cases:cases.filter(c=>c.id!==id)},integratedCases));
  }
});
