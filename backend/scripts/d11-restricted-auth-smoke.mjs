// Only run in the fresh, isolated restricted Compose CI project. No public Auth
// caller or real account is exercised; these are the Role D sender contracts.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {createBusinessNotificationAdapters,loadCoreNotificationClient} from '../src/modules/notification/business-notification.js';
const env=process.env;
if(env.D11_RESTRICTED_AUTH_QA!=='1'||env.NODE_ENV!=='development'||env.D12_RUNTIME_ROLE!=='d12_core_runtime'||env.D11_NOTIFICATION_URL!=='http://notification-service:3002')throw Error('Isolated restricted Auth adapter smoke only');
const adapters=createBusinessNotificationAdapters(loadCoreNotificationClient());
const email='d11-restricted-auth-'+randomUUID()+'@example.invalid';
const token=randomBytes(32).toString('base64url'),code='047129';
const expiry=new Date(Date.now()+300000);
const verification={email,code,expiresAt:expiry,eventId:randomUUID()};
const reset={email,token,expiresAt:expiry,eventId:randomUUID()};
const notice={email,eventId:randomUUID()};
for(const [send,payload] of [[adapters.sendVerificationCode,verification],[adapters.sendPasswordReset,reset],[adapters.sendAccountExistsNotice,notice]]){
  assert.deepEqual(await send(payload),{accepted:true});
  assert.deepEqual(await send(payload),{accepted:true});
  await assert.rejects(send({...payload,email:'d11-conflict@example.invalid'}),e=>e.code==='IDEMPOTENCY_CONFLICT');
}
const mailbox='http://mailpit:8025/api/v1/';
async function get(path){
  const response=await fetch(mailbox+path,{redirect:'error',signal:AbortSignal.timeout(5000)});
  assert.ok(response.ok,'Mailpit request failed');return response.json();
}
let rows=[];
for(let i=0;i<20;i++){
  rows=((await get('messages')).messages??[]).filter(r=>r.To?.some(x=>x.Address===email));
  if(rows.length>=3)break;await sleep(250);
}
assert.equal(rows.length,3,'one message per distinct event');
const messages=await Promise.all(rows.map(r=>get('message/'+encodeURIComponent(r.ID))));
assert.ok(messages.some(m=>m.Text.includes(code)),'verification mail missing');
assert.ok(messages.some(m=>m.Text.includes(env.FRONTEND_ORIGIN+'/reset-password#token='+token)),'reset mail missing or origin mismatch');
assert.ok(messages.some(m=>m.Subject?.startsWith('Email này đã có tài khoản')||m.Text.includes('email đã có tài khoản')),'account exists mail missing');
assert.ok(!((await get('messages')).messages??[]).some(r=>r.To?.some(x=>x.Address==='d11-conflict@example.invalid')),'conflicting event produced mail');
console.log('D11 restricted Auth adapters PASS: three real emails, exact replay and conflicting event denied; public Auth caller not exercised');
