import { Router } from 'express';
import { checkinAuth, checkinHandler, attendeesHandler, checkinShowtimesHandler } from './ticket.checkin.controller.js';
import { requestTicketLookup, verifyTicketLookup } from './ticket.lookup.controller.js';

export const ticketRouter = Router();

// D-06: Secure two-step, email OTP verified lookup. Do not disclose tickets via GET.
ticketRouter.post('/tickets/lookup/request', requestTicketLookup);
ticketRouter.post('/tickets/lookup/verify', verifyTicketLookup);
ticketRouter.get('/tickets/lookup', (_req, res) => res.set('Cache-Control', 'no-store').status(410).json({
  error: { code: 'LOOKUP_VERIFICATION_REQUIRED', message: 'Sử dụng luồng xác minh email để tra cứu vé.', details: null },
}));

// D-07: authenticated, live cinema-scoped check-in and audience listing.
ticketRouter.post('/tickets/check-in', ...checkinAuth, checkinHandler);
ticketRouter.get('/showtimes/:id/attendees', ...checkinAuth, attendeesHandler);
ticketRouter.get('/check-in/showtimes', ...checkinAuth, checkinShowtimesHandler);
