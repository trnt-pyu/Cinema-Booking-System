// Actual default demo Compose HTTP/DB/Mailpit smoke. Execute in restricted Core
// only, on a disposable CI project; never print credentials, tokens, mail bodies or SQL.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import {verifyRestrictedRuntime} from '../src/config/db-runtime-role.js';
const env=process.env;
let stage='guard';
try{
  assert.ok(env.D13_DEMO_QA==='1'&&env.NODE_ENV==='development'&&env.D12_RUNTIME_ROLE==='d12_core_runtime');
  const c=new pg.Client({connectionString:env.DATABASE_URL,statement_timeout:10000});
  await c.connect();
  try{await verifyRestrictedRuntime(c,'d12_core_runtime',10000);
    await assert.rejects(c.query('SELECT * FROM public.payments'),e=>e.code==='42501');
  }finally{await c.end()}
  stage='readiness';
  for(const origin of ['http://127.0.0.1:3000','http://payment-service:3001','http://notification-service:3002']){
    const r=await fetch(origin+'/api/v1/ready',{signal:AbortSignal.timeout(5000)});
    assert.equal(r.status,200);
  }
  // Real database-backed list through the mounted Core router, not a synthetic middleware fixture.
  stage='public catalogue compression';
  const catalogue='http://127.0.0.1:3000/api/v1/movies?page=1&limit=10';
  const identity=await fetch(catalogue,{headers:{'Accept-Encoding':'identity'},signal:AbortSignal.timeout(5000)});
  assert.equal(identity.status,200);
  assert.equal(identity.headers.get('content-encoding'),null);
  const plain=await identity.text();
  assert.ok(Buffer.byteLength(plain)>=1024,'catalogue fixture must exceed compression threshold');
  assert.ok(JSON.parse(plain).data.length>0);
  const compressed=await fetch(catalogue,{headers:{'Accept-Encoding':'gzip'},signal:AbortSignal.timeout(5000)});
  assert.equal(compressed.status,200);
  assert.equal(compressed.headers.get('content-encoding'),'gzip');
  assert.match(compressed.headers.get('vary')||'',/Accept-Encoding/i);
  assert.deepEqual(await compressed.json(),JSON.parse(plain));
  const cookie=await fetch(catalogue,{headers:{'Accept-Encoding':'gzip',Cookie:'qa=synthetic'},signal:AbortSignal.timeout(5000)});
  assert.equal(cookie.status,200);
  assert.equal(cookie.headers.get('content-encoding'),null);
  assert.deepEqual(await cookie.json(),JSON.parse(plain));
  console.log('D13 mounted catalogue compression PASS: gzip, identity, cookie exclusion, DTO parity');
  stage='public registration';
  const email='d13-demo-'+randomUUID()+'@example.invalid',password='DemoA1'+randomBytes(16).toString('hex');
  async function post(route,body){
    return fetch('http://127.0.0.1:3000/api/v1/auth/'+route,{method:'POST',
      headers:{'Content-Type':'application/json',Origin:env.FRONTEND_ORIGIN},
      body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  }
  assert.equal((await post('register',{email,password})).status,202);
  stage='actual Mailpit delivery';
  let code;
  for(let i=0;i<30;i++){
    const r=await fetch('http://mailpit:8025/api/v1/messages',{signal:AbortSignal.timeout(5000)});
    assert.ok(r.ok);
    const messages=(await r.json()).messages??[];
    const row=messages.find(m=>m.To?.some(x=>x.Address===email));
    if(row){
      const detail=await fetch('http://mailpit:8025/api/v1/message/'+encodeURIComponent(row.ID),{signal:AbortSignal.timeout(5000)});
      assert.ok(detail.ok);
      code=(await detail.json()).Text?.match(/\b\d{6}\b/)?.[0];
      if(code)break;
    }
    await sleep(500);
  }
  assert.ok(code,'verification email missing');
  stage='verification and login';
  const verified=await post('verify-email',{email,password,code});assert.equal(verified.status,200);
  assert.equal((await verified.json()).data.emailVerified,true);
  const login=await post('login',{email,password});assert.equal(login.status,200);
  const data=(await login.json()).data;
  assert.ok(typeof data.accessToken==='string'&&data.accessToken.length>0);
  assert.ok(!Object.hasOwn(data,'refreshToken'));
  assert.match(login.headers.get('set-cookie')||'',/HttpOnly/i);
  assert.match(login.headers.get('set-cookie')||'',/SameSite=Strict/i);
  console.log('D13 default demo PASS: restricted Core, three readiness endpoints, real registration/OTP/Mailpit/verify/login');
}catch{console.error('D13 default demo failed at '+stage);process.exitCode=1}
