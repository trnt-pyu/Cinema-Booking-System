import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setAdminAccessToken } from '../admin/admin.api.js';
import { authRequest, request } from './auth.api.js';

const AuthContext = createContext(null);
const sessionUserKey = 'cinema.session-user-id';
// A plain regex keeps zod out of the eagerly loaded main chunk.
const isUuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

function readSessionUserId() {
  try {
    const userId = globalThis.sessionStorage.getItem(sessionUserKey);
    if (isUuid(userId)) return userId;
    if (userId !== null) globalThis.sessionStorage.removeItem(sessionUserKey);
  } catch { /* storage is unavailable */ }
  return null;
}

function writeSessionUserId(userId) {
  try {
    if (isUuid(userId)) globalThis.sessionStorage.setItem(sessionUserKey, userId);
    else globalThis.sessionStorage.removeItem(sessionUserKey);
  } catch { /* storage is unavailable */ }
}

function authorizationChanged(previous, current) {
  const cinemas = (user) => [...(user.cinemaIds ?? (user.cinemaId ? [user.cinemaId] : []))].sort();
  return previous.id !== current.id || previous.role !== current.role || JSON.stringify(cinemas(previous)) !== JSON.stringify(cinemas(current));
}
export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState(null);
  const [restoreUserId, setRestoreUserId] = useState(readSessionUserId);
  const restoreStarted = useRef(false);
  const version = useRef(0);
  const pending = useRef(Promise.resolve());
  const enqueue = useCallback((task) => {
    const run = () => globalThis.navigator?.locks ? globalThis.navigator.locks.request('cinema-auth-cookie', task) : task();
    const next = pending.current.then(run, run);
    pending.current = next.catch(() => {});
    return next;
  }, []);
  useEffect(() => {
    if (!restoreUserId || restoreStarted.current || version.current !== 0) return;
    restoreStarted.current = true;
    const attempt = version.current;
    enqueue(async () => {
      if (version.current !== attempt) return;
      const tokens = await authRequest('/auth/refresh', undefined, restoreUserId);
      if (version.current !== attempt) return;
      const user = await request('/users/me', { token: tokens.accessToken });
      if (version.current !== attempt) return;
      setAdminAccessToken(tokens.accessToken);
      writeSessionUserId(tokens.userId);
      setSession({ ...tokens, user, issuedAt: Date.now() });
      setRestoreUserId(null);
    }).catch(() => {
      if (version.current !== attempt) return;
      writeSessionUserId(null);
      setAdminAccessToken(null);
      setRestoreUserId(null);
    });
  }, [enqueue, restoreUserId]);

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
      setAdminAccessToken(tokens.accessToken);
      writeSessionUserId(tokens.userId);
      setSession({ ...tokens, user, issuedAt: Date.now() });
      setRestoreUserId(null);
    }).catch((error) => {
      if (restoreUserId && version.current === attempt) {
        writeSessionUserId(null);
        setRestoreUserId(null);
      }
      throw error;
    });
  }, [enqueue, restoreUserId]);
  const logout = useCallback(() => {
    version.current += 1;
    writeSessionUserId(null);
    setRestoreUserId(null);
    setSession(null);
    setAdminAccessToken(null);
    queryClient.clear();
    return enqueue(() => authRequest('/auth/logout', undefined, session?.userId ?? restoreUserId ?? undefined));
  }, [enqueue, queryClient, session, restoreUserId]);
  useEffect(() => {
    if (!session?.accessToken) return undefined;
    const current = version.current;
    const delay = Math.max(1000, ((Number(session.expiresIn) || 900) - 30) * 1000 - (Date.now() - session.issuedAt));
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
          writeSessionUserId(tokens.userId ?? session.userId);
          setSession((previous) => previous ? { ...previous, ...tokens, user, issuedAt: Date.now() } : null);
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
  const updateContact = ({ id, fullName, phone }) => {
    setSession(current => current?.user.id === id
      ? { ...current, user: { ...current.user, fullName, phone } }
      : current);
  };
  const status = session ? 'authenticated' : restoreUserId ? 'restoring' : 'guest';
  return <AuthContext.Provider value={{ user: session?.user || null, token: session?.accessToken || null, login, logout, updateContact, status }}>{children}</AuthContext.Provider>;
}
export function useAuth() { return useContext(AuthContext); }
