// Dedicated, repeatable local demo. No cloud access, no destructive cleanup.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const state=join(homedir(),'.cinema-d10-recording');
const credentialPath=join(state,'accounts.json');
const envPath=join(state,'compose.env');
const project='cinema-d10-recording';
const roles=['ADMIN','MANAGER_SG','MANAGER_HN','STAFF_SG','STAFF_HN','CUSTOMER'];
const portConfig='FRONTEND_PORT=56173\nBACKEND_PORT=56000\nPAYMENT_PORT=56001\nD11_MAILPIT_PORT=56825\nD13_DEMO_SEED=1\n';
let dockerContext='default';
const cliEnv={...process.env};
for(const k of Object.keys(cliEnv))if(/^(COMPOSE_|DOCKER_HOST$|DOCKER_CONTEXT$|FRONTEND_PORT$|BACKEND_PORT$|PAYMENT_PORT$|D11_MAILPIT_PORT$|D13_DEMO_SEED$|VITE_|DATABASE_URL$)/.test(k))delete cliEnv[k];
function run(args, options={}){
  const r=spawnSync('docker',args,{cwd:root,env:cliEnv,stdio:'inherit',...options});
  if(r.error||r.status!==0)throw Error('Docker command failed: '+args.slice(0,2).join(' '));
}
function compose(args,opt){run(['--context',dockerContext,'compose','--project-directory',root,'--env-file',envPath,'-p',project,'-f','docker-compose.yml','-f','docker-compose.override.yml','-f','deploy/demo/compose.recording.yml',...args],opt)}
function initialize(){
  mkdirSync(state,{recursive:true,mode:0o700});
  if(!existsSync(envPath))writeFileSync(envPath,portConfig,{flag:'wx',mode:0o600});
  if(readFileSync(envPath,'utf8')!==portConfig)throw Error('Recording port configuration changed; refusing to reuse');
  if(!existsSync(credentialPath)){
    // Do not silently rotate credentials if this dedicated project already has a DB.
    const r=spawnSync('docker',['--context',dockerContext,'volume','ls','--filter','label=com.docker.compose.project='+project,'--format','{{.Name}}'],{encoding:'utf8',env:cliEnv});
    if(r.status!==0||r.stdout.trim())throw Error('Existing demo volumes or unavailable Docker; restore demo credentials first');
    const passwords=Object.fromEntries(roles.map(role=>['B12_DEMO_'+role+'_PASSWORD','DemoA9_'+randomBytes(18).toString('hex')]));
    writeFileSync(credentialPath,JSON.stringify(passwords,null,2)+'\n',{flag:'wx',mode:0o600});
  }
  const passwords=JSON.parse(readFileSync(credentialPath,'utf8'));
  if(Object.keys(passwords).length!==roles.length||roles.some(role=>!/^DemoA9_[a-f0-9]{36}$/.test(passwords['B12_DEMO_'+role+'_PASSWORD']||'')))throw Error('Invalid local demo credential file');
  return passwords;
}
const provision=`
import {readFileSync} from 'node:fs';
import knex from 'knex';
import {validateProvisioningEnv,provisionDemoAccounts,DEMO_ACCOUNTS_SPEC} from './scripts/b12-provision-demo-accounts.mjs';
import {createPasswordHasher} from './src/modules/auth/password.js';
let db;
try{
  const secrets=JSON.parse(readFileSync(0,'utf8'));
  const env={...process.env,...secrets,B12_DEMO_ACCOUNTS_ENABLE:'1'};
  const v=validateProvisioningEnv(env);
  const u=new URL(v.connection);
  if(u.hostname!=='db'||u.pathname!=='/cinema_dev'||u.username!=='d12_core_runtime'||env.NODE_ENV!=='development')throw Error('Not the isolated recording Core');
  db=knex({client:'pg',connection:v.connection,pool:{min:0,max:2}});
  const result=await provisionDemoAccounts(db,v);
  const hasher=createPasswordHasher(v.hashSettings);
  for(const spec of DEMO_ACCOUNTS_SPEC){
    const u=await db('users').where({id:spec.id}).first('password_hash');
    if(!u||!await hasher.verify(v.passwords.get(spec.key),u.password_hash))throw Error('Account password mismatch');
  }
  console.log('D10 local role accounts verified: '+DEMO_ACCOUNTS_SPEC.length);
}catch{console.error('D10 local account provisioning/verification failed (no secrets printed)');process.exitCode=1}
finally{if(db)await db.destroy()}
`;
async function get(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Readiness failed: '+url);return r;
}
async function check(){
  await get('http://localhost:56173/');
  await get('http://localhost:56173/api/v1/ready');
  await get('http://localhost:56000/api/v1/ready');
  await get('http://localhost:56001/api/v1/ready');
  await get('http://localhost:56825/api/v1/messages');
  compose(['exec','-T','notification-service','node','-e',"fetch('http://127.0.0.1:3002/api/v1/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]);
  console.log('D10 local SPA, Core, Payment, Notification and Mailpit readiness passed.');
}
try {
  const action=process.argv[2]||'start';
  if(process.argv.length>3||!['start','status','stop'].includes(action))throw Error('Usage: node deploy/demo/recording.mjs [start|status|stop]');
  // Resolve the user's active local context, including Docker Desktop desktop-linux.
  // DOCKER_HOST/DOCKER_CONTEXT overrides were removed above; never use TCP/SSH.
  const active=spawnSync('docker',['context','show'],{encoding:'utf8',env:cliEnv});
  if(active.status!==0||!active.stdout.trim())throw Error('A local Docker context is required');
  dockerContext=active.stdout.trim();
  const c=spawnSync('docker',['context','inspect',dockerContext,'--format','{{.Endpoints.docker.Host}}'],{encoding:'utf8',env:cliEnv});
  if(c.status!==0||!/^(unix|npipe):\/\//.test(c.stdout.trim()))throw Error('A local Docker unix/npipe context is required');
  if(action==='start'){
    const passwords=initialize();
    compose(['up','--build','-d','--wait','--wait-timeout','240']);
    compose(['exec','-T','backend','node','--env-file=/run/d13/runtime.env','--input-type=module','-e',provision],{input:JSON.stringify(passwords),stdio:['pipe','inherit','inherit']});
    await check();
    console.log('SPA http://localhost:56173 | Sandbox inbox http://localhost:56825');
    console.log('Local account password file (keep private): '+credentialPath);
  }else{
    if(!existsSync(envPath))throw Error('Recording project has not been initialized');
    if(action==='stop')compose(['down']);else{compose(['ps']);await check()}
  }
}catch(error){console.error(error.message);process.exitCode=1}
