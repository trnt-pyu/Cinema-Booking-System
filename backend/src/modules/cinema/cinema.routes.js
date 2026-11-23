import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.middleware.js';
import {
  createCinemaHandler,
  createRoomHandler,
  deleteCinemaHandler,
  deleteRoomHandler,
  getCinemaHandler,
  listCinemasHandler,
  listRoomsHandler,
  listSeatsHandler,
  replaceSeatsHandler,
  updateCinemaHandler,
  updateRoomHandler,
} from './cinema.controller.js';

export const cinemaRouter = Router();
const adminOnly = [authenticate, requireRole('admin')];

cinemaRouter.get('/cinemas', listCinemasHandler);
cinemaRouter.get('/cinemas/:id', getCinemaHandler);
cinemaRouter.get('/cinemas/:cinemaId/rooms', listRoomsHandler);
cinemaRouter.get('/rooms', listRoomsHandler);
cinemaRouter.get('/rooms/:roomId/seats', listSeatsHandler);

cinemaRouter.post('/cinemas', ...adminOnly, createCinemaHandler);
cinemaRouter.patch('/cinemas/:id', ...adminOnly, updateCinemaHandler);
cinemaRouter.delete('/cinemas/:id', ...adminOnly, deleteCinemaHandler);
cinemaRouter.post('/cinemas/:cinemaId/rooms', ...adminOnly, createRoomHandler);
cinemaRouter.patch('/rooms/:id', ...adminOnly, updateRoomHandler);
cinemaRouter.delete('/rooms/:id', ...adminOnly, deleteRoomHandler);
cinemaRouter.put('/rooms/:roomId/seats', ...adminOnly, replaceSeatsHandler);
cinemaRouter.post('/rooms/:roomId/seats', ...adminOnly, replaceSeatsHandler);
