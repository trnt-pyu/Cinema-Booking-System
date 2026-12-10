import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

export function validNotificationSecret(value) {
  return typeof value==='string' && Buffer.byteLength(value)>=32 && !/[\u0000-\u001f\u007f-\u009f,]/u.test(value);
}
export function createNotificationReceiptStore(database, secret, { previousSecret } = {}) {
  if(typeof database!=='function'||!validNotificationSecret(secret)||
    (previousSecret!==undefined&&(!validNotificationSecret(previousSecret)||previousSecret===secret)))throw new Error('Invalid Notification receipt configuration');
  const table=()=>database('notification_receipts');
  // Key the stored fingerprint: a plain body hash could reveal a low-entropy OTP to a DB reader.
  const digest=(event,key=secret)=>createHmac('sha256',key).update(JSON.stringify([event.source,event.eventId,event.fingerprint])).digest('hex');
  const matches=(stored,event)=>{
    const prior=Buffer.from(stored,'hex');
    const currentMatch=timingSafeEqual(Buffer.from(digest(event),'hex'),prior);
    const previousMatch=previousSecret!==undefined&&timingSafeEqual(Buffer.from(digest(event,previousSecret),'hex'),prior);
    return currentMatch||previousMatch;
  };
  return Object.freeze({
    async ping(){await table().select('event_id').limit(1)},
    async reserve(event){
      const fingerprint=digest(event);
      const key={source:event.source,event_id:event.eventId};
      const inserted=await table().insert({...key,fingerprint,status:'processing'}).onConflict(['source','event_id']).ignore().returning('event_id');
      if(inserted.length===1)return 'new';
      const prior=await table().where(key).first('fingerprint','status');
      if(!prior||typeof prior.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(prior.fingerprint))throw new Error('Receipt unavailable');
      if(!matches(prior.fingerprint,event))return 'conflict';
      return prior.status;
    },
    async finish(event,status){
      if(!['sent','unknown'].includes(status))throw new Error('Invalid receipt status');
      const count=await table().where({source:event.source,event_id:event.eventId,status:'processing',fingerprint:digest(event)}).update({status,updated_at:new Date()});
      if(count!==1)throw new Error('Receipt unavailable');
    },
  });
}
