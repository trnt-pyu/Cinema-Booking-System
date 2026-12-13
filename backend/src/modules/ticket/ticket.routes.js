import { Router } from 'express';
import { createRateLimiter } from '../../middleware/api-hardening.js';
import { checkinAuth, checkinHandler, attendeesHandler, checkinShowtimesHandler } from './ticket.checkin.controller.js';
import { requestTicketLookup, verifyTicketLookup } from './ticket.lookup.controller.js';

// #158 (Role D design): the global Core limiter is a per-IP edge guard (600/min). Check-in also gets a per-ACCOUNT quota
// keyed on the authenticated userId, after checkinAuth (so 401/403 never spend it) and before the handler (a blocked scan
// never touches ticket state). It is not combined with the IP: changing IP must not reset an account's quota, and Staff of
// one cinema do not share it. 120/min is a proposed default pending Role C's burst/shared-NAT QA. Per process and bounded;
// a shared store belongs to D12/D13.
export function createTicketRouter({ checkin = {} } = {}) {
  const ticketRouter = Router();
  const checkinAccountLimit = createRateLimiter({ limit: 120, windowMs: 60_000, ...checkin, key: (req) => `user:${req.user.userId}` });

  // D-06: Secure two-step, email OTP verified lookup. Do not disclose tickets via GET.
  ticketRouter.post('/tickets/lookup/request', requestTicketLookup);
  ticketRouter.post('/tickets/lookup/verify', verifyTicketLookup);
  ticketRouter.get('/tickets/lookup', (_req, res) => res.set('Cache-Control', 'no-store').status(410).json({
    error: { code: 'LOOKUP_VERIFICATION_REQUIRED', message: 'Sử dụng luồng xác minh email để tra cứu vé.', details: null },
  }));

  // D-07: authenticated, live cinema-scoped check-in and audience listing.
  ticketRouter.post('/tickets/check-in', ...checkinAuth, checkinAccountLimit, checkinHandler);
  ticketRouter.get('/showtimes/:id/attendees', ...checkinAuth, attendeesHandler);
  ticketRouter.get('/check-in/showtimes', ...checkinAuth, checkinShowtimesHandler);
  return ticketRouter;
}
