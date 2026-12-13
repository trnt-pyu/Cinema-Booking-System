// Idempotent bootstrap of the default isolated local demo. Not a cloud migrator.
// Uses the same reviewed ownership manifest and runtime verifier as D12.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import pg from 'pg';
import knex from 'knex';
import {coreTables,paymentTables,migrationTables} from '../src/config/db-ownership.js';
import {verifyRestrictedRuntime} from '../src/config/db-runtime-role.js';
import {assertDemoMode,readDemoState,atomicWrite} from './d13-demo-secrets.mjs';
const require=createRequire(import.meta.url);
const {seedCatalog}=require('../db/catalog-seeds.cjs');
const roles={migrator:'d12_migrator',core:'d12_core_runtime',payment:'d12_payment_runtime',notification:'d12_notification_runtime',notificationOwner:'d12_notification_migrator'};
const quoted=name=>{if(!/^[a-z][a-z0-9_]*$/.test(name))throw new Error('Invalid role/table identifier');return '"'+name+'"'};
const tables=names=>names.map(name=>'public.'+quoted(name)).join(', ');
function literal(value){if(!/^[a-f0-9]{64}$/.test(value))throw new Error('Invalid generated password');return "'"+value+"'"}
const url=(host,db,role,password)=>'postgres://'+role+':'+password+'@'+host+':5432/'+db;
const clients=[];
let db,stage='guard';
async function connect(connectionString,timeout=10000){
  const client=new pg.Client({connectionString,statement_timeout:timeout,connectionTimeoutMillis:5000});
  clients.push(client);await client.connect();return client;
}
async function guard(client,dbName,user){
  const row=(await client.query('SELECT current_database() AS db,current_user AS role,rolsuper FROM pg_roles WHERE rolname=current_user')).rows[0];
  if(row?.db!==dbName||row.role!==user||row.rolsuper!==true)throw new Error('Unexpected bootstrap database');
}
async function ensureRole(client,name,password){
  const row=(await client.query('SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1',[name])).rows[0];
  if(row){
    if(row.rolcanlogin!==Boolean(password)||Object.entries(row).some(([k,v])=>k!=='rolcanlogin'&&v!==false))throw new Error('Unexpected existing role');
    const membership=(await client.query('SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=$1)',[name])).rowCount;
    if(membership)throw new Error('Unexpected role membership');
    return;
  }
  await client.query('CREATE ROLE '+quoted(name)+' '+(password?'LOGIN PASSWORD '+literal(password):'NOLOGIN')+' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS');
}
async function tx(client,fn){
  await client.query('BEGIN');
  try{await fn();await client.query('COMMIT')}catch(error){await client.query('ROLLBACK');throw error}
}
async function configureOwner(client,dbName,owner,logins){
  await client.query('ALTER DATABASE '+quoted(dbName)+' OWNER TO '+quoted(owner));
  await client.query('REVOKE ALL ON DATABASE '+quoted(dbName)+' FROM PUBLIC');
  await client.query('GRANT CONNECT ON DATABASE '+quoted(dbName)+' TO '+logins.map(quoted).join(', '));
  await client.query('ALTER SCHEMA public OWNER TO '+quoted(owner));
  await client.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await client.query('GRANT USAGE ON SCHEMA public TO '+logins.map(quoted).join(', '));
}
async function inventory(client,expected,owner){
  const rows=(await client.query("SELECT c.relname,c.relowner::regrole::text AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')")).rows;
  if(rows.map(r=>r.relname).sort().join(',')!==[...expected].sort().join(',')||rows.some(r=>r.owner!==owner))throw new Error('Unexpected database inventory or ownership');
}
async function verify(connectionString,role,timeout,denied){
  const c=await connect(connectionString,timeout);await verifyRestrictedRuntime(c,role,timeout);
  let code;
  try{await c.query(denied)}catch(error){code=error.code}
  if(code!=='42501')throw new Error('Runtime isolation regression');
}
function runtimeEnv(path,env){
  for(const [k,v] of Object.entries(env))if(!/^[A-Z0-9_]+$/.test(k)||typeof v!=='string'||/[\r\n]/.test(v))throw new Error('Invalid runtime env');
  atomicWrite(path,Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n');
}
try{
  assertDemoMode();
  if(!['0','1'].includes(process.env.D13_DEMO_SEED))throw new Error('Invalid demo seed option');
  const state=readDemoState();
  stage='business database';
  const admin=await connect(url('db','cinema_dev','d13_bootstrap',state.businessBootstrap));
  await guard(admin,'cinema_dev','d13_bootstrap');
  await tx(admin,async()=>{
    for(const name of ['migrator','core','payment'])await ensureRole(admin,roles[name],state[name]);
    await configureOwner(admin,'cinema_dev',roles.migrator,[roles.core,roles.payment]);
  });
  const migratorUrl=url('db','cinema_dev',roles.migrator,state.migrator);
  stage='migration and catalog seed';
  db=knex({client:'pg',connection:{connectionString:migratorUrl,statement_timeout:10000},pool:{min:0,max:2},
    migrations:{directory:fileURLToPath(new URL('../db/migrations',import.meta.url)),loadExtensions:['.cjs']},
    log:{warn(){},error(){},debug(){},deprecate(){}}});
  await db.migrate.latest();
  if(process.env.D13_DEMO_SEED==='1')await seedCatalog(db);
  await db.destroy();db=null;
  await inventory(admin,[...coreTables,...paymentTables,...migrationTables],roles.migrator);
  stage='business grants';
  await tx(admin,async()=>{
    await admin.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
    await admin.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC');
    await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON '+tables(coreTables)+' TO '+quoted(roles.core));
    await admin.query('GRANT SELECT, INSERT, UPDATE ON '+tables(paymentTables)+' TO '+quoted(roles.payment));
  });
  const coreUrl=url('db','cinema_dev',roles.core,state.core),paymentUrl=url('db','cinema_dev',roles.payment,state.payment);
  await verify(coreUrl,roles.core,10000,'SELECT * FROM public.payments');
  await verify(paymentUrl,roles.payment,10000,'SELECT * FROM public.users');
  stage='notification database';
  const notificationAdmin=await connect(url('notification-db','cinema_notification','d13_notification_bootstrap',state.notificationBootstrap));
  await guard(notificationAdmin,'cinema_notification','d13_notification_bootstrap');
  await tx(notificationAdmin,async()=>{
    await ensureRole(notificationAdmin,roles.notificationOwner);
    await ensureRole(notificationAdmin,roles.notification,state.notification);
    await configureOwner(notificationAdmin,'cinema_notification',roles.notificationOwner,[roles.notification]);
    await notificationAdmin.query(readFileSync('/run/d13-input/notification.sql','utf8'));
    await notificationAdmin.query('ALTER TABLE public.notification_receipts OWNER TO '+quoted(roles.notificationOwner));
    await notificationAdmin.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
    await notificationAdmin.query('GRANT SELECT, INSERT, UPDATE ON public.notification_receipts TO '+quoted(roles.notification));
  });
  await inventory(notificationAdmin,['notification_receipts'],roles.notificationOwner);
  const notificationUrl=url('notification-db','cinema_notification',roles.notification,state.notification);
  await verify(notificationUrl,roles.notification,5000,'DELETE FROM public.notification_receipts WHERE false');
  stage='runtime credentials';
  // Exactly the secrets each process requires. Never share bootstrap/migrator state with runtime.
  const shared={AUTH_JWT_SECRET:state.jwt,BOOKING_ACCESS_TOKEN_SECRET:state.booking,INTERNAL_API_KEY:state.apiKey,INTERNAL_HMAC_SECRET:state.hmac,C10_PAYMENT_OWNERSHIP_ENABLED:'true',DB_STATEMENT_TIMEOUT_MS:'10000'};
  runtimeEnv('/run/d13-core/runtime.env',{...shared,DATABASE_URL:coreUrl,D12_RUNTIME_ROLE:roles.core,
    AUTH_PASSWORD_PEPPER:state.passwordPepper,AUTH_PASSWORD_HASH_READ:'dual',AUTH_PASSWORD_HASH_WRITE:'bcrypt',AUTH_VERIFICATION_PEPPER:state.verificationPepper,TICKET_LOOKUP_SECRET:state.lookup,
    D12_CORE_PRIVATE_KEY:state.corePrivate,D12_PAYMENT_PUBLIC_KEY:state.paymentPublic,
    D11_NOTIFICATION_URL:'http://notification-service:3002',D11_INTERNAL_API_KEY:state.notificationApi,D11_INTERNAL_HMAC_SECRET:state.notificationHmac});
  runtimeEnv('/run/d13-payment/runtime.env',{...shared,DATABASE_URL:paymentUrl,D12_RUNTIME_ROLE:roles.payment,D12_PAYMENT_PRIVATE_KEY:state.paymentPrivate,D12_CORE_PUBLIC_KEY:state.corePublic});
  runtimeEnv('/run/d13-notification/runtime.env',{NOTIFICATION_DATABASE_URL:notificationUrl,D11_RUNTIME_ROLE:roles.notification,
    D12_CORE_PUBLIC_KEY:state.corePublic,D11_INTERNAL_API_KEY:state.notificationApi,D11_INTERNAL_HMAC_SECRET:state.notificationHmac,D11_RECEIPT_SECRET:state.receipt});
  console.log('D13 demo bootstrap PASS: migrations, catalog, three restricted logins, isolated credentials');
}catch{console.error('D13 demo bootstrap failed at '+stage);process.exitCode=1}
finally{if(db)await db.destroy().catch(()=>{});await Promise.allSettled(clients.map(c=>c.end()))}
