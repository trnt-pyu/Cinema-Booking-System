import { z } from 'zod';
import { createAuthSchemas } from '../../../../shared/validation/auth.js';

const schemas = createAuthSchemas(z, { frontend: true });
export const { loginSchema, registerSchema } = schemas;
export const verifySchema = schemas.verifyEmailSchema;
export const forgotSchema = schemas.forgotPasswordSchema;
export const resetSchema = z.object({
  password: registerSchema.shape.password,
  confirm: z.string(),
}).refine((values) => values.password === values.confirm, {
  path: ['confirm'],
  message: 'Mật khẩu nhập lại không khớp',
});
