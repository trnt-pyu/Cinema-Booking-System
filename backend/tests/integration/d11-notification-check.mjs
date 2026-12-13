import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, randomUUID, randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { verifySignedEvent } from '../../src/security/internal-security.js';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { Writable } from 'node:stream';
import knex from 'knex';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { createNotificationApp } from '../../src/notification-app.js';
import { createNotificationShutdown } from '../../src/modules/notification/notification-work.js';
import { drainNotificationServer } from '../../src/modules/notification/notification-runtime.js';
import { createNotificationSender, createNotificationVerifier, createServiceIdentity, SERVICE_SCOPES, SERVICE_TOKEN_HEADER } from '../../src/security/service-token.js';
import { createNotificationReceiptStore } from '../../src/modules/notification/notification-receipts.js';
import { createBusinessNotificationAdapters } from '../../src/modules/notification/business-notification.js';
import { createNotificationClient } from '../../src/modules/notification/notification-client.js';
import { createDeliveryTransport } from '../../src/modules/notification/delivery-transport.js';
import { createTicketQrCredential, createTicketManualCredential } from '../../src/modules/ticket/ticket.crypto.js';
import { signInternalRequest } from '../../src/modules/payment/internal-signing.js';
import { signRequestCorrelation } from '../../src/security/request-correlation.js';
import { createSecurityLogger } from '../../src/config/security-logger.js';

