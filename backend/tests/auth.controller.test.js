import { describe, expect, it, vi } from 'vitest';
import { createAuthController } from '../src/modules/auth/auth.controller.js';

function response() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe('authentication controller', () => {
  it('validates registration before calling the service', async () => {
    const service = { register: vi.fn() };
    const res = response();

    await createAuthController(service).register(
      { body: { email: 'invalid', password: 'short' } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(400);
    expect(service.register).not.toHaveBeenCalled();
  });

  it('returns tokens from login', async () => {
    const service = {
      login: vi.fn().mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresIn: 900,
      }),
    };
    const res = response();

    await createAuthController(service).login(
      { body: { email: 'customer@example.com', password: 'Password1' } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      data: { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 },
    });
  });

  it.each(['refresh', 'logout'])('validates %s payloads', async (operation) => {
    const service = { [operation]: vi.fn() };
    const res = response();

    await createAuthController(service)[operation]({ body: {} }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(service[operation]).not.toHaveBeenCalled();
  });

  it('returns a successful logout response', async () => {
    const service = { logout: vi.fn().mockResolvedValue({ loggedOut: true }) };
    const res = response();

    await createAuthController(service).logout(
      { body: { refreshToken: 'refresh' } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ data: { loggedOut: true } });
  });

  it('returns 503 when verification delivery is unavailable', async () => {
    const service = {
      register: vi.fn().mockResolvedValue({ error: 'NOTIFICATION_UNAVAILABLE' }),
    };
    const res = response();

    await createAuthController(service).register(
      { body: { email: 'customer@example.com', password: 'Password1' } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'NOTIFICATION_UNAVAILABLE',
        message: 'Verification email could not be sent',
        details: null,
      },
    });
  });

  it('includes null details in service error responses', async () => {
    const service = { login: vi.fn().mockResolvedValue({ error: 'UNAUTHORIZED' }) };
    const res = response();

    await createAuthController(service).login(
      { body: { email: 'customer@example.com', password: 'Password1' } },
      res,
    );

    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Invalid credentials or refresh token',
        details: null,
      },
    });
  });
});
