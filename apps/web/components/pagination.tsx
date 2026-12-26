'use client';

import { PAGE_SIZE_OPTIONS, paginationRange, totalPagesFor } from '@/lib/pagination';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages?: number;
  displayedCount: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
}

export function Pagination({ page, pageSize, total, totalPages, displayedCount, onPageChange, onPageSizeChange, pageSizeOptions = PAGE_SIZE_OPTIONS }: PaginationProps) {
  const pageCount = Math.max(totalPages ?? totalPagesFor(total, pageSize), 1);
  const range = paginationRange(page, pageSize, total, displayedCount);
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4 text-sm">
    <label className="flex items-center gap-2 text-slate-500">Page size<select aria-label="Page size" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} className="rounded-lg border border-slate-300 p-2 text-slate-700">{pageSizeOptions.map((size) => <option key={size} value={size}>{size} records</option>)}</select></label>
    <span className="text-slate-500">Showing {range.start}–{range.end} of {total} · Page {page} of {pageCount}</span>
    <div className="flex gap-2"><button disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Previous</button><button disabled={total === 0 || page >= pageCount} onClick={() => onPageChange(page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Next</button></div>
  </div>;
}
