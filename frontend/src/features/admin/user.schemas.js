import { z } from 'zod';
import { registerSchema } from '../auth/auth.schemas.js';

export const createStaffSchema = registerSchema.extend({
  email: z.preprocess((value) => typeof value === 'string' ? value.trim().toLowerCase() : value, registerSchema.shape.email),
  cinemaIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp bị trùng.' });
  }
});

export const updateSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']),
  cinemaIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length ||
      (!['staff', 'manager'].includes(value.role) && value.cinemaIds.length)) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp không hợp lệ cho vai trò này.' });
  }
});

export const userIdSchema = z.string().uuid();

export const patchSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']).optional(),
  cinemaIds: z.array(z.string().uuid()).max(100).optional(),
}).strict().refine((value) => value.role !== undefined || value.cinemaIds !== undefined);
