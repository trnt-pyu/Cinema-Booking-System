import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServiceIdentity, loadServiceIdentity, SERVICE_SCOPES as S } from '../src/security/service-token.js';
import { requireServiceToken } from '../src/security/service-token.middleware.js';
const core = generateKeyPairSync('ed25519');
const payment = generateKeyPairSync('ed25519');
const sender = createServiceIdentity({ service: 'payment-service', privateKey: payment.privateKey, peerPublicKey: core.publicKey });
const receiver = createServiceIdentity({ service: 'core-service', privateKey: core.privateKey, peerPublicKey: payment.publicKey });
const now = 1700000000;
const claims = { iss:'payment-service', sub:'payment-service', aud:'core-service', scope:S.paymentResult, iat:now, exp:now+60, jti:randomUUID() };
const enc = x => Buffer.from(JSON.stringify(x)).toString('base64url');
function custom(changes={}, header={alg:'EdDSA',typ:'service+jwt'}, key=payment.privateKey) {
  const data = `${enc(header)}.${enc({...claims,...changes})}`;
  return `${data}.${sign(null,Buffer.from(data),key).toString('base64url')}`;
}
const valid=()=>sender.issue(S.paymentResult,{now});
const rejected = token => assert.throws(()=>receiver.verify(token,S.paymentResult,{now}),/Invalid service token/);
test('payment result scope and identity',()=>assert.deepEqual(receiver.verify(valid(),S.paymentResult,{now}),{issuer:'payment-service',audience:'core-service',scope:S.paymentResult}));
test('payment access scope',()=>assert.equal(receiver.verify(sender.issue(S.paymentAccess,{now}),S.paymentAccess,{now}).scope,S.paymentAccess));
test('refund direction',()=>assert.equal(sender.verify(receiver.issue(S.refund,{now}),S.refund,{now}).issuer,'core-service'));
test('fresh JWT per retry',()=>assert.notEqual(valid(),valid()));
test('sender cannot issue unassigned scope',()=>assert.throws(()=>sender.issue(S.refund,{now})));
test('receiver cannot accept wrong scope',()=>assert.throws(()=>receiver.verify(valid(),S.paymentAccess,{now})));
for(const ttl of [0,-1,61,1.5]) test(`reject issue TTL ${ttl}`,()=>assert.throws(()=>sender.issue(S.paymentResult,{now,ttl})));
test('60-second upper bound',()=>{assert.doesNotThrow(()=>receiver.verify(valid(),S.paymentResult,{now:now+59}));assert.throws(()=>receiver.verify(valid(),S.paymentResult,{now:now+60}));});
for(const [label,change] of Object.entries({issuer:{iss:'core-service'},subject:{sub:'core-service'},audience:{aud:'payment-service'},scope:{scope:S.refund},expired:{exp:now},overlong:{exp:now+61},future:{iat:now+6,exp:now+66},fractional:{exp:now+1.5},invalidJti:{jti:'x'},extra:{admin:true}})) test(`reject signed ${label}`,()=>rejected(custom(change)));
for(const alg of ['none','HS256','RS256','Ed25519']) test(`reject ${alg}`,()=>rejected(custom({}, {alg,typ:'service+jwt'})));
test('reject user JWT type',()=>rejected(custom({}, {alg:'EdDSA',typ:'JWT'})));
test('reject untrusted signing key',()=>rejected(custom({},undefined,core.privateKey)));
test('reject tampering',()=>{const [h,p,s]=valid().split('.');rejected(`${h}.${enc({...JSON.parse(Buffer.from(p,'base64url')),scope:S.paymentAccess})}.${s}`);});
for(const value of [undefined,'','a.b.c','a.b','a.b.c.d','x'.repeat(2049)]) test(`reject malformed ${String(value).slice(0,10)}`,()=>rejected(value));
test('load valid DER config and distinct keys',()=>{const env={D12_CORE_PRIVATE_KEY:core.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),D12_PAYMENT_PUBLIC_KEY:payment.publicKey.export({format:'der',type:'spki'}).toString('base64')};assert.doesNotThrow(()=>loadServiceIdentity('core-service',env));assert.throws(()=>loadServiceIdentity('core-service',{}));assert.throws(()=>loadServiceIdentity('core-service',{...env,D12_PAYMENT_PUBLIC_KEY:'bad'}));});
test('reject reused keys',()=>assert.throws(()=>createServiceIdentity({service:'core-service',privateKey:core.privateKey,peerPublicKey:core.publicKey})));
test('reject RSA key',()=>{const rsa=generateKeyPairSync('rsa',{modulusLength:2048});assert.throws(()=>createServiceIdentity({service:'core-service',privateKey:rsa.privateKey,peerPublicKey:payment.publicKey}));});
function middleware(identity,token){let status,body,next=false;const headers={};const req={app:{locals:{serviceIdentity:identity}},get:()=>token};const res={set:(k,v)=>{headers[k]=v;},status:n=>{status=n;return res;},json:b=>{body=b;return res;}};requireServiceToken(S.paymentResult)(req,res,()=>{next=true;});return {status,body,next,headers,req};}
test('missing receiver identity fails closed',()=>{const r=middleware(undefined,valid());assert.equal(r.status,503);assert.equal(r.next,false);assert.equal(r.headers['Cache-Control'],'no-store');});
test('missing token fails closed',()=>{const r=middleware(receiver,undefined);assert.equal(r.status,401);assert.equal(r.next,false);});
test('valid token only exposes verified service identity',()=>{const r=middleware(receiver,sender.issue(S.paymentResult));assert.equal(r.next,true);assert.equal(r.req.verifiedServiceIdentity.issuer,'payment-service');});

