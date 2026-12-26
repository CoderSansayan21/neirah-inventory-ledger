'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination';
import { Pagination } from '@/components/pagination';
import type { Product, StockItem, Warehouse } from '@/lib/types';

export default function StockPage() {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [items, setItems] = useState<StockItem[]>([]);
  const [warehouse, setWarehouse] = useState('');
  const [sku, setSku] = useState('');
  const [lowStock, setLowStock] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.warehouses(), api.products()]).then(([w, p]) => {
      setWarehouses(w.items);
      setProducts(p.items);
    }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not load catalogue.'));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (warehouse) params.set('warehouse', warehouse);
    if (sku.trim()) params.set('sku', sku.trim());
    if (lowStock) params.set('lowStock', lowStock);
    try {
      const result = await api.stock(params);
      setItems(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages ?? 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load stock.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, warehouse, sku, lowStock]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener('inventory:stock-changed', refresh);
    return () => window.removeEventListener('inventory:stock-changed', refresh);
  }, [load]);

  function filterChanged(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  function handlePageSizeChange(value: number) {
    setPage(1);
    setPageSize(value);
  }

  async function exportCsv() {
    const params = new URLSearchParams();
    if (warehouse) params.set('warehouse', warehouse);
    if (sku.trim()) params.set('sku', sku.trim());
    if (lowStock) params.set('lowStock', lowStock);
    try {
      const csv = await api.stockExport(params);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'stock.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export stock.');
    }
  }

  return <section><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal">Overview</p><h2 className="mt-1 text-3xl font-bold">Stock dashboard</h2><p className="mt-2 text-slate-600">Monitor every product and warehouse balance.</p></div><div className="flex flex-wrap gap-2"><button onClick={() => void exportCsv()} className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold hover:border-teal">Export CSV</button><button onClick={() => void load()} className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold hover:border-teal">Refresh</button></div></div>
    <div className="mt-8 grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4"><label className="text-sm font-semibold">Warehouse<select value={warehouse} onChange={(event) => filterChanged(setWarehouse, event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2"><option value="">All warehouses</option>{warehouses.map((item) => <option key={item.id} value={item.code}>{item.code} · {item.name}</option>)}</select></label><label className="text-sm font-semibold">SKU search<input value={sku} onChange={(event) => filterChanged(setSku, event.target.value)} placeholder="e.g. SKU-001" className="mt-2 w-full rounded-lg border border-slate-300 p-2" /></label><label className="text-sm font-semibold">Stock status<select value={lowStock} onChange={(event) => filterChanged(setLowStock, event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2"><option value="">All stock</option><option value="true">Low stock (≤ 5)</option><option value="false">Healthy stock (&gt; 5)</option></select></label><div className="flex items-end text-sm text-slate-500">{products.length} products in catalogue</div></div>
    {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-red-700">{error}</p>}{loading ? <p className="mt-8 text-slate-500">Loading stock…</p> : <div className="mt-6 overflow-hidden rounded-2xl bg-white shadow-sm">{items.length === 0 ? <div className="p-10 text-center text-slate-500">No stock records match these filters.</div> : <div className="overflow-x-auto"><table className="min-w-[720px] w-full text-left text-sm"><thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">SKU</th><th className="px-4 py-3">Product</th><th className="px-4 py-3">Warehouse</th><th className="px-4 py-3 text-right">Quantity</th><th className="px-4 py-3">Status</th></tr></thead><tbody>{items.map((item) => <tr key={`${item.warehouseId}-${item.productId}`} className="border-t border-slate-100"><td className="px-4 py-4 font-semibold">{item.sku}</td><td className="px-4 py-4">{item.productName}</td><td className="px-4 py-4">{item.warehouseCode} · {item.warehouseName}</td><td className="px-4 py-4 text-right text-lg font-bold">{item.quantity} <span className="text-xs font-normal text-slate-500">{item.unit}</span></td><td className="px-4 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.lowStock ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{item.lowStock ? 'Low stock' : 'Healthy'}</span></td></tr>)}</tbody></table></div>}<Pagination page={page} pageSize={pageSize} total={total} totalPages={totalPages} displayedCount={items.length} onPageChange={setPage} onPageSizeChange={handlePageSizeChange} /></div>}
  </section>;
}
