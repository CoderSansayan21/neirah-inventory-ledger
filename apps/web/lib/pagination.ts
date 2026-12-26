export const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const;
export const RECONCILIATION_PAGE_SIZE_OPTIONS = [10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = 10;

export function totalPagesFor(total: number, pageSize: number): number {
  return Math.max(Math.ceil(total / pageSize), 1);
}

export function paginationRange(page: number, pageSize: number, total: number, displayedCount: number) {
  const start = total === 0 ? 0 : ((page - 1) * pageSize) + 1;
  const end = total === 0 ? 0 : Math.min(start + displayedCount - 1, total);
  return { start, end };
}
