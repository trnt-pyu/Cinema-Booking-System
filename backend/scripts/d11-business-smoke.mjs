// Disposable Compose integration only. No fixture values, OTPs, QR, raw errors or bodies in logs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import knex from 'knex';
import { createCorePaymentClient } from '../src/modules/payment/core-client.js';
import { loadServiceIdentity } from '../src/security/service-token.js';
import { hashTicketManualCode } from '../src/modules/ticket/ticket.crypto.js';

const mode=process.argv[2], url=new URL(process.env.DATABASE_URL || 'http://invalid');
const hostFixture=process.env.D12_RESTRICTED_COMPOSE_QA==='1';
const hostCore=hostFixture?new URL(process.env.CORE_SERVICE_URL):null;
const hostAllowed=hostFixture&&process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'&&
  url.hostname==='127.0.0.1'&&url.username==='d12_bootstrap'&&url.port&&
  hostCore.protocol==='http:'&&hostCore.hostname==='127.0.0.1'&&hostCore.port&&
  hostCore.pathname==='/'&&!hostCore.username&&!hostCore.password&&!hostCore.search&&!hostCore.hash&&mode==='payment';
if(process.env.D11_QA_ONLY!=='1'||process.env.NODE_ENV!=='development'||url.pathname!=='/cinema_dev'||url.search||url.hash||
  (hostFixture?!hostAllowed:url.hostname!=='db')||!['payment','mailbox','outage'].includes(mode))throw new Error('Isolated D11 Compose CI only');
