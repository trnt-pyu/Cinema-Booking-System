import { afterEach, describe, expect, it, vi } from 'vitest';
import { authRequest } from './auth.api.js';

afterEach(() => vi.unstubAllGlobals());
describe('authentication API', () => {
  it('posts credentials to the real endpoint and returns data', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { accessToken: 'token' } }) });
    vi.stubGlobal('fetch', fetch);
    await expect(authRequest('/auth/login', { email: 'a@example.com', password: 'Password1' })).resolves.toEqual({ accessToken: 'token' });
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/login', expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'a@example.com', password: 'Password1' }) }));
  });
  it('exposes backend errors without returning mock data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'Verify email' } }) }));
    await expect(authRequest('/auth/login', {})).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED', status: 403 });
  });
});
