import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';

export const userRouter = Router();
userRouter.get('/users/me', authenticate, async (req, res) => {
  const db = req.app.locals.db;
  if (!db) return res.status(503).json({ error: { code: 'UNAVAILABLE', message: 'Dịch vụ hồ sơ chưa sẵn sàng.', details: null } });
  const user = await db('users').where({ id: req.user.userId }).first(['id', 'email', 'role', 'email_verified']);
  if (!user) return res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Không tìm thấy tài khoản.', details: null } });
  return res.json({ data: { id: user.id, email: user.email, role: user.role, emailVerified: user.email_verified, cinemaId: req.user.cinemaIds?.[0] ?? req.user.cinemaId ?? null, ...(req.user.cinemaIds ? { cinemaIds: req.user.cinemaIds } : {}) } });
});
