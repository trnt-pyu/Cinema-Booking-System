import { logModuleError } from '../../config/security-logger.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { CheckinError, checkInTicket, listAttendees, listCheckinShowtimes, pageInput } from './ticket.checkin.service.js';

export function checkinNoStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  next();
}
export function checkinRole(req, res, next) {
  if (!['staff', 'manager'].includes(req.user?.role)) return res.status(403).json({ error: { code: 'FORBIDDEN_ROLE', message: 'Chỉ Staff/Manager được soát vé.', details: null } });
  return next();
}
export const checkinAuth = [checkinNoStore, authenticate, checkinRole];
function parsePage(query) {
  const result = pageInput.safeParse(query);
  if (!result.success) throw new CheckinError(400, 'VALIDATION_ERROR', 'Tham số phân trang không hợp lệ.');
  return result.data;
}
function handler(work) {
  return async (req, res) => {
    try {
      const db = req.app.locals.db;
      if (!db) throw new CheckinError(503, 'DATABASE_UNAVAILABLE', 'Dịch vụ tạm không khả dụng.');
      return res.json(await work(db, req));
    } catch (err) {
      if (err instanceof CheckinError) return res.status(err.status).json({ error: { code: err.code, message: err.message, details: null } });
      // Never log QR, bearer tokens, request body, or DB error bindings.
      logModuleError(req, 'CHECKIN_UNEXPECTED_ERROR');
      return res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null } });
    }
  };
}
export const checkinHandler = handler(async (db, req) => ({ data: await checkInTicket(db, req.user, req.body) }));
export const attendeesHandler = handler((db, req) => listAttendees(db, req.user, req.params.id, parsePage(req.query)));
export const checkinShowtimesHandler = handler((db, req) => listCheckinShowtimes(db, req.user, parsePage(req.query)));
