import { logModuleError } from '../../config/security-logger.js';
import {
  listShowtimesQuerySchema,
  showtimeIdParamSchema,
  createShowtimeSchema,
  updateShowtimeSchema,
  updateShowtimeStatusSchema,
  listPricesQuerySchema,
  createPriceSchema,
  updatePriceSchema,
  priceIdParamSchema,
} from './showtime.schema.js';
import { ShowtimeRepository } from './showtime.repository.js';
import { ShowtimeService } from './showtime.service.js';

function getService(req) {
  if (req.app && req.app.get('showtimeService')) {
    return req.app.get('showtimeService');
  }
  const db = req.app?.get('database');
  const repo = new ShowtimeRepository(db);
  return new ShowtimeService(repo);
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
  if (error.code === 'FORBIDDEN_CINEMA_SCOPE') {
    return res.status(403).json({
      error: {
        code: 'FORBIDDEN_CINEMA_SCOPE',
        message: error.message || 'Quản lý chỉ được phép thao tác dữ liệu của rạp được phân công.',
        details: null,
      },
    });
  }

  if (error.code === 'INVALID_STATUS_TRANSITION') {
    return res.status(422).json({
      error: {
        code: 'INVALID_STATUS_TRANSITION',
        message: error.message,
        details: null,
      },
    });
  }

  if (['ROOM_CHANGE_NOT_ALLOWED', 'MOVIE_CHANGE_NOT_ALLOWED', 'SHOWTIME_CHANGED'].includes(error.code)) {
    return res.status(409).json({
      error: {
        code: error.code,
        message: error.message || 'Không thể đổi phòng chiếu khi suất chiếu đã mở bán hoặc có ghế giữ/đặt.',
        details: null,
      },
    });
  }

  if (error.code === 'SHOWTIME_OVERLAP' || error.status === 409) {
    return res.status(409).json({
      error: {
        code: 'SHOWTIME_OVERLAP',
        message: error.message || 'Suất chiếu bị trùng thời gian với suất chiếu khác trong cùng phòng.',
        details: null,
      },
    });
  }

  if (error.code === 'RESOURCE_NOT_FOUND' || error.status === 404) {
    return res.status(404).json({
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: error.message || 'Tài nguyên không tìm thấy.',
        details: null,
      },
    });
  }

  logModuleError(res.req, 'showtime_module_failure');
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Lỗi máy chủ nội bộ.',
      details: null,
    },
  });
}

export async function listShowtimesHandler(req, res) {
  const parseResult = listShowtimesQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    return handleZodError(res, parseResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.listShowtimes(parseResult.data);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function listManagementShowtimesHandler(req, res) {
  const parsed = listShowtimesQuerySchema.safeParse(req.query);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).listManagementShowtimes(parsed.data, req.user));
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getShowtimeByIdHandler(req, res) {
  const paramResult = showtimeIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.getShowtimeDetail(paramResult.data.id);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function createShowtimeHandler(req, res) {
  const bodyResult = createShowtimeSchema.safeParse(req.body);
  if (!bodyResult.success) {
    return handleZodError(res, bodyResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.createShowtime(bodyResult.data, req.user);
    return res.status(201).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function updateShowtimeHandler(req, res) {
  const paramResult = showtimeIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  const bodyResult = updateShowtimeSchema.safeParse(req.body);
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
    const result = await service.updateShowtime(paramResult.data.id, bodyResult.data, req.user);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function updateShowtimeStatusHandler(req, res) {
  const paramResult = showtimeIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  const bodyResult = updateShowtimeStatusSchema.safeParse(req.body);
  if (!bodyResult.success) {
    return handleZodError(res, bodyResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.updateShowtimeStatus(paramResult.data.id, bodyResult.data.status, req.user);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function listPricesHandler(req, res) {
  const parseResult = listPricesQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    return handleZodError(res, parseResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.listPrices(parseResult.data);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function createPriceHandler(req, res) {
  const bodyResult = createPriceSchema.safeParse(req.body);
  if (!bodyResult.success) {
    return handleZodError(res, bodyResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.createPrice(bodyResult.data, req.user);
    return res.status(201).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function updatePriceHandler(req, res) {
  const paramResult = priceIdParamSchema.safeParse(req.params);
  if (!paramResult.success) {
    return handleZodError(res, paramResult.error);
  }

  const bodyResult = updatePriceSchema.safeParse(req.body);
  if (!bodyResult.success) {
    return handleZodError(res, bodyResult.error);
  }

  try {
    const service = getService(req);
    const result = await service.updatePrice(paramResult.data.id, bodyResult.data, req.user);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
