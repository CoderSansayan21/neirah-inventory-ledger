'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from './auth-provider';
import { canManageAdjustments, canOpenMovementRoute } from '@/lib/access';

export function ProtectedShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => { if (!loading && !user) router.replace('/login'); }, [loading, router, user]);
  if (loading) return <main className="grid min-h-screen place-items-center text-slate-500">Checking your session…</main>;
  if (!user) return null;
  if (pathname === '/movements/adjust' && !canManageAdjustments(user.role)) {
    return <main className="grid min-h-screen place-items-center p-6"><div className="rounded-2xl bg-white p-8 text-center shadow-sm"><h1 className="text-xl font-bold">Access denied</h1><p className="mt-2 text-slate-600">Only managers can create adjustments.</p><Link className="mt-5 inline-block text-teal underline" href="/stock">Return to stock</Link></div></main>;
  }
  if (pathname.startsWith('/movements/') && !canOpenMovementRoute(user.role)) {
    return <main className="grid min-h-screen place-items-center p-6"><div className="rounded-2xl bg-white p-8 text-center shadow-sm"><h1 className="text-xl font-bold">Access denied</h1><p className="mt-2 text-slate-600">Your role can view stock but cannot submit movements.</p><Link className="mt-5 inline-block text-teal underline" href="/stock">Return to stock</Link></div></main>;
  }
  const showMovements = canOpenMovementRoute(user.role);
  return <div className="min-h-screen lg:flex">
    <aside className="bg-ink px-5 py-6 text-white lg:min-h-screen lg:w-64 lg:shrink-0">
      <div className="flex items-center justify-between lg:block"><div><p className="text-xs uppercase tracking-[0.2em] text-teal-300">SE-05</p><h1 className="mt-1 text-xl font-bold">Inventory Ledger</h1></div><button onClick={logout} className="rounded-lg border border-slate-600 px-3 py-2 text-sm lg:mt-8">Log out</button></div>
      <p className="mt-6 text-sm text-slate-300">{user.email}<span className="ml-2 rounded-full bg-slate-700 px-2 py-1 text-xs">{user.role}</span></p>
      <nav className="mt-7 flex gap-2 overflow-x-auto lg:block lg:space-y-2"><Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/stock' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/stock">Stock dashboard</Link><Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/history' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/history">Movement history</Link><Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/reconciliation' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/reconciliation">Reconciliation</Link>{showMovements && <><Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/movements/receive' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/movements/receive">Receive stock</Link><Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/movements/issue' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/movements/issue">Issue stock</Link><Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/movements/transfer' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/movements/transfer">Transfer stock</Link></>}{canManageAdjustments(user.role) && <Link className={`block whitespace-nowrap rounded-lg px-3 py-2 ${pathname === '/movements/adjust' ? 'bg-teal text-white' : 'text-slate-300 hover:bg-slate-800'}`} href="/movements/adjust">Adjust stock</Link>}</nav>
    </aside><main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-10">{children}</main>
  </div>;
}
