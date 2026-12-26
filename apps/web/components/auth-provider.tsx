'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { clearSession, readSession, writeSession } from '@/lib/session';
import type { Session, User } from '@/lib/types';

interface AuthContextValue {
  user: User | null; loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const onUnauthorized = () => { clearSession(); setSession(null); router.replace('/login'); };
    window.addEventListener('inventory:unauthorized', onUnauthorized);
    const existing = readSession();
    if (!existing) { setLoading(false); return () => window.removeEventListener('inventory:unauthorized', onUnauthorized); }
    api.me().then((result) => {
      const next = { ...existing, user: result.user };
      writeSession(next); setSession(next);
    }).catch((error: unknown) => { if ((error as { status?: number }).status === 401) { clearSession(); setSession(null); } else { setSession(existing); } }).finally(() => setLoading(false));
    return () => window.removeEventListener('inventory:unauthorized', onUnauthorized);
  }, [router]);

  async function login(email: string, password: string) {
    const result = await api.login(email, password);
    const next = { accessToken: result.accessToken, expiresIn: result.expiresIn, user: result.user };
    writeSession(next); setSession(next); router.replace('/stock');
  }
  function logout() { clearSession(); setSession(null); router.replace('/login'); }

  const value = useMemo(() => ({ user: session?.user ?? null, loading, login, logout }), [session, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
