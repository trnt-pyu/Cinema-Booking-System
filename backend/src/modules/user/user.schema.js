import * as z from 'zod';
import { registerSchema } from '../auth/auth.validation.js';

export const updateSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']),
  cinemaIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length ||
      (!['staff', 'manager'].includes(value.role) && value.cinemaIds.length)) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp không hợp lệ cho vai trò này.' });
  }
});

export const createStaffSchema = registerSchema.extend({ cinemaIds: z.array(z.string().uuid()).max(100) }).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp bị trùng.' });
  }
});

export const patchSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']).optional(),
  cinemaIds: z.array(z.string().uuid()).max(100).optional(),
}).strict().refine((value) => value.role !== undefined || value.cinemaIds !== undefined);

export const userIdSchema = z.string().uuid();

// GET /admin/users?page=: keeps the documented lenient behaviour (missing or invalid means page 1, capped at 100000).
export const listQuerySchema = z.object({
  page: z.any().optional().transform((value) => Math.max(1, Math.min(100000, Number.parseInt(value, 10) || 1))),
});
