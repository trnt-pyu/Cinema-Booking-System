import * as z from 'zod';
import { createAuthSchemas } from '../../../../shared/validation/auth.js';

export const { registerSchema, loginSchema, verifyEmailSchema, forgotPasswordSchema, resetPasswordSchema, refreshSchema, logoutSchema, sessionUserSchema } = createAuthSchemas(z);
