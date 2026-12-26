import { buildHistoryParams, canGoNext, canGoPrevious, historyPaginationSummary, pageSizeChanged } from './history-pagination';
import { DEFAULT_PAGE_SIZE } from './pagination';

describe('movement history pagination', () => {
  it('uses a default page size of 10', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(10);
    expect(buildHistoryParams({ page: 1, pageSize: DEFAULT_PAGE_SIZE }).get('pageSize')).toBe('10');
  });

  it('maps a five-record page size to pageSize=5 and preserves filters', () => {
    const params = buildHistoryParams({ page: 1, pageSize: 5, product: 'SKU-001', warehouse: 'A', from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' });
    expect(params.toString()).toContain('pageSize=5');
    expect(params.get('product')).toBe('SKU-001');
    expect(params.get('warehouse')).toBe('A');
    expect(params.get('from')).toBe('2026-01-01T00:00:00.000Z');
    expect(params.get('to')).toBe('2026-01-02T00:00:00.000Z');
  });

  it('resets to page one when the page size changes', () => {
    expect(pageSizeChanged(5)).toEqual({ page: 1, pageSize: 5 });
  });

  it('calculates two pages and the displayed range for ten records at size five', () => {
    expect(historyPaginationSummary(2, 5, 10, 5, 2)).toEqual({ start: 6, end: 10, total: 10, page: 2, totalPages: 2 });
  });

  it('handles empty results without a negative range', () => {
    expect(historyPaginationSummary(1, 5, 0, 0, 0)).toEqual({ start: 0, end: 0, total: 0, page: 1, totalPages: 1 });
  });

  it('disables navigation at both pagination boundaries', () => {
    expect(canGoPrevious(1)).toBe(false);
    expect(canGoPrevious(2)).toBe(true);
    expect(canGoNext(1, 2, 10)).toBe(true);
    expect(canGoNext(2, 2, 10)).toBe(false);
    expect(canGoNext(1, 1, 0)).toBe(false);
  });
});
