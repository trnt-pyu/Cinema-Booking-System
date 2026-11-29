import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';
import { requestTicketLookup, verifyTicketLookup } from './ticket.lookup.controller.js';

export const ticketRouter = Router();

// D-06: Secure two-step, email OTP verified lookup. Do not disclose tickets via GET.
ticketRouter.post('/tickets/lookup/request', requestTicketLookup);
ticketRouter.post('/tickets/lookup/verify', verifyTicketLookup);
ticketRouter.get('/tickets/lookup', (_req, res) => res.set('Cache-Control', 'no-store').status(410).json({
  error: { code: 'LOOKUP_VERIFICATION_REQUIRED', message: 'Sử dụng luồng xác minh email để tra cứu vé.', details: null },
}));

// D-07 will implement authenticated Staff/Manager check-in.
ticketRouter.post('/tickets/check-in', notImplemented('ticket'));
