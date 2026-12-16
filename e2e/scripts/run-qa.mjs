import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { choosePorts, execute, sanitizeLogs, services, setupServices, inspectQaGit } from './qa-utils.mjs';
import { selectQaTopology, restrictedComposeFiles, verifyRestrictedQa } from './restricted-qa.mjs';
import { assertPlaywrightSummary, integratedCases, foundationCases } from './report-contract.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)),e2e=path.join(root,'e2e');
const topology=selectQaTopology(...['docker-compose.override.yml','backend/scripts/d13-bootstrap-demo.mjs','backend/scripts/d13-demo-secrets.mjs'].map(f=>existsSync(path.join(root,f))));
const restricted=topology==='restricted';
const project='cinema-d10-e2e-'+randomBytes(6).toString('hex');
const args=process.argv.slice(2);
if(args.some(x=>x!=='--headed')||args.length>1)throw new Error('Usage: npm run test:qa [-- --headed]');
const cli=path.join(e2e,'node_modules','@playwright','test','cli.js');
if(!existsSync(cli))throw new Error('Run npm ci and install Chromium first');
const reportDir=path.join(e2e,'qa-runs',project);
mkdirSync(reportDir,{recursive:true});
const temp=mkdtempSync(path.join(tmpdir(),'d10-qa-')),envFile=path.join(temp,'empty.env');
writeFileSync(envFile,'',{mode:0o600});
const ctl=new AbortController();
let interrupted=false;
const stop=()=>{interrupted=true;ctl.abort()};
process.on('SIGINT',stop);process.on('SIGTERM',stop);
const hostEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>! /^(COMPOSE_|D10_|PLAYWRIGHT_HTML_|B12_DEMO_|D13_|POSTGRES_|DB_PORT$|FRONTEND_PORT$|BACKEND_PORT$|PAYMENT_PORT$|D11_MAILPIT_PORT$|AUTH_|INTERNAL_|BOOKING_ACCESS_TOKEN_SECRET$|TICKET_LOOKUP_SECRET$|D12_|D11_|C10_|PAYMENT_SIMULATOR_ENABLED$|CINENOVA_)/i.test(k)));
const compose=['compose','--env-file',envFile,...(restricted?restrictedComposeFiles:['docker-compose.e2e.yml']).flatMap(f=>['-f',f]),'-p',project],label='label=com.docker.compose.project='+project;
let env=hostEnv,owned=false,status=1,stage='preflight';
const summary={project,topology,acceptanceScope:restricted?'integrated five-flow local QA (cloud/review acceptance separate)':'historical foundation-only',startedAt:new Date().toISOString(),result:'FAIL',checks:[],cleanup:false};
function note(name){summary.checks.push(name);console.log('PASS '+name)}
const secret=()=>randomBytes(32).toString('hex'),key=(k,type)=>k.export({format:'der',type}).toString('base64');
async function command(exe,argv,{cleanup=false,inherit=false,cwd=root,customEnv=env,timeout=300000}={}){
  return execute(exe,argv,{cwd,env:customEnv,signal:cleanup?undefined:ctl.signal,timeout,inherit});
}
async function checked(exe,argv,opts={}){
  const r=await command(exe,argv,opts);
  if(r.status!==0)throw new Error(stage+' failed');
  return r.stdout.trim();
}
const docker=(args,opts)=>checked('docker',[...compose,...args],opts);
async function resources(cleanup=false){
  const results=[];
  for(const args of [['ps','-aq','--filter',label],['volume','ls','-q','--filter',label],['network','ls','-q','--filter',label]])results.push(await checked('docker',args,{cleanup,timeout:30000}));
  return results.filter(Boolean).length;
}
async function inspect(name,all=false){
  const id=await docker(['ps',all?'-aq':'-q',name]);assert.match(id,/^[a-f0-9]+$/);
  return JSON.parse(await checked('docker',['inspect',id]))[0];
}
const envNames=c=>new Set(c.Config.Env.map(v=>v.split('=')[0]));
const networks=c=>Object.keys(c.NetworkSettings.Networks);
const shared=(a,b)=>networks(a).some(n=>networks(b).includes(n));
async function verifyIsolation(ports){
  const [db,ndb,mail,core,pay,notify,front]=await Promise.all(services.map(inspect));
  for(const c of [db,ndb,mail,core,pay,notify,front]){
    assert.equal(c.Config.Labels['com.docker.compose.project'],project);
    assert.equal(c.State.Health.Status,'healthy');
  }
  for(const c of [db,ndb,pay,notify])assert.ok(Object.values(c.NetworkSettings.Ports||{}).every(v=>v===null));
  for(const [c,containerPort,hostPort] of [[front,'5173/tcp',ports[0]],[core,'3000/tcp',ports[1]],[mail,'8025/tcp',ports[2]]]){
    const bindings=Object.entries(c.NetworkSettings.Ports||{}).filter(([,v])=>v?.length);
    assert.equal(bindings.length,1);assert.equal(bindings[0][0],containerPort);
    assert.deepEqual(bindings[0][1],[{HostIp:'127.0.0.1',HostPort:String(hostPort)}]);
  }
  assert.ok(shared(core,db)&&shared(pay,db)&&shared(core,notify)&&shared(notify,ndb)&&shared(core,mail)&&shared(notify,mail));
  for(const c of [core,pay,db,front,mail])assert.ok(!shared(c,ndb));
  for(const c of [db,pay,front])assert.ok(!shared(c,notify));
  assert.ok(!shared(mail,db)&&!shared(mail,pay)&&!shared(mail,front));
  for(const k of ['D12_CORE_PRIVATE_KEY','D12_PAYMENT_PRIVATE_KEY','DATABASE_URL','AUTH_JWT_SECRET','BOOKING_ACCESS_TOKEN_SECRET'])assert.ok(!envNames(notify).has(k));
  for(const c of [core,pay])for(const k of ['D11_RECEIPT_SECRET','NOTIFICATION_DATABASE_URL','D10_NOTIFICATION_DB_PASSWORD'])assert.ok(!envNames(c).has(k));
  assert.ok(!envNames(core).has('D12_PAYMENT_PRIVATE_KEY')&&!envNames(pay).has('D12_CORE_PRIVATE_KEY'));
  for(const k of ['D11_INTERNAL_API_KEY','D11_INTERNAL_HMAC_SECRET','D11_RECEIPT_SECRET','D12_CORE_PRIVATE_KEY','D12_PAYMENT_PRIVATE_KEY','AUTH_JWT_SECRET','DATABASE_URL','NOTIFICATION_DATABASE_URL','BOOKING_ACCESS_TOKEN_SECRET','INTERNAL_API_KEY','INTERNAL_HMAC_SECRET'])assert.ok(!envNames(front).has(k));
  for(const c of [db,ndb])for(const mount of c.Mounts.filter(m=>m.Type==='volume'))assert.ok(mount.Name.startsWith(project+'_'));
}
async function diagnostics(){
  const r=await command('docker',[...compose,'logs','--no-color','--tail','100'],{cleanup:true,timeout:30000});
  const states={};
  for(const name of restricted?[...services,...setupServices]:services){
    const p=await command('docker',[...compose,'ps','-aq',name],{cleanup:true,timeout:10000});
    const id=p.stdout.trim();if(!/^[a-f0-9]+$/.test(id)){states[name]={present:false};continue}
    const x=await command('docker',['inspect',id],{cleanup:true,timeout:10000});
    try{const c=JSON.parse(x.stdout)[0];states[name]={present:true,running:c.State.Running===true,exitCode:Number.isInteger(c.State.ExitCode)?c.State.ExitCode:null,health:['healthy','unhealthy','starting'].includes(c.State.Health?.Status)?c.State.Health.Status:null}}catch{states[name]={present:true,inspectFailed:true}}
  }
  writeFileSync(path.join(reportDir,'compose-diagnostics.json'),JSON.stringify({logsCollected:r.status===0,states,logs:sanitizeLogs(r.stdout+'\n'+r.stderr)},null,2)+'\n');
}
console.log('Disposable QA project: '+project);
try{
  const preflight=await inspectQaGit(args=>checked('git',args));
  if(preflight.git)summary.git=preflight.git;
  if(preflight.reason){summary.failedReason=preflight.reason;throw Error('Git preflight failed')}
  // Restricted integrated acceptance requires the reviewed S08 catalogue.
  if(restricted&&!existsSync(path.join(root,'backend/db/s08-modern-catalog.json'))){
    summary.failedReason='S08_CATALOG_MISSING';throw Error('Required S08 catalogue missing');
  }
  const legacyCredentials={};
  if(!restricted){
    const core=generateKeyPairSync('ed25519'),pay=generateKeyPairSync('ed25519');
    Object.assign(legacyCredentials,{D10_CORE_PRIVATE_KEY:key(core.privateKey,'pkcs8'),D10_CORE_PUBLIC_KEY:key(core.publicKey,'spki'),D10_PAYMENT_PRIVATE_KEY:key(pay.privateKey,'pkcs8'),D10_PAYMENT_PUBLIC_KEY:key(pay.publicKey,'spki')});
    for(const name of ['DB_PASSWORD','NOTIFICATION_DB_PASSWORD','JWT_SECRET','VERIFICATION_PEPPER','TICKET_LOOKUP_SECRET','BOOKING_SECRET','INTERNAL_API_KEY','INTERNAL_HMAC_SECRET','NOTIFICATION_API_KEY','NOTIFICATION_HMAC_SECRET','NOTIFICATION_RECEIPT_SECRET'])legacyCredentials['D10_'+name]=secret();
  }
  let ports,endpoints;
  const reserve=async()=>{
    ports=await choosePorts(3);
    endpoints={D10_FRONTEND_ORIGIN:'http://localhost:'+ports[0],D10_BACKEND_ORIGIN:'http://localhost:'+ports[1],D10_MAILPIT_ORIGIN:'http://localhost:'+ports[2]};
    env={...hostEnv,...legacyCredentials,...endpoints,D10_FRONTEND_PORT:String(ports[0]),D10_CORE_PORT:String(ports[1]),D10_MAILPIT_PORT:String(ports[2]),FRONTEND_PORT:String(ports[0]),BACKEND_PORT:String(ports[1]),D11_MAILPIT_PORT:String(ports[2]),D13_DEMO_SEED:'1'};
    summary.ports=ports;
  };
  summary.failedReason='PORT_RESERVATION_FAILED';await reserve();
  summary.failedReason='PROJECT_RESOURCE_CHECK_FAILED';
  const existing=await resources();
  summary.failedReason='PROJECT_ALREADY_EXISTS';assert.equal(existing,0);
  summary.failedReason='COMPOSE_CONFIG_FAILED';await docker(['config','--quiet']);
  delete summary.failedReason;note('Compose configuration and unique project');
  owned=true;stage='Compose build';
  await docker(['build'],{timeout:720000});
  // Build first, reserve again just before binding. A residual race still fails closed.
  await reserve();await docker(['config','--quiet']);
  stage='Compose start';await docker(['up','--no-build','-d','--wait','--wait-timeout','300'],{timeout:420000});
  stage='Runtime isolation';await verifyIsolation(ports);
  if(restricted){await verifyRestrictedQa(docker,inspect,project);note('D13 bootstrap and three actual restricted runtime connections with negative SQL');}
  note('Seven healthy services, network/credential/loopback isolation');
  stage='Database verification';
  const count=async(service,user,db,sql)=>Number(await docker(['exec','-T',service,'psql','-U',user,'-d',db,'-v','ON_ERROR_STOP=1','-tAc',sql]));
  const businessUser=restricted?'d13_bootstrap':'cinema_e2e',businessDb=restricted?'cinema_dev':'cinema_e2e',notificationUser=restricted?'d13_notification_bootstrap':'notification';
  const migrations=await count('db',businessUser,businessDb,'SELECT COUNT(*) FROM knex_migrations'),movies=await count('db',businessUser,businessDb,'SELECT COUNT(*) FROM movies');
  assert.ok(Number.isInteger(migrations)&&migrations>0&&Number.isInteger(movies)&&movies>0);
  assert.equal(await count('notification-db',notificationUser,'cinema_notification','SELECT COUNT(*) FROM notification_receipts'),0);
  summary.database={migrations,movies};note('Business migrations/catalog and empty separate receipt store');
  stage='Health and routing';
  const probe="const a=require('node:assert/strict');(async()=>{for(const [u,service] of [['http://backend:3000','core-service'],['http://payment-service:3001','cinema-payment'],['http://notification-service:3002',null]]){for(const p of ['health','ready']){const r=await fetch(u+'/api/v1/'+p,{signal:AbortSignal.timeout(5000)});a.equal(r.status,200);const b=await r.json();a.equal(b.status,p==='health'?'ok':'ready');if(service&&p==='health')a.equal(b.service,service);}}})().catch(()=>process.exit(1))";
  await docker(['exec','-T','backend','node','-e',probe]);note('Core/Payment/Notification real HTTP health and readiness');
  const proxy=await fetch(endpoints.D10_FRONTEND_ORIGIN+'/api/v1/payments/00000000-0000-4000-8000-000000000001',{signal:AbortSignal.timeout(10000)});
  assert.equal(proxy.status,401);note('Payment API proxied through frontend; guest denied');
  stage='Notification transport';
  await docker(['exec','-T','backend','node',...(restricted?['--env-file=/run/d13/runtime.env']:[]),'scripts/d11-compose-smoke.mjs']);
  assert.equal(await count('notification-db',notificationUser,'cinema_notification',"SELECT COUNT(*) FROM notification_receipts WHERE status = 'sent'"),1);
  note('Signed Core client to real Notification SMTP, exact replay and durable sent receipt (not business caller)');
  const qaAccounts={};
  if(restricted){
    stage='Disposable role provisioning';
    for(const role of ['ADMIN','MANAGER_SG','MANAGER_HN','STAFF_SG','STAFF_HN','CUSTOMER'])qaAccounts['B12_DEMO_'+role+'_PASSWORD']='Qa9'+secret();
    const provisionEnv={...env,...qaAccounts,B12_DEMO_ACCOUNTS_ENABLE:'1'};
    await docker(['exec','-T',...Object.keys(qaAccounts).flatMap(k=>['-e',k]),'-e','B12_DEMO_ACCOUNTS_ENABLE','backend','node','--env-file=/run/d13/runtime.env','scripts/b12-provision-demo-accounts.mjs'],{customEnv:provisionEnv});
    note('Six real demo role identities provisioned with per-run passwords outside Git and reports');
  }
  stage='Playwright';
  const tests=await command(process.execPath,[cli,'test',...args],{cwd:e2e,customEnv:{...hostEnv,...endpoints,...qaAccounts,D10_REPORT_DIR:reportDir,D10_QA_TOPOLOGY:topology},inherit:true,timeout:900000});
  assert.equal(tests.status,0);
  summary.playwrightPassed=assertPlaywrightSummary(JSON.parse(readFileSync(path.join(reportDir,'playwright-summary.json'),'utf8')),restricted?integratedCases:foundationCases);
  note('Playwright '+topology+': '+summary.playwrightPassed+' passed, no skip/retry');
  if(restricted){
    stage='Restart and persistence';
    const snapshot=async()=>{
      const tables=['catalog_installations','cinemas','rooms','seats','movies','products','showtimes','prices','showtime_seats','bookings','payments','tickets','ticket_checkins'];
      const digest=async(service,user,db,table)=>docker(['exec','-T',service,'psql','-U',user,'-d',db,'-v','ON_ERROR_STOP=1','-tAc',"SELECT md5(COALESCE(string_agg(to_jsonb(t)::text, '|' ORDER BY to_jsonb(t)::text),'')) FROM public."+table+" t"]);
      const data={};
      for(const table of tables)data[table]=await digest('db',businessUser,businessDb,table);
      data.notification=await digest('notification-db',notificationUser,'cinema_notification','notification_receipts');
      for(const hash of Object.values(data))assert.match(hash,/^[0-9a-f]{32}$/);
      return data;
    };
    const before=await snapshot();
    await docker(['stop',...services],{timeout:120000});
    await docker(['up','--no-build','-d','--wait','--wait-timeout','300'],{timeout:420000});
    await verifyIsolation(ports);await verifyRestrictedQa(docker,inspect,project);
    await docker(['exec','-T','backend','node','-e',probe]);
    assert.deepEqual(await snapshot(),before);
    note('Restart: business rows and separate Notification receipts unchanged; restricted roles and readiness verified');
  }
  status=0;
}catch{
  summary.failedStage=stage;
  if(interrupted)summary.failedReason='INTERRUPTED';
  console.error('D10 QA failed at '+stage+(summary.failedReason?' ['+summary.failedReason+']':'')+'; see sanitized evidence.');
}finally{
  if(owned){
    if(status!==0||interrupted)try{await diagnostics()}catch{console.error('Sanitized diagnostics unavailable')}
    stage='cleanup';
    try{await docker(['down','-v','--remove-orphans'],{cleanup:true,timeout:120000});assert.equal(await resources(true),0);summary.cleanup=true;note('Project-scoped container, volume and network cleanup')}
    catch{status=1;console.error('Cleanup not verified for '+project+'; see recovery instructions')}
  }
  if(interrupted){status=1;summary.interrupted=true}
  rmSync(temp,{recursive:true,force:true});
  process.off('SIGINT',stop);process.off('SIGTERM',stop);
  summary.result=status===0?'PASS':'FAIL';summary.finishedAt=new Date().toISOString();
  writeFileSync(path.join(reportDir,'qa-summary.json'),JSON.stringify(summary,null,2)+'\n');
  console.log('D10 QA '+summary.result+'; evidence: '+path.relative(root,reportDir));
}
process.exitCode=status;
