import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';

export const movieRouter = Router();

movieRouter.get('/movies', notImplemented('movie'));
movieRouter.get('/movies/:id', notImplemented('movie'));
