// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './AuthProvider.jsx';
import { authRequest, request } from './auth.api.js';

vi.mock('./auth.api.js', () => ({ authRequest: vi.fn(), request: vi.fn() }));
const tokens = (name) => ({ accessToken: `access-${name}`, userId: name, expiresIn: 31 });
let client;
function setup() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useAuth(), { wrapper: ({ children }) => <QueryClientProvider client={client}><AuthProvider>{children}</AuthProvider></QueryClientProvider> });
}
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('cookie session lifecycle', () => {
  it.each([
    ['role downgrade', { id: 'user-1', role: 'admin', cinemaIds: [] }, { id: 'user-1', role: 'customer', cinemaIds: [] }],
    ['assignment revocation', { id: 'user-1', role: 'manager', cinemaIds: ['a', 'b'] }, { id: 'user-1', role: 'manager', cinemaIds: ['b'] }],
  ])('clears cached private data after %s on a successful refresh', async (_label, before, after) => {
    authRequest.mockImplementation(async (path) => path === '/auth/login' ? tokens('first') : tokens('refreshed'));
    request.mockImplementation(async (_path, { token }) => token === 'access-first' ? before : after);
    const { result } = setup();
    await act(async () => { await result.current.login('first', 'password'); });
    client.setQueryData(['report-revenue', 'a'], { total: 123 });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.user).toEqual(after);
    expect(client.getQueryData(['report-revenue', 'a'])).toBeUndefined();
  });

  it('keeps cached data when assignment order changes but scope does not', async () => {
    authRequest.mockImplementation(async (path) => path === '/auth/login' ? tokens('first') : tokens('refreshed'));
    request.mockImplementation(async (_path, { token }) => ({ id: 'user-1', role: 'manager', cinemaIds: token === 'access-first' ? ['a', 'b'] : ['b', 'a'] }));
    const { result } = setup();
    await act(async () => { await result.current.login('first', 'password'); });
    client.setQueryData(['private'], 'retained');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(client.getQueryData(['private'])).toBe('retained');
  });

  it('clears cached data on failed refresh', async () => {
    authRequest.mockImplementation(async (path, body) => {
      if (path === '/auth/login') return tokens(body.email);
      if (path === '/auth/refresh') throw new Error('expired');
      return {};
    });
    request.mockImplementation(async (_path, { token }) => ({ id: token, role: 'customer' }));
    const { result } = setup();
    await act(async () => { await result.current.login('first', 'password'); });
    act(() => client.setQueryData(['private'], 'old data'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.user).toBeNull();
    expect(client.getQueryData(['private'])).toBeUndefined();
    expect(authRequest).toHaveBeenCalledWith('/auth/refresh', undefined, 'first');
  });
  it('waits for an in-flight refresh before logout and does not restore the old session', async () => {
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
    let logout;
    act(() => { logout = result.current.logout(); });
    expect(result.current.user).toBeNull();
    expect(authRequest).not.toHaveBeenCalledWith('/auth/logout', undefined, 'first');
    await act(async () => { resolveRefresh(tokens('first')); await logout; });
    expect(authRequest).toHaveBeenCalledWith('/auth/logout', undefined, 'first');
    expect(result.current.user).toBeNull();
    await act(async () => { await result.current.login('second', 'password'); });
    expect(result.current.user.id).toBe('access-second');
  });
});
