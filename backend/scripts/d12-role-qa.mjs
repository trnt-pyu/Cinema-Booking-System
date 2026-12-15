// Destructive only to a NEW, disposable CI PostgreSQL cluster. Never run against an existing environment.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import knex from 'knex';
import { coreTables, paymentTables, migrationTables, corePaymentRead } from './d12-db-ownership.mjs';
import { verifyRestrictedRuntime } from '../src/config/db-runtime-role.js';
import { createDatabase } from '../src/config/db.js';
import { runRestrictedProcessQa } from './d12-restricted-process-qa.mjs';
const root = fileURLToPath(new URL('../',import.meta.url));
const report = { scope: 'fresh disposable CI database only', checks: [], suites: [], knownBlockers: [], result: 'FAIL' };
const dir = path.join(root,'d12-role-evidence');
const names={migrator:'d12_migrator',core:'d12_core_runtime',payment:'d12_payment_runtime'};
const ident = s => {
  if (!/^[a-z][a-z0-9_]*$/.test(s)) throw Error('Unapproved SQL identifier');
  return '"' + s + '"';
};
const tables=xs=>xs.map(x=>'public.'+ident(x)).join(', ');
const note = name => {
  report.checks.push(name);
  console.log('PASS ' + name);
};
let stage = 'guard', admin, migrator, core, payment;
const clients = [];
async function connect(url) {
  const client = new pg.Client({ connectionString: url, statement_timeout: 10000 });
  clients.push(client);
  await client.connect();
  return client;
}
async function deny(client,sql){
  let code;
  try {
    await client.query(sql);
  } catch (e) {
    code = e.code;
  }
  assert.equal(code,'42501','Expected insufficient privilege');
}
async function verifyRuntime(client,name){
  const row=(await client.query('SELECT current_user AS role,session_user AS login,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,rolinherit FROM pg_roles WHERE rolname=current_user')).rows[0];
  assert.equal(row.role,name);assert.equal(row.login,name);
  for(const k of ['rolsuper','rolcreaterole','rolcreatedb','rolreplication','rolbypassrls','rolinherit'])assert.equal(row[k],false);
  const membership=(await client.query('SELECT count(*)::int AS n FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)')).rows[0];
  assert.equal(membership.n,0);
  assert.equal((await client.query("SELECT current_setting('statement_timeout') AS timeout")).rows[0].timeout,'10s');
}
async function runSuite(name,file,env,secrets){
  // Preserve actual TAP assertions, but print only numeric summary and fixed suite name.
  const r=spawnSync(process.execPath,['--test','--test-reporter=tap',file],{cwd:root,env,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024});
  const raw=(r.stdout||'')+'\n'+(r.stderr||'');
  const counts=Object.fromEntries(['tests','pass','fail','skipped','todo'].map(k=>[k,Number(raw.match(new RegExp('^# '+k+' (\\d+)\\s*$','m'))?.[1]??-1)]));
  report.suites.push({name,...counts,exit:r.status});
  console.log('Restricted suite '+name+': '+JSON.stringify(counts)+' exit='+r.status);
  // Only emit safe error metadata if failure, never raw SQL, headers or fixture data.
  if(r.status!==0){
    const tags=[...raw.matchAll(/\b(?:42501|23503|23505|ERR_ASSERTION|ECONNREFUSED|ETIMEDOUT)\b/g)].map(x=>x[0]);
    console.log('Failure categories: '+JSON.stringify([...new Set(tags)]));
    // Test names are fixed in repository; avoid raw stack traces / arbitrary data.
    const failing=raw.split('\n').filter(l=>/^\s*not ok \d+ - /.test(l)).map(l=>l.replace(/^\s*not ok \d+ - /,'').slice(0,160)).filter(l=>!secrets.some(s=>l.includes(s))&&/^[A-Za-z0-9 .,;:()/_+>-]+$/.test(l));
    console.log('Failed test names: '+JSON.stringify(failing));
  }
  assert.equal(secrets.some(s=>raw.includes(s)),false,'No generated database credentials in child output');
  assert.equal(r.status,0);assert.ok(counts.tests>0&&counts.tests===counts.pass&&counts.fail===0&&counts.skipped===0&&counts.todo===0);
}
try{
  const url=new URL(process.env.D12_BOOTSTRAP_URL);
  assert.ok(process.env.CI==='true'&&process.env.D12_ROLE_QA==='1'&&url.protocol==='postgres:'&&url.hostname==='127.0.0.1'&&url.pathname==='/cinema_test'&&url.username==='d12_bootstrap'&&!url.search&&!url.hash,'Dedicated CI cluster required');
  const notificationUrl=new URL(process.env.D12_NOTIFICATION_TEST_URL);
  assert.ok(notificationUrl.protocol==='postgres:'&&notificationUrl.hostname==='127.0.0.1'
    &&notificationUrl.pathname==='/cinema_notification_test'&&notificationUrl.username==='notification_test'
    &&notificationUrl.port!==url.port&&!notificationUrl.search&&!notificationUrl.hash,'Separate dedicated Notification cluster required');
  assert.ok([process.env.MAILPIT_SMTP_PORT,process.env.MAILPIT_HTTP_PORT].every(value=>{
    const port=Number(value);return Number.isInteger(port)&&port>0&&port<=65535;
  }),'Dedicated Mailpit ports required');
  mkdirSync(dir,{recursive:true});
  admin=await connect(url.href);
  const guard=(await admin.query("SELECT current_database() AS db,current_user AS role,rolsuper FROM pg_roles WHERE rolname=current_user")).rows[0];
  assert.equal(guard.db,'cinema_test');assert.equal(guard.role,'d12_bootstrap');assert.equal(guard.rolsuper,true);
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'")).rows[0].n,0);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM pg_roles WHERE rolname=ANY($1)',[Object.values(names)])).rows[0].n,0);
  note('Fresh cluster, empty public schema, no conflicting roles');
  stage = 'bootstrap';
  const credentials=Object.fromEntries(Object.entries(names).map(([k,name])=>{const password=randomBytes(32).toString('hex');const u=new URL(url);u.username=name;u.password=password;return [k,{password,url:u.href}]}));
  await admin.query('BEGIN');
  try{
    for(const [kind,name] of Object.entries(names)){
      // CREATE ROLE cannot use a bind parameter for PASSWORD. Only internally
      // generated 64-character lowercase hex is allowed in this SQL literal.
      // Never replace this source with caller input; do not log the SQL/password.
      const password = credentials[kind].password;
      if (typeof password !== 'string' || !/^[0-9a-f]{64}$/.test(password)) {
        throw new Error('Invalid generated role password format');
      }
      await admin.query('CREATE ROLE '+ident(name)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '"+password+"'");
    }
    await admin.query('ALTER DATABASE cinema_test OWNER TO '+ident(names.migrator));
    await admin.query('REVOKE ALL ON DATABASE cinema_test FROM PUBLIC');
    await admin.query('GRANT CONNECT ON DATABASE cinema_test TO '+ident(names.core)+', '+ident(names.payment));
    await admin.query('ALTER SCHEMA public OWNER TO '+ident(names.migrator));
    await admin.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
    await admin.query('GRANT USAGE ON SCHEMA public TO '+ident(names.core)+', '+ident(names.payment));
    await admin.query('COMMIT');
  }catch(e){await admin.query('ROLLBACK');throw e}
  stage = 'migrations';
  migrator=knex({client:'pg',connection:credentials.migrator.url,pool:{min:0,max:2},migrations:{directory:path.join(root,'db/migrations'),loadExtensions:['.cjs']}});
  const [batch,files]=await migrator.migrate.latest();
  assert.ok(batch===1&&files.length>0);
  report.migrations=files.length;
  const expected=[...coreTables,...paymentTables,...migrationTables].sort();
  const actual=(await admin.query("SELECT c.relname,c.relowner::regrole::text AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') ORDER BY c.relname")).rows;
  assert.deepEqual(actual.map(x=>x.relname).sort(),expected,'Every migrated table, view or foreign relation must have an explicit ownership decision');
  assert.ok(actual.every(x=>x.owner===names.migrator));
  // There are no application sequences on this baseline (UUID keys); migration sequences remain owner-only.
  const sequences=(await admin.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='S'")).rows.map(x=>x.relname);
  assert.ok(sequences.every(s=>/^knex_migrations_(?:id|lock_index)_seq$/.test(s)),'Review any new application sequence before granting privileges');
  report.tables={core:coreTables.length,payment:paymentTables.length,migration:migrationTables.length,sequences:sequences.length};
  note('Migrations run as separate non-superuser owner; exhaustive table inventory');
  stage = 'grants';
  await admin.query('BEGIN');
  try{
    await admin.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
    await admin.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC');
    await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON '+tables(coreTables)+' TO '+ident(names.core));
    await admin.query('GRANT SELECT, INSERT, UPDATE ON '+tables(paymentTables)+' TO '+ident(names.payment));
    for(const [table,columns] of Object.entries(corePaymentRead))await admin.query('GRANT SELECT ('+columns.map(ident).join(', ')+') ON public.'+ident(table)+' TO '+ident(names.core));
    await admin.query('COMMIT');
  }catch(e){await admin.query('ROLLBACK');throw e}
  core=await connect(credentials.core.url);payment=await connect(credentials.payment.url);
  stage = 'matrix';
  await verifyRuntime(core,names.core);await verifyRuntime(payment,names.payment);
  await verifyRestrictedRuntime(core,names.core,10000);
  await verifyRestrictedRuntime(payment,names.payment,10000);
  await assert.rejects(verifyRestrictedRuntime(core,names.payment,10000),/identity rejected/);
  await assert.rejects(verifyRestrictedRuntime(payment,names.core,10000),/identity rejected/);
  await assert.rejects(verifyRestrictedRuntime(admin,names.core,10000),/identity rejected/);
  await assert.rejects(verifyRestrictedRuntime(core,names.core,9999),/identity rejected/);
  // Exercise the application pool's per-connection opt-in with actual restricted credentials.
  for (const kind of ['core','payment']) {
    const runtime = createDatabase(undefined, {
      connectionString: credentials[kind].url, env: { DB_STATEMENT_TIMEOUT_MS: '10000' },
      runtimeRole: names[kind],
    });
    try {
      const result = await runtime.raw('SELECT current_user AS role');
      assert.equal(result.rows[0].role,names[kind]);
    } finally { await runtime.destroy(); }
  }
  // Mutation check on this disposable database only: a cross-column grant must fail the runtime guard.
  await admin.query('GRANT SELECT (status) ON public.payments TO d12_core_runtime');
  try{await assert.rejects(verifyRestrictedRuntime(core,names.core,10000),/identity rejected/)}
  finally{await admin.query('REVOKE SELECT (status) ON public.payments FROM d12_core_runtime')}
  await verifyRestrictedRuntime(core,names.core,10000);
  note('Runtime pool identity guard: real restricted connections and wrong-role/timeout/cross-column denials');
  note('Distinct non-owner runtime logins, no role membership or elevation, 10s timeout');
  let assertions=0;
  for (const [role, own] of [[names.core, coreTables], [names.payment, paymentTables]]) {
    for(const table of expected){
      const owned=own.includes(table);
      for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']){
        const got=(await admin.query('SELECT has_table_privilege($1,$2,$3) AS allowed',[role,'public.'+table,privilege])).rows[0].allowed;
        assert.equal(got,owned&&(['SELECT','INSERT','UPDATE'].includes(privilege)||(role===names.core&&privilege==='DELETE')));
        assertions++;
      }
      // Check every column, including own tables: table-level grants imply column
      // rights, but REFERENCES must remain denied and cross-domain reads stay explicit.
      const columns = (await admin.query(
        "SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped",
        ['public.' + table],
      )).rows;
      for (const { attname } of columns) {
        for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
          const got = (await admin.query(
            'SELECT has_column_privilege($1,$2,$3,$4) AS allowed',
            [role, 'public.' + table, attname, privilege],
          )).rows[0].allowed;
          const allowed = owned
            ? ['SELECT', 'INSERT', 'UPDATE'].includes(privilege)
            : role === names.core && privilege === 'SELECT' && (corePaymentRead[table] || []).includes(attname);
          assert.equal(got, allowed);
          assertions++;
        }
      }
    }
  }
  report.privilegeAssertions=assertions;
  note('Effective table and column privileges match ownership matrix');
  stage = 'negative SQL';
  for(const c of [core,payment]){
    await deny(c,'CREATE TABLE public.d12_forbidden(id int)');
    await deny(c,'CREATE TEMP TABLE d12_forbidden(id int)');
    await deny(c,'SET ROLE d12_migrator');
    await deny(c,'SELECT * FROM public.knex_migrations');
    await deny(c,'SELECT * FROM public.catalog_installations');
    await deny(c,"INSERT INTO public.catalog_installations (version) VALUES ('forbidden')");
    await deny(c,'DELETE FROM public.catalog_installations WHERE false');
    await deny(c,'TRUNCATE public.'+(c===core?'users':'payments'));
    await deny(c,'ALTER TABLE public.'+(c===core?'users':'payments')+' ADD COLUMN d12_forbidden int');
  }
  for(const table of coreTables){
    await deny(payment,'SELECT * FROM public.'+ident(table));
    await deny(payment,'INSERT INTO public.'+ident(table)+' DEFAULT VALUES');
    await deny(payment,'DELETE FROM public.'+ident(table)+' WHERE false');
  }
  // #133: Payment must not change reset tokens either (SELECT/INSERT/DELETE are covered by the loop above).
  await deny(payment,"UPDATE public.password_reset_tokens SET used=true WHERE false");
  for(const table of paymentTables){
    await deny(core,'INSERT INTO public.'+ident(table)+' DEFAULT VALUES');
    await deny(core,'DELETE FROM public.'+ident(table)+' WHERE false');
    await deny(core,'SELECT * FROM public.'+ident(table));
  }
  await deny(core,"UPDATE public.payments SET status='succeeded' WHERE false");
  await deny(core,"UPDATE public.payment_confirmation_outbox SET status='completed' WHERE false");
  await deny(core,"UPDATE public.payment_refunds SET status='succeeded' WHERE false");
  await deny(core,"UPDATE public.payment_cancellation_reservations SET status='refunded' WHERE false");
  await deny(core,"UPDATE public.payment_internal_event_receipts SET event_id=event_id WHERE false");
  await deny(payment,"UPDATE public.users SET role='admin' WHERE false");
  await deny(payment,"UPDATE public.bookings SET status='confirmed' WHERE false");
  await deny(payment,"UPDATE public.tickets SET status='valid' WHERE false");
  // Legacy C10 lock remains denied; owned C10 is tested separately below.
  // A successful lock would mean the boundary was weakened. Change this
  // assertion deliberately with the reviewed C10 ownership redesign; never
  // remove the lock or expand Core grants simply to make the suite green.
  await deny(core,"SELECT id,status FROM public.payments WHERE false FOR UPDATE");
  report.knownBlockers.push({ id: 'C10_PAYMENT_ROW_LOCK', status: 'BLOCKED', expectedSqlstate: '42501', deploymentBlocked: true });
  for(const seq of sequences)for(const c of [core,payment])await deny(c,"SELECT nextval('public."+seq+"')");
  await deny(core,'SELECT p.booking_id,p.status,o.status FROM public.payments p LEFT JOIN public.payment_confirmation_outbox o ON o.payment_id=p.id ORDER BY p.created_at,p.id');
  await payment.query('SELECT * FROM public.payments');
  await migrator.raw('CREATE TABLE public.d12_future_table(id integer)');
  try{for(const c of [core,payment])await deny(c,'SELECT * FROM public.d12_future_table')}finally{await migrator.raw('DROP TABLE public.d12_future_table')}
  note('Actual cross-role SQL denied (42501); legacy history projection denied; new tables fail closed');
  console.log('KNOWN BLOCKER C10_PAYMENT_ROW_LOCK: expected 42501; legacy/default deployment blocked pending restricted Compose and integrated cutover acceptance');
  note('Cancellation lock denial verified (privilege boundary only; not C10 acceptance)');
  stage = 'restricted entrypoint smoke';
  await runRestrictedProcessQa({root,admin,credentials});
  note('Actual restricted Core/Payment/Notification startup, identity and idle SIGTERM; invalid Core configuration denied');
  stage = 'business regression';
  // Separate fixture owner and actual runtime connections. Do not pass bootstrap credentials to children.
  const env={...process.env,TEST_DATABASE_URL:credentials.migrator.url,D12_CORE_TEST_URL:credentials.core.url,D12_PAYMENT_TEST_URL:credentials.payment.url};
  delete env.D12_BOOTSTRAP_URL;
  delete env.D12_NOTIFICATION_TEST_URL;
  delete env.MAILPIT_SMTP_PORT;
  delete env.MAILPIT_HTTP_PORT;
  delete env.D12_PROCESS_NOTIFICATION_TEST_URL;
  delete env.D12_PROCESS_MAILPIT_SMTP_PORT;
  delete env.D12_PROCESS_MAILPIT_HTTP_PORT;
  const secrets=Object.values(credentials).flatMap(x=>[x.password,x.url]);
  await runSuite('C06 Payment/Refund/Recovery','tests/integration/payment.process-check.mjs',env,secrets);
  await runSuite('C08 Booking history/IDOR','tests/integration/booking.history-check.mjs',env,secrets);
  await runSuite('A09 Password reset','tests/integration/auth.reset-check.mjs',env,secrets);
  note('Original C06 and C08 assertions and the A09 password reset suite executed using restricted runtime pools');
  // Unmodified merged A16 suites use TEST_DATABASE_URL directly. Run all of
  // their setup, service calls and cleanup as the actual non-owner Core role.
  const a16Env={...env,TEST_DATABASE_URL:credentials.core.url};
  for(const key of ['AUTH_PASSWORD_PEPPER','AUTH_PASSWORD_HASH_READ','AUTH_PASSWORD_HASH_WRITE'])delete a16Env[key];
  await runSuite('A16 OTP attempts','tests/integration/auth.verify-attempts-check.mjs',a16Env,secrets);
  await runSuite('A16 password upgrade','tests/integration/auth.password-upgrade-check.mjs',a16Env,secrets);
  await runSuite('A16 password runtime HTTP','tests/integration/auth.password-runtime-check.mjs',a16Env,secrets);
  note('Merged A16 OTP, bcrypt migration/rollback and HTTP password lifecycle tests exercised with actual Core-only database credentials');
  await runSuite('D12 OTP compensation transaction','tests/integration/d12-verification-rollback-check.mjs',a16Env,secrets);
  note('D12 standalone rollback helper: actual Core-only transaction, identity and quota regression; caller wiring is separately pending');
  if(existsSync(path.join(root,'tests/integration/auth.notification-caller-check.mjs'))){
    await runSuite('A16 Auth Notification caller','tests/integration/auth.notification-caller-check.mjs',a16Env,secrets);
    note('Auth caller regression exercised with actual non-owner Core credentials');
  }else{
    report.pendingAuthCaller=true;
    console.log('PENDING Auth caller restricted regression: stacked #170 not integrated');
  }
  await runSuite('C10 restricted signed Payment path','tests/integration/booking.cancellation-check.mjs',{
    ...env,D12_C10_ONLY:'1',C10_PAYMENT_OWNERSHIP_ENABLED:'true',
    D12_NOTIFICATION_TEST_URL:process.env.D12_NOTIFICATION_TEST_URL,
    MAILPIT_SMTP_PORT:process.env.MAILPIT_SMTP_PORT,
    MAILPIT_HTTP_PORT:process.env.MAILPIT_HTTP_PORT,
  },[...secrets,process.env.D12_NOTIFICATION_TEST_URL].filter(Boolean));
  note('Restricted C10 signed Payment and Notification paths exercised; deployment blocker remains');
  report.result='PASS';
}catch(e){
  report.failedStage=stage;
  report.errorCode=typeof e?.code==='string'&&/^[A-Z0-9_]{1,40}$/.test(e.code)?e.code:'CHECK_FAILED';
  console.error('D12 role QA failed at '+stage+' ('+report.errorCode+')');
  process.exitCode=1;
}finally{
  const cleanup = await Promise.allSettled([...clients.map(c => c.end()), migrator?.destroy()]);
  if (cleanup.some(item => item.status === 'rejected')) {
    report.result = 'FAIL';
    report.cleanupFailed = true;
    console.error('D12 role QA database cleanup failed');
    process.exitCode = 1;
  }
  if(stage!=='guard'||report.checks.length){mkdirSync(dir,{recursive:true});writeFileSync(path.join(dir,'summary.json'),JSON.stringify(report,null,2)+'\n')}
}
