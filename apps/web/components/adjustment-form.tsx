'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { acquireSubmissionLock, beginRequest, canSubmit, finishRequest, type RequestIdState } from '@/lib/request-id';
import type { MovementPayload, Product, Warehouse } from '@/lib/types';

const initialState: RequestIdState<MovementPayload> = { requestId: null, fingerprint: null, pending: false, payload: null };

export function AdjustmentForm() {
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [productId, setProductId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [direction, setDirection] = useState<'INCREASE' | 'DECREASE'>('INCREASE');
  const [quantity, setQuantity] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [requestState, setRequestState] = useState(initialState);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const submittingRef = useRef(false);

  useEffect(() => {
    Promise.all([api.products(), api.warehouses()]).then(([productResult, warehouseResult]) => {
      setProducts(productResult.items); setWarehouses(warehouseResult.items);
      if (productResult.items[0]) setProductId(productResult.items[0].id);
      if (warehouseResult.items[0]) setWarehouseId(warehouseResult.items[0].id);
    }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not load adjustment data.')).finally(() => setLoading(false));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!acquireSubmissionLock(submittingRef)) return;
    setMessage(''); setError('');
    const parsedQuantity = Number(quantity);
    if (!productId || !warehouseId || !Number.isSafeInteger(parsedQuantity) || parsedQuantity < 1 || parsedQuantity > 2_147_483_647 || !reference.trim() || !reason.trim()) {
      setError('Complete all fields with a positive integer quantity up to 2,147,483,647.');
      submittingRef.current = false;
      return;
    }
    const businessPayload: MovementPayload = { requestId: requestState.requestId ?? '', productId, warehouseId, direction, quantity: parsedQuantity, reference: reference.trim(), reason: reason.trim() };
    const next = beginRequest(requestState, businessPayload);
    setRequestState(next); setSubmitting(true);
    try {
      const result = await api.adjust({ ...businessPayload, requestId: next.requestId! }) as { movementId?: string };
      setRequestState(finishRequest(next, true)); setMessage(`Adjustment ${result.movementId ?? ''} recorded successfully.`);
      setQuantity(''); setReference(''); setReason(''); window.dispatchEvent(new Event('inventory:stock-changed'));
    } catch (cause) {
      setRequestState(finishRequest(next, false)); setError(cause instanceof Error ? cause.message : 'Adjustment failed. Retry with the same fields.');
    } finally { setSubmitting(false); submittingRef.current = false; }
  }

  if (loading) return <p className="text-slate-500">Loading adjustment form…</p>;
  return <section className="max-w-3xl">
    <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal">Manager action</p>
    <h2 className="mt-1 text-3xl font-bold">Adjust stock</h2>
    <p className="mt-2 text-slate-600">Create an auditable increase or decrease with an explicit reason.</p>
    <form onSubmit={submit} className="mt-8 space-y-5 rounded-2xl bg-white p-5 shadow-sm sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="text-sm font-semibold">Product<select value={productId} onChange={(event) => setProductId(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-3">{products.map((product) => <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>)}</select></label>
        <label className="text-sm font-semibold">Warehouse<select value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-3">{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}</select></label>
        <label className="text-sm font-semibold">Direction<select value={direction} onChange={(event) => setDirection(event.target.value as 'INCREASE' | 'DECREASE')} className="mt-2 w-full rounded-lg border border-slate-300 p-3"><option value="INCREASE">Increase</option><option value="DECREASE">Decrease</option></select></label>
        <label className="text-sm font-semibold">Quantity<input required min="1" max="2147483647" step="1" type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-3" /></label>
      </div>
      <label className="block text-sm font-semibold">Reference<input required value={reference} onChange={(event) => setReference(event.target.value)} placeholder="ADJ-1001" className="mt-2 w-full rounded-lg border border-slate-300 p-3" /></label>
      <label className="block text-sm font-semibold">Reason<textarea required rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain this adjustment" className="mt-2 w-full rounded-lg border border-slate-300 p-3" /></label>
      {message && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{message}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
      <button type="submit" disabled={submitting || !canSubmit(requestState)} className="rounded-xl bg-ink px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">{submitting ? 'Submitting…' : 'Submit adjustment'}</button>
      {requestState.requestId && <p className="text-xs text-slate-500">Retrying unchanged fields will reuse the same request ID.</p>}
    </form>
  </section>;
}
