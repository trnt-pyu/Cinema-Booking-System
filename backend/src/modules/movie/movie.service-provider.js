import { MovieRepository } from './movie.repository.js';
import { MovieService } from './movie.service.js';

export function getMovieService(app) {
  return app.get('movieService') ?? new MovieService(new MovieRepository(app.get('database')));
}
