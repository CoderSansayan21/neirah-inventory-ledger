export type Role = 'STAFF' | 'MANAGER' | 'VIEWER';

export interface User { sub: string; email: string; role: Role }
export interface Session { accessToken: string; user: User; expiresIn: number }
export interface ApiError extends Error { status: number; code?: string; details?: unknown }

export interface Warehouse { id: string; code: string; name: string }
export interface Product { id: string; sku: string; name: string; unit: string }
export interface StockItem {
  warehouseId: string; warehouseCode: string; warehouseName: string;
  productId: string; sku: string; productName: string; unit: string;
  quantity: number; lowStock: boolean;
}
export interface Page<T> { items: T[]; page: number; limit?: number; pageSize?: number; total: number; totalPages?: number; hasNext?: boolean; hasPrevious?: boolean }
export interface MovementPayload {
  requestId: string; productId: string; quantity: number; reference: string; reason: string;
  warehouseId?: string; sourceWarehouseId?: string; destinationWarehouseId?: string;
}