import { createPaymentRefundClient } from '../src/security/refund-client.js';
import { createServer } from 'node:http';
const refundPayload={paymentId:'55555555-5555-4555-8555-555555555555',bookingId:'44444444-4444-4444-8444-444444444444',amountVnd:85000};
const refundKey=`refund:${refundPayload.paymentId}`;
test('refund transport real loopback HTTP: exact body/key, fresh token per retry',async()=>{
  const received=[];
  const server=createServer(async(req,res)=>{try{const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks));const token=req.headers['x-internal-service-token'];sender.verify(token,S.refund);received.push({path:req.url,method:req.method,key:req.headers['idempotency-key'],apiKey:req.headers['x-internal-api-key'],body,token});res.writeHead(202,{'Content-Type':'application/json'});res.end('{"status":"pending"}');}catch{res.writeHead(401);res.end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try{const client=createPaymentRefundClient({baseUrl:`http://127.0.0.1:${server.address().port}`,internalApiKey:'synthetic-only-key',serviceIdentity:receiver});for(let i=0;i<2;i++){const response=await client.requestRefund(refundPayload,refundKey);assert.equal(response.status,202);await response.json();}assert.equal(received.length,2);for(const r of received){assert.equal(r.path,'/internal/v1/payments/refund');assert.equal(r.method,'POST');assert.equal(r.key,refundKey);assert.equal(r.apiKey,'synthetic-only-key');assert.deepEqual(r.body,refundPayload);}assert.notEqual(received[0].token,received[1].token);}finally{await new Promise(resolve=>server.close(resolve));}
});
test('refund transport refuses wrong idempotency key without calling fetch',async()=>{const c=createPaymentRefundClient({baseUrl:'http://payment.test',internalApiKey:'synthetic',serviceIdentity:receiver,fetchImpl:()=>{assert.fail('fetch called');}});await assert.rejects(c.requestRefund(refundPayload,'different-key'));});
test('refund transport rejects non-origin or untrusted URL shape',()=>{for(const baseUrl of ['file:///tmp/file','http://user:pass@payment.test','http://payment.test/path','http://payment.test/?query=secret'])assert.throws(()=>createPaymentRefundClient({baseUrl,internalApiKey:'synthetic',serviceIdentity:receiver}));});

// Role A review: bounded iat skew, strict expiry, and local key provisioning.
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

test('accept sender clock lead of 1, 2 and 5 seconds',()=>{
  for (const lead of [1,2,5]) assert.doesNotThrow(()=>receiver.verify(sender.issue(S.paymentResult,{now:now+lead}),S.paymentResult,{now}));
});
test('reject sender clock lead of 6 seconds even with valid signature and TTL',()=>rejected(sender.issue(S.paymentResult,{now:now+6})));
test('iat skew does not extend expiry or permit a signed lifetime over 60 seconds',()=>{
  const future=sender.issue(S.paymentResult,{now:now+5});
  assert.doesNotThrow(()=>receiver.verify(future,S.paymentResult,{now:now+64}));
  assert.throws(()=>receiver.verify(future,S.paymentResult,{now:now+65}),/Invalid service token/);
  rejected(custom({iat:now+5,exp:now+66}));
  rejected(custom({iat:now-60,exp:now}));
});
test('refund direction accepts bounded clock lead and rejects expiry',()=>{
  const token=receiver.issue(S.refund,{now:now+5});
  assert.doesNotThrow(()=>sender.verify(token,S.refund,{now}));
  assert.throws(()=>sender.verify(token,S.refund,{now:now+65}),/Invalid service token/);
});
function coreEnv(){return {D12_CORE_PRIVATE_KEY:core.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),D12_PAYMENT_PUBLIC_KEY:payment.publicKey.export({format:'der',type:'spki'}).toString('base64')};}
test('key loader accepts surrounding whitespace, not whitespace inside DER base64',()=>{
  const env=coreEnv();
  const identity=loadServiceIdentity('core-service',Object.fromEntries(Object.entries(env).map(([k,v])=>[k,' \t'+v+'\r\n'])));
  assert.doesNotThrow(()=>sender.verify(identity.issue(S.refund,{now}),S.refund,{now}));
  assert.throws(()=>loadServiceIdentity('core-service',{...env,D12_CORE_PRIVATE_KEY:env.D12_CORE_PRIVATE_KEY.slice(0,8)+' '+env.D12_CORE_PRIVATE_KEY.slice(8)}),/Invalid service key configuration: D12_CORE_PRIVATE_KEY/);
});
test('key errors identify only the invalid variable and never its value',()=>{
  const env=coreEnv();const invalid='synthetic-invalid-key-canary';
  for(const name of Object.keys(env)) assert.throws(()=>loadServiceIdentity('core-service',{...env,[name]:invalid}),e=>e.message==='Invalid service key configuration: '+name&&!e.message.includes(invalid));
});
const generator=fileURLToPath(new URL('../scripts/d12-generate-keys.mjs',import.meta.url));
function generate(dir,mode){return spawnSync(process.execPath,[generator,mode],{cwd:dir,encoding:'utf8'});}
function verifyPair(coreConfig,paymentConfig){
  const c=loadServiceIdentity('core-service',coreConfig),p=loadServiceIdentity('payment-service',paymentConfig);
  assert.doesNotThrow(()=>c.verify(p.issue(S.paymentAccess,{now}),S.paymentAccess,{now}));
  assert.doesNotThrow(()=>p.verify(c.issue(S.refund,{now}),S.refund,{now}));
}
test('native key files isolate signers, interoperate and refuse overwrite',()=>{
  const dir=mkdtempSync(join(tmpdir(),'d12-native-test-'));
  try{const r=generate(dir,'--local-native');assert.equal(r.status,0);const c=join(dir,'.env.d12.core.local'),p=join(dir,'.env.d12.payment.local');const cb=readFileSync(c,'utf8'),pb=readFileSync(p,'utf8');const ce=parseEnv(cb),pe=parseEnv(pb);
    assert.deepEqual(Object.keys(ce).sort(),['D12_CORE_PRIVATE_KEY','D12_PAYMENT_PUBLIC_KEY']);assert.deepEqual(Object.keys(pe).sort(),['D12_CORE_PUBLIC_KEY','D12_PAYMENT_PRIVATE_KEY']);verifyPair(ce,pe);
    const childEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^D12_/i.test(k)));
    const common=join(dir,'common.env');writeFileSync(common,Object.keys({...ce,...pe}).map(k=>k+'=').join('\n')+'\n');
    for(const [file,service,config,scope] of [[c,'core-service',ce,S.refund],[p,'payment-service',pe,S.paymentAccess]]){
      const script='import {loadServiceIdentity} from '+JSON.stringify(new URL('../src/security/service-token.js',import.meta.url).href)+'; const names=Object.keys(process.env).filter(k=>k.startsWith("D12_")&&process.env[k]).sort(); if(JSON.stringify(names)!=='+JSON.stringify(JSON.stringify(Object.keys(config).sort()))+')process.exit(2); loadServiceIdentity('+JSON.stringify(service)+').issue('+JSON.stringify(scope)+');';
      const child=spawnSync(process.execPath,['--env-file='+common,'--env-file='+file,'--input-type=module','-e',script],{cwd:dir,env:childEnv,encoding:'utf8'});assert.equal(child.status,0);assert.equal(child.stdout,'');
    }
    for(const v of [...Object.values(ce),...Object.values(pe)])assert.equal((r.stdout+r.stderr).includes(v),false);
    assert.notEqual(generate(dir,'--local-native').status,0);assert.equal(readFileSync(c,'utf8'),cb);assert.equal(readFileSync(p,'utf8'),pb);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('native generation rolls back newly created Core file if Payment file exists',()=>{
  const dir=mkdtempSync(join(tmpdir(),'d12-native-test-'));
  try{const p=join(dir,'.env.d12.payment.local');writeFileSync(p,'existing-test-file');assert.notEqual(generate(dir,'--local-native').status,0);assert.equal(existsSync(join(dir,'.env.d12.core.local')),false);assert.equal(readFileSync(p,'utf8'),'existing-test-file');}finally{rmSync(dir,{recursive:true,force:true});}
});
test('Compose local key file retains four keys, interoperation and no overwrite',()=>{
  const dir=mkdtempSync(join(tmpdir(),'d12-compose-test-'));
  try{const r=generate(dir,'--local');assert.equal(r.status,0);const p=join(dir,'.env.d12.local'),before=readFileSync(p,'utf8'),env=parseEnv(before);assert.equal(Object.keys(env).length,4);verifyPair(env,env);for(const v of Object.values(env))assert.equal((r.stdout+r.stderr).includes(v),false);assert.notEqual(generate(dir,'--local').status,0);assert.equal(readFileSync(p,'utf8'),before);}finally{rmSync(dir,{recursive:true,force:true});}
});

test('refund transport rejects invalid service identity at factory construction', () => {
  for (const serviceIdentity of [undefined, null, {}, { issue: true }, { issue: 'invalid' }]) {
    assert.throws(() => createPaymentRefundClient({ baseUrl: 'http://payment.test', internalApiKey: 'synthetic', serviceIdentity, fetchImpl: () => assert.fail('fetch called') }), /Payment refund transport configuration is invalid/);
  }
});
