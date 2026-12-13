import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Buffer } from 'node:buffer';
import { TextDecoder } from 'node:util';
import { requireInternalApiKey, verifySignedEvent, InternalSecurityError } from './security/internal-security.js';
import { requireServiceToken } from './security/service-token.middleware.js';
import { verifyRequestCorrelation, isLocalRequestId } from './security/request-correlation.js';
import { createSecurityLogger, requestLogging, setVerifiedParentRequestId } from './config/security-logger.js';
import { createRateLimiter } from './middleware/api-hardening.js';
import { readNotificationRateLimit, validateNotificationRateLimit } from './modules/notification/notification-runtime.js';
import { readResetOrigin } from './modules/notification/delivery-templates.js';
import { notificationContracts, renderNotification } from './modules/notification/notification-contract.js';
import { validNotificationSecret } from './modules/notification/notification-receipts.js';
import { createNotificationWorkTracker } from './modules/notification/notification-work.js';

const sendError=(res,status,code)=>res.status(status).json({error:{code,message:'Notification request could not be completed.',details:null}});
function sendRateLimitError(req,res){
  const reset=req.rateLimit?.resetTime?.getTime();
  const seconds=Number.isFinite(reset)?Math.min(60,Math.max(1,Math.ceil((reset-Date.now())/1000))):60;
  res.set('Retry-After',String(seconds));
  return sendError(res,429,'RATE_LIMITED');
}
export function createNotificationApp({identity,apiKey,hmacSecret,store,transport,toPng,resetOrigin,rateLimitPerMinute=readNotificationRateLimit(),logger=createSecurityLogger(undefined,'cinema-notification'),work=createNotificationWorkTracker()}={}){
  if(typeof identity?.verify!=='function'||!validNotificationSecret(apiKey)||!validNotificationSecret(hmacSecret)
    ||apiKey===hmacSecret||typeof store?.reserve!=='function'||typeof store?.finish!=='function'
    ||typeof store?.ping!=='function'||typeof transport?.send!=='function'||typeof toPng!=='function')throw new Error('Invalid notification service configuration');
  const frontendOrigin=readResetOrigin(resetOrigin,{production:process.env.NODE_ENV==='production'});
  const expiryInvalid=(kind,data,now=Date.now())=>{
    const limit=kind==='verification'?905000:kind==='passwordReset'?1805000:null;
    return limit!==null&&(Date.parse(data.expiresAt)<=now||Date.parse(data.expiresAt)>now+limit);
  };
  const app=express();
  app.disable('x-powered-by');
  app.locals.serviceIdentity=identity;
  app.locals.notificationWork=work;
  app.use(requestLogging(logger));
  app.use(helmet());
  app.use((_req,res,next)=>{res.set('Cache-Control','no-store');next()});
  // A fixed service-wide bucket bounds unauthenticated work without allocating a key per attacker IP.
  // Keep the established per-IP authenticated quota below; readiness has its own budget.
  const quota=validateNotificationRateLimit(rateLimitPerMinute);
  const ingressLimiter=rateLimit({windowMs:60000,limit:quota*10,keyGenerator:()=> 'notification-ingress',
    standardHeaders:false,legacyHeaders:false,handler:sendRateLimitError});
  const readinessLimiter=rateLimit({windowMs:60000,limit:600,keyGenerator:()=> 'notification-readiness',
    standardHeaders:false,legacyHeaders:false,handler:sendRateLimitError});
  app.get('/api/v1/health',(_req,res)=>res.json({status:'ok'}));
  app.get('/api/v1/ready',readinessLimiter,(_req,res)=>{const task=work.run(async()=>{try{await store.ping();res.json({status:'ready'})}catch{sendError(res,503,'NOTIFICATION_UNAVAILABLE')}});return task ?? sendError(res,503,'NOTIFICATION_UNAVAILABLE')});
  const limiter=createRateLimiter({limit:quota,windowMs:60000});
  const raw=express.raw({type:'application/json',limit:'100kb',inflate:false});
  function read(req,res,next){
    if(!/^application\/json(?:\s*;.*)?$/i.test(req.get('Content-Type')||'')||(req.get('Content-Encoding')||'identity').toLowerCase()!=='identity')return sendError(res,415,'UNSUPPORTED_MEDIA_TYPE');
    return raw(req,res,error=>error?sendError(res,error.type==='entity.too.large'?413:400,error.type==='entity.too.large'?'PAYLOAD_TOO_LARGE':'INVALID_REQUEST_BODY'):next());
  }
  for(const [kind,contract] of Object.entries(notificationContracts)){
    app.post(contract.path,ingressLimiter,requireInternalApiKey(apiKey),limiter,read,requireServiceToken(contract.scope),(req,res)=>{
      const task=work.run(async()=>{
      let event;
      try{
        if(!Buffer.isBuffer(req.body)||req.originalUrl!==contract.path)return sendError(res,400,'INVALID_REQUEST_BODY');
        event=verifySignedEvent({secret:hmacSecret,source:req.get('X-Internal-Source'),eventId:req.get('X-Internal-Event-Id'),timestamp:req.get('X-Internal-Timestamp'),signature:req.get('X-Internal-Signature'),method:'POST',path:contract.path,rawBody:req.body});
        if(event.source!=='core-service')return sendError(res,401,'INVALID_INTERNAL_SOURCE');
        if(!isLocalRequestId(event.eventId))return sendError(res,400,'VALIDATION_ERROR');
        const parent=verifyRequestCorrelation(hmacSecret,req.get('X-Internal-Signature'),req.get('X-Request-Id'),req.get('X-Internal-Request-Id-Proof'));
        if(!parent)return sendError(res,401,'INVALID_SIGNATURE');
        setVerifiedParentRequestId(req,parent);
      }catch(e){return sendError(res,e instanceof InternalSecurityError?e.status:503,e instanceof InternalSecurityError?e.code:'INTERNAL_AUTH_UNAVAILABLE')}
      let data;
      try{const parsed=contract.schema.safeParse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(req.body)));if(!parsed.success)return sendError(res,400,'VALIDATION_ERROR');data=parsed.data}
      catch{return sendError(res,400,'INVALID_JSON')}
      if(kind==='passwordReset'&&!frontendOrigin)return sendError(res,503,'NOTIFICATION_UNAVAILABLE');
      if(expiryInvalid(kind,data))return sendError(res,400,'VALIDATION_ERROR');
      // Validate/render before reserving. No untrusted body, secret or exception is logged.
      let message;
      try{message=await renderNotification(kind,data,toPng,{resetOrigin:frontendOrigin})}catch{return sendError(res,400,'VALIDATION_ERROR')}
      try{
        const state=await store.reserve(event);
        if(state==='conflict')return sendError(res,409,'IDEMPOTENCY_CONFLICT');
        if(state==='sent')return res.status(202).json({accepted:true});
        if(state!=='new')return sendError(res,503,'NOTIFICATION_DELIVERY_UNCONFIRMED');
        // Once reserved, a crash/timeout is ambiguous; do not retry automatically.
        if(expiryInvalid(kind,data)){
          await store.finish(event,'unknown');
          return sendError(res,400,'VALIDATION_ERROR');
        }
        try{await transport.send(message)}catch{
          await store.finish(event,'unknown').catch(()=>{});
          req.log.warn({event:'notification_delivery_unconfirmed',kind});
          return sendError(res,503,'NOTIFICATION_DELIVERY_UNCONFIRMED');
        }
        await store.finish(event,'sent');
        req.log.info({event:'notification_smtp_accepted',kind});
        return res.status(202).json({accepted:true});
      }catch{return sendError(res,503,'NOTIFICATION_DELIVERY_UNCONFIRMED')}
      });
      return task ?? sendError(res,503,'NOTIFICATION_UNAVAILABLE');
    });
  }
  app.use((_req,res)=>sendError(res,404,'NOT_FOUND'));
  app.use((_error,_req,res,_next)=>sendError(res,500,'INTERNAL_SERVER_ERROR'));
  return app;
}
