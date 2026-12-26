import { clearSession, readSession } from './session';
import type { ApiError, Page, Product, StockItem, User, Warehouse, MovementPayload, MovementHistoryItem, ReconciliationItem } from './types';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const TIMEOUT_MS = 10000;

function makeError(status: number, body: unknown, fallback: string): ApiError {
  const data = body && typeof body === 'object' ? body as { message?: string; code?: string; details?: unknown } : {};
  const error = new Error(data.message || fallback) as ApiError;
  error.status = status;
  error.code = data.code;
  error.details = data.details;
  return error;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  const session = readSession();
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (session?.accessToken) headers.set('Authorization', `Bearer ${session.accessToken}`);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, signal: controller.signal });
    const contentType = response.headers.get('content-type') ?? '';
    const body: unknown = contentType.includes('json') ? await response.json() : await response.text();
    if (response.status === 401) {
      clearSession();
      window.dispatchEvent(new Event('inventory:unauthorized'));
    }
    if (!response.ok) throw makeError(response.status, body, `Request failed (${response.status}).`);
    return body as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw makeError(408, null, 'The request timed out. You can retry with the same request ID.');
    }
    if (error instanceof Error && 'status' in error) throw error;
    throw makeError(0, null, 'The API could not be reached. Check the connection and retry.');
  } finally {
    window.clearTimeout(timeout);
  }
}

export const api = {
  login: (email: string, password: string) => apiRequest<{ requestId: string; accessToken: string; expiresIn: number; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  me: () => apiRequest<{ requestId: string; user: User }>('/auth/me'),
  warehouses: () => apiRequest<{ items: Warehouse[] }>('/warehouses?page=1&pageSize=100'),
  products: (sku = '') => apiRequest<{ items: Product[] }>(`/products?page=1&pageSize=100${sku ? `&sku=${encodeURIComponent(sku)}` : ''}`),
  stock: (params: URLSearchParams) => apiRequest<Page<StockItem>>(`/stock?${params.toString()}`),
  history: (params: URLSearchParams) => apiRequest<Page<MovementHistoryItem>>(`/movements?${params.toString()}`),
  movement: (action: 'receive' | 'issue' | 'transfer', payload: MovementPayload) => apiRequest(`/movements/${action}`, { method: 'POST', body: JSON.stringify(payload) }),
  adjust: (payload: MovementPayload) => apiRequest('/movements/adjust', { method: 'POST', body: JSON.stringify(payload) }),
  stockExport: (params: URLSearchParams) => apiRequest<string>(`/stock/export?${params.toString()}`),
  reconciliation: (params: URLSearchParams) => apiRequest<{ items: ReconciliationItem[]; page: number; pageSize: number; totalRows: number; mismatchCount: number; totalPages: number; hasNext: boolean; hasPrevious: boolean; reconciled: boolean }>(`/stock/reconciliation?${params.toString()}`),
};
