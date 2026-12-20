import 'dotenv/config';
import knex from 'knex';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { createNotificationApp } from './notification-app.js';
import { createNotificationWorkTracker, createNotificationShutdown, createNotificationLifecycle } from './modules/notification/notification-work.js';
import { drainNotificationServer, readNotificationRateLimit } from './modules/notification/notification-runtime.js';
import { loadNotificationVerifier } from './security/service-token.js';
import { createDeliveryTransport } from './modules/notification/delivery-transport.js';
import { createNotificationReceiptStore, validNotificationSecret } from './modules/notification/notification-receipts.js';
import { createSecurityLogger, safeErrorMetadata } from './config/security-logger.js';

import {readNotificationRuntimeRole,verifyRestrictedRuntime} from './config/db-runtime-role.js';
import {assertAuthRuntimeBoundary} from './config/d12-auth-runtime.js';
import {readResetOrigin} from './modules/notification/delivery-templates.js';

const logger=createSecurityLogger(undefined,'cinema-notification');
let database,transport,server;
const work=createNotificationWorkTracker();
const shutdown=createNotificationShutdown({
  getServer:()=>server,work,getTransport:()=>transport,getDatabase:()=>database,
  drainServer:drainNotificationServer,logger,
});
async function start(isStopping){
  const env=process.env;
  const rateLimitPerMinute=readNotificationRateLimit(env);
  let url;try{url=new URL(env.NOTIFICATION_DATABASE_URL)}catch{throw new Error('Invalid notification database configuration')}
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['/cinema_notification','/cinema_notification_test'].includes(url.pathname)||env.NOTIFICATION_DATABASE_URL===env.DATABASE_URL)throw new Error('Invalid notification database configuration');
  const previousSecret=env.D11_PREVIOUS_RECEIPT_SECRET||undefined;
  const secrets=[env.D11_INTERNAL_API_KEY,env.D11_INTERNAL_HMAC_SECRET,env.D11_RECEIPT_SECRET];
  if(previousSecret!==undefined)secrets.push(previousSecret);
  if(secrets.some(x=>!validNotificationSecret(x))||new Set(secrets).size!==secrets.length)throw new Error('Invalid notification secret configuration');
  const identity=loadNotificationVerifier(env);
  if(env.D12_CORE_PRIVATE_KEY||env.D12_PAYMENT_PRIVATE_KEY||env.DATABASE_URL)throw new Error('Notification must not receive Core/Payment database or signing credentials');
  const port=Number(env.PORT??3002);if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid notification port');
  const runtimeRole=readNotificationRuntimeRole(env);
  assertAuthRuntimeBoundary('notification-service',env);
  if((runtimeRole||env.NODE_ENV==='production')&&(!env.FRONTEND_ORIGIN||readResetOrigin(env.FRONTEND_ORIGIN,{production:env.NODE_ENV==='production'})!==env.FRONTEND_ORIGIN))throw new Error('Exact Notification frontend origin required');
  database=knex({client:'pg',connection:{connectionString:env.NOTIFICATION_DATABASE_URL,statement_timeout:5000,...(runtimeRole?{application_name:runtimeRole}:{})},acquireConnectionTimeout:10000,pool:{min:0,max:4,...(runtimeRole?{afterCreate:(connection,done)=>{verifyRestrictedRuntime(connection,runtimeRole,5000).then(()=>done(null,connection),error=>done(error,connection))}}:{})},log:{warn:()=>logger.warn({event:'notification_db_warning'}),error:()=>logger.error({event:'notification_db_error'}),debug:()=>{},deprecate:()=>{}}});
  const store=createNotificationReceiptStore(database,secrets[2],{previousSecret});
  transport=createDeliveryTransport(env,nodemailer.createTransport);
  await store.ping();
  if(isStopping())return;
  await transport.verify();
  if(isStopping())return;
  const app=createNotificationApp({identity,apiKey:secrets[0],hmacSecret:secrets[1],store,transport,toPng:QRCode.toBuffer,resetOrigin:env.FRONTEND_ORIGIN,rateLimitPerMinute,logger,work});
  server=app.listen(port, process.env.D10_CLOUD_BIND_LOOPBACK === '1' ? '127.0.0.1' : '0.0.0.0',()=>logger.info({event:'notification_started',port}));
  server.requestTimeout=30000;server.headersTimeout=10000;
  server.on('error',async error=>{logger.error({event:'notification_startup_failed',...safeErrorMetadata(error)});await lifecycle.stop().catch(()=>{});process.exitCode=1});
}
const lifecycle=createNotificationLifecycle({start,shutdown});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{void lifecycle.stop().catch(()=>{logger.error({event:'notification_shutdown_failed'});process.exitCode=1})});
lifecycle.run().catch(async error=>{logger.error({event:'notification_startup_failed',...safeErrorMetadata(error)});await lifecycle.stop().catch(()=>{});process.exitCode=1});
