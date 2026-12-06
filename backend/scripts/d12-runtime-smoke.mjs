// D12 Phase 1: isolated dev/CI only. Never print credentials, raw responses or container environment.
import { request } from 'node:http';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadServiceIdentity, SERVICE_SCOPES as S, SERVICE_TOKEN_HEADER } from '../src/security/service-token.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';

const keyNames=['D12_CORE_PRIVATE_KEY','D12_CORE_PUBLIC_KEY','D12_PAYMENT_PRIVATE_KEY','D12_PAYMENT_PUBLIC_KEY'];
const secretNames=['D12_CORE_PRIVATE_KEY','D12_PAYMENT_PRIVATE_KEY','INTERNAL_API_KEY','INTERNAL_HMAC_SECRET','AUTH_JWT_SECRET','BOOKING_ACCESS_TOKEN_SECRET','AUTH_VERIFICATION_PEPPER','TICKET_LOOKUP_SECRET','POSTGRES_PASSWORD'];
export const secretPatterns=[
  ['private-key PEM', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/],
  ['Ed25519 PKCS8 base64', /MC4CAQAwBQYDK2VwBCIEI[A-Za-z0-9+/]{35,}={0,2}/],
  ['GitHub token', /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['AWS access key', /(?:AKIA|ASIA)[A-Z0-9]{16}/],
  ['compact JWT', /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{15,}/],
];
export function assertNoSecrets(value, secrets, label, patterns=false){
  const data=typeof value==='string'?value:Buffer.from(value).toString('utf8');
  if(secrets.some(s=>typeof s==='string'&&s.length>=12&&data.includes(s)))throw Error(`Secret exposure detected: ${label}`);
  if(patterns)for(const [name,pattern] of secretPatterns)if(pattern.test(data))throw Error(`Credential pattern detected (${name}): ${label}`);
}
export async function probe({port,path,method,headers,status,code,secrets,timeoutMs=10000}){
  const label=`${method} ${path}`;
  let result;
  try {result=await new Promise((ok,no)=>{
    const req=request({hostname:'127.0.0.1',port,path,method,agent:false,signal:AbortSignal.timeout(timeoutMs),headers:{...headers,Connection:'close','Content-Length':2}},res=>{
      const chunks=[];let size=0;
      res.on('data',chunk=>{size+=chunk.length;if(size>65536){no(Error('RESPONSE_TOO_LARGE'));res.destroy();return;}chunks.push(chunk);});
      res.once('error',no);res.once('aborted',()=>no(Error('RESPONSE_ABORTED')));
      res.once('end',()=>ok({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}));
    });req.once('error',no);req.end('{}');
  });}catch(e){const diagnostic=[e?.code,e?.name,e?.message].find(v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(v))||'HTTP_TRANSPORT_ERROR';throw Error(`Probe transport failed: ${label} (${diagnostic})`);}
  assertNoSecrets(JSON.stringify(result),secrets,`HTTP ${label}`);
  let body;try{body=JSON.parse(result.body);}catch{throw Error(`Non-JSON response: ${label}`);}
  if(result.status!==status||body?.error?.code!==code)throw Error(`Unexpected response: ${label}; expected ${status} ${code}, got HTTP ${result.status}`);
  if(!String(result.headers['cache-control']||'').includes('no-store'))throw Error(`Missing no-store: ${label}`);
}
function docker(args){const r=spawnSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024,windowsHide:true});if(r.error||r.status!==0)throw Error(`Docker review command failed: ${args[0]}`);return r.stdout;}
function inspectEnvironment(base,service){const id=docker([...base,'ps','-q',service]).trim();if(!/^[a-f0-9]{12,64}$/.test(id))throw Error(`Unexpected container ID: ${service}`);let env;try{env=JSON.parse(docker(['inspect','--format','{{json .Config.Env}}',id]));}catch{throw Error(`Container environment inspection failed: ${service}`);}if(!Array.isArray(env))throw Error(`Invalid container environment: ${service}`);return Object.fromEntries(env.map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));}
export function checkKeyIsolation(env,core,payment,frontend){
  const maps=[[core,['D12_CORE_PRIVATE_KEY','D12_PAYMENT_PUBLIC_KEY']],[payment,['D12_PAYMENT_PRIVATE_KEY','D12_CORE_PUBLIC_KEY']],[frontend,[]]];
  for(const [actual,allowed] of maps){for(const k of keyNames){if(allowed.includes(k)?actual[k]!==env[k]:Object.hasOwn(actual,k))throw Error(`Service key isolation failed: ${k}`);}for(const k of Object.keys(actual))if(/^VITE_.*(?:SECRET|TOKEN|PRIVATE_KEY|API_KEY|HMAC)/i.test(k))throw Error('Sensitive VITE environment name found');}
  for(const k of Object.keys(frontend))if(/^(?:D12_|INTERNAL_|AUTH_JWT_SECRET$|BOOKING_ACCESS_TOKEN_SECRET$|AUTH_VERIFICATION_PEPPER$|TICKET_LOOKUP_SECRET$)/i.test(k))throw Error('Server credential environment present in frontend');
}
export function scanBundle(dir,secrets){let count=0;for(const entry of readdirSync(dir,{withFileTypes:true})){const p=resolve(dir,entry.name);if(entry.isDirectory())count+=scanBundle(p,secrets);else if(entry.isFile()){assertNoSecrets(readFileSync(p),secrets,'production bundle',true);count++;}else throw Error('Unexpected bundle entry');}return count;}
export async function runRuntimeReview({env=process.env,corePort=3000,paymentPort=3001,project,scanLocalBundle=false}={}){
  if(!env.INTERNAL_API_KEY||env.INTERNAL_API_KEY.length<32||!env.INTERNAL_HMAC_SECRET||env.INTERNAL_HMAC_SECRET.length<32)throw Error('Isolated internal test credentials required');
  const core=loadServiceIdentity('core-service',env),payment=loadServiceIdentity('payment-service',env);
  const secrets=secretNames.map(k=>env[k]).filter(Boolean);const invalid=`d12-invalid-${randomUUID()}`;secrets.push(invalid);
  const base=['compose',...(project?['-p',project]:[]),'-f','docker-compose.yml'];
  const booking='44444444-4444-4444-8444-444444444444';
  const common={'Content-Type':'application/json','X-Internal-Api-Key':env.INTERNAL_API_KEY};
  let checks=0;
  for(const [port,path,method,scope,sender,other] of [
    [corePort,`/internal/v1/bookings/${booking}/payment-result`,'PATCH',S.paymentResult,payment,S.paymentAccess],
    [corePort,`/internal/v1/bookings/${booking}/payment-access`,'POST',S.paymentAccess,payment,S.paymentResult],
    [paymentPort,'/internal/v1/payments/refund','POST',S.refund,core,null],
  ]){
    const token=sender.issue(scope);secrets.push(token);
    const wrong=other?sender.issue(other):payment.issue(S.paymentResult);secrets.push(wrong);
    const signed={};if(scope!==S.refund){const eventId=randomUUID(),timestamp=String(Math.floor(Date.now()/1000));const signature=signInternalRequest({body:'{}',method,path,eventId,timestamp},env.INTERNAL_HMAC_SECRET);secrets.push(signature);Object.assign(signed,{'X-Internal-Source':'payment-service','X-Internal-Event-Id':eventId,'X-Internal-Timestamp':timestamp,'X-Internal-Signature':signature});}
    const call=async(headers,status,code)=>{await probe({port,path,method,headers,status,code,secrets});checks++;};
    await call(common,401,'INVALID_SERVICE_TOKEN');
    await call({...common,[SERVICE_TOKEN_HEADER]:invalid},401,'INVALID_SERVICE_TOKEN');
    await call({...common,[SERVICE_TOKEN_HEADER]:wrong},401,'INVALID_SERVICE_TOKEN');
    await call({'Content-Type':'application/json',...signed,[SERVICE_TOKEN_HEADER]:token},401,'UNAUTHORIZED');
    if(scope!==S.refund)await call({...common,...signed,[SERVICE_TOKEN_HEADER]:token,'X-Internal-Signature':'0'.repeat(64)},401,'INVALID_SIGNATURE');
    await call({...common,...signed,[SERVICE_TOKEN_HEADER]:token},400,'VALIDATION_ERROR');
  }
  checkKeyIsolation(env,inspectEnvironment(base,'backend'),inspectEnvironment(base,'payment-service'),inspectEnvironment(base,'frontend'));
  // Capture stdout and stderr without emitting them. The default compose log command may write to either stream.
  const logs=spawnSync('docker',[...base,'logs','--no-color','backend','payment-service','frontend'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024,windowsHide:true});
  if(logs.error||logs.status!==0)throw Error('Docker log capture failed');
  assertNoSecrets(logs.stdout+'\n'+logs.stderr,secrets,'isolated Compose logs',true);
  let bundleFiles=0;if(scanLocalBundle){const dir=resolve('frontend/dist');if(!existsSync(dir))throw Error('Production bundle missing');bundleFiles=scanBundle(dir,secrets);if(!bundleFiles)throw Error('Production bundle empty');}
  if(env.D12_REVIEW_LOG_OUTPUT){const out=resolve(env.D12_REVIEW_LOG_OUTPUT);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,logs.stdout+'\n'+logs.stderr,{flag:'wx'});}
  console.log(`PASS D12 runtime review: ${checks} HTTP assertions; service key isolation; log canaries${scanLocalBundle?`; production bundle (${bundleFiles} files)`:''}.`);
  return {httpAssertions:checks,keyIsolation:'PASS',logCanaries:'PASS',bundleFiles,scope:'isolated development/CI'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{const report=await runRuntimeReview({corePort:Number(process.env.D12_REVIEW_CORE_PORT||3000),paymentPort:Number(process.env.D12_REVIEW_PAYMENT_PORT||3001),project:process.env.D12_REVIEW_PROJECT,scanLocalBundle:process.env.D12_REVIEW_SCAN_BUNDLE==='true'});console.log('D12_RUNTIME_REVIEW '+JSON.stringify(report));}catch(e){console.error(e.message);process.exitCode=1;}}
