import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';

export const userRouter = Router();
// Runs before authenticate, which would otherwise answer a missing database with AUTH_DATABASE_UNAVAILABLE.
function requireProfileDatabase(req, res, next) {
  if (!req.app.locals.db) return res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ hồ sơ chưa sẵn sàng.', details: null } });
  return next();
}
userRouter.get('/users/me', requireProfileDatabase, authenticate, async (req, res) => {
  const db = req.app.locals.db;
  const user = await db('users').where({ id: req.user.userId }).first(['id', 'email', 'role', 'email_verified']);
  if (!user) return res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Không tìm thấy tài khoản.', details: null } });
  return res.json({ data: { id: user.id, email: user.email, role: user.role, emailVerified: user.email_verified, cinemaId: req.user.cinemaId ?? null, ...(req.user.cinemaIds ? { cinemaIds: req.user.cinemaIds } : {}) } });
});
