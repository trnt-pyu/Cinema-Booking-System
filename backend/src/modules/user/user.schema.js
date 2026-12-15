import * as z from 'zod';
import { registerSchema } from '../auth/auth.validation.js';
import { createUserSchemas } from '../../../../shared/validation/user.js';

export const { profileSchema, updateSchema, createStaffSchema, patchSchema, userIdSchema } = createUserSchemas(z, registerSchema);

// GET /admin/users retains lenient pagination and caps it at 100000.
export const listQuerySchema = z.object({
  page: z.any().optional().transform((value) => Math.max(1, Math.min(100000, Number.parseInt(value, 10) || 1))),
});
