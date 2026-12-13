export function createAuthSchemas(z, { frontend = false } = {}) {

const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const email = (frontend ? z.string().trim() : z.string().trim().toLowerCase()).max(254, frontend ? 'Email tối đa 254 ký tự' : 'Email must be at most 254 characters').email(frontend ? 'Email không hợp lệ' : 'Invalid email format');
// Bounds password-hash work (legacy scrypt and bcrypt) on unauthenticated input.
const passwordMax = z.string().max(128, frontend ? 'Mật khẩu tối đa 128 ký tự' : 'Password must be at most 128 characters');

const registerSchema = z.object({
  email,
  password: passwordMax
    .min(8, frontend ? 'Mật khẩu cần ít nhất 8 ký tự' : 'Password must be at least 8 characters')
    .regex(passwordRegex, frontend ? 'Cần chữ hoa, chữ thường và chữ số' : 'Password must contain at least 1 uppercase, 1 lowercase, and 1 digit'),
});

const loginSchema = z.object({
  email,
  password: passwordMax.min(1, frontend ? 'Vui lòng nhập mật khẩu' : 'Password is required'),
});

const verifyEmailSchema = z.object({
  email,
  code: z.string().regex(/^\d{6}$/, frontend ? 'Mã xác thực gồm 6 chữ số' : 'Verification code must be 6 digits'),
  password: registerSchema.shape.password,
});

const forgotPasswordSchema = z.object({ email });

// 32 random bytes encoded as base64url are 43 characters; the bounds only cap work on unauthenticated input.
const resetPasswordSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, frontend ? 'Liên kết đặt lại mật khẩu không hợp lệ' : 'Reset token is invalid'),
  password: registerSchema.shape.password,
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

const logoutSchema = refreshSchema;
const sessionUserSchema = z.string().uuid();

return { registerSchema, loginSchema, verifyEmailSchema, forgotPasswordSchema, resetPasswordSchema, refreshSchema, logoutSchema, sessionUserSchema };
}
