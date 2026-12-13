import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import {
  adminBookingListQuerySchema,
  cancelBookingBodySchema,
  bookingIdParamSchema,
  bookingReferenceParamSchema,
  createBookingSchema,
  customerBookingHistoryQuerySchema,
  idempotencyKeySchema,
} from './booking.schema.js';
import { validationDetails } from '../../utils/validation.js';
import { logModuleError, outboundRequestIdHeaders } from '../../config/security-logger.js';
import { createPaymentRefundClient } from './payment-refund.client.js';
import { createPaymentCancellationClient } from './payment-cancellation.client.js';
import { createCancellationProcessor } from './booking.cancellation.service.js';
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
    paymentHistory: req.app.locals.paymentHistory
      ? (ids) => req.app.locals.paymentHistory(ids, outboundRequestIdHeaders(req)['X-Request-Id']) : undefined,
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
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu yêu cầu hủy booking không hợp lệ.',
        details: !parsedId.success
          ? validationDetails(parsedId.error)
          : validationDetails(parsedBody.error),
      },
    });
  }
  const actor = req.user
    ? { type: 'customer', userId: req.user.userId }
    : { type: 'guest' };
  if (req.user?.role && req.user.role !== 'customer') {
    return res.status(403).json({
      error: { code: 'FORBIDDEN_ROLE', message: 'Chỉ Customer được đăng nhập để hủy booking.', details: null },
    });
  }
  if (
    (actor.type === 'customer' && Object.keys(parsedBody.data).length > 0)
    || (actor.type === 'guest' && Object.keys(parsedBody.data).length === 0)
  ) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Thông tin xác thực hủy booking không hợp lệ.', details: null },
    });
  }
  if (!req.app.locals.db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }

  let refundClient = req.app.get('paymentRefundClient');
  if (!refundClient) {
    try {
      const createClient = process.env.C10_PAYMENT_OWNERSHIP_ENABLED === 'true'
        ? createPaymentCancellationClient : createPaymentRefundClient;
      refundClient = createClient({
        serviceIdentity: req.app.locals.serviceIdentity,
      });
    } catch {
      return res.status(503).json({
        error: { code: 'CANCELLATION_UNAVAILABLE', message: 'Dịch vụ hoàn tiền chưa được cấu hình.', details: null },
      });
    }
    req.app.set('paymentRefundClient', refundClient);
  }
  let notifier = req.app.get('cancellationNotifier');
  if (!notifier) {
    try {
      notifier = createCancellationNotifier({
        businessNotifications: req.app.locals.businessNotifications,
        requestId: outboundRequestIdHeaders(req)['X-Request-Id'],
      });
    } catch (error) {
      logUnexpectedBookingError('BOOKING_CANCELLATION_NOTIFIER_CONFIG_ERROR', error, req);
      return res.status(503).json({
        error: { code: 'CANCELLATION_UNAVAILABLE', message: 'Dịch vụ thông báo hủy chưa được cấu hình.', details: null },
      });
    }
  }

  const input = {
    bookingId: parsedId.data.id,
    actor,
    guestAccess: actor.type === 'guest' ? parsedBody.data : {},
    requestIp: req.ip,
  };
  const processor = req.app.get('cancellationProcessor');
  try {
    const result = processor
      ? await processor(req.app.locals.db, { refundClient, notifier }, input)
      : await createCancellationProcessor(req.app.locals.db, refundClient, { notifier })(input);
    return res.status(result.httpStatus).json({ data: result.data });
  } catch (error) {
    if (error?.status === 429 && error?.code === 'RATE_LIMITED') {
      return res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Bạn đã thực hiện quá nhiều yêu cầu.', details: null },
      });
    }
    if (error?.status === 503 && error?.code === 'LOOKUP_UNAVAILABLE') {
      return res.status(503).json({
        error: { code: 'CANCELLATION_UNAVAILABLE', message: 'Dịch vụ xác minh Guest chưa được cấu hình.', details: null },
      });
    }
    if (error?.code === 'INVALID_OR_EXPIRED_CODE') {
      return res.status(400).json({
        error: { code: 'INVALID_OR_EXPIRED_CODE', message: 'Mã xác minh không đúng hoặc đã hết hạn.', details: null },
      });
    }
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError('BOOKING_CANCELLATION_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể xử lý yêu cầu hủy.', details: null },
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
