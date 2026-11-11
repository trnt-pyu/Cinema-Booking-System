import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';

export const cinemaRouter = Router();

cinemaRouter.get('/cinemas', notImplemented('cinema'));
cinemaRouter.get('/rooms', notImplemented('cinema'));
