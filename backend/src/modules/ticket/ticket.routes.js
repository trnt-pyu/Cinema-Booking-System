import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';

export const ticketRouter = Router();

ticketRouter.get('/tickets/lookup', notImplemented('ticket'));
ticketRouter.post('/tickets/check-in', notImplemented('ticket'));
