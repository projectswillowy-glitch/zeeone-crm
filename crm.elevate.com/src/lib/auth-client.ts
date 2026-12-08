// src/lib/auth-client.ts
'use client';

import { useState, useEffect } from 'react';
import { authenticatedFetch } from '@/lib/api/authenticated-fetch';

export interface UserSessionData {
  id: string;
  name: string;
  email: string;
  role: string;
  branch?: string | null;
}

function readStoredUser(): UserSessionData | null {
  const stored = localStorage.getItem('user');
  if (!stored) return null;
  const user = JSON.parse(stored);
  if (!user || typeof user !== 'object' || Array.isArray(user)) return null;
  const role = typeof user.role === 'string'
    ? user.role
    : typeof user.role?.name === 'string' ? user.role.name : '';
  return { ...user, role: role.trim().toLowerCase() };
}

export function useSession() {
  const [data, setData] = useState<{ user: UserSessionData; session: { id: string } } | null>(null);
  const [isPending, setIsPending] = useState(true);

  useEffect(() => {
    try {
      const user = readStoredUser();
      if (user) {
        setData({
          user,
          session: { id: user.id },
        });
      }
    } catch (e) {}
    setIsPending(false);
  }, []);

  return { data, isPending, error: null };
}

export const authClient = {
  useSession,
  async getSession() {
    try {
      const user = readStoredUser();
      if (user) {
        return { data: { user, session: { id: user.id } }, error: null };
      }
    } catch (e) {}
    return { data: null, error: null };
  },

  signIn: {
    async email({ email, password }: { email: string; password: string }) {
      try {
        const res = await fetch('/api/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const result = await res.json();
        if (!res.ok || !result.success) {
          return { data: null, error: { message: result.error?.message || result.message || 'Login failed' } };
        }
        const { user, token } = result.data;
        if (token) {
          localStorage.setItem('token', token);
          document.cookie = `token=${token}; path=/; max-age=604800; SameSite=Lax`;
        }
        if (user) {
          localStorage.setItem('user', JSON.stringify(user));
          document.cookie = `user=${encodeURIComponent(JSON.stringify(user))}; path=/; max-age=604800; SameSite=Lax`;
        }
        return { data: { user, token }, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err.message || 'Network error connecting to backend' } };
      }
    },
  },

  async signOut() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    document.cookie = 'token=; path=/; max-age=0;';
    document.cookie = 'user=; path=/; max-age=0;';
    window.location.href = '/login';
  },

  async changePassword({ currentPassword, newPassword, revokeOtherSessions }: { currentPassword: string; newPassword: string; revokeOtherSessions?: boolean }) {
    try {
      const token = localStorage.getItem('token');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';
      const res = await authenticatedFetch(`${apiUrl}/users/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        return { error: { message: result.error?.message || result.message || 'Failed to change password' } };
      }
      return { data: result.data, error: null };
    } catch (e: any) {
      return { error: { message: e.message } };
    }
  },
};

export default authClient;
