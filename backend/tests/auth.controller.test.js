import { describe, expect, it, vi } from 'vitest';
import { createAuthController } from '../src/modules/auth/auth.controller.js';
import { trustedOrigin } from '../src/middleware/api-hardening.js';

function response() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  res.cookie = vi.fn(() => res);
  res.clearCookie = vi.fn(() => res);
  res.set = vi.fn(() => res);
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
        userId: '11111111-1111-4111-8111-111111111111',
      }),
    };
    const res = response();

    await createAuthController(service).login(
      { body: { email: 'customer@example.com', password: 'Password1' } },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      data: { accessToken: 'access', expiresIn: 900, userId: '11111111-1111-4111-8111-111111111111' },
    });
  });

  it.each(['refresh', 'logout'])('validates %s payloads', async (operation) => {
    const service = { [operation]: vi.fn() };
    const res = response();

    await createAuthController(service)[operation]({ headers: {}, get: () => undefined, body: {} }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(service[operation]).not.toHaveBeenCalled();
  });

  it('returns a successful logout response', async () => {
    const service = { logout: vi.fn().mockResolvedValue({ loggedOut: true }) };
    const res = response();

    await createAuthController(service).logout(
      { headers: { origin: trustedOrigin(), cookie: 'cinema_refresh=refresh' }, get: () => '11111111-1111-4111-8111-111111111111' },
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
        message: 'Email could not be sent. Please try again later.',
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

  it('returns 503 AUTH_NOT_CONFIGURED on login and refresh when JWT config is missing', async () => {
    const service = {
      login: vi.fn().mockResolvedValue({ error: 'AUTH_NOT_CONFIGURED' }),
      refresh: vi.fn().mockResolvedValue({ error: 'AUTH_NOT_CONFIGURED' }),
    };

    const loginRes = response();
    await createAuthController(service).login(
      { body: { email: 'customer@example.com', password: 'Password1' } },
      loginRes,
    );
    expect(loginRes.status).toHaveBeenCalledWith(503);
    expect(loginRes.cookie).not.toHaveBeenCalled();
    expect(loginRes.json).toHaveBeenCalledWith({
      error: {
        code: 'AUTH_NOT_CONFIGURED',
        message: 'Authentication service is not configured',
        details: null,
      },
    });

    const refreshRes = response();
    await createAuthController(service).refresh(
      { headers: { origin: trustedOrigin(), cookie: 'cinema_refresh=refresh' }, get: () => '11111111-1111-4111-8111-111111111111' },
      refreshRes,
    );
    expect(refreshRes.status).toHaveBeenCalledWith(503);
    expect(refreshRes.cookie).not.toHaveBeenCalled();
    expect(refreshRes.json).toHaveBeenCalledWith({
      error: {
        code: 'AUTH_NOT_CONFIGURED',
        message: 'Authentication service is not configured',
        details: null,
      },
    });
  });
});
