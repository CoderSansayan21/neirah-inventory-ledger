import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, paginationRange, RECONCILIATION_PAGE_SIZE_OPTIONS, totalPagesFor } from './pagination';

describe('shared pagination', () => {
  it('uses the shared default and exposes every page-size option', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(10);
    expect(PAGE_SIZE_OPTIONS).toEqual([5, 10, 20, 50]);
    expect(RECONCILIATION_PAGE_SIZE_OPTIONS).toEqual([10, 25, 50]);
  });

  it('calculates page counts and displayed ranges consistently', () => {
    expect(totalPagesFor(10, 5)).toBe(2);
    expect(paginationRange(2, 5, 10, 5)).toEqual({ start: 6, end: 10 });
    expect(paginationRange(1, 10, 0, 0)).toEqual({ start: 0, end: 0 });
  });
});
