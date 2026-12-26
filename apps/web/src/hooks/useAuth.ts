import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_ORG_ID } from '../services/api';

export interface AuthUser {
  userId: string;
  email: string;
  permissions?: string[];
  syncedOrgId?: string;
}

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'unauthenticated'; user: null };

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export function useAuth(orgId: string = DEFAULT_ORG_ID) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });

  const refresh = useCallback(async (targetOrgId: string = orgId) => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/me`, {
        credentials: 'include',
        headers: { 'x-organization-id': targetOrgId },
      });
      if (!res.ok) {
        setState({ status: 'unauthenticated', user: null });
        return;
      }
      const json = (await res.json()) as { success: boolean; data?: AuthUser };
      if (json.success && json.data) {
        setState({
          status: 'authenticated',
          user: { ...json.data, syncedOrgId: targetOrgId },
        });
      } else {
        setState({ status: 'unauthenticated', user: null });
      }
    } catch {
      setState({ status: 'unauthenticated', user: null });
    }
  }, [orgId]);

  useEffect(() => {
    void refresh(orgId);
  }, [refresh, orgId]);

  const login = async (email: string, password: string): Promise<string | null> => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        success: boolean;
        data?: AuthUser;
        error?: { message: string };
      };
      if (!res.ok || !json.success || !json.data) {
        return json.error?.message ?? 'Invalid email or password.';
      }
      setState({ status: 'authenticated', user: json.data });
      await refresh(orgId);
      return null;
    } catch {
      return 'Unable to reach the authentication server. Check your connection and try again.';
    }
  };

  const logout = async () => {
    await fetch(`${API_BASE}/api/v1/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    });
    setState({ status: 'unauthenticated', user: null });
  };

  const logoutAll = async () => {
    await fetch(`${API_BASE}/api/v1/auth/logout-all`, {
      method: 'POST',
      credentials: 'include',
    });
    setState({ status: 'unauthenticated', user: null });
  };

  return { ...state, login, logout, logoutAll, refresh };
}
