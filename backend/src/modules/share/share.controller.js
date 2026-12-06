import { logModuleError } from '../../config/security-logger.js';
import { getMovieService } from '../movie/movie.service-provider.js';
import { movieIdParamSchema } from '../movie/movie.schema.js';
import { renderMovieSharePage, renderShareErrorPage } from './share.render.js';

function sendError(res, status, message) {
  return res.set('Cache-Control', 'no-store').status(status).type('html').send(renderShareErrorPage(message));
}

function invalidId(res) {
  return sendError(res, 400, 'Mã phim không hợp lệ.');
}

export async function getMovieShareHandler(req, res) {
  const params = movieIdParamSchema.safeParse(req.params);
  if (!params.success) return invalidId(res);

  const { data } = await getMovieService(req.app).getMovieInfo(params.data.id);
  const html = renderMovieSharePage(data, { origin: req.app.get('shareOrigin') });
  return res.set('Cache-Control', 'public, max-age=60').type('html').send(html);
}

export function handleShareError(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof URIError && error.status === 400) return invalidId(res);
  if (error?.code === 'RESOURCE_NOT_FOUND' || error?.status === 404) {
    return sendError(res, 404, 'Không tìm thấy phim.');
  }

  logModuleError(req, 'share_module_failure');
  return sendError(res, 500, 'Lỗi máy chủ.');
}
