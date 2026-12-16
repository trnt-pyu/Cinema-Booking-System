// Linux CI: interrupt the actual disposable QA stack and verify the failure/cleanup evidence.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execute } from './qa-utils.mjs';
if(process.platform==='win32')throw new Error('Run lifecycle regression on Linux CI');
const e2e=fileURLToPath(new URL('../',import.meta.url));
const child=spawn(process.execPath,[path.join(e2e,'scripts/run-qa.mjs')],{cwd:e2e,env:process.env,stdio:['ignore','pipe','pipe']});
let project,signalled=false,buffer='',timedOut=false;
function consume(chunk){
  buffer+=chunk.toString();
  const lines=buffer.split(/\r?\n/);buffer=lines.pop();
  for(const line of lines){
    const m=line.match(/^Disposable QA project: (cinema-d10-e2e-[a-f0-9]{12})$/);
    if(m)project=m[1];
    if(project&&!signalled&&line==='PASS Seven healthy services, network/credential/loopback isolation'){
      signalled=true;child.kill('SIGTERM');
    }
  }
}
child.stdout.on('data',consume);
// Drain but never print arbitrary stderr/child output.
child.stderr.resume();
const timer=setTimeout(()=>{timedOut=true;child.kill('SIGTERM')},600000);
const hard=setTimeout(()=>child.kill('SIGKILL'),780000);
let code;
try{code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)})}finally{clearTimeout(timer);clearTimeout(hard)}
assert.ok(!timedOut&&project&&signalled,'expected healthy-stack interruption');
assert.equal(code,1,'interrupted run must not report success');
const dir=path.join(e2e,'qa-runs',project);
const summary=JSON.parse(readFileSync(path.join(dir,'qa-summary.json'),'utf8'));
const diagnostic=JSON.parse(readFileSync(path.join(dir,'compose-diagnostics.json'),'utf8'));
assert.equal(summary.project,project);assert.equal(summary.result,'FAIL');assert.equal(summary.interrupted,true);assert.equal(summary.cleanup,true);
assert.equal(diagnostic.logsCollected,true);
assert.ok(Object.values(diagnostic.states).some(s=>s.present===true&&s.health==='healthy'));
const label='label=com.docker.compose.project='+project;
for(const args of [['ps','-aq','--filter',label],['volume','ls','-q','--filter',label],['network','ls','-q','--filter',label]]){
  const r=await execute('docker',args,{timeout:30000});assert.equal(r.status,0);assert.equal(r.stdout.trim(),'');
}
writeFileSync(path.join(dir,'expected-interruption.json'),JSON.stringify({project,result:'PASS',expectedRunnerExit:1,signal:'SIGTERM',diagnostics:true,cleanup:true},null,2)+'\n');
console.log('D10 lifecycle regression PASS: live healthy stack interrupted, nonzero exit, sanitized diagnostics and zero labelled resources');
