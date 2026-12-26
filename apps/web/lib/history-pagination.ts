export interface HistoryQueryState {
  page: number;
  pageSize: number;
  product?: string;
  warehouse?: string;
  from?: string;
  to?: string;
}

export function buildHistoryParams(state: HistoryQueryState): URLSearchParams {
  const params = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize) });
  if (state.product) params.set('product', state.product);
  if (state.warehouse) params.set('warehouse', state.warehouse);
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  return params;
}

export function pageSizeChanged(pageSize: number): Pick<HistoryQueryState, 'page' | 'pageSize'> {
  return { page: 1, pageSize };
}

export function canGoPrevious(page: number): boolean {
  return page > 1;
}

export function canGoNext(page: number, totalPages: number, total: number): boolean {
  return total > 0 && page < totalPages;
}

export function historyPaginationSummary(page: number, pageSize: number, total: number, displayedCount: number, totalPages: number) {
  const start = total === 0 ? 0 : ((page - 1) * pageSize) + 1;
  const end = total === 0 ? 0 : Math.min(start + displayedCount - 1, total);
  return { start, end, total, page, totalPages: Math.max(totalPages, 1) };
}
