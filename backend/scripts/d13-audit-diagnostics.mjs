import {spawnSync} from 'node:child_process';
const result=spawnSync('npm',['audit','--json','--audit-level=high','--include=dev'],{encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024});
let audit;
try{audit=JSON.parse(result.stdout)}catch{throw Error('npm audit unavailable')}
const counts=audit.metadata?.vulnerabilities;
if(!counts||!['info','low','moderate','high','critical','total'].every(k=>Number.isSafeInteger(counts[k])&&counts[k]>=0))throw Error('Invalid audit metadata');
const name=x=>typeof x==='string'&&/^[@a-zA-Z0-9_./-]{1,200}$/.test(x)?x:undefined;
const findings=Object.entries(audit.vulnerabilities||{}).map(([k,v])=>({package:name(k),severity:v.severity,
  advisoryIds:(v.via||[]).filter(x=>typeof x==='object').map(x=>Number.isSafeInteger(x.source)?x.source:undefined).filter(Boolean),
  fix:v.fixAvailable===true?true:v.fixAvailable&&typeof v.fixAvailable==='object'?{name:name(v.fixAvailable.name),version:/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/.test(v.fixAvailable.version)?v.fixAvailable.version:undefined,major:v.fixAvailable.isSemVerMajor===true}:false}));
console.log(JSON.stringify({counts,findings},null,2));
if(result.status!==0||counts.high||counts.critical)process.exitCode=1;
