import { logger, logModuleError, outboundRequestIdHeaders } from '../../config/security-logger.js';
import { createTicketLookupService, TicketLookupError } from './ticket.lookup.service.js';
import { createTicketMailer } from '../notification/ticket.mailer.js';

// Keep the legacy SMTP transport lazy and shared when D11 is disabled.
let legacyMailer;
function serviceFor(req) {
  const injected = req.app.get('ticketLookupService');
  if (injected) return injected;
  const notifications = req.app.locals.businessNotifications;
  const mailer = notifications
    ? notifications.ticketLookupMailer({ requestId: outboundRequestIdHeaders(req)['X-Request-Id'] })
    : (legacyMailer ??= createTicketMailer());
  return createTicketLookupService(req.app.locals.db, {
    mailer,
    secret: process.env.TICKET_LOOKUP_SECRET,
    logger: req.log || logger,
  });
}

function errorReply(res, err) {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  if (err instanceof TicketLookupError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.status === 429 ? 'Quá nhiều yêu cầu, vui lòng thử lại sau.'
          : err.status === 503 ? 'Dịch vụ tra cứu đang tạm không khả dụng.'
            : err.code === 'VALIDATION_ERROR' ? 'Thông tin nhập không hợp lệ.'
              : 'Mã xác minh không đúng hoặc đã hết hạn.',
        details: null,
      },
    });
  }
  // Do not log raw request payload, OTP or QR credential.
  logModuleError(res.req, 'ticket_lookup_failure');
  return res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null } });
}

export async function requestTicketLookup(req, res) {
  try {
    const data = await serviceFor(req).request(req.body, req.ip);
    res.set('Cache-Control', 'no-store');
    return res.status(202).json({ data });
  } catch (err) { return errorReply(res, err); }
}

export async function verifyTicketLookup(req, res) {
  try {
    const data = await serviceFor(req).verify(req.body, req.ip);
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    return res.json({ data });
  } catch (err) { return errorReply(res, err); }
}
