import { Router } from 'express';
import {
  listMoviesHandler,
  searchMoviesHandler,
  getMovieByIdHandler,
  createMovieHandler,
  updateMovieHandler,
  deleteMovieHandler,
} from './movie.controller.js';
import { authenticate, requireRole } from '../../middleware/auth.middleware.js';

export const movieRouter = Router();

// Public movie catalog & search APIs
movieRouter.get('/movies', listMoviesHandler);
movieRouter.get('/movies/search', searchMoviesHandler);
movieRouter.get('/movies/:id', getMovieByIdHandler);

// Management APIs (Admin only) – yêu cầu JWT hợp lệ và role=admin
const adminOnly = [authenticate, requireRole('admin')];
movieRouter.post('/movies', ...adminOnly, createMovieHandler);
movieRouter.patch('/movies/:id', ...adminOnly, updateMovieHandler);
movieRouter.delete('/movies/:id', ...adminOnly, deleteMovieHandler);
