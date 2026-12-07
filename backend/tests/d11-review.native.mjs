import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { randomUUID, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createNotificationClient, NotificationClientError } from '../src/modules/notification/notification-client.js';
import { readNotificationRateLimit, validateNotificationRateLimit, drainNotificationServer } from '../src/modules/notification/notification-runtime.js';

const field='D11_INTERNAL_RATE_LIMIT_PER_MINUTE';
test('notification rate limit has a validated default and bounded overrides',()=>{
  assert.equal(readNotificationRateLimit({}),600);
  for(const n of [1,120,600,6000]){
    assert.equal(readNotificationRateLimit({[field]:String(n)}),n);
    assert.equal(validateNotificationRateLimit(n),n);
  }
  for(const value of ['', '0','6001','-1','1.5',' 10','1e3','010','10000',null,600]){
    assert.throws(()=>readNotificationRateLimit({[field]:value}),{message:'Invalid D11_INTERNAL_RATE_LIMIT_PER_MINUTE'});
  }
  for(const value of [0,6001,NaN,Infinity,1.5,'600',null]){
    assert.throws(()=>validateNotificationRateLimit(value),{message:'Invalid D11_INTERNAL_RATE_LIMIT_PER_MINUTE'});
  }
});

const options={baseUrl:'http://127.0.0.1:3002',apiKey:randomBytes(32).toString('hex'),hmacSecret:randomBytes(32).toString('hex'),identity:{issue:()=> 'synthetic-token-not-used-on-network'}};
const payload=()=>({email:'fixture@example.invalid',verificationCode:'012345',expiresAt:new Date(Date.now()+300000).toISOString()});
const event=()=>({eventId:randomUUID()});
const cases=[
  [400,'NOTIFICATION_VALIDATION_ERROR'],[401,'NOTIFICATION_AUTH_ERROR'],
  [403,'NOTIFICATION_AUTH_ERROR'],[409,'IDEMPOTENCY_CONFLICT'],
  [413,'NOTIFICATION_VALIDATION_ERROR'],[415,'NOTIFICATION_VALIDATION_ERROR'],
  [429,'NOTIFICATION_RATE_LIMITED'],[503,'NOTIFICATION_DELIVERY_UNCONFIRMED'],
  [500,'NOTIFICATION_DELIVERY_UNCONFIRMED'],[404,'NOTIFICATION_DELIVERY_UNCONFIRMED'],
  [200,'NOTIFICATION_DELIVERY_UNCONFIRMED'],
];
for(const [status,code] of cases)test('safe HTTP status mapping '+status,async()=>{
  let attempts=0,discarded=0,parsed=0;
  const client=createNotificationClient({...options,fetchImpl:async(_url,init)=>{
    attempts++;assert.equal(init.redirect,'error');
    return {status,body:{async cancel(){discarded++;throw new Error('untrusted upstream body')}},async json(){parsed++;throw new Error('untrusted response')}};
  }});
  await assert.rejects(client.sendVerification(payload(),event()),error=>{
    assert.ok(error instanceof NotificationClientError);
    assert.equal(error.code,code);
    assert.equal(error.message,code);
    assert.equal(error.status,status);
    assert.equal(error.cause,undefined);
    return true;
  });
  assert.deepEqual({attempts,discarded,parsed},{attempts:1,discarded:1,parsed:0});
});
test('local DTO and event validation fail before transport',async()=>{
  let calls=0;
  const client=createNotificationClient({...options,fetchImpl:async()=>{calls++}});
  await assert.rejects(client.sendVerification({},event()),{code:'NOTIFICATION_VALIDATION_ERROR'});
  await assert.rejects(client.sendVerification(payload(),{eventId:'invalid'}),{code:'NOTIFICATION_VALIDATION_ERROR'});
  assert.equal(calls,0);
});
test('network or malformed acceptance stays unconfirmed and never retries',async()=>{
  for(const fetchImpl of [
    async()=>{throw new Error('upstream diagnostic')},
    async()=>new Response('malformed',{status:202}),
    async()=>new Response(JSON.stringify({accepted:false}),{status:202}),
  ]){
    let calls=0;
    const client=createNotificationClient({...options,fetchImpl:async(...args)=>{calls++;return fetchImpl(...args)}});
    await assert.rejects(client.sendVerification(payload(),event()),{code:'NOTIFICATION_DELIVERY_UNCONFIRMED',message:'NOTIFICATION_DELIVERY_UNCONFIRMED'});
    assert.equal(calls,1);
  }
});
test('accepted response returns only the safe acknowledgement',async()=>{
  const client=createNotificationClient({...options,fetchImpl:async()=>new Response(JSON.stringify({accepted:true,unexpected:'upstream diagnostic'}),{status:202})});
  assert.deepEqual(await client.sendVerification(payload(),event()),{accepted:true});
});
async function listen(server){
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  return 'http://127.0.0.1:'+server.address().port;
}
function deferred(){
  let resolve;
  const promise=new Promise(r=>{resolve=r});
  return {promise,resolve};
}
test('graceful shutdown waits for a real in-flight HTTP response', {timeout:5000},async t=>{
  const entered=deferred(),release=deferred();
  const server=createServer(async(_req,res)=>{entered.resolve();await release.promise;res.end('completed')});
  const origin=await listen(server);
  t.after(()=>{release.resolve();server.closeAllConnections();server.close()});
  const response=fetch(origin,{signal:AbortSignal.timeout(4000)});
  await entered.promise;
  let finished=false;
  const drained=drainNotificationServer(server,2000).then(value=>{finished=true;return value});
  assert.equal(server.listening,false);
  await sleep(30);
  assert.equal(finished,false);
  release.resolve();
  assert.equal(await (await response).text(),'completed');
  assert.deepEqual(await drained,{forced:false});
});
test('grace deadline force-closes a stalled HTTP request', {timeout:5000},async t=>{
  const entered=deferred();
  const server=createServer(()=>{entered.resolve()});
  const origin=await listen(server);
  t.after(()=>{server.closeAllConnections();server.close()});
  const response=fetch(origin,{signal:AbortSignal.timeout(4000)});
  const rejected=assert.rejects(response);
  await entered.promise;
  assert.deepEqual(await drainNotificationServer(server,50),{forced:true});
  await rejected;
});
