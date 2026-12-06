import { Router } from 'express';
import helmet from 'helmet';
import { getMovieShareHandler, handleShareError } from './share.controller.js';

function shareCsp(options) {
  const { imgSrc, 'img-src': kebabImgSrc, ...directives } = options?.directives ?? {};
  const sources = imgSrc ?? kebabImgSrc ??
    (imgSrc === null || kebabImgSrc === null || options?.useDefaults === false
      ? directives.defaultSrc ?? directives['default-src']
      : helmet.contentSecurityPolicy.getDefaultDirectives()['img-src']);
  const sourceList = typeof sources === 'string' ? [sources] : sources;
  const imgSources = Array.from(sourceList ?? []).filter(value => value !== "'none'");
  return helmet.contentSecurityPolicy({
    ...options,
    directives: { ...directives, imgSrc: [...new Set([...imgSources, 'https:'])] },
  });
}

export function createShareRouter({ contentSecurityPolicy }) {
  const router = Router();
  const middleware = contentSecurityPolicy === false ? [] : [shareCsp(contentSecurityPolicy)];
  router.get('/share/movies/:id', ...middleware, getMovieShareHandler);
  router.use(handleShareError);
  return router;
}
