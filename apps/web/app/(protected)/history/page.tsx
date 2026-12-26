'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { beginRequest, finishRequest, type RequestIdState } from '@/lib/request-id';
import { canManageAdjustments } from '@/lib/access';
import { pageSizeChanged } from '@/lib/history-pagination';
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination';
import { Pagination } from '@/components/pagination';
import { useAuth } from '@/components/auth-provider';
import type { MovementHistoryItem, MovementPayload, Product, Warehouse } from '@/lib/types';

function dateBoundary(value: string, end = false): string {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00.000Z`);
  if (end) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

function eligibleForReverse(item: MovementHistoryItem): boolean {
  return ['RECEIVE', 'ISSUE', 'TRANSFER', 'ADJUST'].includes(item.action) && !item.reversalMovementId && !item.reversalOfMovementId;
}

export default function HistoryPage() {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<MovementHistoryItem[]>([]);
  const [product, setProduct] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingReverse, setPendingReverse] = useState<MovementHistoryItem | null>(null);
  const [reverseMessage, setReverseMessage] = useState('');
  const [reverseState, setReverseState] = useState<RequestIdState<MovementPayload>>({ requestId: null, fingerprint: null, pending: false, payload: null });

  useEffect(() => {
    Promise.all([api.products(), api.warehouses()]).then(([productResult, warehouseResult]) => {
      setProducts(productResult.items);
      setWarehouses(warehouseResult.items);
    }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not load filters.'));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (product) params.set('product', product);
    if (warehouse) params.set('warehouse', warehouse);
    if (from) params.set('from', dateBoundary(from));
    if (to) params.set('to', dateBoundary(to, true));
    try {
      const result = await api.history(params);
      setItems(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages ?? 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load movement history.');
    } finally {
      setLoading(false);
    }
  }, [from, page, pageSize, product, to, warehouse]);

  useEffect(() => { void load(); }, [load]);

  function filterChanged(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  function handlePageSizeChange(value: number) {
    const next = pageSizeChanged(value);
    setPage(next.page);
    setPageSize(next.pageSize);
  }

  function requestReverse(item: MovementHistoryItem) {
    setPendingReverse(item);
    setReverseMessage('');
    setReverseState({ requestId: null, fingerprint: null, pending: false, payload: null });
  }

  async function confirmReverse() {
    if (!pendingReverse) return;
    const payload: MovementPayload = {
      requestId: reverseState.requestId ?? '',
      productId: pendingReverse.productId,
      quantity: Math.abs(pendingReverse.signedQuantity),
      reference: `REVERSE-${pendingReverse.reference}`,
      reason: `Reversal of ${pendingReverse.reference}`,
      reversalOfMovementId: pendingReverse.movementId,
    };
    const next = beginRequest(reverseState, payload);
    setReverseState(next);
    try {
      await api.adjust({ ...payload, requestId: next.requestId! });
      setReverseState(finishRequest(next, true));
      setReverseMessage('Movement reversed successfully.');
      setPendingReverse(null);
      await load();
    } catch (cause) {
      setReverseState(finishRequest(next, false));
      setReverseMessage(cause instanceof Error ? cause.message : 'Reversal failed. Retry with the same request ID.');
    }
  }

  return <section>
    <div><p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal">Audit trail</p><h2 className="mt-1 text-3xl font-bold">Movement history</h2><p className="mt-2 text-slate-600">Review every signed stock movement and its authenticated actor.</p></div>
    <div className="mt-8 grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4"><label className="text-sm font-semibold">Product<select value={product} onChange={(event) => filterChanged(setProduct, event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2"><option value="">All products</option>{products.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}</select></label><label className="text-sm font-semibold">Warehouse<select value={warehouse} onChange={(event) => filterChanged(setWarehouse, event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2"><option value="">All warehouses</option>{warehouses.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label><label className="text-sm font-semibold">From<input type="date" value={from} onChange={(event) => filterChanged(setFrom, event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2" /></label><label className="text-sm font-semibold">To<input type="date" value={to} onChange={(event) => filterChanged(setTo, event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2" /></label></div>
    {reverseMessage && <p role="status" className="mt-5 rounded-xl bg-emerald-50 p-4 text-emerald-800">{reverseMessage}</p>}
    {pendingReverse && <div role="dialog" aria-label="Confirm reversal" className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4"><p className="font-semibold">Reverse {pendingReverse.action} {pendingReverse.reference}?</p><p className="mt-1 text-sm text-amber-900">This creates a new compensating movement and never edits the original ledger entry.</p>{reverseMessage && <p role="alert" className="mt-2 text-sm text-red-700">{reverseMessage}</p>}<div className="mt-4 flex flex-wrap gap-2"><button onClick={() => void confirmReverse()} disabled={reverseState.pending} className="rounded-lg bg-amber-700 px-4 py-2 font-semibold text-white disabled:opacity-60">{reverseState.pending ? 'Reversing…' : 'Confirm reverse'}</button><button onClick={() => setPendingReverse(null)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold">Cancel</button></div></div>}
    {loading ? <p className="mt-8 text-slate-500">Loading movement history…</p> : error ? <p role="alert" className="mt-8 rounded-xl bg-red-50 p-4 text-red-700">{error}</p> : <div className="mt-6 overflow-hidden rounded-2xl bg-white shadow-sm">{items.length === 0 ? <div className="p-10 text-center text-slate-500">No movements match these filters.</div> : <div className="overflow-x-auto"><table className="min-w-[980px] w-full text-left text-sm"><thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Timestamp</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Product / warehouse</th><th className="px-4 py-3 text-right">Signed quantity</th><th className="px-4 py-3">Reference</th>{canManageAdjustments(user?.role) && <th className="px-4 py-3">Manager action</th>}</tr></thead><tbody>{items.map((item) => <tr key={`${item.movementId}-${item.warehouseId}`} className="border-t border-slate-100"><td className="px-4 py-4 whitespace-nowrap">{new Date(item.timestamp).toLocaleString()}</td><td className="px-4 py-4">{item.actor.email}</td><td className="px-4 py-4 font-semibold">{item.action}</td><td className="px-4 py-4">{item.sku} · {item.warehouseCode}</td><td className={`px-4 py-4 text-right font-bold ${item.signedQuantity < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{item.signedQuantity > 0 ? '+' : ''}{item.signedQuantity}</td><td className="px-4 py-4">{item.reference}</td>{canManageAdjustments(user?.role) && <td className="px-4 py-4">{eligibleForReverse(item) && <button onClick={() => requestReverse(item)} className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-50">Reverse</button>}</td>}</tr>)}</tbody></table></div>}<Pagination page={page} pageSize={pageSize} total={total} totalPages={totalPages} displayedCount={items.length} onPageChange={setPage} onPageSizeChange={handlePageSizeChange} /></div>}
  </section>;
}
