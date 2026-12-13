import { z } from 'zod';
import { SERVICE_SCOPES } from '../../security/service-token.js';
import { singleEmail, renderVerification, renderTicket, renderCancellation, renderPasswordReset, renderAccountExists, validResetToken } from './delivery-templates.js';

const clean = (max=256) => z.string().min(1).max(max).refine(v=>v.trim().length>0&&!/[\u0000-\u001f\u007f-\u009f]/u.test(v));
const email = z.string().max(254).refine(v=>{try{singleEmail(v);return true}catch{return false}});
const date = z.iso.datetime({offset:true}).refine(v=>Number.isFinite(Date.parse(v)));
const ticket = z.strictObject({
  ticketId:z.uuid(), seatLabel:clean(64), status:z.enum(['valid','used','cancelled']),
  qrCodePayload:z.string().regex(/^ctk_v1_[A-Za-z0-9_-]{43}$/).nullish(), manualCode:z.string().regex(/^ctm_v1_[0-9a-f]{32}$/).nullish(),
}).refine(t=>t.status==='valid'?!!t.qrCodePayload:t.qrCodePayload==null&&t.manualCode==null);
export const notificationContracts=Object.freeze({
  verification:Object.freeze({path:'/internal/v1/notifications/send-verification',scope:SERVICE_SCOPES.notificationVerification,
    schema:z.strictObject({email,fullName:clean().optional(),verificationCode:z.string().regex(/^\d{6}$/),expiresAt:date,purpose:z.enum(['registration','ticket-lookup']).default('registration')})}),
  passwordReset:Object.freeze({path:'/internal/v1/notifications/send-password-reset',scope:SERVICE_SCOPES.notificationPasswordReset,
    schema:z.strictObject({email,resetToken:z.string().regex(/^[A-Za-z0-9_-]{43}$/).refine(validResetToken),expiresAt:date})}),
  accountExists:Object.freeze({path:'/internal/v1/notifications/send-account-exists',scope:SERVICE_SCOPES.notificationAccountExists,
    schema:z.strictObject({email})}),
  ticket:Object.freeze({path:'/internal/v1/notifications/send-ticket',scope:SERVICE_SCOPES.notificationTicket,
    schema:z.strictObject({email,referenceCode:clean(128),movieTitle:clean(),cinemaName:clean(),roomName:clean(),startsAt:date,seats:z.array(clean(64)).max(20).optional(),totalAmountVnd:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),tickets:z.array(ticket).min(1).max(20)})
      .refine(x=>new Set(x.tickets.map(t=>t.ticketId)).size===x.tickets.length&&new Set(x.tickets.map(t=>t.seatLabel)).size===x.tickets.length)}),
  cancellation:Object.freeze({path:'/internal/v1/notifications/send-cancellation',scope:SERVICE_SCOPES.notificationCancellation,
    schema:z.strictObject({email,referenceCode:clean(128),movieTitle:clean(),refundAmountVnd:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),cancelledAt:date})}),
});
export async function renderNotification(kind, data, toPng, {resetOrigin}={}) {
  if(kind==='passwordReset')return renderPasswordReset(data,resetOrigin);
  if(kind==='accountExists')return renderAccountExists(data);
  if(kind==='verification')return renderVerification(data);
  if(kind==='cancellation')return renderCancellation(data);
  if(kind==='ticket')return renderTicket({email:data.email,referenceCode:data.referenceCode,tickets:data.tickets.map(t=>({
    ...t,movieTitle:data.movieTitle,cinemaName:data.cinemaName,roomName:data.roomName,startsAt:data.startsAt,qrCode:t.qrCodePayload,
  }))},{toPng});
  throw new Error('Invalid notification kind');
}