const secret=()=>randomBytes(32).toString('hex');
const apiKey=secret(),hmacSecret=secret(),receiptSecret=secret();
const core=generateKeyPairSync('ed25519'),payment=generateKeyPairSync('ed25519');
const identity=createNotificationVerifier(core.publicKey),sender=createNotificationSender(core.privateKey);
const wrongSender=createServiceIdentity({service:'core-service',privateKey:core.privateKey,peerPublicKey:payment.publicKey});
const S=SERVICE_SCOPES, path='/internal/v1/notifications/send-verification';
const email='D11-Integration@Example.invalid',otp='012345';
const date=()=>new Date(Date.now()+5*60*1000).toISOString();
const data=()=>({email,verificationCode:otp,expiresAt:date()});
const safe=(condition,label)=>assert.ok(condition,label);
async function start(app){
  const server=app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
  return {server,origin:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})};
}
async function signed(origin,body,{eventId=randomUUID(),token=sender.issue(S.notificationVerification),timestamp=Math.floor(Date.now()/1000).toString(),mutate,headers={}}={}){
  const requestId=randomUUID(),signature=signInternalRequest({body,eventId,timestamp,method:'POST',path,source:'core-service'},hmacSecret);
  const response=await fetch(origin+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{'Content-Type':'application/json','X-Internal-Api-Key':apiKey,[SERVICE_TOKEN_HEADER]:token,'X-Internal-Source':'core-service','X-Internal-Event-Id':eventId,'X-Internal-Timestamp':timestamp,'X-Internal-Signature':signature,'X-Request-Id':requestId,'X-Internal-Request-Id-Proof':signRequestCorrelation(hmacSecret,signature,requestId),...headers},body:mutate??body});
  const result=await response.json();
  return {status:response.status,code:result.error?.code,cache:response.headers.get('cache-control')};
}
test('Notification identity only accepts Core -> Notification scopes',()=>{
  for(const scope of [S.notificationVerification,S.notificationTicket,S.notificationCancellation,S.notificationPasswordReset,S.notificationAccountExists]){
    assert.deepEqual(identity.verify(sender.issue(scope),scope),{issuer:'core-service',audience:'notification-service',scope});
  }
  assert.throws(()=>sender.issue(S.refund));
  assert.throws(()=>wrongSender.issue(S.notificationVerification));
  assert.throws(()=>createNotificationVerifier(core.privateKey));
  assert.equal(identity.issue,undefined);
});
test('D11 actual HTTP, PostgreSQL receipts and Mailpit delivery',{timeout:120000},async t=>{
  const url=process.env.TEST_NOTIFICATION_DATABASE_URL;
  const smtpPort=Number(process.env.MAILPIT_SMTP_PORT),httpPort=Number(process.env.MAILPIT_HTTP_PORT);
  safe(url&&new URL(url).hostname==='127.0.0.1'&&new URL(url).pathname==='/cinema_notification_test','isolated notification test database required');
  for(const port of [smtpPort,httpPort])safe(Number.isInteger(port)&&port>0&&port<=65535,'isolated Mailpit port required');
  const db=knex({client:'pg',connection:{connectionString:url,statement_timeout:5000},pool:{min:0,max:4}});
  t.after(()=>db.destroy());
  await db.raw(await readFile(new URL('../../../deploy/notification/init.sql',import.meta.url),'utf8'));
  const store=createNotificationReceiptStore(db,receiptSecret);
  const transport=createDeliveryTransport({NODE_ENV:'test',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtpPort),SMTP_FROM:'sandbox@example.invalid',SMTP_SECURE:'false'},nodemailer.createTransport);
  t.after(()=>transport.close());
  let logs='';
  const logger=createSecurityLogger(new Writable({write(chunk,_enc,done){logs+=chunk.toString();done()}}),'cinema-notification');
  async function mailbox(){
    const res=await fetch('http://127.0.0.1:'+httpPort+'/api/v1/messages',{signal:AbortSignal.timeout(3000)});
    if(!res.ok)throw new Error('Mailpit unavailable');
    return (await res.json()).messages??[];
  }
  let ready=false;
  for(let i=0;i<25;i++){try{safe((await mailbox()).length===0,'isolated mailbox empty');await transport.verify();ready=true;break}catch{await sleep(1000)}}
  safe(ready,'Mailpit readiness');
  const makeApp=(adapter=transport,rateLimitPerMinute=600)=>createNotificationApp({identity,apiKey,hmacSecret,store,transport:adapter,toPng:QRCode.toBuffer,logger,rateLimitPerMinute});
  let runtime=await start(makeApp());t.after(()=>runtime.close());
  const body=JSON.stringify(data());
  await t.test('unauthorized, wrong scope/audience, expiry, HMAC, raw bytes and correlation are rejected',async()=>{
    for(const [opts,status,code] of [
      [{headers:{'X-Internal-Api-Key':'wrong'}},401,'UNAUTHORIZED'],
      [{token:''},401,'INVALID_SERVICE_TOKEN'],
      [{token:sender.issue(S.notificationTicket)},401,'INVALID_SERVICE_TOKEN'],
      [{token:wrongSender.issue(S.refund)},401,'INVALID_SERVICE_TOKEN'],
      [{token:sender.issue(S.notificationVerification,{now:Math.floor(Date.now()/1000)-120})},401,'INVALID_SERVICE_TOKEN'],
      [{headers:{'X-Internal-Signature':'0'.repeat(64)}},401,'INVALID_SIGNATURE'],
      [{timestamp:String(Math.floor(Date.now()/1000)-301)},401,'INVALID_SIGNATURE'],
      [{mutate:body+' '},401,'INVALID_SIGNATURE'],
      [{headers:{'X-Internal-Request-Id-Proof':'0'.repeat(64)}},401,'INVALID_SIGNATURE'],
      [{eventId:'not-a-uuid'},400,'VALIDATION_ERROR'],
    ])assert.deepEqual(await signed(runtime.origin,body,opts),{status,code,cache:'no-store'});
    assert.equal((await signed(runtime.origin,'{')).status,400);
    assert.equal((await signed(runtime.origin,JSON.stringify({...data(),verificationCode:'bad'}))).status,400);
    assert.equal((await signed(runtime.origin,JSON.stringify({...data(),expiresAt:new Date(Date.now()-1000).toISOString()}))).status,400);
    assert.equal(Number((await db('notification_receipts').count('* as n'))[0].n),0);
  });
  await t.test('aggregate quota is configurable and shared across operations',async()=>{
    const limited=await start(makeApp(transport,2));
    try{
      const c=createNotificationClient({baseUrl:limited.origin,apiKey,hmacSecret,identity:sender});
      const expired={...data(),expiresAt:new Date(Date.now()-1000).toISOString()};
      const bad={code:'NOTIFICATION_VALIDATION_ERROR',status:400};
      await assert.rejects(c.sendVerification(expired,{eventId:randomUUID()}),bad);
      await assert.rejects(c.sendVerification(expired,{eventId:randomUUID()}),bad);
      const cancellation={email,referenceCode:'D11-LIMIT',movieTitle:'Sandbox',refundAmountVnd:10000,cancelledAt:new Date().toISOString()};
      await assert.rejects(c.sendCancellation(cancellation,{eventId:randomUUID()}),{code:'NOTIFICATION_RATE_LIMITED',status:429});
      assert.equal(Number((await db('notification_receipts').count('* as n'))[0].n),0);
      assert.equal((await mailbox()).length,0);
    }finally{await limited.close()}
  });
  await t.test('pre-auth ingress cap rejects invalid credentials before expensive work',async()=>{
    const limited=await start(makeApp(transport,1));
    try{
      for(let i=0;i<10;i++)assert.equal((await signed(limited.origin,body,{headers:{'X-Internal-Api-Key':'wrong'}})).status,401);
      const blocked=await fetch(limited.origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-Internal-Api-Key':'wrong'},body,signal:AbortSignal.timeout(3000)});
      assert.equal(blocked.status,429);assert.equal(blocked.headers.get('cache-control'),'no-store');
      const retry=Number(blocked.headers.get('retry-after'));
      assert.ok(Number.isInteger(retry)&&retry>=1&&retry<=60,'bounded Retry-After');
      assert.equal((await blocked.json()).error.code,'RATE_LIMITED');
      assert.equal((await fetch(limited.origin+'/api/v1/ready')).status,200);
      assert.equal(Number((await db('notification_receipts').count('* as n'))[0].n),0);
      assert.equal((await mailbox()).length,0);
    }finally{await limited.close()}
  });
  let client=createNotificationClient({baseUrl:runtime.origin,apiKey,hmacSecret,identity:sender});
  const eventId=randomUUID(),payload=data();
  await t.test('concurrent exact replay and conflict persist one receipt',async()=>{
    const attempts=await Promise.allSettled([client.sendVerification(payload,{eventId}),client.sendVerification(payload,{eventId})]);
    safe(attempts.some(x=>x.status==='fulfilled'),'one SMTP acceptance');
    await client.sendVerification(payload,{eventId});
    const conflict=await signed(runtime.origin,JSON.stringify({...payload,verificationCode:'999999',purpose:'registration'}),{eventId});
    assert.equal(conflict.status,409);
    await assert.rejects(client.sendVerification({...payload,verificationCode:'999999'},{eventId}),{code:'IDEMPOTENCY_CONFLICT',status:409});
    const rows=await db('notification_receipts').where({event_id:eventId});
    safe(rows.length===1&&rows[0].status==='sent','exactly one sent receipt');
    safe(!JSON.stringify(rows).includes(otp)&&!JSON.stringify(rows).includes(email),'receipt stores no OTP or email');
  });
  await t.test('restart, four actual emails and valid-only QR attachment',async()=>{
    await runtime.close();runtime=await start(makeApp());
    client=createNotificationClient({baseUrl:runtime.origin,apiKey,hmacSecret,identity:sender});
    await client.sendVerification(payload,{eventId});
    await client.sendVerification({...data(),verificationCode:'067890',purpose:'ticket-lookup'},{eventId:randomUUID()});
    const qr=createTicketQrCredential().qrCode,manual=createTicketManualCredential().manualCode;
    const ticket={email,referenceCode:'D11-INTEGRATION',movieTitle:'<script>fixture</script>',cinemaName:'Sandbox',roomName:'Room 1',startsAt:date(),tickets:[{ticketId:randomUUID(),seatLabel:'A1',status:'valid',qrCodePayload:qr,manualCode:manual},{ticketId:randomUUID(),seatLabel:'A2',status:'used'},{ticketId:randomUUID(),seatLabel:'A3',status:'cancelled'}]};
    await assert.rejects(client.sendTicket({...ticket,tickets:[{...ticket.tickets[0],status:'used'}]},{eventId:randomUUID()}),{code:'NOTIFICATION_VALIDATION_ERROR'});
    await client.sendTicket(ticket,{eventId:randomUUID()});
    await client.sendCancellation({email,referenceCode:'D11-INTEGRATION',movieTitle:'<script>fixture</script>',refundAmountVnd:255000,cancelledAt:new Date().toISOString()},{eventId:randomUUID()});
    let messages=[];for(let i=0;i<25;i++){messages=await mailbox();if(messages.length>=4)break;await sleep(500)}
    assert.equal(messages.length,4);
    let ticketSeen=false;
    for(const row of messages){
      safe(row.To?.length===1&&row.To[0].Address.toLowerCase()===email.toLowerCase(),'single synthetic recipient');
      const detail=await (await fetch('http://127.0.0.1:'+httpPort+'/api/v1/message/'+encodeURIComponent(row.ID),{signal:AbortSignal.timeout(5000)})).json();
      safe(!detail.HTML.includes('<script>fixture</script>'),'escaped email html');
      if(row.Subject.startsWith('Vé điện tử')){
        ticketSeen=true;
        safe(detail.Text.includes(manual)&&!detail.Text.includes(qr),'Core manual and QR presentation');
        safe([...(detail.Attachments??[]),...(detail.Inline??[])].some(x=>x.ContentType==='image/png'&&x.FileName==='ticket-1.png'),'QR attachment');
        safe(detail.Text.includes('Vé đã sử dụng')&&detail.Text.includes('Vé đã hủy'),'nonvalid tickets');
      }
    }
    safe(ticketSeen,'ticket email received');
    safe(!logs.includes(qr)&&!logs.includes(manual),'no ticket credentials in logs');
  });
  await t.test('ambiguous SMTP outcome never resends',async()=>{
    let attempts=0;const ambiguous=await start(makeApp({async send(){attempts++;throw new Error('synthetic ambiguous SMTP outcome')}}));
    try{
      const c=createNotificationClient({baseUrl:ambiguous.origin,apiKey,hmacSecret,identity:sender});
      const id=randomUUID(),p=data();
      for(let i=0;i<2;i++)await assert.rejects(c.sendVerification(p,{eventId:id}),{message:'NOTIFICATION_DELIVERY_UNCONFIRMED'});
      assert.equal(attempts,1);
      assert.equal((await db('notification_receipts').where({event_id:id}).first()).status,'unknown');
      await assert.rejects(client.sendVerification(p,{eventId:id}),{message:'NOTIFICATION_DELIVERY_UNCONFIRMED'});
    }finally{await ambiguous.close()}
    assert.equal((await mailbox()).length,4);
    safe(![apiKey,hmacSecret,receiptSecret,otp,email].some(v=>logs.includes(v)),'no sensitive log values');
    safe(logs.includes('parentReqId'),'authenticated correlation');
  });
  await t.test('receipt key transition preserves replay, conflict and ambiguity without rewriting rows',async()=>{
    const rotatedSecret=secret();
    assert.throws(()=>createNotificationReceiptStore(db,receiptSecret,{previousSecret:receiptSecret}));
    const rotated=createNotificationReceiptStore(db,rotatedSecret,{previousSecret:receiptSecret});
    const oldEvent={source:'core-service',eventId:randomUUID(),fingerprint:secret()};
    const ambiguousEvent={source:'core-service',eventId:randomUUID(),fingerprint:secret()};
    assert.equal(await store.reserve(oldEvent),'new');await store.finish(oldEvent,'sent');
    assert.equal(await store.reserve(ambiguousEvent),'new');await store.finish(ambiguousEvent,'unknown');
    const before=await db('notification_receipts').where({event_id:oldEvent.eventId}).first();
    assert.equal(await rotated.reserve(oldEvent),'sent');
    assert.equal(await rotated.reserve({...oldEvent,fingerprint:secret()}),'conflict');
    assert.equal(await rotated.reserve(ambiguousEvent),'unknown');
    const after=await db('notification_receipts').where({event_id:oldEvent.eventId}).first();
    safe(before.fingerprint===after.fingerprint,'old receipt digest preserved');
    const newEvent={source:'core-service',eventId:randomUUID(),fingerprint:secret()};
    assert.equal(await rotated.reserve(newEvent),'new');await rotated.finish(newEvent,'sent');
    assert.equal(await rotated.reserve(newEvent),'sent');
    assert.equal(await store.reserve(newEvent),'conflict');
    assert.equal((await mailbox()).length,4);
  });
  await t.test('persisted processing receipt after restart is quarantined, including previous-key replay',async()=>{
    const id=randomUUID(),body=JSON.stringify(data()),timestamp=Math.floor(Date.now()/1000).toString();
    const signature=signInternalRequest({body,eventId:id,timestamp,method:'POST',path,source:'core-service'},hmacSecret);
    const event=verifySignedEvent({secret:hmacSecret,source:'core-service',eventId:id,timestamp,signature,method:'POST',path,rawBody:Buffer.from(body)});
    // Model a process that reserved successfully but disappeared before settlement.
    assert.equal(await store.reserve(event),'new');
    const before=await db('notification_receipts').where({event_id:id}).first();
    assert.equal(before.status,'processing');
    const rotated=createNotificationReceiptStore(db,secret(),{previousSecret:receiptSecret});
    let sends=0;
    const restarted=await start(createNotificationApp({identity,apiKey,hmacSecret,store:rotated,
      transport:{async send(){sends++;return {accepted:true}}},toPng:QRCode.toBuffer,logger}));
    try{
      for(let attempt=0;attempt<2;attempt++){
        const response=await signed(restarted.origin,body,{eventId:id});
        assert.equal(response.status,503);assert.equal(response.code,'NOTIFICATION_DELIVERY_UNCONFIRMED');
      }
      assert.equal((await signed(restarted.origin,JSON.stringify({...JSON.parse(body),verificationCode:'999999'}),{eventId:id})).status,409);
      const after=await db('notification_receipts').where({event_id:id}).first();
      assert.equal(sends,0);assert.equal(after.status,'processing');
      assert.equal(after.fingerprint,before.fingerprint);
      assert.equal(after.updated_at.getTime(),before.updated_at.getTime());
      assert.equal((await mailbox()).length,4);
    }finally{await restarted.close()}
  });
  await t.test('forced HTTP disconnect drains admitted work before closing actual receipt pool',{timeout:15000},async()=>{
    const gate=Promise.withResolvers(),entered=Promise.withResolvers(),forced=Promise.withResolvers();
    const deliveryPool=knex({client:'pg',connection:{connectionString:url,statement_timeout:5000},pool:{min:0,max:2}});
    const app=createNotificationApp({identity,apiKey,hmacSecret,store:createNotificationReceiptStore(deliveryPool,receiptSecret),
      transport:{async send(){entered.resolve();await gate.promise;return {accepted:true}}},toPng:QRCode.toBuffer,logger});
    let running;
    try{running=await start(app)}catch(error){await deliveryPool.destroy();throw error}
    let destroyed=false;
    const shutdown=createNotificationShutdown({
      getServer:()=>running.server,work:app.locals.notificationWork,logger,
      getTransport:()=>({close(){}}),
      getDatabase:()=>({async destroy(){await deliveryPool.destroy();destroyed=true}}),
      drainServer:async server=>{try{const result=await drainNotificationServer(server,50);forced.resolve(result);return result}
        catch(error){forced.reject(error);throw error}},
    });
    const id=randomUUID(),payload=data();
    const pending=signed(running.origin,JSON.stringify(payload),{eventId:id}).then(()=> 'response',()=> 'disconnected');
    try{
      await Promise.race([entered.promise,pending.then(()=>{throw new Error('Handler was not admitted')})]);
      const draining=shutdown();
      void draining.catch(()=>{});
      assert.equal((await forced.promise).forced,true);
      assert.equal(await pending,'disconnected');
      assert.equal(destroyed,false);
      assert.equal((await db('notification_receipts').where({event_id:id}).first()).status,'processing');
      gate.resolve();await draining;
      assert.equal(destroyed,true);
      assert.equal((await db('notification_receipts').where({event_id:id}).first()).status,'sent');
      assert.equal((await mailbox()).length,4);
    }finally{gate.resolve();await shutdown()}
  });
  await t.test('Auth adapters: actual OTP, reset and account-exists email, strict DTO, expiry and replay',async()=>{
    const auth=await start(createNotificationApp({identity,apiKey,hmacSecret,store,transport,toPng:QRCode.toBuffer,logger,resetOrigin:'https://cinema.example.invalid'}));
    try{
      const senderClient=createNotificationClient({baseUrl:auth.origin,apiKey,hmacSecret,identity:sender});
      const adapters=createBusinessNotificationAdapters(senderClient);
      const resetToken=randomBytes(32).toString('base64url'),resetId=randomUUID(),noticeId=randomUUID(),otpId=randomUUID();
      const recipient='auth-sandbox@example.invalid',expiresAt=new Date(Date.now()+1800000);
      const reset={email:recipient,token:resetToken,expiresAt,eventId:resetId};
      await assert.rejects(adapters.sendPasswordReset({...reset,expiresAt:new Date(Date.now()-1000)}),{code:'NOTIFICATION_VALIDATION_ERROR'});
      await assert.rejects(adapters.sendPasswordReset({...reset,expiresAt:new Date(Date.now()+1900000)}),{code:'NOTIFICATION_VALIDATION_ERROR'});
      await assert.rejects(senderClient.sendPasswordReset({email:recipient,resetToken,expiresAt:expiresAt.toISOString(),url:'https://evil.example.invalid'},{eventId:resetId}),{code:'NOTIFICATION_VALIDATION_ERROR'});
      await assert.rejects(adapters.sendPasswordReset({...reset,token:'x'.repeat(43)}),{code:'NOTIFICATION_VALIDATION_ERROR'});
      await assert.rejects(adapters.sendAccountExistsNotice({email:recipient,eventId:'invalid'}),/Invalid persisted notification event ID/);
      await adapters.sendVerificationCode({email:recipient,code:'098765',expiresAt:new Date(Date.now()+600000),eventId:otpId});
      await adapters.sendPasswordReset(reset);await adapters.sendPasswordReset(reset);
      await adapters.sendAccountExistsNotice({email:recipient,eventId:noticeId});await adapters.sendAccountExistsNotice({email:recipient,eventId:noticeId});
      await assert.rejects(adapters.sendPasswordReset({...reset,token:randomBytes(32).toString('base64url')}),{code:'IDEMPOTENCY_CONFLICT'});
      await assert.rejects(adapters.sendAccountExistsNotice({email:'different@example.invalid',eventId:noticeId}),{code:'IDEMPOTENCY_CONFLICT'});
      await assert.rejects(adapters.sendAccountExistsNotice({email:recipient,eventId:resetId}),{code:'IDEMPOTENCY_CONFLICT'});
      const rows=await db('notification_receipts').whereIn('event_id',[resetId,noticeId,otpId]);
      safe(rows.length===3&&rows.every(r=>r.status==='sent'),'one receipt per Auth event');
      safe(!JSON.stringify(rows).includes(resetToken)&&!JSON.stringify(rows).includes(recipient)&&!logs.includes(resetToken)&&!logs.includes(recipient),'no Auth secrets in receipts/logs');
      let messages=[];for(let i=0;i<25;i++){messages=await mailbox();if(messages.length>=7)break;await sleep(200)}
      const own=messages.filter(m=>m.To?.[0]?.Address===recipient);
      safe(messages.length===7&&own.length===3,'one actual email for each Auth adapter');
      const resetMessage=own.find(m=>m.Subject.startsWith('Đặt lại mật khẩu'));
      safe(!!resetMessage,'reset mail received');
      const detail=await(await fetch('http://127.0.0.1:'+httpPort+'/api/v1/message/'+encodeURIComponent(resetMessage.ID),{signal:AbortSignal.timeout(5000)})).json();
      safe(detail.Text.includes('https://cinema.example.invalid/reset-password#token='+resetToken)&&!detail.Text.includes('?token='),'trusted reset origin and fragment token');
      const missing=await start(createNotificationApp({identity,apiKey,hmacSecret,store,transport,toPng:QRCode.toBuffer,logger}));
      try{
        const c=createNotificationClient({baseUrl:missing.origin,apiKey,hmacSecret,identity:sender});
        await assert.rejects(c.sendPasswordReset({email:recipient,resetToken,expiresAt:expiresAt.toISOString()},{eventId:randomUUID()}),{code:'NOTIFICATION_DELIVERY_UNCONFIRMED',status:503});
      }finally{await missing.close()}
      assert.throws(()=>createNotificationApp({identity,apiKey,hmacSecret,store,transport,toPng:QRCode.toBuffer,resetOrigin:'http://evil.example.invalid'}),/Invalid Notification frontend origin/);
      assert.equal((await mailbox()).length,7);
    }finally{await auth.close()}
  });
  await t.test('retire previous receipt key without deleting event tombstones or resending',async()=>{
    const next=secret(),newId=randomUUID(),oldId=randomUUID();
    const payload={email:'retirement@example.invalid',referenceCode:'D11-RETIRE',movieTitle:'Sandbox',refundAmountVnd:10000,cancelledAt:new Date().toISOString()};
    await client.sendCancellation(payload,{eventId:oldId});
    const before=await db('notification_receipts').where({event_id:oldId}).first();
    const overlap=await start(createNotificationApp({identity,apiKey,hmacSecret,store:createNotificationReceiptStore(db,next,{previousSecret:receiptSecret}),transport,toPng:QRCode.toBuffer,logger}));
    try{
      const c=createNotificationClient({baseUrl:overlap.origin,apiKey,hmacSecret,identity:sender});
      await c.sendCancellation(payload,{eventId:oldId});
      await c.sendCancellation(payload,{eventId:newId});
    }finally{await overlap.close()}
    const retired=await start(createNotificationApp({identity,apiKey,hmacSecret,store:createNotificationReceiptStore(db,next),transport,toPng:QRCode.toBuffer,logger}));
    try{
      const c=createNotificationClient({baseUrl:retired.origin,apiKey,hmacSecret,identity:sender});
      await assert.rejects(c.sendCancellation(payload,{eventId:oldId}),{code:'IDEMPOTENCY_CONFLICT',status:409});
      await assert.rejects(c.sendCancellation({...payload,refundAmountVnd:20000},{eventId:oldId}),{code:'IDEMPOTENCY_CONFLICT',status:409});
      await c.sendCancellation(payload,{eventId:newId});
      const after=await db('notification_receipts').where({event_id:oldId}).first();
      safe(before.fingerprint===after.fingerprint&&after.status==='sent'&&before.updated_at.getTime()===after.updated_at.getTime(),'retired event tombstone unchanged');
      let messages=[];for(let i=0;i<25;i++){messages=await mailbox();if(messages.length>=9)break;await sleep(200)}
      assert.equal(messages.length,9);
    }finally{await retired.close()}
  });
  console.log('D11 integration verified: actual HTTP + isolated PostgreSQL + Mailpit, nine synthetic emails, Auth adapters, receipt retirement and ambiguity checks');
});
