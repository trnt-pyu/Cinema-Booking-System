// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './AuthProvider.jsx';
import { authRequest, request } from './auth.api.js';

vi.mock('./auth.api.js', () => ({ authRequest: vi.fn(), request: vi.fn() }));
const tokens = (name) => ({ accessToken: `access-${name}`, userId: `user-${name}`, expiresIn: 31 });
let client;
function setup() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useAuth(), { wrapper: ({ children }) => <QueryClientProvider client={client}><AuthProvider>{children}</AuthProvider></QueryClientProvider> });
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('auth session lifecycle', () => {
  it('clears cached private data when refresh fails and permits a new user to sign in', async () => {
    authRequest.mockImplementation(async (path, body) => {
      if (path === '/auth/login') return tokens(body.email);
      if (path === '/auth/refresh') throw new Error('expired');
      return {};
    });
    request.mockImplementation(async (_path, { token }) => ({ id: token, email: token, role: 'customer' }));
    const { result } = setup();
    await act(async () => { await result.current.login('first', 'password'); });
    act(() => { client.setQueryData(['private'], 'first user data'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.user).toBeNull();
    expect(client.getQueryData(['private'])).toBeUndefined();
    await act(async () => { await result.current.login('second', 'password'); });
    expect(result.current.user.id).toBe('access-second');
    expect(client.getQueryData(['private'])).toBeUndefined();
  });

  it('ignores an in-flight refresh after logout and a new login', async () => {
    let resolveRefresh;
    authRequest.mockImplementation((path, body) => {
      if (path === '/auth/login') return Promise.resolve(tokens(body.email));
      if (path === '/auth/refresh') return new Promise((resolve) => { resolveRefresh = resolve; });
      return Promise.resolve({});
    });
    request.mockImplementation(async (_path, { token }) => ({ id: token, role: 'customer' }));
    const { result } = setup();
    await act(async () => { await result.current.login('first', 'password'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(resolveRefresh).toBeTypeOf('function');
    await act(async () => {
      const logout = result.current.logout();
      const login = result.current.login('second', 'password');
      resolveRefresh(tokens('stale'));
      await Promise.all([logout, login]);
    });
    expect(authRequest).toHaveBeenCalledWith('/auth/refresh', undefined, 'user-first');
    expect(authRequest).toHaveBeenCalledWith('/auth/logout', undefined, 'user-first');
    expect(result.current.user.id).toBe('access-second');
    expect(result.current.token).toBe('access-second');
  });

  it('restores an authenticated customer from the refresh cookie after reload', async () => {
    vi.useRealTimers();
    window.sessionStorage.setItem('cinema-auth-session-user', 'customer-1');
    authRequest.mockResolvedValue(tokens('restored'));
    request.mockResolvedValue({
      id: 'customer-1',
      email: 'customer@example.com',
      role: 'customer',
    });

    const { result } = setup();

    await waitFor(() => expect(result.current.user?.role).toBe('customer'));
    expect(result.current.restoring).toBe(false);
    expect(authRequest).toHaveBeenCalledWith('/auth/refresh', undefined, 'customer-1');
    expect(request).toHaveBeenCalledWith('/users/me', { token: 'access-restored' });
    expect(window.sessionStorage.getItem('cinema-auth-session-user')).toBe('user-restored');
  });
});
