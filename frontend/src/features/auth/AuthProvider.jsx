import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setAdminAccessToken } from '../admin/admin.api.js';
import { authRequest, request } from './auth.api.js';

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState(null);
  const version = useRef(0);
  const login = useCallback(async (email, password) => {
    const attempt = ++version.current;
    const tokens = await authRequest('/auth/login', { email, password });
    let user;
    try { user = await request('/users/me', { token: tokens.accessToken }); }
    catch (error) {
      try { await authRequest('/auth/logout', { refreshToken: tokens.refreshToken }); } catch { /* preserve the profile error */ }
      throw error;
    }
    if (version.current !== attempt) {
      try { await authRequest('/auth/logout', { refreshToken: tokens.refreshToken }); } catch { /* session is already discarded locally */ }
      return;
    }
    setAdminAccessToken(tokens.accessToken);
    setSession({ ...tokens, user });
  }, []);
  const logout = useCallback(async () => {
    version.current += 1;
    const refreshToken = session?.refreshToken;
    setSession(null);
    setAdminAccessToken(null);
    queryClient.clear();
    if (refreshToken) await authRequest('/auth/logout', { refreshToken });
  }, [session, queryClient]);
  useEffect(() => {
    if (!session?.refreshToken) return undefined;
    const current = version.current;
    const delay = Math.max(1000, ((Number(session.expiresIn) || 900) - 30) * 1000);
    const timer = setTimeout(async () => {
      try {
        const tokens = await authRequest('/auth/refresh', { refreshToken: session.refreshToken });
        if (version.current !== current) return;
        setAdminAccessToken(tokens.accessToken);
        setSession((previous) => previous ? { ...previous, ...tokens } : null);
      } catch {
        if (version.current === current) { setAdminAccessToken(null); setSession(null); queryClient.clear(); }
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [session, queryClient]);
  return <AuthContext.Provider value={{ user: session?.user || null, token: session?.accessToken || null, login, logout }}>{children}</AuthContext.Provider>;
}
export function useAuth() { return useContext(AuthContext); }
