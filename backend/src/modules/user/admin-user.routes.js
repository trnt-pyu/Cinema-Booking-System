import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.middleware.js';

export const adminUserRouter = Router();
const updateSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']),
  cinemaIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds).size !== value.cinemaIds.length ||
      (!['staff', 'manager'].includes(value.role) && value.cinemaIds.length)) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp không hợp lệ cho vai trò này.' });
  }
});

adminUserRouter.use('/admin/users', authenticate, async (req, res, next) => {
  const db = req.app.locals.db;
  if (!db) return res.status(503).json({ error: { code: 'UNAVAILABLE', message: 'Dịch vụ chưa sẵn sàng.', details: null } });
  const actor = await db('users').where({ id: req.user.userId }).first('role');
  if (!actor || actor.role !== 'admin' || req.user.role !== 'admin') {
    return res.status(403).json({ error: { code: 'FORBIDDEN_ROLE', message: 'Chỉ quản trị viên được quản lý người dùng.', details: null } });
  }
  return next();
});

adminUserRouter.get('/admin/users', async (req, res) => {
  const db = req.app.locals.db;
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
  const users = await db('users').select('id', 'email', 'role', 'email_verified').orderBy('email').limit(50).offset((page - 1) * 50);
  const assignments = await db('staff_assignments').whereIn('user_id', users.map((user) => user.id)).orderBy('cinema_id').select('user_id', 'cinema_id');
  return res.json({ data: users.map((user) => ({ id: user.id, email: user.email, role: user.role, emailVerified: user.email_verified, cinemaIds: assignments.filter((a) => a.user_id === user.id).map((a) => a.cinema_id) })), page });
});

adminUserRouter.put('/admin/users/:id', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!z.string().uuid().safeParse(req.params.id).success || !parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.', details: null } });
  }
  if (req.params.id === req.user.userId) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Không thể tự thay đổi quyền của mình.', details: null } });
  }
  const db = req.app.locals.db;
  const result = await db.transaction(async (trx) => {
    const admins = await trx('users').where({ role: 'admin' }).orderBy('id').forUpdate().select('id');
    if (!admins.some((admin) => admin.id === req.user.userId)) return 'FORBIDDEN';
    const user = await trx('users').where({ id: req.params.id }).forUpdate().first('id');
    if (!user) return 'NOT_FOUND';
    const cinemas = await trx('cinemas').whereIn('id', parsed.data.cinemaIds).select('id');
    if (cinemas.length !== parsed.data.cinemaIds.length) return 'INVALID_CINEMA';
    await trx('staff_assignments').where({ user_id: user.id }).delete();
    await trx('users').where({ id: user.id }).update({ role: parsed.data.role, updated_at: trx.fn.now() });
    if (parsed.data.cinemaIds.length) await trx('staff_assignments').insert(parsed.data.cinemaIds.map((cinemaId) => ({ user_id: user.id, cinema_id: cinemaId, role: parsed.data.role })));
    return 'OK';
  });
  if (result !== 'OK') return res.status(result === 'NOT_FOUND' ? 404 : result === 'FORBIDDEN' ? 403 : 400).json({ error: { code: result, message: result === 'NOT_FOUND' ? 'Không tìm thấy tài khoản.' : result === 'FORBIDDEN' ? 'Không có quyền quản lý người dùng.' : 'Rạp không tồn tại.', details: null } });
  return res.json({ data: { id: req.params.id, ...parsed.data } });
});
