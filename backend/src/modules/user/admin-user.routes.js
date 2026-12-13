import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { getAuthService } from '../auth/auth.routes.js';
import { outboundRequestIdHeaders } from '../../config/security-logger.js';
import { createStaffSchema, listQuerySchema, patchSchema, updateSchema, userIdSchema } from './user.schema.js';

export const adminUserRouter = Router();
async function databaseOperation(operation) {
  try {
    return await operation();
  } catch {
    const error = new Error('Không thể truy cập dữ liệu quản lý người dùng.');
    error.code = 'ADMIN_USER_DATABASE_UNAVAILABLE';
    throw error;
  }
}
adminUserRouter.use('/admin/users', authenticate, async (req, res, next) => {
  const db = req.app.locals.db;
  if (!db) return res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ chưa sẵn sàng.', details: null } });
  const actor = await databaseOperation(() => db('users').where({ id: req.user.userId }).first('role'));
  if (!actor || actor.role !== 'admin' || req.user.role !== 'admin') {
    return res.status(403).json({ error: { code: 'FORBIDDEN_ROLE', message: 'Chỉ quản trị viên được quản lý người dùng.', details: null } });
  }
  return next();
});

adminUserRouter.get('/admin/users', async (req, res) => {
  const db = req.app.locals.db;
  const { page } = listQuerySchema.parse(req.query);
  const { users, assignments, total } = await databaseOperation(async () => {
    const users = await db('users').select('id', 'email', 'role', 'email_verified').orderBy('email').limit(50).offset((page - 1) * 50);
    const assignments = await db('staff_assignments').whereIn('user_id', users.map((user) => user.id)).orderBy('cinema_id').select('user_id', 'cinema_id');
    const count = await db('users').count({ total: '*' }).first();
    return { users, assignments, total: Number(count.total) };
  });
  return res.json({ data: users.map((user) => ({ id: user.id, email: user.email, role: user.role, emailVerified: user.email_verified, cinemaIds: assignments.filter((a) => a.user_id === user.id).map((a) => a.cinema_id) })), pagination: { page, limit: 50, total, totalPages: Math.ceil(total / 50) } });
});

adminUserRouter.post('/admin/users', async (req, res) => {
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.', details: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) } });
  const result = await databaseOperation(() => getAuthService(req).createStaff(parsed.data, { requestId: outboundRequestIdHeaders(req)['X-Request-Id'] }));
  if (result.error) {
    const status = result.error === 'CONFLICT' ? 409 : result.error === 'INVALID_CINEMA' ? 400 : 503;
    return res.status(status).json({ error: { code: result.error === 'INVALID_CINEMA' ? 'VALIDATION_ERROR' : result.error, message: result.error === 'CONFLICT' ? 'Email đã được đăng ký.' : result.error === 'INVALID_CINEMA' ? 'Rạp không tồn tại.' : result.error === 'AUTH_NOT_CONFIGURED' ? 'Authentication service is not configured' : 'Không thể gửi email xác thực.', details: null } });
  }
  return res.status(201).json({ data: { userId: result.userId, email: parsed.data.email, role: 'staff', emailVerified: false } });
});

// Admin-only: re-send the verification code of an unverified Staff/Manager/Admin account (public sign-up cannot).
adminUserRouter.post('/admin/users/:id/resend-verification', async (req, res) => {
  if (!userIdSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.', details: [{ field: 'id', message: 'UUID không hợp lệ.' }] } });
  }
  const result = await databaseOperation(() => getAuthService(req).resendStaffVerification({ userId: req.params.id.toLowerCase() }, { requestId: outboundRequestIdHeaders(req)['X-Request-Id'] }));
  if (result.error === 'RATE_LIMITED') {
    res.set('Retry-After', '900');
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Đã gửi quá nhiều mã, vui lòng thử lại sau.', details: null } });
  }
  if (result.error) {
    const status = result.error === 'NOT_FOUND' ? 404 : 503;
    const message = result.error === 'NOT_FOUND' ? 'Không có tài khoản đặc quyền nào đang chờ xác thực email.'
      : result.error === 'AUTH_NOT_CONFIGURED' ? 'Authentication service is not configured' : 'Không thể gửi email xác thực.';
    return res.status(status).json({ error: { code: result.error, message, details: null } });
  }
  return res.status(202).json({ data: { accepted: true, expiresAt: result.expiresAt } });
});

