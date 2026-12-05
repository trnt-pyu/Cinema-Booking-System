import { Router } from 'express';
import helmet from 'helmet';
import { getMovieShareHandler, handleShareError } from './share.controller.js';

export function createShareRouter({ useDefaultCsp }) {
  const router = Router();
  const middleware = useDefaultCsp
    ? [helmet.contentSecurityPolicy({ directives: { imgSrc: ["'self'", 'data:', 'https:'] } })]
    : [];
  router.get('/share/movies/:id', ...middleware, getMovieShareHandler);
  router.use(handleShareError);
  return router;
}
