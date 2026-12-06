// @vitest-environment jsdom
import React, { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AuthProvider, useAuth } from './AuthProvider.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { authRequest, request } from './auth.api.js';

vi.mock('./auth.api.js', () => ({ authRequest: vi.fn(), request: vi.fn() }));
vi.mock('../admin/admin.api.js', () => ({ setAdminAccessToken: vi.fn() }));

const key = 'cinema.session-user-id';
const user = { id: 'b380bc86-ff9e-4a6b-ae2b-d0ee3694af37', role: 'customer' };
const otherUser = { ...user, id: '20247173-c703-4d38-a554-9b0f3a5f563d' };
const restored = { userId: user.id, accessToken: 'restored-token', expiresIn: 31 };
const loggedIn = { ...restored, userId: otherUser.id, accessToken: 'login-token' };
let client;

function Wrapper({ children }) {
  return <StrictMode><QueryClientProvider client={client}><AuthProvider>{children}</AuthProvider></QueryClientProvider></StrictMode>;
}

function setup() {
  return renderHook(() => useAuth(), { wrapper: Wrapper });
}

function deferRefresh() {
  globalThis.sessionStorage.setItem(key, user.id);
  let complete;
  authRequest.mockReturnValueOnce(new Promise((resolve) => { complete = resolve; }));
  return () => complete(restored);
}

function expectOnlyStoredId(id) {
  expect(globalThis.sessionStorage.length).toBe(1);
  expect(globalThis.sessionStorage.getItem(key)).toBe(id);
  expect(globalThis.localStorage.length).toBe(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  authRequest.mockResolvedValue(restored);
  request.mockResolvedValue(user);
});

afterEach(() => {
  cleanup();
  client.clear();
  globalThis.sessionStorage.clear();
  vi.useRealTimers();
});

it('restores a stored session exactly once under StrictMode', async () => {
  globalThis.sessionStorage.setItem(key, user.id);
  const { result } = setup();
  expect(result.current.status).toBe('restoring');
  await act(async () => {});
  expect(result.current).toMatchObject({ status: 'authenticated', user, token: restored.accessToken });
  expect(authRequest).toHaveBeenCalledExactlyOnceWith('/auth/refresh', undefined, user.id);
  expect(request).toHaveBeenCalledExactlyOnceWith('/users/me', { token: restored.accessToken });
  expectOnlyStoredId(user.id);
});

it.each([
  ['missing', null],
  ['invalid', 'not-a-uuid'],
])('starts as guest without network calls when the stored ID is %s', async (_label, id) => {
  if (id !== null) globalThis.sessionStorage.setItem(key, id);
  const { result } = setup();
  expect(result.current.status).toBe('guest');
  await act(async () => {});
  expect(globalThis.sessionStorage.getItem(key)).toBeNull();
  expect(authRequest).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it.each([
  ['refresh', authRequest],
  ['profile', request],
])('clears the stored ID and becomes guest without retry if %s fails', async (_label, failingRequest) => {
  globalThis.sessionStorage.setItem(key, user.id);
  failingRequest.mockRejectedValueOnce(new Error('expired'));
  const { result } = setup();
  await act(async () => {});
  expect(result.current).toMatchObject({ status: 'guest', user: null, token: null });
  expect(globalThis.sessionStorage.getItem(key)).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(authRequest).toHaveBeenCalledExactlyOnceWith('/auth/refresh', undefined, user.id);
});

it('lets a newer login win over an in-flight restore and stores only its account ID', async () => {
  const complete = deferRefresh();
  authRequest.mockResolvedValueOnce(loggedIn);
  request.mockResolvedValueOnce(otherUser);
  const { result } = setup();
  await act(async () => {});
  expect(authRequest).toHaveBeenCalledTimes(1);
  let login;
  act(() => { login = result.current.login('other@example.com', 'password'); });
  await act(async () => { complete(); await login; });
  expect(result.current).toMatchObject({ status: 'authenticated', user: otherUser, token: loggedIn.accessToken });
  expect(request).toHaveBeenCalledExactlyOnceWith('/users/me', { token: loggedIn.accessToken });
  expectOnlyStoredId(otherUser.id);
});

it('cancels an in-flight restore on logout and clears the stored ID and query cache', async () => {
  const complete = deferRefresh();
  const { result } = setup();
  await act(async () => {});
  expect(authRequest).toHaveBeenCalledTimes(1);
  client.setQueryData(['private'], 'cached');
  let logout;
  act(() => { logout = result.current.logout(); });
  expect(result.current.status).toBe('guest');
  expect(globalThis.sessionStorage.getItem(key)).toBeNull();
  expect(client.getQueryData(['private'])).toBeUndefined();
  expect(authRequest).toHaveBeenCalledTimes(1);
  await act(async () => { complete(); await logout; });
  expect(authRequest).toHaveBeenLastCalledWith('/auth/logout', undefined, user.id);
  expect(result.current).toMatchObject({ status: 'guest', user: null, token: null });
  expect(request).not.toHaveBeenCalled();
  expect(globalThis.sessionStorage.getItem(key)).toBeNull();
});

it('removes the stored ID and clears the query cache on authenticated logout', async () => {
  const { result } = setup();
  await act(async () => { await result.current.login('user@example.com', 'password'); });
  expectOnlyStoredId(user.id);
  client.setQueryData(['private'], 'cached');
  await act(async () => { await result.current.logout(); });
  expect(result.current.status).toBe('guest');
  expect(globalThis.sessionStorage.getItem(key)).toBeNull();
  expect(client.getQueryData(['private'])).toBeUndefined();
});

it('removes the stored ID when a scheduled refresh drops the session', async () => {
  const { result } = setup();
  await act(async () => { await result.current.login('user@example.com', 'password'); });
  expectOnlyStoredId(user.id);
  authRequest.mockRejectedValueOnce(new Error('expired'));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(result.current.status).toBe('guest');
  expect(globalThis.sessionStorage.getItem(key)).toBeNull();
});

function CurrentLocation() {
  const { pathname, search, state } = useLocation();
  return <p>{state?.from ? pathname + ' ← ' + state.from : pathname + search}</p>;
}

it.each([
  ['valid', '/profile?tab=account'],
  ['expired', '/login ← /profile?tab=account'],
])('waits on a protected URL before routing with a %s cookie', async (cookie, destination) => {
  globalThis.sessionStorage.setItem(key, user.id);
  authRequest.mockImplementationOnce(async () => {
    if (cookie === 'expired') throw new Error('expired');
    return restored;
  });
  render(<Wrapper><MemoryRouter initialEntries={['/profile?tab=account']}><Routes>
    <Route path="/profile" element={<ProtectedRoute><CurrentLocation /></ProtectedRoute>} />
    <Route path="/login" element={<CurrentLocation />} />
  </Routes></MemoryRouter></Wrapper>);
  expect(screen.getByRole('status').textContent).toBe('Đang khôi phục phiên đăng nhập...');
  expect(screen.queryByText(destination)).toBeNull();
  await act(async () => {});
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText(destination)).toBeTruthy();
});
