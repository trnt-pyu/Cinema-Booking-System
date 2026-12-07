// Executes inside the Core sandbox; no public exposure or real recipient.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createNotificationClient } from '../src/modules/notification/notification-client.js';
import { loadNotificationSender } from '../src/security/service-token.js';

const origin=process.env.D11_NOTIFICATION_URL;
if(origin!=='http://notification-service:3002'||process.env.NODE_ENV!=='development')throw new Error('D11 sandbox required');
const client=createNotificationClient({baseUrl:origin,apiKey:process.env.D11_INTERNAL_API_KEY,hmacSecret:process.env.D11_INTERNAL_HMAC_SECRET,identity:loadNotificationSender()});
const check=(value,label)=>assert.ok(value,label);
async function get(url){return fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)})}
async function mailbox(){
  const res=await get('http://mailpit:8025/api/v1/messages');
  check(res.ok,'Mailpit API');
  return (await res.json()).messages??[];
}
for(const path of ['/api/v1/health','/api/v1/ready'])check((await get(origin+path)).ok,'Notification health/readiness');
check((await get(origin+'/not-a-route')).status===404,'unknown route rejected');
const missing=await fetch(origin+'/internal/v1/notifications/send-verification',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)});
check(missing.status===401,'unauthorized request rejected');
check((await mailbox()).length===0,'isolated mailbox starts empty');
const eventId=randomUUID(),payload={email:'d11-compose@example.invalid',verificationCode:'047129',expiresAt:new Date(Date.now()+300000).toISOString()};
await client.sendVerification(payload,{eventId});
await client.sendVerification(payload,{eventId});
let rows=[];for(let i=0;i<20;i++){rows=await mailbox();if(rows.length>=1)break;await sleep(500)}
check(rows.length===1,'one email after exact replay');
check(rows[0].To?.length===1&&rows[0].To[0].Address==='d11-compose@example.invalid','synthetic recipient');
const detail=await (await get('http://mailpit:8025/api/v1/message/'+encodeURIComponent(rows[0].ID))).json();
check(detail.Text.includes(payload.verificationCode),'OTP delivered');
console.log('D11_COMPOSE_PASS: actual Core container client -> Notification process -> SMTP + durable receipt; exact replay, readiness and unauthorized request verified');
