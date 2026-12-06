import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import {
  adminBookingListQuerySchema,
  bookingIdParamSchema,
  bookingReferenceParamSchema,
  cancelBookingBodySchema,
  createBookingSchema,
  customerBookingHistoryQuerySchema,
  idempotencyKeySchema,
} from './booking.schema.js';
import { validationDetails } from '../../utils/validation.js';
import { logModuleError } from '../../config/security-logger.js';
import { createPaymentRefundClient, PaymentRefundError } from './payment-refund.client.js';
import {
  markCancellationNotificationSent,
  processBookingCancellation,
  recordCancellationNotificationAttempt,
} from './booking.cancellation.service.js';
import { createCancellationNotifier } from '../notification/cancellation.notifier.js';

function getCustomer(req) {
  if (!req.user) return null;
  if (req.user.role !== 'customer') {
    throw new BookingError(
      403,
      'FORBIDDEN_ROLE',
      'Chỉ Customer mới được phép thực hiện thao tác đặt chỗ.',
    );
  }
  return { userId: req.user.userId, role: req.user.role };
}

function sendBookingError(res, error) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message, details: null },
    });
  }
  return null;
}

function logUnexpectedBookingError(event, _error, req) {
  logModuleError(req, event);
}

function createBookingRepository(req) {
  return new BookingRepository(req.app.locals.db, {
    bookingAccessTokenSecret: req.app.locals.bookingAccessTokenSecret
      || process.env.BOOKING_ACCESS_TOKEN_SECRET,
  });
}

function getService(req) {
  const injected = req.app?.get('bookingService');
  if (injected) return injected;
  return new BookingService(createBookingRepository(req));
}

function parseQuery(req, res, schema) {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Bộ lọc booking không hợp lệ.',
        details: validationDetails(parsed.error),
      },
    });
    return null;
  }
  return parsed.data;
}

async function executeBookingRead(req, res, event, action) {
  const injected = req.app?.get('bookingService');
  if (!req.app.locals.db && !injected) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }
  try {
    return res.json(await action(getService(req)));
  } catch (error) {
    if (error instanceof PaymentRefundError && error.code === 'CANCELLATION_UNAVAILABLE') {
      return res.status(503).json({
        error: {
          code: 'CANCELLATION_UNAVAILABLE',
          message: 'Dịch vụ hoàn tiền tạm không khả dụng.',
          details: null,
        },
      });
    }
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError(event, error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function createBookingHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }

  try {
    const customer = getCustomer(req);
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dữ liệu đặt vé không hợp lệ.',
          details: validationDetails(parsed.error),
        },
      });
    }
    const idempotency = idempotencyKeySchema.safeParse(req.get('Idempotency-Key'));
    if (!idempotency.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Idempotency-Key bắt buộc và phải là UUID hợp lệ.',
          details: [{ field: 'Idempotency-Key', message: idempotency.error.issues[0].message }],
        },
      });
    }
    const service = getService(req);
    const body = await service.createBooking(parsed.data, customer, idempotency.data);
    return res.status(201).json(body);
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError('BOOKING_CREATE_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function releaseBookingHoldHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsed = bookingIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Mã booking không hợp lệ.', details: null },
    });
  }

  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }

  try {
    const customer = getCustomer(req);
    const service = getService(req);
    const body = await service.releaseBookingHold(parsed.data.id, {
      customer,
      guestCheckoutToken: req.get('X-Guest-Checkout-Token'),
    });
    return res.json(body);
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError('BOOKING_HOLD_RELEASE_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function cancelBookingHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsedId = bookingIdParamSchema.safeParse(req.params);
  const parsedBody = cancelBookingBodySchema.safeParse(req.body ?? {});
  if (!parsedId.success || !parsedBody.success) {
    const error = parsedId.success ? parsedBody.error : parsedId.error;
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Yêu cầu hủy booking không hợp lệ.',
        details: validationDetails(error),
      },
    });
  }
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: {
        code: 'CANCELLATION_UNAVAILABLE',
        message: 'Dịch vụ hủy vé tạm không khả dụng.',
        details: null,
      },
    });
  }

  const actor = req.user
    ? { type: 'customer', userId: req.user.userId }
    : { type: 'guest' };
  if (req.user && req.user.role !== 'customer') {
    return res.status(403).json({
      error: { code: 'FORBIDDEN_ROLE', message: 'Chỉ Customer hoặc Guest mới được hủy vé.', details: null },
    });
  }
  if (actor.type === 'guest' && !parsedBody.data.lookupId) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Guest phải cung cấp lookupId và mã xác minh.', details: null },
    });
  }
  if (actor.type === 'customer' && parsedBody.data.lookupId) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Customer hủy booking bằng JWT, không dùng OTP Guest.', details: null },
    });
  }

  try {
    const refundClient = req.app.get('paymentRefundClient') || createPaymentRefundClient({
      serviceIdentity: req.app.locals.serviceIdentity,
    });
    const processCancellation = req.app.get('cancellationProcessor')
      || processBookingCancellation;
    const result = await processCancellation(db, refundClient, {
      bookingId: parsedId.data.id,
      actor,
      guestAccess: parsedBody.data,
      ip: req.ip,
      ticketLookupSecret: process.env.TICKET_LOOKUP_SECRET,
    });
    if (result.notificationDue && result.notification?.email) {
      const notifier = req.app.get('cancellationNotifier') || createCancellationNotifier();
      if (notifier.configured && typeof notifier.sendCancellation === 'function') {
        try {
          await recordCancellationNotificationAttempt(db, {
            bookingId: result.data.bookingId,
            intentId: result.notification.intentId,
          });
          await notifier.sendCancellation(result.notification);
          await markCancellationNotificationSent(db, {
            bookingId: result.data.bookingId,
            intentId: result.notification.intentId,
          });
        } catch {
          req.log?.warn({
            event: 'cancellation_notification_failed',
            intentId: result.notification.intentId,
          }, 'cancellation notification failed');
        }
      }
    }
    return res.status(result.httpStatus).json({ data: result.data });
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError('BOOKING_CANCELLATION_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể xử lý yêu cầu hủy vé.', details: null },
    });
  }
}

export async function listProductsHandler(req, res) {
  const db = req.app.locals.db;
  if (!db && !req.app?.get('bookingService')) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }
  try {
    const service = getService(req);
    return res.json(await service.listProducts());
  } catch (error) {
    logUnexpectedBookingError('PRODUCT_LIST_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể tải danh mục sản phẩm.', details: null },
    });
  }
}

export async function getCustomerBookingHistoryHandler(req, res) {
  const filters = parseQuery(req, res, customerBookingHistoryQuerySchema);
  if (!filters) return undefined;
  return executeBookingRead(
    req,
    res,
    'BOOKING_HISTORY_ERROR',
    (service) => service.getCustomerHistory(filters, req.user),
  );
}

export async function getCustomerBookingDetailHandler(req, res) {
  const parsed = bookingReferenceParamSchema.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Mã booking không hợp lệ.', details: null },
    });
  }
  return executeBookingRead(
    req,
    res,
    'BOOKING_DETAIL_ERROR',
    (service) => service.getCustomerBooking(parsed.data.referenceCode, req.user),
  );
}

export async function getAdminBookingsHandler(req, res) {
  const filters = parseQuery(req, res, adminBookingListQuerySchema);
  if (!filters) return undefined;
  return executeBookingRead(
    req,
    res,
    'BOOKING_ADMIN_LIST_ERROR',
    (service) => service.getManagedBookings(filters, req.user),
  );
}
