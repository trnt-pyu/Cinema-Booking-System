import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.middleware.js';
import { getAuthService } from '../auth/auth.routes.js';
import { registerSchema } from '../auth/auth.validation.js';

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
const updateSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']),
  cinemaIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length ||
      (!['staff', 'manager'].includes(value.role) && value.cinemaIds.length)) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp không hợp lệ cho vai trò này.' });
  }
});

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
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
  const { users, assignments, total } = await databaseOperation(async () => {
    const users = await db('users').select('id', 'email', 'role', 'email_verified').orderBy('email').limit(50).offset((page - 1) * 50);
    const assignments = await db('staff_assignments').whereIn('user_id', users.map((user) => user.id)).orderBy('cinema_id').select('user_id', 'cinema_id');
    const count = await db('users').count({ total: '*' }).first();
    return { users, assignments, total: Number(count.total) };
  });
  return res.json({ data: users.map((user) => ({ id: user.id, email: user.email, role: user.role, emailVerified: user.email_verified, cinemaIds: assignments.filter((a) => a.user_id === user.id).map((a) => a.cinema_id) })), pagination: { page, limit: 50, total, totalPages: Math.ceil(total / 50) } });
});

const createStaffSchema = registerSchema.extend({ cinemaIds: z.array(z.string().uuid()).max(100) }).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp bị trùng.' });
  }
});

adminUserRouter.post('/admin/users', async (req, res) => {
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.', details: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) } });
  const result = await databaseOperation(() => getAuthService(req).createStaff(parsed.data));
  if (result.error) {
    const status = result.error === 'CONFLICT' ? 409 : result.error === 'INVALID_CINEMA' ? 400 : 503;
    return res.status(status).json({ error: { code: result.error === 'INVALID_CINEMA' ? 'VALIDATION_ERROR' : result.error, message: result.error === 'CONFLICT' ? 'Email đã được đăng ký.' : result.error === 'INVALID_CINEMA' ? 'Rạp không tồn tại.' : 'Không thể gửi email xác thực.', details: null } });
  }
  return res.status(201).json({ data: { userId: result.userId, email: parsed.data.email, role: 'staff', emailVerified: false } });
});

const patchSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']).optional(),
  cinemaIds: z.array(z.string().uuid()).max(100).optional(),
}).strict().refine((value) => value.role !== undefined || value.cinemaIds !== undefined);

adminUserRouter.route('/admin/users/:id').put(updateUser).patch(updateUser);
async function updateUser(req, res) {
  const parsed = (req.method === 'PATCH' ? patchSchema : updateSchema).safeParse(req.body);
  if (!z.string().uuid().safeParse(req.params.id).success || !parsed.success) {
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
