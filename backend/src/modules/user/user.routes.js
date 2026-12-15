import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../../middleware/auth.middleware.js';

import { profileSchema } from './user.schema.js';

export const userRouter = Router();
// Runs before authenticate, which would otherwise answer a missing database with AUTH_DATABASE_UNAVAILABLE.
function requireProfileDatabase(req, res, next) {
  if (!req.app.locals.db) return res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ hồ sơ chưa sẵn sàng.', details: null } });
  return next();
}
const profileFields = ['id', 'email', 'role', 'email_verified', 'full_name', 'phone', 'created_at'];

function sendProfile(req, res, user) {
  if (!user) return res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Không tìm thấy tài khoản.', details: null } });
  return res.json({ data: {
    id: user.id, email: user.email, role: user.role, emailVerified: user.email_verified,
    fullName: user.full_name, phone: user.phone, createdAt: user.created_at,
    cinemaId: req.user.cinemaId ?? null,
    ...(req.user.cinemaIds ? { cinemaIds: req.user.cinemaIds } : {}),
  } });
}

userRouter.get('/users/me', requireProfileDatabase, authenticate, async (req, res) => {
  const user = await req.app.locals.db('users').where({ id: req.user.userId }).first(profileFields);
  return sendProfile(req, res, user);
});

function profileLimitReached(_req, res) {
  res.set('Cache-Control', 'no-store');
  return res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu cập nhật hồ sơ. Vui lòng thử lại sau.', details: null },
  });
}

// Bound work before authentication, then cap writes independently per authenticated account.
const profileIngress = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-6',
  legacyHeaders: false,
  handler: profileLimitReached,
});
const profileWrites = rateLimit({
  windowMs: 60_000,
  limit: 10,
  keyGenerator: (req) => req.user.userId,
  standardHeaders: 'draft-6',
  legacyHeaders: false,
  handler: profileLimitReached,
});

userRouter.patch('/users/me', profileIngress, requireProfileDatabase, authenticate, profileWrites, async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    const details = parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }));
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Thông tin hồ sơ không hợp lệ.', details } });
  }
  const { fullName, phone } = parsed.data;
  const db = req.app.locals.db;
  const [user] = await db('users').where({ id: req.user.userId }).update({
    ...(fullName !== undefined && { full_name: fullName }),
    ...(phone !== undefined && { phone }),
    updated_at: db.fn.now(),
  }).returning(profileFields);
  return sendProfile(req, res, user);
});
