// Local-only synthetic SMTP test; never accepts external hosts or real recipient input.
import assert from 'node:assert/strict';
import http from 'node:http';
import { Buffer } from 'node:buffer';
import { setTimeout as sleep } from 'node:timers/promises';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { createDeliveryTransport } from '../src/modules/notification/delivery-transport.js';
import { renderVerification, renderTicket, renderCancellation } from '../src/modules/notification/delivery-templates.js';
const [smtpPort, apiPort] = process.argv.slice(2).map(Number);
for (const port of [smtpPort, apiPort]) assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid local smoke port');
function get(path, binary = false) {
  return new Promise((resolve,reject)=>{
    const req=http.get({hostname:'127.0.0.1',port:apiPort,path,agent:false,headers:{Connection:'close'},signal:AbortSignal.timeout(5000)},res=>{
      const chunks=[]; let size=0;
      res.on('data',b=>{size+=b.length;if(size>2*1024*1024){res.destroy(new Error('Mailpit response too large'));return;}chunks.push(b)});
      res.on('error',reject);res.on('aborted',()=>reject(new Error('Mailpit response aborted')));
      res.on('end',()=>{if(res.statusCode!==200)return reject(new Error('Mailpit HTTP status not 200'));resolve(binary ? Buffer.concat(chunks) : Buffer.concat(chunks).toString('utf8'))});
    });req.on('error',reject);
  });
}
async function list(){const v=JSON.parse(await get('/api/v1/messages'));if(v.messages===null&&v.messages_count===0)return [];assert(Array.isArray(v.messages),'Unexpected Mailpit API shape');return v.messages;}
async function waitFor(predicate){for(let i=0;i<30;i++){try{const messages=await list();if(predicate(messages))return messages;}catch{/* bounded readiness poll, never resend mail */}await sleep(1000)}throw new Error('Mailpit readiness or message inventory deadline exceeded');}
const email='D11-Fixture@Example.invalid';
const when=new Date(Date.now()+15*60*1000).toISOString();
const transport=createDeliveryTransport({NODE_ENV:'test',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtpPort),SMTP_FROM:'d11-sandbox@example.invalid',SMTP_SECURE:'false'},nodemailer.createTransport);
let stage='readiness';
const assertSafe=(ok,label)=>{stage=label;if(!ok)throw new Error('Mailpit assertion failed')};
try {
  await waitFor(()=>true);assertSafe((await list()).length===0,'empty isolated mailbox');await transport.verify();
  const msgs=[renderVerification({email,verificationCode:'012345',expiresAt:when}),renderVerification({email,verificationCode:'067890',expiresAt:when,purpose:'ticket-lookup'}),await renderTicket({email,referenceCode:'D11-FIXTURE',tickets:[{movieTitle:'<script>fixture</script>',cinemaName:'Sandbox',roomName:'Room 1',startsAt:when,seatLabel:'A1',status:'valid',qrCode:'d11-synthetic-qr',manualCode:'d11-synthetic-manual'}]},{toPng:(...args)=>QRCode.toBuffer(...args)}),renderCancellation({email,referenceCode:'D11-FIXTURE',movieTitle:'<script>fixture</script>',refundAmountVnd:255000,cancelledAt:when})];
  for(const [i,m] of msgs.entries()){stage=`SMTP send ${i+1}`;await transport.send(m);}
  stage='mailbox inventory';
  const received=await waitFor(x=>x.length===4);
  for(const [i,m] of msgs.entries()){
    const found=received.filter(x=>x.Subject===m.subject);
    assertSafe(found.length===1,`message ${i+1} unique subject`);
    const row=found[0];assertSafe(Array.isArray(row.To)&&row.To.length===1&&typeof row.To[0].Address==='string'&&row.To[0].Address.toLowerCase()===email.toLowerCase(),`message ${i+1} recipient`);
    assertSafe(typeof row.ID==='string'&&/^[A-Za-z0-9_-]+$/.test(row.ID),`message ${i+1} id`);
    stage=`message ${i+1} detail`;const detail=JSON.parse(await get(`/api/v1/message/${encodeURIComponent(row.ID)}`));
    const text=detail.Text,html=detail.HTML;
    assertSafe(typeof text==='string'&&typeof html==='string',`message ${i+1} parts`);
    const needle=['012345','067890','d11-synthetic-manual','255.000 VND'][i];
    assertSafe(text.includes(needle),`message ${i+1} expected content`);
    assertSafe(!html.includes('<script>fixture</script>'),`message ${i+1} escaped html`);
    if(i===2){const attachments=[...(detail.Attachments??[]),...(detail.Inline??[])];const part=attachments.find(a=>a.ContentType==='image/png'&&a.FileName==='ticket-1.png');assertSafe(part&&typeof part.PartID==='string', 'ticket QR MIME attachment');const bytes=await get(`/api/v1/message/${encodeURIComponent(row.ID)}/part/${encodeURIComponent(part.PartID)}`,true);assertSafe(bytes.equals(m.attachments[0].content), 'ticket QR PNG bytes preserved');assertSafe(html.includes('cid:ticket-1@cinema-booking.local'), 'ticket QR inline reference');}
  }
  console.log('D11_MAILPIT_PASS: 4 synthetic SMTP messages; mixed-case recipient, OTP, lookup OTP, QR attachment and cancellation template checked.');
} catch {console.error(`D11 Mailpit smoke failed at ${stage}; no message content or provider error printed.`);process.exitCode=1;} finally {transport.close();}
