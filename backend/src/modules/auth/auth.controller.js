import {
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  verifyEmailSchema,
} from './auth.validation.js';

function validationDetails(error) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

function sendValidationError(res, error) {
  return res.status(400).json({
    error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: validationDetails(error) },
  });
}

function sendServiceError(res, error) {
  const responses = {
    CONFLICT: [409, 'CONFLICT', 'Email already registered'],
    INVALID_CODE: [400, 'INVALID_CODE', 'Invalid or expired verification code'],
    UNAUTHORIZED: [401, 'UNAUTHORIZED', 'Invalid credentials or refresh token'],
    EMAIL_NOT_VERIFIED: [403, 'EMAIL_NOT_VERIFIED', 'Email verification is required'],
    NOTIFICATION_UNAVAILABLE: [503, 'NOTIFICATION_UNAVAILABLE', 'Verification email could not be sent'],
    UNAVAILABLE: [503, 'AUTH_UNAVAILABLE', 'Authentication service is unavailable'],
  };
  const response = responses[error];
  if (!response) return null;
  return res.status(response[0]).json({
    error: { code: response[1], message: response[2], details: null },
  });
}

export function createAuthController(authService) {
  return {
    async register(req, res) {
      const result = registerSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.register(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(201).json({
        data: { userId: output.userId, email: result.data.email, emailVerified: false },
      });
    },

    async login(req, res) {
      const result = loginSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.login(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: output });
    },

    async verifyEmail(req, res) {
      const result = verifyEmailSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.verifyEmail(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: output });
    },

    async refresh(req, res) {
      const result = refreshSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.refresh(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: output });
    },

    async logout(req, res) {
      const result = logoutSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.logout(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: output });
    },
  };
}
