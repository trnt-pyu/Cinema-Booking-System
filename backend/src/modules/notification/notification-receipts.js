import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

export function validNotificationSecret(value) {
  return typeof value==='string' && Buffer.byteLength(value)>=32 && !/[\u0000-\u001f\u007f-\u009f,]/u.test(value);
}
export function createNotificationReceiptStore(database, secret) {
  if(typeof database!=='function'||!validNotificationSecret(secret))throw new Error('Invalid Notification receipt configuration');
  const table=()=>database('notification_receipts');
  // Key the stored fingerprint: a plain body hash could reveal a low-entropy OTP to a DB reader.
  const digest=event=>createHmac('sha256',secret).update(JSON.stringify([event.source,event.eventId,event.fingerprint])).digest('hex');
  return Object.freeze({
    async ping(){await table().select('event_id').limit(1)},
    async reserve(event){
      const fingerprint=digest(event);
      const key={source:event.source,event_id:event.eventId};
      const inserted=await table().insert({...key,fingerprint,status:'processing'}).onConflict(['source','event_id']).ignore().returning('event_id');
      if(inserted.length===1)return 'new';
      const prior=await table().where(key).first('fingerprint','status');
      if(!prior||typeof prior.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(prior.fingerprint))throw new Error('Receipt unavailable');
      if(!timingSafeEqual(Buffer.from(fingerprint,'hex'),Buffer.from(prior.fingerprint,'hex')))return 'conflict';
      return prior.status;
    },
    async finish(event,status){
      if(!['sent','unknown'].includes(status))throw new Error('Invalid receipt status');
      const count=await table().where({source:event.source,event_id:event.eventId,status:'processing',fingerprint:digest(event)}).update({status,updated_at:new Date()});
      if(count!==1)throw new Error('Receipt unavailable');
    },
  });
}