adminUserRouter.route('/admin/users/:id').put(updateUser).patch(updateUser);
async function updateUser(req, res) {
  const parsed = (req.method === 'PATCH' ? patchSchema : updateSchema).safeParse(req.body);
  if (!userIdSchema.safeParse(req.params.id).success || !parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.', details: parsed.success ? [{ field: 'id', message: 'UUID không hợp lệ.' }] : parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) } });
  }
  if (req.params.id.toLowerCase() === req.user.userId.toLowerCase()) {
    return res.status(403).json({ error: { code: 'FORBIDDEN_ROLE', message: 'Không thể tự thay đổi quyền của mình.', details: null } });
  }
  const db = req.app.locals.db;
  let values = parsed.data;
  const result = await databaseOperation(() => db.transaction(async (trx) => {
    const admins = await trx('users').where({ role: 'admin' }).orderBy('id').forUpdate().select('id', 'authorization_version');
    if (!admins.some((admin) => admin.id === req.user.userId && admin.authorization_version === req.user.authVersion)) return 'FORBIDDEN';
    const user = await trx('users').where({ id: req.params.id }).forUpdate().first('id', 'role');
    if (!user) return 'NOT_FOUND';
    if (req.method === 'PATCH') {
      const ids = await trx('staff_assignments').where({ user_id: user.id }).pluck('cinema_id');
      const role = values.role ?? user.role;
      values = { role, cinemaIds: values.cinemaIds ?? (['staff', 'manager'].includes(role) ? ids : []) };
      if (!updateSchema.safeParse(values).success) return 'INVALID_CINEMA';
    }
    if (user.role === 'admin' && values.role !== 'admin' && admins.length <= 1) return 'LAST_ADMIN';
    const cinemas = await trx('cinemas').whereIn('id', values.cinemaIds).select('id');
    if (cinemas.length !== values.cinemaIds.length) return 'INVALID_CINEMA';
    if (user.role !== values.role) {
      await trx('refresh_sessions').where({ user_id: user.id }).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
    }
    await trx('staff_assignments').where({ user_id: user.id }).delete();
    await trx('users').where({ id: user.id }).update({ role: values.role, updated_at: trx.fn.now(), ...(user.role !== values.role ? { authorization_version: trx.raw('authorization_version + 1') } : {}) });
    if (values.cinemaIds.length) await trx('staff_assignments').insert(values.cinemaIds.map((cinemaId) => ({ user_id: user.id, cinema_id: cinemaId, role: values.role })));
    return 'OK';
  }));
  if (result !== 'OK') return res.status(result === 'NOT_FOUND' ? 404 : result === 'FORBIDDEN' ? 403 : 400).json({ error: { code: result === 'NOT_FOUND' ? 'RESOURCE_NOT_FOUND' : result === 'FORBIDDEN' ? 'FORBIDDEN_ROLE' : 'VALIDATION_ERROR', message: result === 'NOT_FOUND' ? 'Không tìm thấy tài khoản.' : result === 'FORBIDDEN' ? 'Không có quyền quản lý người dùng.' : result === 'LAST_ADMIN' ? 'Hệ thống phải có ít nhất một quản trị viên.' : 'Rạp không tồn tại.', details: null } });
  return res.json({ data: { id: req.params.id, ...values } });
}

adminUserRouter.use((error, _req, res, next) => {
  if (error.code !== 'ADMIN_USER_DATABASE_UNAVAILABLE') return next(error);
  return res.status(503).json({ error: { code: error.code, message: error.message, details: null } });
});
