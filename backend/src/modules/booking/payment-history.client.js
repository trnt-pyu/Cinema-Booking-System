import { randomUUID } from 'node:crypto';
import { SERVICE_SCOPES,SERVICE_TOKEN_HEADER } from '../../security/service-token.js';
import { isLocalRequestId,signRequestCorrelation } from '../../security/request-correlation.js';
import { signInternalRequest } from '../payment/internal-signing.js';
import { paymentHistoryPath,paymentHistoryRequest,paymentHistoryResponse } from '../payment/payment-history-contract.js';
import { BookingError } from './booking.service.js';
const unavailable=()=>new BookingError(503,'PAYMENT_HISTORY_UNAVAILABLE','Dịch vụ thanh toán tạm không khả dụng.');
const key=v=>typeof v==='string'&&Buffer.byteLength(v)>=32&&!/[\r\n,]/.test(v);
export function createPaymentHistoryClient({baseUrl=process.env.PAYMENT_SERVICE_URL,apiKey=process.env.INTERNAL_API_KEY,
  hmacSecret=process.env.INTERNAL_HMAC_SECRET,serviceIdentity,fetchImpl=globalThis.fetch,timeoutMs=5000}={}){
  let origin;
  try{origin=new URL(baseUrl)}catch{throw unavailable()}
  if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
    !key(apiKey)||!key(hmacSecret)||typeof serviceIdentity?.issue!=='function'||typeof fetchImpl!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw unavailable();
  return async(bookingIds,requestId=randomUUID())=>{
    if(!isLocalRequestId(requestId))throw unavailable();
    try{
      const parsed=paymentHistoryRequest.parse({bookingIds});
      const body=JSON.stringify(parsed),eventId=randomUUID(),timestamp=String(Math.floor(Date.now()/1000));
      const signature=signInternalRequest({body,source:'core-service',eventId,timestamp,method:'POST',path:paymentHistoryPath},hmacSecret);
      const response=await fetchImpl(origin.origin+paymentHistoryPath,{method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
        headers:{'Content-Type':'application/json','X-Internal-Api-Key':apiKey,[SERVICE_TOKEN_HEADER]:serviceIdentity.issue(SERVICE_SCOPES.paymentHistory),
          'X-Internal-Source':'core-service','X-Internal-Event-Id':eventId,'X-Internal-Timestamp':timestamp,'X-Internal-Signature':signature,
          'X-Request-Id':requestId,'X-Internal-Request-Id-Proof':signRequestCorrelation(hmacSecret,signature,requestId)},body});
      if(response.status!==200){await response.body?.cancel().catch(()=>{});throw unavailable()}
      const result=paymentHistoryResponse.parse(await response.json());
      if(result.data.length!==bookingIds.length||result.data.some((r,i)=>r.bookingId!==bookingIds[i]))throw unavailable();
      return result.data.filter(r=>r.payment!==null).map(r=>({booking_id:r.bookingId,payment_status:r.payment.status,confirmation_status:r.payment.confirmationStatus}));
    }catch{throw unavailable()}
  };
}
