import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './auth.cookie.js';
import { validationDetails } from '../../utils/validation.js';
import { outboundRequestIdHeaders } from '../../config/security-logger.js';
import {
  forgotPasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  sessionUserSchema,
  verifyEmailSchema,
} from './auth.validation.js';

function sendValidationError(res, error) {
  return res.status(400).json({
    error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: validationDetails(error) },
  });
}

function sendServiceError(res, error) {
  const responses = {
    INVALID_CODE: [400, 'INVALID_CODE', 'Invalid or expired verification code'],
    INVALID_RESET_TOKEN: [400, 'INVALID_RESET_TOKEN', 'Invalid or expired reset link'],
    UNAUTHORIZED: [401, 'UNAUTHORIZED', 'Invalid credentials or refresh token'],
    SESSION_MISMATCH: [401, 'UNAUTHORIZED', 'Invalid credentials or refresh token'],
    EMAIL_NOT_VERIFIED: [403, 'EMAIL_NOT_VERIFIED', 'Email verification is required'],
    AUTH_NOT_CONFIGURED: [503, 'AUTH_NOT_CONFIGURED', 'Authentication service is not configured'],
    NOTIFICATION_UNAVAILABLE: [503, 'NOTIFICATION_UNAVAILABLE', 'Email could not be sent. Please try again later.'],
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
      const output = await authService.register(result.data, { requestId: outboundRequestIdHeaders(req)['X-Request-Id'] });
      if (sendServiceError(res, output.error)) return;
      // Same response whether or not the email already has an account (#110).
      return res.status(202).json({
        data: { email: result.data.email, message: 'If the address can be used, an email with the next steps has been sent.' },
      });
    },

    async login(req, res) {
      const result = loginSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.login(result.data);
      if (sendServiceError(res, output.error)) return;
      setRefreshCookie(res, output.refreshToken);
      res.set('Cache-Control', 'no-store');
      const data = { accessToken: output.accessToken, expiresIn: output.expiresIn, userId: output.userId };
      return res.status(200).json({ data });
    },

    async forgotPassword(req, res) {
      const result = forgotPasswordSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.requestPasswordReset(result.data, { requestId: outboundRequestIdHeaders(req)['X-Request-Id'] });
      if (sendServiceError(res, output.error)) return;
      return res.status(202).json({
        data: { message: 'If the address can be used, an email with the next steps has been sent.' },
      });
    },

    async resetPassword(req, res) {
      const result = resetPasswordSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.resetPassword(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: { passwordReset: true } });
    },

    async verifyEmail(req, res) {
      const result = verifyEmailSchema.safeParse(req.body);
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.verifyEmail(result.data);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: output });
    },

    async refresh(req, res) {
      const result = refreshSchema.extend({ userId: sessionUserSchema }).safeParse({ refreshToken: readRefreshCookie(req), userId: req.get('X-Session-User') });
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.refresh(result.data);
      if (sendServiceError(res, output.error)) return;
      setRefreshCookie(res, output.refreshToken);
      res.set('Cache-Control', 'no-store');
      const data = { accessToken: output.accessToken, expiresIn: output.expiresIn, userId: output.userId };
      return res.status(200).json({ data });
    },

    async logout(req, res) {
      const result = logoutSchema.extend({ userId: sessionUserSchema }).safeParse({ refreshToken: readRefreshCookie(req), userId: req.get('X-Session-User') });
      if (!result.success) return sendValidationError(res, result.error);
      const output = await authService.logout(result.data);
      res.set('Cache-Control', 'no-store');
      if (output.error !== 'SESSION_MISMATCH') clearRefreshCookie(res);
      if (sendServiceError(res, output.error)) return;
      return res.status(200).json({ data: output });
    },
  };
}
