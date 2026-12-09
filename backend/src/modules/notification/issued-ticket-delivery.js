import { z } from 'zod';
import { hashTicketQr, hashTicketManualCode } from '../ticket/ticket.crypto.js';

const zonedDate = z.iso.datetime({ offset: true });

// Retrieve authoritative presentation and check freshly issued credentials still match persisted
// hashes. Never regenerate or recover credentials from hashes, and never send a partial batch.
export async function loadIssuedTicketPayload(db, bookingId, issued) {
  if (!Array.isArray(issued) || !issued.length || issued.length > 20 ||
      !issued.every(t => t && t.newlyIssued && t.status === 'valid' && hashTicketQr(t.qrCode) && hashTicketManualCode(t.manualCode))) return null;
  const rows = await db('tickets as t')
    .join('booking_seats as bs', 'bs.id', 't.booking_seat_id')
    .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
    .join('seats as s', 's.id', 'ss.seat_id')
    .join('bookings as b', 'b.id', 't.booking_id')
    .join('showtimes as sh', 'sh.id', 'b.showtime_id')
    .join('movies as m', 'm.id', 'sh.movie_id')
    .join('rooms as r', 'r.id', 'sh.room_id')
    .join('cinemas as c', 'c.id', 'r.cinema_id')
    .leftJoin('users as u', 'u.id', 'b.user_id')
    .where({'b.id': bookingId, 'b.status': 'confirmed', 'bs.booking_id': bookingId})
    .select({ ticketId:'t.id', bookingSeatId:'t.booking_seat_id', status:'t.status',
      qrHash:'t.qr_token_hash', manualHash:'t.manual_code_hash', row:'s.row_label', number:'s.seat_number',
      referenceCode:'b.reference_code', movieTitle:'m.title', cinemaName:'c.name', roomName:'r.name', startsAt:'sh.starts_at',
      userId:'b.user_id', userEmail:'u.email', guestEmail:'b.guest_email' })
    .orderBy('t.id');
  if (rows.length !== issued.length) return null;
  const byId = new Map(issued.map(t => [t.ticketId,t]));
  if (byId.size !== issued.length) return null;
  const tickets = [];
  for (const r of rows) {
    const t=byId.get(r.ticketId);
    if (!t || r.status !== 'valid' || r.bookingSeatId !== t.bookingSeatId ||
      r.qrHash !== hashTicketQr(t.qrCode) || r.manualHash !== hashTicketManualCode(t.manualCode)) return null;
    tickets.push({ticketId:r.ticketId,seatLabel:String(r.row)+r.number,status:'valid',qrCodePayload:t.qrCode,manualCode:t.manualCode});
  }
  const first=rows[0];
  const email=first.userId ? first.userEmail : first.guestEmail;
  if (!email || (!(first.startsAt instanceof Date) &&
      (typeof first.startsAt !== 'string' || !zonedDate.safeParse(first.startsAt).success))) return null;
  const startsAt = new Date(first.startsAt);
  if (!Number.isFinite(startsAt.getTime())) return null;
  return {email,referenceCode:first.referenceCode,movieTitle:first.movieTitle,cinemaName:first.cinemaName,
    roomName:first.roomName,startsAt:startsAt.toISOString(),tickets};
}

// The Payment acknowledgement must not depend on SMTP latency (Payment times out at 5s).
// Bounded in-memory one-shot attempts after commit; never queue or persist bearer credentials.
// A crash/saturation/ambiguous SMTP outcome may lose email; authorized D06 lookup is recovery.
export function createIssuedTicketDispatcher(client,{limit=16,logger}={}) {
  const active=new Set();
  let closing=false;
  function record(event){try{logger?.info({event})}catch{/* no effect on business */}}
  return Object.freeze({
    submit({database,bookingId,tickets,eventId,requestId}) {
      if (!client) return false; // Disabled by configuration, not a delivery failure.
      if (closing || active.size >= limit) { record('ticket_email_unavailable'); return false; }
      const task=(async()=>{
        try{
          const payload=await loadIssuedTicketPayload(database,bookingId,tickets);
          if (!payload) {record('ticket_email_stale_or_missing');return;}
          await client.sendTicket(payload,{eventId,requestId});
          record('ticket_email_accepted');
        }catch{record('ticket_email_unconfirmed');}
      })();
      active.add(task);
      void task.finally(()=>active.delete(task));
      return true;
    },
    async drain(){closing=true;await Promise.allSettled([...active]);},
  });
}