const db=knex({client:'pg',connection:process.env.DATABASE_URL,pool:{min:0,max:2}});
const check=(v,label)=>assert.ok(v,label);
const address=kind=>'d11-business-'+kind+'@example.invalid';
const insertId=async(trx,table,row)=>(await trx(table).insert(row).returning('id'))[0].id;
async function fixture(kind,paymentStatus='succeeded'){
  return db.transaction(async trx=>{
    const cinemaId=await insertId(trx,'cinemas',{name:'D11 QA '+randomUUID(),address:'Sandbox'});
    const roomId=await insertId(trx,'rooms',{cinema_id:cinemaId,name:'D11 QA room'});
    const movieId=await insertId(trx,'movies',{title:'D11 <QA> movie',duration_minutes:100});
    const showtimeId=await insertId(trx,'showtimes',{movie_id:movieId,room_id:roomId,starts_at:new Date(Date.now()+86400000),ends_at:new Date(Date.now()+92400000),status:'on_sale'});
    const userId=kind==='customer'?await insertId(trx,'users',{email:address(kind),password_hash:'qa-fixture-not-a-login-credential',role:'customer',email_verified:true}):null;
    const referenceCode='D11BUS-'+kind+'-'+randomUUID();
    const bookingId=await insertId(trx,'bookings',{showtime_id:showtimeId,user_id:userId,guest_email:userId?null:address(kind),reference_code:referenceCode,status:'pending',total_amount_vnd:85000});
    const seatId=await insertId(trx,'seats',{room_id:roomId,row_label:'A',seat_number:1});
    const showtimeSeatId=await insertId(trx,'showtime_seats',{showtime_id:showtimeId,seat_id:seatId,status:'held',held_by_booking_id:bookingId,hold_expires_at:new Date(Date.now()+600000)});
    await insertId(trx,'booking_seats',{booking_id:bookingId,showtime_seat_id:showtimeSeatId,unit_price_vnd:85000});
    const providerReference='D11-SIM-'+randomUUID(),paidAt=paymentStatus==='succeeded'?new Date().toISOString():null;
    const paymentId=await insertId(trx,'payments',{booking_id:bookingId,amount_vnd:85000,status:paymentStatus,provider_reference:providerReference,paid_at:paidAt});
    return {bookingId,referenceCode,paymentId,eventId:paymentId,providerReference,status:paymentStatus,amountVnd:85000,paidAt,showtimeSeatId};
  });
}
async function confirm(kind,paymentStatus){
  const f=await fixture(kind,paymentStatus);
  const client=createCorePaymentClient({serviceIdentity:loadServiceIdentity('payment-service'),logger:{info(){}}});
  const payload={bookingId:f.bookingId,paymentId:f.paymentId,eventId:f.eventId,providerReference:f.providerReference,status:f.status,amountVnd:f.amountVnd,paidAt:f.paidAt};
  const {showtimeSeatId}=f;
  const first=await client.confirmPayment(payload);
  check(first.status===(f.status==='succeeded'?'confirmed':'cancelled'),'callback outcome');
  check(!JSON.stringify(first).match(/qrCode|manualCode|deliveryTickets|ctk_v1_|ctm_v1_/),'no raw credentials in callback response');
  const duplicate=await client.confirmPayment(payload);
  check(duplicate.duplicate===true,'exact payment replay');
  const booking=await db('bookings').where({id:f.bookingId}).first('status');
  const tickets=await db('tickets').where({booking_id:f.bookingId});
  const seat=await db('showtime_seats').where({id:showtimeSeatId}).first('status');
  check(booking.status===first.status&&tickets.length===(f.status==='succeeded'?1:0)&&seat.status===(f.status==='succeeded'?'sold':'available'),'committed booking/ticket/seat state');
}
async function mailbox(){
  const r=await fetch('http://mailpit:8025/api/v1/messages',{signal:AbortSignal.timeout(5000)});
  check(r.ok,'mailbox available');return (await r.json()).messages??[];
}
const matches=(rows,kind,subject)=>rows.filter(r=>r.To?.length===1&&r.To[0].Address===address(kind)&&r.Subject.startsWith(subject));
async function waitFor(kind,subject,count){
  for(let i=0;i<40;i++){
    const rows=matches(await mailbox(),kind,subject);
    if(rows.length>=count){check(rows.length===count,'unexpected duplicate');return rows;}
    await sleep(250);
  }
  throw new Error('Expected email missing');
}
async function detail(id){
  const r=await fetch('http://mailpit:8025/api/v1/message/'+encodeURIComponent(id),{signal:AbortSignal.timeout(5000)});
  check(r.ok,'email detail');return r.json();
}
async function bookingFor(kind){
  return db('bookings as b').leftJoin('users as u','u.id','b.user_id').whereRaw('COALESCE(u.email,b.guest_email) = ?',[address(kind)]).first('b.id','b.reference_code');
}
async function ticketFor(bookingId){return db('tickets').where({booking_id:bookingId}).first('id','manual_code_hash','qr_token_hash','status')}
async function verifyTicketMail(row,bookingId){
  const d=await detail(row.ID),ticket=await ticketFor(bookingId);
  check(d.Text.includes('D11 <QA> movie')&&d.HTML.includes('D11 &lt;QA&gt; movie')&&!d.HTML.includes('D11 <QA> movie'),'authoritative escaped metadata');
  check([...(d.Attachments??[]),...(d.Inline??[])].some(a=>a.ContentType==='image/png'&&a.FileName==='ticket-1.png'),'QR PNG');
  const manual=d.Text.match(/ctm_v1_[0-9a-f]{32}/)?.[0];
  check(!!manual&&hashTicketManualCode(manual)===ticket.manual_code_hash&&!d.Text.includes('ctk_v1_'),'actual persisted manual credential, no raw QR in text');
}
async function post(path,body){
  return fetch('http://127.0.0.1:3000/api/v1/tickets/lookup/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(35000)});
}
let stage='fixture';
try{
  if(mode==='payment'){
    await confirm('guest','succeeded');await confirm('customer','succeeded');await confirm('failed','failed');
    console.log('D11 business callback PASS: guest/customer confirmed, failed payment cancelled, exact replays, no credentials in response');
  }else if(mode==='outage'){
    await confirm('outage','succeeded');
    console.log('D11 unavailable receiver PASS: confirmed booking and issued ticket survive SMTP/receiver outage');
  }else{
    stage='issued emails';
    for(const kind of ['guest','customer']){
      const booking=await bookingFor(kind),rows=await waitFor(kind,'Vé điện tử',1);
      await verifyTicketMail(rows[0],booking.id);
    }
    check(matches(await mailbox(),'failed','Vé điện tử').length===0,'no failed-payment email');
    stage='lookup';
    const booking=await bookingFor('guest'),old=await ticketFor(booking.id);
    const unknown=await post('request',{referenceCode:booking.reference_code,email:'d11-unmatched@example.invalid'});
    check(unknown.status===202,'unmatched generic response');
    const start=await post('request',{referenceCode:booking.reference_code,email:address('guest')});
    check(start.status===202,'lookup request');
    const {data}=await start.json();
    const otpRows=await waitFor('guest','Mã xác minh tra cứu vé',1);
    const otp=(await detail(otpRows[0].ID)).Text.match(/Mã xác minh của bạn:\s*(\d{6})/)?.[1];
    check(!!otp,'real OTP email');
    const verified=await post('verify',{lookupId:data.lookupId,code:otp});
    check(verified.status===200,'lookup verify');
    const result=(await verified.json()).data;
    check(result.emailSent===true&&result.tickets.length===1&&result.tickets[0].qrDataUrl.startsWith('data:image/png;base64,')&&!('qrCode' in result.tickets[0]),'authorized response');
    const fresh=await ticketFor(booking.id);
    check(fresh.qr_token_hash!==old.qr_token_hash&&fresh.manual_code_hash!==old.manual_code_hash,'credential rotation');
    const emails=await waitFor('guest','Vé điện tử',2);
    // Mailpit returns newest first; find the email whose actual manual credential matches the rotated ticket.
    let rotated=false;
    for(const row of emails){const d=await detail(row.ID),manual=d.Text.match(/ctm_v1_[0-9a-f]{32}/)?.[0];if(manual&&hashTicketManualCode(manual)===fresh.manual_code_hash){await verifyTicketMail(row,booking.id);rotated=true;}}
    check(rotated,'rotated QR email');
    check((await post('verify',{lookupId:data.lookupId,code:otp})).status===400,'OTP cannot be replayed');
    await sleep(300);
    const all=await mailbox();
    check(matches(all,'guest','Vé điện tử').length===2&&matches(all,'customer','Vé điện tử').length===1&&matches(all,'guest','Mã xác minh tra cứu vé').length===1&&!all.some(r=>r.To?.some(t=>t.Address==='d11-unmatched@example.invalid')),'exact mailbox counts');
    console.log('D11 real business mail PASS: guest/customer issuance, escaped QR mail, no failed/duplicate delivery, D06 OTP and rotation through REST');
  }
}catch{console.error('D11 business smoke failed: '+stage);process.exitCode=1}
finally{await db.destroy()}
