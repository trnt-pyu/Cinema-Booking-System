import { logModuleError } from '../../config/security-logger.js';
import { validationDetails } from '../../utils/validation.js';
import { showtimeIdParamSchema } from './seat-map.schema.js';
import { SeatMapRepository } from './seat-map.repository.js';
import { SeatMapService } from './seat-map.service.js';

function getService(req) {
  if (req.app.get('seatMapService')) {
    return req.app.get('seatMapService');
  }
  return new SeatMapService(new SeatMapRepository(req.app.get('database')));
}

export async function getShowtimeSeatsHandler(req, res) {
  res.set('Cache-Control', 'no-store');

  const parsed = showtimeIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu gửi lên không hợp lệ.',
        details: validationDetails(parsed.error),
      },
    });
  }

  try {
    const result = await getService(req).getByShowtimeId(parsed.data.id);
    return res.status(200).json(result);
  } catch (error) {
    if (error.code === 'RESOURCE_NOT_FOUND' || error.status === 404) {
      return res.status(404).json({
        error: {
          code: 'RESOURCE_NOT_FOUND',
          message: error.message || 'Suất chiếu không tồn tại.',
          details: null,
        },
      });
    }

    logModuleError(req, 'seat_map_unexpected_error');
    return res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Lỗi máy chủ nội bộ.',
        details: null,
      },
    });
  }
}
