import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setAdminAccessToken } from '../admin/admin.api.js';
import { authRequest, request } from './auth.api.js';

const AuthContext = createContext(null);
const SESSION_USER_KEY = 'cinema-auth-session-user';

function readSessionUserId() {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(SESSION_USER_KEY);
  } catch {
    return null;
  }
}

function writeSessionUserId(userId) {
  try {
    if (typeof window === 'undefined') return;
    if (userId) window.sessionStorage.setItem(SESSION_USER_KEY, userId);
    else window.sessionStorage.removeItem(SESSION_USER_KEY);
  } catch {
    // Authentication still works in memory when browser storage is unavailable.
  }
}

function authorizationChanged(previous, current) {
  const cinemas = (user) => [...(user.cinemaIds ?? (user.cinemaId ? [user.cinemaId] : []))].sort();
  return previous.id !== current.id || previous.role !== current.role || JSON.stringify(cinemas(previous)) !== JSON.stringify(cinemas(current));
}
export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState(null);
  const version = useRef(0);
  const pending = useRef(Promise.resolve());
  const restored = useRef(false);
  const [restoring, setRestoring] = useState(() => Boolean(readSessionUserId()));
  const enqueue = useCallback((task) => {
    const run = () => globalThis.navigator?.locks ? globalThis.navigator.locks.request('cinema-auth-cookie', task) : task();
    const next = pending.current.then(run, run);
    pending.current = next.catch(() => {});
    return next;
  }, []);
  const login = useCallback((email, password) => {
    const attempt = ++version.current;
    return enqueue(async () => {
      const tokens = await authRequest('/auth/login', { email, password });
      let user;
      try { user = await request('/users/me', { token: tokens.accessToken }); }
      catch (error) {
        try { await authRequest('/auth/logout', undefined, tokens.userId); } catch { /* preserve the profile error */ }
        throw error;
      }
      if (version.current !== attempt) {
        try { await authRequest('/auth/logout', undefined, tokens.userId); } catch { /* session was discarded locally */ }
        return;
      }
      writeSessionUserId(tokens.userId);
      setAdminAccessToken(tokens.accessToken);
      setSession({ ...tokens, user });
    });
  }, [enqueue]);
  const logout = useCallback(() => {
    version.current += 1;
    setSession(null);
    writeSessionUserId(null);
    setAdminAccessToken(null);
    queryClient.clear();
    return enqueue(() => authRequest('/auth/logout', undefined, session?.userId));
  }, [enqueue, queryClient, session]);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const userId = readSessionUserId();
    if (!userId) {
      setRestoring(false);
      return;
    }
    const attempt = ++version.current;
    void enqueue(async () => {
      try {
        const tokens = await authRequest('/auth/refresh', undefined, userId);
        const user = await request('/users/me', { token: tokens.accessToken });
        if (version.current !== attempt) return;
        setAdminAccessToken(tokens.accessToken);
        setSession({ ...tokens, user });
        writeSessionUserId(tokens.userId);
      } catch {
        if (version.current === attempt) {
          writeSessionUserId(null);
          setAdminAccessToken(null);
          setSession(null);
        }
      } finally {
        setRestoring(false);
      }
    });
  }, [enqueue]);
  useEffect(() => {
    if (!session?.accessToken) return undefined;
    const current = version.current;
    const delay = Math.max(1000, ((Number(session.expiresIn) || 900) - 30) * 1000);
    const timer = setTimeout(() => {
      enqueue(async () => {
        if (version.current !== current) return;
        try {
          const tokens = await authRequest('/auth/refresh', undefined, session.userId);
          const user = await request('/users/me', { token: tokens.accessToken });
          if (version.current !== current) return;
          if (authorizationChanged(session.user, user)) {
            await queryClient.cancelQueries();
            if (version.current !== current) return;
            queryClient.clear();
          }
          setAdminAccessToken(tokens.accessToken);
          setSession((previous) => previous ? { ...previous, ...tokens, user } : null);
        } catch {
          if (version.current === current) {
            writeSessionUserId(null);
            setAdminAccessToken(null);
            setSession(null);
            queryClient.clear();
          }
        }
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [session, enqueue, queryClient]);
  return <AuthContext.Provider value={{ user: session?.user || null, token: session?.accessToken || null, restoring, login, logout }}>{children}</AuthContext.Provider>;
}
export function useAuth() { return useContext(AuthContext); }
