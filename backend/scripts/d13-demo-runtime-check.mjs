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
