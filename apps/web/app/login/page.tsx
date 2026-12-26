'use client';

import { FormEvent, useState } from 'react';
import { useAuth } from '@/components/auth-provider';

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setError(''); setPending(true); try { await login(email, password); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to log in.'); } finally { setPending(false); } }
  return <main className="grid min-h-screen place-items-center p-5"><div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-xl sm:p-10"><p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal">Inventory ledger</p><h1 className="mt-3 text-3xl font-bold">Welcome back</h1><p className="mt-2 text-slate-600">Sign in to manage stock safely.</p><form className="mt-8 space-y-5" onSubmit={submit}><label className="block text-sm font-semibold">Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 outline-none focus:border-teal" /></label><label className="block text-sm font-semibold">Password<input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 outline-none focus:border-teal" /></label>{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button disabled={pending} className="w-full rounded-xl bg-ink px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">{pending ? 'Signing in…' : 'Sign in'}</button></form></div></main>;
}
