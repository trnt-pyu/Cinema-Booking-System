import { randomUUID } from 'node:crypto';
import { SERVICE_TOKEN_HEADER } from '../../security/service-token.js';
import { signInternalRequest } from '../payment/internal-signing.js';
import { isLocalRequestId, signRequestCorrelation } from '../../security/request-correlation.js';
import { notificationContracts } from './notification-contract.js';
import { validNotificationSecret } from './notification-receipts.js';

const STATUS_CODES = Object.freeze({
  400: 'NOTIFICATION_VALIDATION_ERROR',
  401: 'NOTIFICATION_AUTH_ERROR',
  403: 'NOTIFICATION_AUTH_ERROR',
  409: 'IDEMPOTENCY_CONFLICT',
  413: 'NOTIFICATION_VALIDATION_ERROR',
  415: 'NOTIFICATION_VALIDATION_ERROR',
  429: 'NOTIFICATION_RATE_LIMITED',
});
const UNCONFIRMED = 'NOTIFICATION_DELIVERY_UNCONFIRMED';

export class NotificationClientError extends Error {
  constructor(code, status) {
    super(code);
    this.name = 'NotificationClientError';
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

export function createNotificationClient({baseUrl,apiKey,hmacSecret,identity,fetchImpl=globalThis.fetch,timeoutMs=30000}={}){
  if(typeof baseUrl!=='string'||!validNotificationSecret(apiKey)||!validNotificationSecret(hmacSecret)||apiKey===hmacSecret
    ||typeof identity?.issue!=='function'||typeof fetchImpl!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw new Error('Invalid Notification client configuration');
  let url;try{url=new URL(baseUrl)}catch{throw new Error('Invalid Notification client origin')}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('Invalid Notification client origin');
  async function send(kind,payload,{eventId,requestId=randomUUID()}={}){
    const contract=notificationContracts[kind];
    if(!contract||!isLocalRequestId(eventId)||!isLocalRequestId(requestId))throw new NotificationClientError('NOTIFICATION_VALIDATION_ERROR');
    const parsed=contract.schema.safeParse(payload);
    if(!parsed.success)throw new NotificationClientError('NOTIFICATION_VALIDATION_ERROR');
    const body=JSON.stringify(parsed.data),timestamp=Math.floor(Date.now()/1000).toString();
    const signature=signInternalRequest({body,eventId,timestamp,method:'POST',path:contract.path,source:'core-service'},hmacSecret);
    let response;
    try{
      response=await fetchImpl(url.origin+contract.path,{method:'POST',redirect:'error',signal:globalThis.AbortSignal.timeout(timeoutMs),
        headers:{'Content-Type':'application/json','X-Internal-Api-Key':apiKey,[SERVICE_TOKEN_HEADER]:identity.issue(contract.scope),
          'X-Internal-Source':'core-service','X-Internal-Event-Id':eventId,'X-Internal-Timestamp':timestamp,'X-Internal-Signature':signature,
          'X-Request-Id':requestId,'X-Internal-Request-Id-Proof':signRequestCorrelation(hmacSecret,signature,requestId)},body});
    }catch{throw new NotificationClientError(UNCONFIRMED)}
    if(response.status!==202){
      // Never parse upstream error bodies or allow cleanup to mask a known status.
      try{await response.body?.cancel()}catch{/* best-effort release */}
      const status=response.status;
      throw new NotificationClientError(STATUS_CODES[status]??UNCONFIRMED,status);
    }
    try{
      const result=await response.json();
      if(result?.accepted!==true)throw new Error('Unconfirmed');
      return Object.freeze({accepted:true});
    }catch{throw new NotificationClientError(UNCONFIRMED,202)}
  }
  return Object.freeze({sendVerification:(p,o)=>send('verification',p,o),sendPasswordReset:(p,o)=>send('passwordReset',p,o),sendAccountExists:(p,o)=>send('accountExists',p,o),sendTicket:(p,o)=>send('ticket',p,o),sendCancellation:(p,o)=>send('cancellation',p,o)});
}
