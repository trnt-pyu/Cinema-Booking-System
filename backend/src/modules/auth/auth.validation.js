import * as z from 'zod';

const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const email = z.string().trim().toLowerCase().max(254, 'Email must be at most 254 characters').email('Invalid email format');
// Bounds the work scrypt does on unauthenticated input.
const passwordMax = z.string().max(128, 'Password must be at most 128 characters');

export const registerSchema = z.object({
  email,
  password: passwordMax
    .min(8, 'Password must be at least 8 characters')
    .regex(passwordRegex, 'Password must contain at least 1 uppercase, 1 lowercase, and 1 digit'),
});

export const loginSchema = z.object({
  email,
  password: passwordMax.min(1, 'Password is required'),
});

export const verifyEmailSchema = z.object({
  email,
  code: z.string().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
  password: registerSchema.shape.password,
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const logoutSchema = refreshSchema;
export const sessionUserSchema = z.string().uuid();
