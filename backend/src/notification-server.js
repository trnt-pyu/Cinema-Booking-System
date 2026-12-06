import 'dotenv/config';
import knex from 'knex';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { createNotificationApp } from './notification-app.js';
import { drainNotificationServer, readNotificationRateLimit } from './modules/notification/notification-runtime.js';
import { loadNotificationVerifier } from './security/service-token.js';
import { createDeliveryTransport } from './modules/notification/delivery-transport.js';
import { createNotificationReceiptStore, validNotificationSecret } from './modules/notification/notification-receipts.js';
import { createSecurityLogger, safeErrorMetadata } from './config/security-logger.js';

const logger=createSecurityLogger(undefined,'cinema-notification');
let database,transport,server,shutdownPromise;
function shutdown(){
  if(!shutdownPromise)shutdownPromise=(async()=>{
    try{
      if(server){
        const result=await drainNotificationServer(server);
        if(result.forced)logger.warn({event:'notification_shutdown_grace_exceeded'});
      }
    }finally{
      try{transport?.close()}catch{logger.error({event:'notification_shutdown_failed'})}
      await database?.destroy();
    }
  })();
  return shutdownPromise;
}
async function start(){
  const env=process.env;
  const rateLimitPerMinute=readNotificationRateLimit(env);
  let url;try{url=new URL(env.NOTIFICATION_DATABASE_URL)}catch{throw new Error('Invalid notification database configuration')}
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['/cinema_notification','/cinema_notification_test'].includes(url.pathname)||env.NOTIFICATION_DATABASE_URL===env.DATABASE_URL)throw new Error('Invalid notification database configuration');
  const secrets=[env.D11_INTERNAL_API_KEY,env.D11_INTERNAL_HMAC_SECRET,env.D11_RECEIPT_SECRET];
  if(secrets.some(x=>!validNotificationSecret(x))||new Set(secrets).size!==3)throw new Error('Invalid notification secret configuration');
  const identity=loadNotificationVerifier(env);
  if(env.D12_CORE_PRIVATE_KEY||env.D12_PAYMENT_PRIVATE_KEY||env.DATABASE_URL)throw new Error('Notification must not receive Core/Payment database or signing credentials');
  const port=Number(env.PORT??3002);if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid notification port');
  database=knex({client:'pg',connection:{connectionString:env.NOTIFICATION_DATABASE_URL,statement_timeout:5000},pool:{min:0,max:4},log:{warn:()=>logger.warn({event:'notification_db_warning'}),error:()=>logger.error({event:'notification_db_error'}),debug:()=>{},deprecate:()=>{}}});
  const store=createNotificationReceiptStore(database,secrets[2]);
  transport=createDeliveryTransport(env,nodemailer.createTransport);
  await store.ping();await transport.verify();
  const app=createNotificationApp({identity,apiKey:secrets[0],hmacSecret:secrets[1],store,transport,toPng:QRCode.toBuffer,rateLimitPerMinute,logger});
  server=app.listen(port,'0.0.0.0',()=>logger.info({event:'notification_started',port}));
  server.requestTimeout=30000;server.headersTimeout=10000;
  server.on('error',async error=>{logger.error({event:'notification_startup_failed',...safeErrorMetadata(error)});await shutdown().catch(()=>{});process.exitCode=1});
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{void shutdown().catch(()=>{process.exitCode=1})});
}
start().catch(async error=>{logger.error({event:'notification_startup_failed',...safeErrorMetadata(error)});await shutdown().catch(()=>{});process.exitCode=1});
