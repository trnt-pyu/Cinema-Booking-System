import {
  listMoviesQuerySchema,
  searchMoviesQuerySchema,
  movieIdParamSchema,
  createMovieSchema,
  updateMovieSchema,
} from './movie.schema.js';
import { MovieRepository } from './movie.repository.js';
import { MovieService } from './movie.service.js';

function getService(req) {
  if (req.app && req.app.get('movieService')) {
    return req.app.get('movieService');
  }
  const db = req.app?.get('database');
  const repo = new MovieRepository(db);
  return new MovieService(repo);
}

function handleZodError(res, error) {
  const details = error.issues?.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  })) || null;

  return res.status(400).json({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu gửi lên không hợp lệ.',
      details,
    },
  });
}

function handleError(res, error) {
  if (error.code === 'RESOURCE_NOT_FOUND' || error.status === 404) {
    return res.status(404).json({
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: error.message || 'Tài nguyên không tìm thấy.',
        details: null,
      },
    });
  }

  if (error.code === 'RESOURCE_IN_USE' || error.status === 409) {
    return res.status(409).json({
      error: {
        code: 'RESOURCE_IN_USE',
        message: error.message || 'Tài nguyên đang được sử dụng.',
        details: null,
      },
    });
  }

  logModuleError(res.req, 'movie_module_failure');
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Lỗi xử lý máy chủ nội bộ.',
      details: null,
    },
  });
}

export async function listMoviesHandler(req, res) {
  const parseResult = listMoviesQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    return handleZodError(res, parseResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.listMovies(parseResult.data);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function searchMoviesHandler(req, res) {
  const parseResult = searchMoviesQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    return handleZodError(res, parseResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.searchMovies(parseResult.data);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getMovieByIdHandler(req, res) {
  const paramResult = movieIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.getMovieDetail(paramResult.data.id);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function createMovieHandler(req, res) {
  const bodyResult = createMovieSchema.safeParse(req.body);
  if (!bodyResult.success) {
    return handleZodError(res, bodyResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.createMovie(bodyResult.data);
    return res.status(201).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function updateMovieHandler(req, res) {
  const paramResult = movieIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  const bodyResult = updateMovieSchema.safeParse(req.body);
  if (!bodyResult.success) {
    return handleZodError(res, bodyResult.error);
  }

  if (Object.keys(bodyResult.data).length === 0) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Cần ít nhất một trường dữ liệu để cập nhật.',
        details: null,
      },
    });
  }

  try {
    const service = getService(req);
    const result = await service.updateMovie(paramResult.data.id, bodyResult.data);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function deleteMovieHandler(req, res) {
  const paramResult = movieIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.deleteMovie(paramResult.data.id);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
import { logModuleError } from '../../config/security-logger.js';
