import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import { showtimeSeatParamSchema } from './booking.schema.js';

export function listShowtimeSeatsHandler(req, res) {
  const result = showtimeSeatParamSchema.safeParse(req.params);
  if (!result.success) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Mã suất chiếu không hợp lệ.',
        details: result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Dịch vụ đặt vé tạm không khả dụng.',
        details: null,
      },
    });
  }

  const service = new BookingService(new BookingRepository(db));
  return service.listShowtimeSeats(result.data.id)
    .then((body) => res.json(body))
    .catch((error) => {
      if (error instanceof BookingError) {
        return res.status(error.status).json({
          error: { code: error.code, message: error.message, details: null },
        });
      }
      console.error('BOOKING_SEAT_AVAILABILITY_ERROR');
      return res.status(500).json({
        error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
      });
    });
}
