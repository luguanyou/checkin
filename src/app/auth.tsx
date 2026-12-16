import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiClient } from '../api/client';
import { createApi, type AttendanceApi } from '../api/resources';
import type { QuickIdentity, User } from '../api/types';

type Viewer = Pick<User, 'id' | 'username' | 'display_name' | 'role' | 'must_change_password'> & { quick_until?: string };
const quickKey = 'kaoqing:quick-session';
function quickViewer(identity: QuickIdentity): Viewer {
  return { ...identity, role: 'STUDENT', must_change_password: false };
}
function storedQuickToken() {
  try { return sessionStorage.getItem(quickKey); } catch { return null; }
}
function storeQuickToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(quickKey, token);
    else sessionStorage.removeItem(quickKey);
  } catch { /* Storage may be blocked. Keep the current tab usable. */ }
}

type AuthStatus = 'restoring' | 'anonymous' | 'authenticated';
interface AuthContextValue {
  status: AuthStatus; user: Viewer | null; api: AttendanceApi;
  quickLogin(number: string, name: string): Promise<void>;
  login(username: string, password: string): Promise<User>;
  changePassword(currentPassword: string, newPassword: string): Promise<User>;
  logout(): Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('restoring');
  const [user, setUser] = useState<Viewer | null>(null);
  const [client] = useState(() => new ApiClient({ onSession: (session) => {
    if (!session) { storeQuickToken(null); queryClient.clear(); }
    setUser(session?.user ?? null); setStatus(session ? 'authenticated' : 'anonymous');
  }}));
  const api = useMemo(() => createApi(client), [client]);
  const restoration = useRef<Promise<{ access_token: string; user: Viewer }> | null>(null);

  useEffect(() => {
    let active = true;
    // Refresh tokens rotate after use. Replayed mount effects must share one request.
    const token = storedQuickToken();
    restoration.current ??= token
      ? api.auth.quickMe(token).then(identity => ({ access_token: token, user: quickViewer(identity) }))
      : api.auth.refresh();
    restoration.current.then((session) => {
      if (!active) return;
      client.setAccessToken(session.access_token); setUser(session.user); setStatus('authenticated');
    }).catch(() => {
      if (!active) return;
      storeQuickToken(null);
      client.setAccessToken(null); setUser(null); setStatus('anonymous');
    });
    return () => { active = false; };
  }, [api, client]);

  useEffect(() => {
    if (!user?.quick_until) return;
    const timer = window.setTimeout(() => {
      storeQuickToken(null);
      client.setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
      queryClient.clear();
    }, Math.max(0, Date.parse(user.quick_until) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [user, client, queryClient]);

  const value = useMemo<AuthContextValue>(() => ({
    status, user, api,
    async quickLogin(number, name) {
      const session = await api.auth.quickLogin(number, name);
      queryClient.clear();
      storeQuickToken(session.access_token);
      client.setAccessToken(session.access_token);
      setUser(quickViewer(session.user));
      setStatus('authenticated');
    },
    async login(username, password) {
      const session = await api.auth.login(username, password);
      client.setAccessToken(session.access_token); setUser(session.user); setStatus('authenticated'); return session.user;
    },
    async changePassword(currentPassword, newPassword) {
      const session = await api.auth.changePassword(currentPassword, newPassword);
      client.setAccessToken(session.access_token); setUser(session.user); return session.user;
    },
    async logout() {
      try {
        if (user?.quick_until) await api.auth.quickLogout();
        else await api.auth.logout();
      } finally {
        storeQuickToken(null);
        client.setAccessToken(null); setUser(null); setStatus('anonymous'); queryClient.clear();
      }
    },
  }), [api, client, queryClient, status, user]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth 必须在 AuthProvider 内使用'); return value; }
export function useApi() { return useAuth().api; }
