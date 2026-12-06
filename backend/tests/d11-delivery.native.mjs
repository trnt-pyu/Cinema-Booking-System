import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createTicketQrCredential, createTicketManualCredential, hashTicketQr, hashTicketManualCode } from '../src/modules/ticket/ticket.crypto.js';
import { renderVerification, renderTicket, renderCancellation, singleEmail } from '../src/modules/notification/delivery-templates.js';
import { readDeliveryConfig, createDeliveryTransport, NotificationDeliveryError } from '../src/modules/notification/delivery-transport.js';
const email='qa@example.invalid', expiresAt='2026-12-06T05:00:00Z';
const verification={email,verificationCode:'012345',expiresAt};
const ticket={ticketId:'fixture',movieTitle:'<script>alert(1)</script>',cinemaName:'Cinema & Co',roomName:'Room "A"',startsAt:expiresAt,seatLabel:'A1',status:'valid',qrCode:'synthetic-qr-only',manualCode:'synthetic-manual'};
const booking={email,referenceCode:'BK-TEST',tickets:[ticket]};
const cancellation={email,referenceCode:'BK-TEST',movieTitle:ticket.movieTitle,refundAmountVnd:255000,cancelledAt:expiresAt};
const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const config={SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_FROM:'sandbox@example.invalid',SMTP_SECURE:'false',NODE_ENV:'test'};
test('registration OTP preserves leading zero and uses expiry',()=>{const m=renderVerification(verification);assert.match(m.text,/012345/);assert.match(m.text,/12:00/);assert.equal(m.to,email);assert.equal(m.attachments.length,0)});
test('lookup uses distinct subject and original expiration',()=>assert.match(renderVerification({...verification,purpose:'ticket-lookup'}).subject,/tra cứu vé/));
test('reject malformed OTP',()=>{for(const v of ['12345','1234567','<b>1</b>',123456])assert.throws(()=>renderVerification({...verification,verificationCode:v}))});
test('reject multiple or header-injected recipients',()=>{for(const v of ['a@b.invalid,c@d.invalid','a@b.invalid\r\nBcc: x@y.invalid','Name <a@b.invalid>','a@b.invalid; c@d.invalid'])assert.throws(()=>singleEmail(v))});
test('reject date without timezone and unknown purpose',()=>{assert.throws(()=>renderVerification({...verification,expiresAt:'2026-12-06T12:00:00'}));assert.throws(()=>renderVerification({...verification,purpose:'other'}))});
test('ticket uses supplied QR, escapes markup, preserves manual code',async()=>{let calls=[];const m=await renderTicket(booking,{toPng:async(...args)=>{calls.push(args);return png}});assert.equal(calls[0][0],ticket.qrCode);assert.equal(m.attachments.length,1);assert.equal(m.attachments[0].content,png);assert.match(m.html,/cid:ticket-1@cinema-booking.local/);assert.match(m.html,/&lt;script&gt;/);assert.match(m.html,/Cinema &amp; Co/);assert.doesNotMatch(m.html,/<script>/);assert.match(m.text,/synthetic-manual/);assert.doesNotMatch(m.text,/synthetic-qr-only/)});
test('used and cancelled tickets never render QR',async()=>{const m=await renderTicket({...booking,tickets:['used','cancelled'].map(status=>({...ticket,status,qrCode:null,manualCode:null}))},{toPng:()=>assert.fail('must not render QR')});assert.equal(m.attachments.length,0);assert.match(m.text,/Vé đã sử dụng/);assert.match(m.text,/Vé đã hủy/)});
test('reject credentials on cancelled/used ticket and missing valid QR',async()=>{for(const status of ['used','cancelled'])await assert.rejects(renderTicket({...booking,tickets:[{...ticket,status}]},{toPng:()=>assert.fail()}));await assert.rejects(renderTicket({...booking,tickets:[{...ticket,qrCode:null}]},{toPng:()=>assert.fail()}))});
test('validate every ticket before rendering and enforce bounds',async()=>{await assert.rejects(renderTicket({...booking,tickets:[ticket,{...ticket,seatLabel:''}]},{toPng:()=>assert.fail()}));for(const tickets of [[],Array(21).fill(ticket)])await assert.rejects(renderTicket({...booking,tickets},{toPng:()=>assert.fail()}))});
test('reject invalid QR output and subject injection',async()=>{await assert.rejects(renderTicket(booking,{toPng:async()=>Buffer.from('not png')}));await assert.rejects(renderTicket({...booking,referenceCode:'a\r\nBcc: x@y.invalid'},{toPng:()=>assert.fail()}))});
test('cancellation escapes markup and uses VND',()=>{const m=renderCancellation(cancellation);assert.match(m.text,/255\.000 VND/);assert.match(m.html,/&lt;script&gt;/);assert.doesNotMatch(m.html,/<script>/);assert.equal(m.attachments.length,0)});
test('reject invalid refund amounts',()=>{for(const v of [-1,1.5,NaN,Number.MAX_SAFE_INTEGER+1,'100'])assert.throws(()=>renderCancellation({...cancellation,refundAmountVnd:v}))});
test('configuration validates missing values and auth pair without printing value',()=>{for(const extra of [{SMTP_HOST:''},{SMTP_PORT:'0'},{SMTP_PORT:'1e3'},{SMTP_SECURE:'yes'},{SMTP_FROM:'wrong'},{SMTP_PASS:'sentinel'}])assert.throws(()=>readDeliveryConfig({...config,...extra}),e=>e.message.startsWith('Invalid notification configuration:')&&!e.message.includes('sentinel'))});
test('production requires TLS with certificate verification',()=>{const c=readDeliveryConfig({...config,NODE_ENV:'production'});assert.equal(c.options.requireTLS,true);assert.equal(c.options.tls.rejectUnauthorized,true);assert.equal(c.options.logger,false);assert.equal(c.options.debug,false);assert.equal(c.options.disableFileAccess,true);assert.equal(c.options.disableUrlAccess,true)});
test('SMTP acceptance returns metadata only, explicit single-recipient envelope',async()=>{let got;const t=createDeliveryTransport(config,()=>({verify:async()=>true,sendMail:async m=>{got=m;return {accepted:[email],rejected:[],response:'sensitive'}},close(){}}));await t.verify();assert.deepEqual(await t.send(renderVerification(verification)),{accepted:true});assert.deepEqual(got.envelope,{from:config.SMTP_FROM,to:[email]});assert.equal(got.disableFileAccess,true);assert.equal(got.disableUrlAccess,true);t.close()});
test('transport rejects unknown outcomes and sanitizes provider errors',async()=>{for(const sendMail of [async()=>{throw new Error('SMTP secret sentinel')},async()=>({accepted:[]}),async()=>({accepted:[email,'other@example.invalid']}),async()=>({accepted:[email],rejected:['other@example.invalid']})]){const t=createDeliveryTransport(config,()=>({sendMail}));await assert.rejects(t.send(renderVerification(verification)),e=>e instanceof NotificationDeliveryError&&!e.message.includes('sentinel'))}});
test('transport does not retry on ambiguous SMTP result',async()=>{let calls=0;const t=createDeliveryTransport(config,()=>({sendMail:async()=>{calls++;throw new Error('lost response')}}));await assert.rejects(t.send(renderVerification(verification)));assert.equal(calls,1)});
test('SMTP verify errors and construction errors are sanitized',async()=>{const t=createDeliveryTransport(config,()=>({verify:async()=>{throw new Error('secret sentinel')}}));await assert.rejects(t.verify(),e=>!e.message.includes('sentinel'));assert.throws(()=>createDeliveryTransport(config,()=>{throw new Error('secret sentinel')}),e=>!e.message.includes('sentinel'))});
test('QR provider error never exposes its original diagnostic',async()=>{await assert.rejects(renderTicket(booking,{toPng:async()=>{throw new Error('secret sentinel')}}),e=>e.message==='Notification QR rendering failed')});
test('reject control characters inside email even if no CRLF',()=>{assert.throws(()=>singleEmail('a\u0000@b.invalid'));assert.throws(()=>singleEmail('a@b.invalid\u007f'))});

