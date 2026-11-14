import { Router } from 'express';
import {
  listMoviesHandler,
  searchMoviesHandler,
  getMovieByIdHandler,
  createMovieHandler,
  updateMovieHandler,
  deleteMovieHandler,
} from './movie.controller.js';

export const movieRouter = Router();

// Public movie catalog & search APIs
movieRouter.get('/movies', listMoviesHandler);
movieRouter.get('/movies/search', searchMoviesHandler);
movieRouter.get('/movies/:id', getMovieByIdHandler);

// Management APIs (Admin)
movieRouter.post('/movies', createMovieHandler);
movieRouter.patch('/movies/:id', updateMovieHandler);
movieRouter.delete('/movies/:id', deleteMovieHandler);

