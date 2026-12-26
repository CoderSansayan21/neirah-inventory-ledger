'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Pagination } from '@/components/pagination';
import { RECONCILIATION_PAGE_SIZE_OPTIONS } from '@/lib/pagination';
import type { ReconciliationItem } from '@/lib/types';

export default function ReconciliationPage() {
  const [items, setItems] = useState<ReconciliationItem[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(RECONCILIATION_PAGE_SIZE_OPTIONS[0]);
  const [totalRows, setTotalRows] = useState(0);
  const [mismatchCount, setMismatchCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    try {
      const result = await api.reconciliation(params);
      setItems(result.items);
      setTotalRows(result.totalRows);
      setMismatchCount(result.mismatchCount);
      setTotalPages(result.totalPages);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load reconciliation.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize]);

  useEffect(() => { void load(); }, [load]);

  function handlePageSizeChange(value: number) {
    setPage(1);
    setPageSize(value);
  }

  return <section><p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal">Integrity check</p><h2 className="mt-1 text-3xl font-bold">Reconciliation</h2><p className="mt-2 text-slate-600">The API currently exposes one ledger total (opening plus signed movements) beside the current balance.</p>{loading ? <p className="mt-8 text-slate-500">Loading reconciliation…</p> : error ? <p role="alert" className="mt-8 rounded-xl bg-red-50 p-4 text-red-700">{error}</p> : <div className="mt-8 overflow-hidden rounded-2xl bg-white shadow-sm"><p className="border-b border-slate-100 p-4 text-sm font-semibold text-slate-700">Mismatches: {mismatchCount}</p>{items.length === 0 ? <div className="p-10 text-center text-slate-500">No balance rows to reconcile.</div> : <div className="overflow-x-auto"><table className="min-w-[760px] w-full text-left text-sm"><thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Product</th><th className="px-4 py-3">Warehouse</th><th className="px-4 py-3 text-right">Ledger total</th><th className="px-4 py-3 text-right">Current</th><th className="px-4 py-3">Status</th></tr></thead><tbody>{items.map((item) => <tr key={`${item.warehouseId}-${item.productId}`} className="border-t border-slate-100"><td className="px-4 py-4">{item.sku} · {item.productName}</td><td className="px-4 py-4">{item.warehouseCode}</td><td className="px-4 py-4 text-right">{item.expectedQuantity}</td><td className="px-4 py-4 text-right font-bold">{item.currentQuantity}</td><td className="px-4 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.reconciled ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{item.reconciled ? 'Match' : `Mismatch (${item.difference > 0 ? '+' : ''}${item.difference})`}</span></td></tr>)}</tbody></table></div>}<Pagination page={page} pageSize={pageSize} total={totalRows} totalPages={totalPages} displayedCount={items.length} pageSizeOptions={RECONCILIATION_PAGE_SIZE_OPTIONS} onPageChange={setPage} onPageSizeChange={handlePageSizeChange} /></div>}</section>;
}
