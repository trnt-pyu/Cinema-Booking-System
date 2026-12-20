import pg from 'pg';
import knex from 'knex';
import { readFile } from 'node:fs/promises';
import { migrateDatabase, seedCatalog } from '../staging/db-maintenance.mjs';
import { coreTables,paymentTables,migrationTables,notificationTables } from '../src/config/db-ownership.js';
import { verifyRestrictedRuntime } from '../src/config/db-runtime-role.js';
import { DEMO_ACCOUNTS_SPEC } from '../scripts/b12-provision-demo-accounts.mjs';
import { createPasswordHasher } from '../src/modules/auth/password.js';
import { roles,databases } from './config.mjs';

const qid=x=>{if(!/^[a-z_][a-z0-9_]*$/.test(x))throw Error('invalid SQL identifier');return '"'+x+'"'};
const literal=x=>{if(!/^[a-z0-9:-]+$/.test(x))throw Error('invalid SQL literal');return "'"+x+"'"};
async function connect(connectionString,fn,statement_timeout=10000){
  const client=new pg.Client({connectionString,statement_timeout,connectionTimeoutMillis:10000});
  await client.connect();try{return await fn(client)}finally{await client.end()}
}
async function ensureDatabase(client,cfg,name){
  const marker='cinema-d10-v1:'+cfg.derive('ownership/'+name);
  const get=()=>client.query("SELECT pg_get_userbyid(datdba) owner, shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=$1",[name]);
  let row=(await get()).rows[0];
  if(!row){
    await client.query('CREATE DATABASE '+qid(name)+' TEMPLATE template0');
    await client.query('COMMENT ON DATABASE '+qid(name)+' IS '+literal(marker));
    row=(await get()).rows[0];
  }
  if(row?.owner!=='cinema_staging_user'||row.marker!==marker)throw Error('D10 database ownership marker mismatch');
  await client.query('REVOKE ALL ON DATABASE '+qid(name)+' FROM PUBLIC');
}
async function ensureRole(client,cfg,role){
  const query=()=>client.query('SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolinherit FROM pg_roles WHERE rolname=$1',[role]);
  let row=(await query()).rows[0];
  if(!row){await client.query('CREATE ROLE '+qid(role)+' LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '+literal(cfg.derive('db/'+role)));row=(await query()).rows[0]}
  if(!row?.rolcanlogin||Object.entries(row).some(([k,v])=>k!=='rolcanlogin'&&v!==false))throw Error('D10 runtime role mismatch');
}
async function provision(db,cfg){
  const hasher=createPasswordHasher({pepper:cfg.derive('AUTH_PASSWORD_PEPPER'),read:'dual',write:'bcrypt'});hasher.assertReady();
  for(const spec of DEMO_ACCOUNTS_SPEC){
    const rows=await db('users').where({email:spec.email}).orWhere({id:spec.id}).select('id','email','role','email_verified');
    if(rows.length>1)throw Error('D10 duplicate demo identity');
    const row=rows[0];
    if(row&&(row.id!==spec.id||row.email!==spec.email||row.role!==spec.role||row.email_verified!==true))throw Error('D10 demo identity mismatch');
    const hash=row?null:await hasher.hash(cfg.password+'-'+spec.key);
    await db.transaction(async trx=>{
      if(!row)await trx('users').insert({id:spec.id,email:spec.email,role:spec.role,password_hash:hash,email_verified:true});
      const scope=await trx('staff_assignments').where({user_id:spec.id}).select('cinema_id','role');
      if(scope.some(s=>s.role!==spec.role||!spec.cinemaIds.includes(s.cinema_id)))throw Error('D10 demo scope mismatch');
      for(const cinema_id of spec.cinemaIds)await trx('staff_assignments').insert({user_id:spec.id,cinema_id,role:spec.role}).onConflict(['user_id','cinema_id']).ignore();
    });
  }
}
async function configureDb(cfg,name,groups,expected){
  await connect(cfg.url(name),async c=>{
    const tables=(await c.query("SELECT tablename,tableowner FROM pg_tables WHERE schemaname='public'")).rows;
    if(tables.length!==expected.length||tables.some(t=>!expected.includes(t.tablename)||t.tableowner!=='cinema_staging_user'))throw Error('D10 table inventory mismatch');
    await c.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
    await c.query('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
    await c.query('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC');
    for(const [role,allowed,privs] of groups){
      await c.query('GRANT USAGE ON SCHEMA public TO '+qid(role));
      await c.query('GRANT '+privs+' ON '+allowed.map(t=>'public.'+qid(t)).join(',')+' TO '+qid(role));
    }
  });
  for(const [role,allowed] of groups){
    const timeout=role===roles.notification?5000:10000;
    await connect(cfg.url(name,role),async c=>{
      await verifyRestrictedRuntime(c,role,timeout);
      for(const t of allowed)await c.query('SELECT 1 FROM public.'+qid(t)+' LIMIT 0');
    },timeout);
  }
}
export async function bootstrap(cfg){
  await connect(cfg.admin,async admin=>{
    const r=(await admin.query("SELECT current_user AS owner,current_database() AS db,pg_try_advisory_lock(710102014) AS locked")).rows[0];
    if(r.owner!=='cinema_staging_user'||r.db!=='cinema_staging'||!r.locked)throw Error('D10 bootstrap session rejected');
    // Never migrate or seed the original Preview database.
    for(const name of Object.values(databases))await ensureDatabase(admin,cfg,name);
    for(const role of Object.values(roles))await ensureRole(admin,cfg,role);
    for(const [name,rs] of [[databases.core,[roles.core,roles.payment]],[databases.notification,[roles.notification]]]){
      for(const role of rs)await admin.query('GRANT CONNECT ON DATABASE '+qid(name)+' TO '+qid(role));
    }
    // Credentials must work before any seed/migration on the isolated databases.
    for(const [name,role] of [[databases.core,roles.core],[databases.core,roles.payment],[databases.notification,roles.notification]])await connect(cfg.url(name,role),c=>c.query('SELECT 1'));
    const db=knex({client:'pg',connection:cfg.url(databases.core),pool:{min:0,max:2}});
    try{await migrateDatabase(db,'auto');await seedCatalog(db);await provision(db,cfg)}finally{await db.destroy()}
    await connect(cfg.url(databases.notification),async c=>c.query(await readFile(new URL('./notification.sql',import.meta.url),'utf8')));
    await configureDb(cfg,databases.core,[[roles.core,coreTables,'SELECT,INSERT,UPDATE,DELETE'],[roles.payment,paymentTables,'SELECT,INSERT,UPDATE']],[...coreTables,...paymentTables,...migrationTables]);
    await configureDb(cfg,databases.notification,[[roles.notification,notificationTables,'SELECT,INSERT,UPDATE']],notificationTables);
  },60000);
}
