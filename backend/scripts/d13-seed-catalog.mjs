// Local demo only; staging uses its existing reviewed operator configuration.
import {createRequire} from 'node:module';
import knex from 'knex';
const require=createRequire(import.meta.url);
const {seedCatalog}=require('../db/catalog-seeds.cjs');
export function validateLocalSeed(env){
  if(env.NODE_ENV==='production'||env.D13_DEMO_SEED!=='1'||env.D12_RUNTIME_ROLE!==undefined||env.D11_RUNTIME_ROLE!==undefined)
    throw new Error('Explicit local demo seed only');
  let url;try{url=new URL(env.DATABASE_URL)}catch{throw new Error('Explicit local demo database URL required')}
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['localhost','127.0.0.1','db'].includes(url.hostname)||!['/cinema_dev','/cinema_test'].includes(url.pathname)||
    !url.username||!url.password||url.search||url.hash)throw new Error('Explicit local demo database URL required');
  return url.href;
}
if(process.argv[1]&&new URL('file:'+process.argv[1]).href===import.meta.url){
  let db;
  try{
    const connection=validateLocalSeed(process.env);
    db=knex({client:'pg',connection,pool:{min:0,max:2}});
    await seedCatalog(db);console.log('D13 catalog seed completed');
  }catch{console.error('D13 catalog seed failed; check explicit local settings and migrations');process.exitCode=1}
  finally{if(db)await db.destroy()}
}