test('PostgreSQL Date presentation matches timezone-aware ISO for all templates', async () => {
  const date = new Date(expiresAt);
  assert.deepEqual(renderVerification({...verification, expiresAt:date}), renderVerification(verification));
  assert.deepEqual(renderCancellation({...cancellation, cancelledAt:date}), renderCancellation(cancellation));
  const original = await renderTicket(booking,{toPng:async()=>png});
  const converted = await renderTicket({...booking,tickets:[{...ticket,startsAt:date}]},{toPng:async()=>png});
  assert.deepEqual(converted,original);
  assert.throws(()=>renderVerification({...verification,expiresAt:new Date(NaN)}));
});
test('SMTP acknowledgement comparison is case-insensitive without rewriting envelope', async () => {
  const to='Mixed.Case@Example.invalid';
  let envelope;
  const transport=createDeliveryTransport(config,()=>({sendMail:async m=>{envelope=m.envelope;return {accepted:[to.toLowerCase()],rejected:[]}}}));
  assert.deepEqual(await transport.send(renderVerification({...verification,email:to})),{accepted:true});
  assert.deepEqual(envelope.to,[to]);
});
test('SMTP acknowledgement still rejects different or nonstring recipients', async () => {
  for(const accepted of [['different@example.invalid'],[null],[{address:email}]]){
    const transport=createDeliveryTransport(config,()=>({sendMail:async()=>({accepted,rejected:[]})}));
    await assert.rejects(transport.send(renderVerification(verification)),NotificationDeliveryError);
  }
});
test('SMTP credentials reject control characters without leaking values', () => {
  for(const value of ['sentinel\r\n','sentinel\u0000','sentinel\u007f','sentinel\u0085']){
    for(const extra of [{SMTP_USER:value,SMTP_PASS:'synthetic'},{SMTP_USER:'synthetic',SMTP_PASS:value}]){
      assert.throws(()=>readDeliveryConfig({...config,...extra}),e=>e.message==='Invalid notification configuration: SMTP_USER/SMTP_PASS');
    }
  }
});
test('transport refuses injected or invalid subject before SMTP', async () => {
  const transport=createDeliveryTransport(config,()=>({sendMail:()=>assert.fail('SMTP must not be called')}));
  for(const subject of ['test\r\nBcc: x@y.invalid','test\u0000','test\u007f','test\u0085',' ',null,'x'.repeat(257)]){
    await assert.rejects(transport.send({...renderVerification(verification),subject}),{message:'Invalid notification subject'});
  }
});
test('real Core-generated QR and manual credentials preserved for valid ticket only', async () => {
  const q=createTicketQrCredential(), manual=createTicketManualCredential();
  let count=0;
  const m=await renderTicket({...booking,tickets:[
    {...ticket,qrCode:q.qrCode,manualCode:manual.manualCode,startsAt:new Date(expiresAt)},
    {...ticket,seatLabel:'A2',status:'used',qrCode:null,manualCode:null},
    {...ticket,seatLabel:'A3',status:'cancelled',qrCode:null,manualCode:null},
  ]},{toPng:async value=>{count++;assert.ok(hashTicketQr(value)===q.qrTokenHash,'QR credential unchanged');return png}});
  assert.equal(count,1);
  assert.equal(m.attachments.length,1);
  assert.ok(hashTicketManualCode(manual.manualCode)===manual.manualCodeHash);
  assert.ok(m.text.includes(manual.manualCode),'manual credential unchanged');
  assert.ok(!m.text.includes(q.qrCode),'raw QR must not be in text');
  assert.match(m.text,/Vé đã sử dụng/);
  assert.match(m.text,/Vé đã hủy/);
});
