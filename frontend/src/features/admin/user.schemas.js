import { z } from 'zod';
import { registerSchema } from '../auth/auth.schemas.js';
import { createUserSchemas } from '../../../../shared/validation/user.js';

export const { profileSchema, createStaffSchema, updateSchema, patchSchema, userIdSchema } = createUserSchemas(z, registerSchema, { normalizeEmail: true });
