import { z } from 'zod';
import { createNotificationClient } from './notification-client.js';
import { loadNotificationSender } from '../../security/service-token.js';
import { isLocalRequestId } from '../../security/request-correlation.js';

const zonedDate = z.iso.datetime({ offset: true });
function iso(value) {
  // Reject coercion (null, booleans, numbers) and timezone-free or invalid strings.
  if (!(value instanceof Date) && (typeof value !== 'string' || !zonedDate.safeParse(value).success)) {
    throw new Error('Invalid notification timestamp');
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid notification timestamp');
  return date.toISOString();
}
function event(id) {
  if (!isLocalRequestId(id)) throw new Error('Invalid persisted notification event ID');
  return id;
}
// Opt-in: partial configuration fails closed; never fall back to SMTP on a failed REST request.
export function loadCoreNotificationClient(env = process.env) {
  const names = ['D11_NOTIFICATION_URL', 'D11_INTERNAL_API_KEY', 'D11_INTERNAL_HMAC_SECRET'];
  if (!names.some(name => env[name])) return null;
  if (!names.every(name => env[name])) throw new Error('Incomplete Core Notification configuration');
  return createNotificationClient({
    baseUrl: env.D11_NOTIFICATION_URL,
    apiKey: env.D11_INTERNAL_API_KEY,
    hmacSecret: env.D11_INTERNAL_HMAC_SECRET,
    identity: loadNotificationSender(env),
  });
}
export function createBusinessNotificationAdapters(client) {
  if (!client) return null;
  return Object.freeze({
    // Auth owner must call this with committed token ID and actual expiry, outside transaction.
    async sendVerificationCode({ email, fullName, code, expiresAt, eventId }, { requestId } = {}) {
      return client.sendVerification({ email, ...(fullName === undefined ? {} : { fullName }), verificationCode: code, expiresAt: iso(expiresAt), purpose: 'registration' }, { eventId: event(eventId), requestId });
    },
    async sendPasswordReset({email,token,expiresAt,eventId},{requestId}={}){
      return client.sendPasswordReset({email,resetToken:token,expiresAt:iso(expiresAt)},{eventId:event(eventId),requestId});
    },
    async sendAccountExistsNotice({email,eventId},{requestId}={}){
      return client.sendAccountExists({email},{eventId:event(eventId),requestId});
    },
    ticketLookupMailer({ requestId } = {}) {
      return Object.freeze({
        configured: true,
        async sendOtp({ to, code, expiresAt, lookupId }) {
          return client.sendVerification({ email: to, verificationCode: code, expiresAt: iso(expiresAt), purpose: 'ticket-lookup' }, { eventId: event(lookupId), requestId });
        },
        async sendConfirmation({ to, booking, tickets, eventId }) {
          if (!Array.isArray(tickets) || !tickets.length || tickets.some(t => !t || typeof t !== 'object')) {
            throw new Error('Missing ticket presentation');
          }
          const first = tickets[0];
          const startsAt = iso(first.startsAt);
          if (!tickets.every(t => t.movieTitle === first.movieTitle && t.cinemaName === first.cinemaName && t.roomName === first.roomName && iso(t.startsAt) === startsAt)) throw new Error('Inconsistent ticket presentation');
          return client.sendTicket({
            email: to, referenceCode: booking.referenceCode, movieTitle: first.movieTitle,
            cinemaName: first.cinemaName, roomName: first.roomName, startsAt,
            tickets: tickets.map(t => ({ ticketId: t.ticketId, seatLabel: t.seatLabel, status: t.status, qrCodePayload: t.qrCode, manualCode: t.manualCode })),
          }, { eventId: event(eventId), requestId });
        },
      });
    },
    // C10 must claim its completed intent in its own DB before calling this adapter.
    cancellationNotifier({ requestId } = {}) {
      return Object.freeze({
        configured: true,
        async sendCancellation({ intentId, email, referenceCode, movieTitle, refundAmountVnd, cancelledAt }) {
          return client.sendCancellation({ email, referenceCode, movieTitle, refundAmountVnd, cancelledAt: iso(cancelledAt) }, { eventId: event(intentId), requestId });
        },
      });
    },
  });
}
