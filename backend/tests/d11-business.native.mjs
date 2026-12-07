import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { createBusinessNotificationAdapters, loadCoreNotificationClient } from '../src/modules/notification/business-notification.js';
import { createIssuedTicketDispatcher, loadIssuedTicketPayload } from '../src/modules/notification/issued-ticket-delivery.js';
import { createTicketQrCredential, createTicketManualCredential } from '../src/modules/ticket/ticket.crypto.js';

test('optional config is disabled only if every setting is absent',()=>{
  assert.equal(loadCoreNotificationClient({}),null);
  assert.throws(()=>loadCoreNotificationClient({D11_NOTIFICATION_URL:'http://notification-service:3002'}),/Incomplete/);
  const pair=generateKeyPairSync('ed25519');
  const env={D11_NOTIFICATION_URL:'http://notification-service:3002',D11_INTERNAL_API_KEY:'a'.repeat(32),D11_INTERNAL_HMAC_SECRET:'b'.repeat(32),D12_CORE_PRIVATE_KEY:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')};
  assert.equal(typeof loadCoreNotificationClient(env).sendTicket,'function');
  assert.throws(()=>loadCoreNotificationClient({...env,D11_INTERNAL_HMAC_SECRET:env.D11_INTERNAL_API_KEY}));
});
test('Auth, D06 and C10 adapters use actual source IDs, expiry, sanitized DTO and request ID',async()=>{
  const calls=[],client=Object.fromEntries(['sendVerification','sendTicket','sendCancellation'].map(k=>[k,async(p,o)=>{calls.push({k,p,o});return {accepted:true}}]));
  const a=createBusinessNotificationAdapters(client),eventId=randomUUID(),requestId=randomUUID(),expiresAt=new Date(Date.now()+600000),email='qa@example.invalid';
  await a.sendVerificationCode({email,code:'012345',expiresAt,eventId},{requestId});
  await a.ticketLookupMailer({requestId}).sendOtp({to:email,code:'067890',expiresAt,lookupId:eventId});
  await a.cancellationNotifier({requestId}).sendCancellation({intentId:eventId,email,referenceCode:'QA-ref',movieTitle:'QA',refundAmountVnd:85000,cancelledAt:expiresAt,ignored:'private'});
  assert.deepEqual(calls.map(c=>c.o),Array(3).fill({eventId,requestId}));
  assert.deepEqual(calls[0].p,{email,verificationCode:'012345',expiresAt:expiresAt.toISOString(),purpose:'registration'});
  assert.equal(calls[1].p.purpose,'ticket-lookup');
  assert.deepEqual(calls[2].p,{email,referenceCode:'QA-ref',movieTitle:'QA',refundAmountVnd:85000,cancelledAt:expiresAt.toISOString()});
  await assert.rejects(a.sendVerificationCode({email,code:'012345',expiresAt}));
  await assert.rejects(a.cancellationNotifier().sendCancellation({email,cancelledAt:expiresAt}));
  assert.equal(calls.length,3);
});
test('issued ticket delivery never regenerates credentials and refuses stale/partial batch',async()=>{
  const issued={ticketId:randomUUID(),bookingSeatId:randomUUID(),status:'valid',newlyIssued:true,...createTicketQrCredential(),...createTicketManualCredential()};
  const row={ticketId:issued.ticketId,bookingSeatId:issued.bookingSeatId,status:'valid',qrHash:issued.qrTokenHash,manualHash:issued.manualCodeHash,row:'A',number:1,referenceCode:'QA',movieTitle:'QA',cinemaName:'QA',roomName:'QA',startsAt:new Date(),userId:null,guestEmail:'qa@example.invalid'};
  const query={join(){return this},leftJoin(){return this},where(){return this},select(){return this},orderBy(){return [row]}};
  const db=()=>query;
  const payload=await loadIssuedTicketPayload(db,randomUUID(),[issued]);
  assert.equal(payload.tickets[0].qrCodePayload,issued.qrCode);
  assert.equal(payload.tickets[0].manualCode,issued.manualCode);
  assert.equal(await loadIssuedTicketPayload(db,randomUUID(),[{...issued,newlyIssued:false}]),null);
  row.qrHash='stale';assert.equal(await loadIssuedTicketPayload(db,randomUUID(),[issued]),null);
  row.qrHash=issued.qrTokenHash;
  const events=[];let release;
  const dispatcher=createIssuedTicketDispatcher({sendTicket:()=>new Promise(ok=>{release=ok})},{limit:1,logger:{info:v=>events.push(v.event)}});
  const input={database:db,bookingId:randomUUID(),tickets:[issued],eventId:randomUUID(),requestId:randomUUID()};
  assert.equal(dispatcher.submit(input),true);
  assert.equal(dispatcher.submit(input),false);
  const drain=dispatcher.drain();await new Promise(ok=>setImmediate(ok));release();await drain;
  assert.equal(dispatcher.submit(input),false);
  assert.ok(events.includes('ticket_email_accepted'));
});
