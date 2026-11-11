import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';

export const showtimeRouter = Router();

showtimeRouter.get('/showtimes', notImplemented('showtime'));
