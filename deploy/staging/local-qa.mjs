// Run from repository root. No secret values are written into the QA report.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
const keys=['D08_DB_PASSWORD','AUTH_JWT_SECRET','AUTH_VERIFICATION_PEPPER','TICKET_LOOKUP_SECRET'];
const root=process.cwd();
const report=process.argv[2] ? resolve(process.argv[2]) : null;
const rel=report?relative(root,report):null;
const env={...process.env};
for(const k of [...keys,'D08_PORT','STAGING_SEED_DEMO','COMPOSE_PROJECT_NAME','COMPOSE_FILE','COMPOSE_ENV_FILES'])delete env[k];
const compose=['compose','--env-file','.env.staging','-f','docker-compose.staging.yml','-p','cinema-d08-local'];
const lines=[];
function run(exe,args,capture=false){
  const p=spawnSync(exe,args,{env,encoding:'utf8',stdio:capture?['ignore','pipe','pipe']:'inherit'});
  if(p.error)throw new Error(`${exe} unavailable: ${p.error.message}`);
  if(capture){process.stdout.write(p.stdout||'');process.stderr.write(p.stderr||'');}
  if(p.status!==0)throw new Error(`${exe} ${args[0]} failed (${p.status}); no PASS report generated`);
  return p.stdout||'';
}
function docker(args,capture=false){return run('docker',[...compose,...args],capture);}
function note(s){lines.push(s);console.log(s);}
try{
  if(!existsSync('docker-compose.staging.yml')||!existsSync('deploy/staging/config.test.mjs'))throw new Error('Run from repository root.');
  if(!report||!rel||(rel!=='..'&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&!isAbsolute(rel)))throw new Error('Supply report path outside repository.');
  if(existsSync(report))throw new Error('Report already exists; choose a fresh report path.');
  if(!existsSync('.env.staging')){
    writeFileSync('.env.staging',['D08_PORT=5580',...keys.map(k=>`${k}=${randomBytes(32).toString('hex')}`),'STAGING_SEED_DEMO=true',''].join('\n'),{flag:'wx',mode:0o600});
    console.log('Created ignored .env.staging (values not printed).');
  }
  run('git',['check-ignore','.env.staging']);
  let raw=readFileSync('.env.staging','utf8');
  const values=new Map();
  for(const line of raw.split(/\r?\n/)){
    if(!line.trim()||line.trimStart().startsWith('#'))continue;
    const m=line.match(/^([A-Z_0-9]+)=(.*)$/);if(!m||values.has(m[1]))throw new Error('Invalid or duplicate .env.staging key');values.set(m[1],m[2]);
  }
  if(keys.some(k=>!/^[a-f0-9]{64}$/.test(values.get(k)||''))||new Set(keys.map(k=>values.get(k))).size!==keys.length)throw new Error('Invalid staging secrets; preserve original DB credentials.');
  if(values.get('D08_PORT')!=='5580'||!['true','false'].includes(values.get('STAGING_SEED_DEMO')))throw new Error('Unexpected staging port or seed configuration.');
  if([...values.keys()].some(k=>![...keys,'D08_PORT','STAGING_SEED_DEMO'].includes(k)))throw new Error('Unexpected .env.staging key.');
  const origin='http://localhost:5580';
  note(`D08 local rehearsal ${new Date().toISOString()}`);
  note(`Git HEAD: ${run('git',['rev-parse','HEAD'],true).trim()}`);
  // Capture the staged tree when source is staged before the local rehearsal.
  note(`Git index tree: ${run('git',['write-tree'],true).trim()}`);
  if(run('git',['diff','--name-only'],true).trim()||run('git',['ls-files','--others','--exclude-standard'],true).trim())throw new Error('Stage the intended D-08 source before local QA; avoid unstaged or untracked source.');
  lines.push(run(process.execPath,['--test','deploy/staging/config.test.mjs'],true));
  docker(['config','--quiet']);
  docker(['up','-d','--build','--wait','--wait-timeout','180']);
  lines.push(docker(['ps'],true));
  lines.push(run(process.execPath,['deploy/staging/smoke.mjs',origin],true));
  const count=()=>docker(['exec','-T','db','psql','-U','cinema_staging','-d','cinema_staging','-tAc','SELECT COUNT(*) FROM movies'],true).trim();
  const before=count();if(!/^\d+$/.test(before)||Number(before)<1)throw new Error('Movie catalog must be nonempty');
  raw=raw.replace(/^STAGING_SEED_DEMO=true\s*$/m,'STAGING_SEED_DEMO=false\n');
  writeFileSync('.env.staging',raw,{mode:0o600});
  docker(['up','-d','--force-recreate','--wait','--wait-timeout','180','web']);
  lines.push(run(process.execPath,['deploy/staging/smoke.mjs',origin],true));
  const after=count();if(before!==after)throw new Error('Movie count changed on restart with seed disabled');
  note(`PASS seed-off restart and movie count persistence: ${before} -> ${after}`);
  note('D08 local rehearsal PASS.');
  writeFileSync(report,lines.join('\n')+'\n',{flag:'wx'});
  console.log(`Report saved: ${report}`);
}catch(e){console.error('D08 local QA stopped: '+e.message);process.exitCode=1;}
