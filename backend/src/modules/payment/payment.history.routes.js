import { Router,raw } from 'express';
import { rateLimit } from 'express-rate-limit';
import { TextDecoder } from 'node:util';
import { requireInternalApiKey,verifySignedEvent,InternalSecurityError } from '../../security/internal-security.js';
import { requireServiceToken } from '../../security/service-token.middleware.js';
import { SERVICE_SCOPES } from '../../security/service-token.js';
import { isLocalRequestId,verifyRequestCorrelation } from '../../security/request-correlation.js';
import { setVerifiedParentRequestId,logModuleError } from '../../config/security-logger.js';
import { paymentHistoryPath,paymentHistoryRequest,paymentHistoryResponse } from './payment-history-contract.js';

const fail=(res,status,code)=>res.status(status).json({error:{code,message:'Internal payment history request failed.',details:null}});
const json=raw({type:'application/json',limit:'8kb',inflate:false});
export function createPaymentHistoryRouter(options={}){
  const router=Router();
  const quota=rateLimit({windowMs:options.windowMs??60000,limit:options.limit??600,standardHeaders:'draft-6',legacyHeaders:false,
    handler:(_req,res)=>fail(res,429,'RATE_LIMITED')});
  router.post('/payments/booking-history',(_req,res,next)=>{res.set('Cache-Control','no-store');next()},quota,
    (req,res,next)=>requireInternalApiKey(req.app.locals.internalApiKey||process.env.INTERNAL_API_KEY)(req,res,next),
    requireServiceToken(SERVICE_SCOPES.paymentHistory),
    (req,res,next)=>{
      if(!/^application\/json(?:\s*;.*)?$/i.test(req.get('Content-Type')||'')||(req.get('Content-Encoding')||'identity').toLowerCase()!=='identity')
        return fail(res,415,'UNSUPPORTED_MEDIA_TYPE');
      return json(req,res,error=>error?fail(res,error.type==='entity.too.large'?413:400,'INVALID_REQUEST_BODY'):next());
    },async(req,res)=>{
      const secret=req.app.locals.internalHmacSecret||process.env.INTERNAL_HMAC_SECRET;
      try{
        if(!Buffer.isBuffer(req.body)||req.originalUrl!==paymentHistoryPath)return fail(res,400,'INVALID_REQUEST_BODY');
        const event=verifySignedEvent({secret,source:req.get('X-Internal-Source'),eventId:req.get('X-Internal-Event-Id'),
          timestamp:req.get('X-Internal-Timestamp'),signature:req.get('X-Internal-Signature'),method:'POST',path:paymentHistoryPath,rawBody:req.body});
        if(event.source!=='core-service'||!isLocalRequestId(event.eventId))return fail(res,401,'INVALID_INTERNAL_SOURCE');
        const parent=verifyRequestCorrelation(secret,req.get('X-Internal-Signature'),req.get('X-Request-Id'),req.get('X-Internal-Request-Id-Proof'));
        if(!parent)return fail(res,401,'INVALID_SIGNATURE');
        setVerifiedParentRequestId(req,parent);
      }catch(error){return fail(res,error instanceof InternalSecurityError?error.status:503,error instanceof InternalSecurityError?error.code:'INTERNAL_AUTH_UNAVAILABLE')}
      let parsed;
      try{parsed=paymentHistoryRequest.safeParse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(req.body)))}
      catch{return fail(res,400,'INVALID_JSON')}
      if(!parsed.success)return fail(res,400,'VALIDATION_ERROR');
      const db=req.app.locals.db;
      if(!db)return fail(res,503,'PAYMENT_UNAVAILABLE');
      try{
        // Read-only, bounded batch. Exact replay is another fresh read, never a
        // business mutation; no persistent event receipt or credential storage.
        const rows=await db('payments as p').distinctOn('p.booking_id')
          .leftJoin('payment_confirmation_outbox as o','o.payment_id','p.id')
          .whereIn('p.booking_id',parsed.data.bookingIds)
          .orderBy('p.booking_id').orderBy('p.created_at','desc').orderBy('p.id','desc')
          .select('p.booking_id','p.status','o.status as confirmation_status');
        const lookup=new Map(rows.map(r=>[r.booking_id,{status:r.status,confirmationStatus:r.confirmation_status}]));
        return res.json(paymentHistoryResponse.parse({data:parsed.data.bookingIds.map(bookingId=>({bookingId,payment:lookup.get(bookingId)??null}))}));
      }catch(error){logModuleError(req,'payment_history_failed');return fail(res,503,'PAYMENT_UNAVAILABLE')}
    });
  return router;
}
