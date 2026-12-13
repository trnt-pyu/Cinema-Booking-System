// Fresh GitHub-hosted runner and disposable Compose project only. Never target an existing database.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readRestrictedMailpit, runPublicAuthQa } from './d11-public-auth-qa.mjs';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import knex from 'knex';
import { coreTables,paymentTables,migrationTables,corePaymentRead } from './d12-db-ownership.mjs';
import { verifyRestrictedRuntime } from '../src/config/db-runtime-role.js';

assert.ok(process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted','GitHub-hosted CI only');
const root=fileURLToPath(new URL('../../',import.meta.url));
const backend=path.join(root,'backend');
const temp=mkdtempSync(path.join(tmpdir(),'d12-compose-'));
const envFile=path.join(temp,'qa.env');
const project='c10-drain-'+randomBytes(4).toString('hex');
const evidence=path.join(backend,'d12-compose-evidence');
const report={scope:'fresh isolated GitHub-hosted Compose only',result:'FAIL',checks:[]};
const secret=()=>randomBytes(32).toString('hex');
const roles={migrator:'d12_migrator',core:'d12_core_runtime',payment:'d12_payment_runtime'};
const passwords={migrator:secret(),core:secret(),payment:secret(),notification:secret()};
const env={
  POSTGRES_USER:'d12_bootstrap',POSTGRES_PASSWORD:secret(),POSTGRES_DB:'cinema_dev',
  DB_PORT:'5433',BACKEND_PORT:'3000',PAYMENT_PORT:'3001',FRONTEND_PORT:'5173',D11_MAILPIT_PORT:'8025',
  C10_PAYMENT_OWNERSHIP_ENABLED:'true',PAYMENT_SIMULATOR_ENABLED:'true',
  AUTH_JWT_SECRET:secret(),BOOKING_ACCESS_TOKEN_SECRET:secret(),TICKET_LOOKUP_SECRET:secret(),
  AUTH_PASSWORD_PEPPER:secret(),AUTH_VERIFICATION_PEPPER:secret(),AUTH_PASSWORD_HASH_READ:'dual',AUTH_PASSWORD_HASH_WRITE:'bcrypt',
  INTERNAL_API_KEY:secret(),INTERNAL_HMAC_SECRET:secret(),
  D11_DB_PASSWORD:secret(),D11_INTERNAL_API_KEY:secret(),D11_INTERNAL_HMAC_SECRET:secret(),
  D11_RECEIPT_SECRET:secret(),D11_PREVIOUS_RECEIPT_SECRET:secret(),DB_STATEMENT_TIMEOUT_MS:'10000',
};
for(const name of ['CORE','PAYMENT']){
  const pair=generateKeyPairSync('ed25519');
  env['D12_'+name+'_PRIVATE_KEY']=pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
  env['D12_'+name+'_PUBLIC_KEY']=pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
}
const url=(name,password,host='127.0.0.1',port=env.DB_PORT)=>'postgres://'+name+':'+password+'@'+host+':'+port+'/cinema_dev';
const updateUrls=()=>{
  env.D12_CORE_DATABASE_URL=url(roles.core,passwords.core,'db','5432');
  env.D12_PAYMENT_DATABASE_URL=url(roles.payment,passwords.payment,'db','5432');
  env.D11_RESTRICTED_DATABASE_URL='postgres://d12_notification_runtime:'+passwords.notification+'@notification-db:5432/cinema_notification';
  env.D11_DATABASE_URL=env.D11_RESTRICTED_DATABASE_URL;
};
function save(){
  updateUrls();
  writeFileSync(envFile,Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n',{mode:0o600});
}
const dockerEnv={PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.DOCKER_CONFIG?{DOCKER_CONFIG:process.env.DOCKER_CONFIG}:{})};
const args=['compose','--project-name',project,'--env-file',envFile,'-f','docker-compose.yml','-f','docker-compose.notification.yml','-f','docker-compose.restricted.yml'];
const docker=(a,timeout=240000)=>execFileSync('docker',a,{cwd:root,env:dockerEnv,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:8*1024*1024}).trim();
const compose=(...a)=>docker([...args,...a],420000);
const notificationSql=sql=>execFileSync('docker',[...args,'exec','-T','notification-db','psql','-U','notification','-d','cinema_notification','-qAt','-v','ON_ERROR_STOP=1'],{cwd:root,env:dockerEnv,input:sql,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000}).trim();
const notificationLogin=(password,sql)=>spawnSync('docker',[...args,'exec','-T','notification-db','sh','-c','IFS= read -r PGPASSWORD; export PGPASSWORD; exec psql -h notification-db -U d12_notification_runtime -d cinema_notification -qAt -v ON_ERROR_STOP=1 -c "$1"','qa',sql],{cwd:root,env:dockerEnv,input:password+'\n',encoding:'utf8',timeout:15000});
function verifyNotificationLogin(){
  const good=notificationLogin(passwords.notification,'SELECT current_user');
  assert.ok(good.status===0&&good.stdout.trim()==='d12_notification_runtime','Notification login identity mismatch');
  for(const sql of ['DELETE FROM public.notification_receipts WHERE false','TRUNCATE public.notification_receipts','CREATE TABLE public.d12_forbidden(id int)','SET ROLE d12_notification_migrator']){
    const denied=notificationLogin(passwords.notification,sql);assert.ok(denied.status!==0&&/permission denied/.test(denied.stderr||''),'Notification forbidden SQL not denied');
  }
}
const note=s=>{report.checks.push(s);console.log('PASS '+s)};
const ident=s=>{assert.match(s,/^[a-z][a-z0-9_]*$/);return '"'+s+'"'};
const tables=xs=>xs.map(x=>'public.'+ident(x)).join(', ');
const passwordLiteral=s=>{assert.match(s,/^[a-f0-9]{64}$/);return "'"+s+"'"};
let admin,migrator,started=false,stage='configuration';
const canaryFiles=[];
const contextCanary='d12-context-denied-'+project+'.json';
const nestedCanary='.env.d12-context-'+project;
const sharedValidation=existsSync(path.join(root,'shared/validation'));
function prepareContextCanaries(){
  const relative=['backend/'+contextCanary,'backend/src/'+nestedCanary,
    'frontend/'+contextCanary,'frontend/src/'+nestedCanary];
  if(sharedValidation)relative.push('shared/'+contextCanary);
  for(const name of relative){
    const filename=path.join(root,name);
    writeFileSync(filename,'synthetic-context-canary',{flag:'wx',mode:0o600});
    canaryFiles.push(filename);
  }
}
function verifyImageContext(){
  // Inspect the image itself, not a running container with source bind mounts.
  const probe="const fs=require('node:fs');const [denied,nested,shared]=process.argv.slice(1);"+
    "if(!fs.existsSync('/app/package.json')||!fs.existsSync('/app/src')||"+
    "fs.existsSync('/app/'+denied)||fs.existsSync('/app/src/'+nested)||"+
    "fs.existsSync('/app/.git')||fs.existsSync('/shared/'+denied)||"+
    "(shared==='yes'&&!fs.existsSync('/shared/validation')))process.exit(1);";
  for(const service of ['backend','payment-service','notification-service','frontend']){
    const image=docker(['inspect','--format','{{.Image}}',compose('ps','-q',service)]);
    assert.match(image,/^sha256:[a-f0-9]{64}$/);
    docker(['run','--rm','--network','none','--read-only','--entrypoint','node',image,
      '-e',probe,contextCanary,nestedCanary,sharedValidation?'yes':'no']);
  }
}
function verifyMissingPepperDenied(){
  const missing=path.join(temp,'missing-pepper.env');
  writeFileSync(missing,Object.entries(env).filter(([key])=>key!=='AUTH_VERIFICATION_PEPPER')
    .map(([key,value])=>key+'='+value).join('\n')+'\n',{mode:0o600});
  const command=args.map(value=>value===envFile?missing:value);
  const check=spawnSync('docker',[...command,'config','--quiet'],{
    cwd:root,env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,
  });
  assert.ok(check.status!==0&&String(check.stderr||'').includes('AUTH_VERIFICATION_PEPPER'),
    'Restricted Compose must reject missing dedicated OTP pepper');
}
async function verifyLogin(kind){
  const c=new pg.Client({connectionString:url(roles[kind],passwords[kind]),statement_timeout:10000});
  await c.connect();
  try{
    await verifyRestrictedRuntime(c,roles[kind],10000);
    const denied=kind==='core'?"UPDATE public.payments SET status='succeeded' WHERE false":"SELECT * FROM public.users";
    await assert.rejects(c.query(denied),e=>e.code==='42501');
    await assert.rejects(c.query('SELECT * FROM public.knex_migrations'),e=>e.code==='42501');
  }finally{await c.end()}
}
async function verifyContainers(){
  const inspect=name=>JSON.parse(docker(['inspect',compose('ps','-q',name)]))[0];
  const core=inspect('backend'),payment=inspect('payment-service'),notification=inspect('notification-service'),store=inspect('notification-db'),business=inspect('db');
  for(const [kind,c] of [['core',core],['payment',payment]]){
    const values=Object.fromEntries(c.Config.Env.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
    assert.equal(values.DATABASE_URL,env['D12_'+kind.toUpperCase()+'_DATABASE_URL']);
    assert.equal(values.D12_RUNTIME_ROLE,roles[kind]);
    assert.equal(values.C10_PAYMENT_OWNERSHIP_ENABLED,'true');
    for(const k of ['D12_BOOTSTRAP_URL','D12_MIGRATOR_URL','POSTGRES_PASSWORD','D11_RECEIPT_SECRET','NOTIFICATION_DATABASE_URL'])assert.ok(!(k in values));
    if(kind==='core'){
      assert.ok(values.AUTH_PASSWORD_PEPPER===env.AUTH_PASSWORD_PEPPER&&values.AUTH_VERIFICATION_PEPPER===env.AUTH_VERIFICATION_PEPPER,'Core-only distinct Auth pepper configuration');
      assert.equal(values.AUTH_PASSWORD_HASH_READ,'dual');assert.equal(values.AUTH_PASSWORD_HASH_WRITE,'bcrypt');
    }else for(const key of ['AUTH_PASSWORD_PEPPER','AUTH_PASSWORD_HASH_READ','AUTH_PASSWORD_HASH_WRITE','AUTH_VERIFICATION_PEPPER'])assert.ok(!(key in values),'Payment must not receive Core Auth config');
    assert.equal(c.Config.StopTimeout,45);
  }
  const values=Object.fromEntries(notification.Config.Env.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
  assert.ok(values.NOTIFICATION_DATABASE_URL===env.D11_RESTRICTED_DATABASE_URL&&values.D11_RUNTIME_ROLE==='d12_notification_runtime','Notification runtime config mismatch');
  assert.ok(!('D11_DB_PASSWORD' in values));
  assert.equal(notificationSql("SELECT count(*) FROM pg_stat_activity WHERE usename='d12_notification_runtime' AND application_name='d12_notification_runtime';")!=='0',true);
  const names=c=>new Set(c.Config.Env.map(x=>x.split('=')[0]));
  for(const k of ['DATABASE_URL','AUTH_JWT_SECRET','D12_CORE_PRIVATE_KEY','D12_PAYMENT_PRIVATE_KEY','AUTH_PASSWORD_PEPPER','AUTH_PASSWORD_HASH_READ','AUTH_PASSWORD_HASH_WRITE','AUTH_VERIFICATION_PEPPER'])assert.ok(!names(notification).has(k));
  const nets=c=>Object.keys(c.NetworkSettings.Networks);
  for(const c of [core,payment,business])assert.ok(!nets(c).some(n=>nets(store).includes(n)));
  assert.ok(!nets(notification).some(n=>nets(business).includes(n)));
  for(const c of [notification,store])assert.ok(Object.values(c.NetworkSettings.Ports||{}).every(v=>v===null));
  const activity=await admin.query("SELECT DISTINCT usename,application_name FROM pg_stat_activity WHERE application_name IN ('d12_core_runtime','d12_payment_runtime')");
  assert.ok([roles.core,roles.payment].every(name=>activity.rows.some(row=>row.usename===name&&row.application_name===name)));
  for(const port of [env.BACKEND_PORT,env.PAYMENT_PORT]){
    const response=await fetch('http://127.0.0.1:'+port+'/api/v1/ready',{signal:AbortSignal.timeout(5000)});
    assert.ok(response.ok&&(await response.json()).status==='ready');
  }
}
try{
  save();
  verifyMissingPepperDenied();
  note('Restricted Compose rejects missing dedicated Core OTP pepper before startup');
  assert.equal(docker(['ps','-aq','--filter','label=com.docker.compose.project='+project]),'');
  assert.equal(docker(['volume','ls','-q','--filter','label=com.docker.compose.project='+project]),'');
  started=true;
  stage='fresh database';
  compose('up','-d','--wait','--wait-timeout','120','db','notification-db');
  admin=new pg.Client({connectionString:url(env.POSTGRES_USER,env.POSTGRES_PASSWORD),statement_timeout:10000});
  await admin.connect();
  const identity=(await admin.query("SELECT current_database() AS db,current_user AS role,rolsuper FROM pg_roles WHERE rolname=current_user")).rows[0];
  assert.deepEqual(identity,{db:'cinema_dev',role:'d12_bootstrap',rolsuper:true});
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'")).rows[0].n,0);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM pg_roles WHERE rolname=ANY($1)',[Object.values(roles)])).rows[0].n,0);
  stage='provision';
  await admin.query('BEGIN');
  try{
    for(const [kind,name] of Object.entries(roles))await admin.query('CREATE ROLE '+ident(name)+' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '+passwordLiteral(passwords[kind]));
    await admin.query('ALTER DATABASE cinema_dev OWNER TO '+ident(roles.migrator));
    await admin.query('REVOKE ALL ON DATABASE cinema_dev FROM PUBLIC');
    await admin.query('GRANT CONNECT ON DATABASE cinema_dev TO '+ident(roles.core)+', '+ident(roles.payment));
    await admin.query('ALTER SCHEMA public OWNER TO '+ident(roles.migrator));
    await admin.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
    await admin.query('GRANT USAGE ON SCHEMA public TO '+ident(roles.core)+', '+ident(roles.payment));
    await admin.query('COMMIT');
  }catch(e){await admin.query('ROLLBACK');throw e}
  migrator=knex({client:'pg',connection:url(roles.migrator,passwords.migrator),migrations:{directory:path.join(backend,'db/migrations'),loadExtensions:['.cjs']},seeds:{directory:path.join(backend,'db/seeds'),loadExtensions:['.cjs']}});
  const [batch,migrations]=await migrator.migrate.latest();assert.ok(batch===1&&migrations.length>0);
  await migrator.seed.run();
  await migrator.destroy();migrator=null;
  const actual=(await admin.query("SELECT c.relname,c.relowner::regrole::text AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')")).rows;
  assert.deepEqual(actual.map(x=>x.relname).sort(),[...coreTables,...paymentTables,...migrationTables].sort());
  assert.ok(actual.every(x=>x.owner===roles.migrator));
  await admin.query('BEGIN');
  try{
    await admin.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
    await admin.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC');
    await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON '+tables(coreTables)+' TO '+ident(roles.core));
    await admin.query('GRANT SELECT, INSERT, UPDATE ON '+tables(paymentTables)+' TO '+ident(roles.payment));
    for(const [table,columns] of Object.entries(corePaymentRead))await admin.query('GRANT SELECT ('+columns.map(ident).join(', ')+') ON public.'+ident(table)+' TO '+ident(roles.core));
    await admin.query('COMMIT');
  }catch(e){await admin.query('ROLLBACK');throw e}
  await verifyLogin('core');await verifyLogin('payment');
  note('Separate migrator and actual restricted credentials; migrations, seed, inventory and negative SQL');
  stage='notification provision';
  assert.equal(notificationSql("SELECT current_user || ':' || current_database() || ':' || (SELECT count(*) FROM public.notification_receipts);"),'notification:cinema_notification:0');
  notificationSql(`BEGIN;
    CREATE ROLE d12_notification_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    CREATE ROLE d12_notification_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD ${passwordLiteral(passwords.notification)};
    ALTER DATABASE cinema_notification OWNER TO d12_notification_migrator;
    REVOKE ALL ON DATABASE cinema_notification FROM PUBLIC;
    GRANT CONNECT ON DATABASE cinema_notification TO d12_notification_runtime;
    ALTER SCHEMA public OWNER TO d12_notification_migrator;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO d12_notification_runtime;
    ALTER TABLE public.notification_receipts OWNER TO d12_notification_migrator;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
    GRANT SELECT, INSERT, UPDATE ON public.notification_receipts TO d12_notification_runtime;
    COMMIT;`);
  verifyNotificationLogin();
  note('Notification non-owner runtime, separate owner and forbidden receipt deletion/DDL');
  stage='restricted stack';
  prepareContextCanaries();
  compose('up','--build','-d','--wait','--wait-timeout','240');
  await verifyContainers();
  stage='service image context';
  verifyImageContext();
  note('Actual service images exclude synthetic root artifacts and nested env canaries; shared validation checked when present');
  const frontend=await fetch('http://127.0.0.1:'+env.FRONTEND_PORT,{signal:AbortSignal.timeout(5000)});
  assert.ok(frontend.ok);
  note('Full restricted Compose running; live identity, network and secret separation, frontend HTTP');
  stage='restricted Auth Notification adapters';
  const authSmoke=compose('exec','-T','-e','D11_RESTRICTED_AUTH_QA=1','backend','node','scripts/d11-restricted-auth-smoke.mjs');
  assert.ok(authSmoke.includes('D11 restricted Auth adapters PASS'));
  note('Actual restricted Core container signed verification/reset/account-exists adapters to Notification/Mailpit; exact replay and conflict');
  // Independently verify the mailbox route even before the stacked caller is available.
  // Do not expose the returned messages or rely on a host-published port.
  stage='restricted Mailpit network access';
  const mailbox=readRestrictedMailpit(compose,'messages');
  assert.ok(mailbox.messages.length>=3,'Expected restricted adapter messages');
  note('Restricted Core can read Mailpit over the internal Compose network');
  // This branch deliberately runs the adapter gate until Role A's stacked caller lands.
  // Once the caller regression file is present the public HTTP gate is mandatory.
  if(existsSync(path.join(backend,'tests/integration/auth.notification-caller-check.mjs'))){
    stage='public Auth caller integration';
    await runPublicAuthQa({env,admin,compose,notificationSql,note});
  }else{
    report.pendingAuthCaller=true;
    console.log('PENDING public Auth caller: stacked #170 not integrated');
  }
  stage='C10 joint drain';
  const run=spawnSync(process.execPath,['backend/scripts/c10-compose-drain-check.mjs'],{
    cwd:root,env:{...dockerEnv,CI:'true',GITHUB_ACTIONS:'true',C10_QA_ONLY:'1',D12_RESTRICTED_COMPOSE_QA:'1',C10_COMPOSE_PROJECT:project,C10_COMPOSE_ENV_FILE:envFile},
    encoding:'utf8',timeout:240000,maxBuffer:1024*1024,
  });
  const out=(run.stdout||'')+'\n'+(run.stderr||'');
  // The child emits fixed labels/counters. Do not forward arbitrary errors or secrets.
  for(const line of out.split('\n'))if(/^C10 (restricted C08 history PASS:|pre-stop state PASS:|joint drain PASS:|joint Auth drain PASS:|stopped restart state PASS:|Compose drain\/restart PASS:|Compose drain acceptance failed at )/.test(line)&&/^[A-Za-z0-9 ,;:_=/.-]+$/.test(line))console.log(line);
  assert.equal(run.status,0,'C10 restricted drain failed');
  assert.ok(out.includes('C10 Compose drain/restart PASS'));
  assert.ok(out.includes('C10 restricted C08 history PASS'));
  note('Actual restricted C08 history HTTP read after C10 refund');
  note('Restricted C10 real refund, Ticket and Notification joint Core drain, replay and restart recovery');
  if(!report.pendingAuthCaller){
    assert.ok(out.includes('C10 joint Auth drain PASS'),'Auth in-flight SIGTERM settlement gate did not run');
    note('Auth reset settlement completed during joint Core SIGTERM before database destruction');
  }
  stage='runtime password rotation';
  compose('stop','--timeout','45','frontend','backend','payment-service','notification-service');
  for(const name of ['backend','payment-service','notification-service']){
    const state=JSON.parse(docker(['inspect','--format','{{json .State}}',compose('ps','-a','-q',name)]));
    assert.equal(state.ExitCode,0);
  }
  for(const kind of ['core','payment']){
    stage=kind+' password rotation';
    const old=passwords[kind];
    passwords[kind]=secret();
    await admin.query('ALTER ROLE '+ident(roles[kind])+' PASSWORD '+passwordLiteral(passwords[kind]));
    const stale=new pg.Client({connectionString:url(roles[kind],old),connectionTimeoutMillis:3000});
    try{await assert.rejects(stale.connect(),e=>e.code==='28P01')}finally{await stale.end().catch(()=>{})}
    await verifyLogin(kind);
  }
  stage='Notification password rotation over non-loopback TCP';
  // The image can trust local loopback in pg_hba.conf. Test the same network
  // hostname that the runtime uses so stale passwords must actually authenticate.
  const oldNotification=passwords.notification;
  passwords.notification=secret();
  notificationSql('ALTER ROLE d12_notification_runtime PASSWORD '+passwordLiteral(passwords.notification)+';');
  const staleNotification=notificationLogin(oldNotification,'SELECT current_user');
  assert.ok(staleNotification.status!==0&&/password authentication failed/.test(staleNotification.stderr||''),'Stale Notification password not rejected');
  verifyNotificationLogin();
  stage='restricted restart with rotated credentials';
  save();
  compose('up','-d','--wait','--wait-timeout','180');
  await verifyContainers();
  note('Actual downstream SIGTERM, credential rotation, stale password rejection and restricted restart');
  report.result='PASS';
}catch(e){
  report.failedStage=stage;
  report.category=typeof e?.code==='string'&&/^[A-Z0-9_]{1,32}$/.test(e.code)?e.code:'CHECK_FAILED';
  console.error('Restricted Compose QA failed at '+stage+' ('+report.category+')');
  process.exitCode=1;
}finally{
  if(migrator)await migrator.destroy().catch(()=>{});
  if(admin)await admin.end().catch(()=>{});
  if(started)try{compose('down','-v','--remove-orphans')}catch{report.result='FAIL';report.cleanupFailed=true;process.exitCode=1}
  for(const filename of canaryFiles)rmSync(filename,{force:true});
  rmSync(temp,{recursive:true,force:true});
  mkdirSync(evidence,{recursive:true});
  writeFileSync(path.join(evidence,'summary.json'),JSON.stringify(report,null,2)+'\n');
}
