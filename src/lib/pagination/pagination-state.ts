export interface PaginationState {
  page: number;
  totalPages: number;
  canPrev: boolean;
  canNext: boolean;
}

/**
 * Pure helper that derives display state for a Prev/Next pager.
 * - total <= 0 yields totalPages=0 and no affordances (callers should
 *   hide the pager entirely when total is 0).
 * - pageSize <= 0 (or NaN / ±Infinity) is coerced to 1 to avoid Infinity
 *   or NaN totalPages; a NaN / non-finite total counts as 0.
 * - page is truncated, clamped to [1, totalPages], and falls back to 1
 *   for NaN or negative values.
 */
function safeSize(pageSize: number): number {
  return Number.isFinite(pageSize) ? Math.max(Math.floor(pageSize), 1) : 1;
}

function safeCount(total: number): number {
  return Number.isFinite(total) ? Math.max(Math.floor(total), 0) : 0;
}

export function getPaginationState(
  page: number,
  pageSize: number,
  total: number,
): PaginationState {
  const safePageSize = safeSize(pageSize);
  const safeTotal = safeCount(total);

  if (safeTotal === 0) {
    return { page: 1, totalPages: 0, canPrev: false, canNext: false };
  }

  const totalPages = Math.ceil(safeTotal / safePageSize);

  const rawPage = Number.isFinite(page) ? Math.trunc(page) : 1;
  const clampedPage = Math.min(Math.max(rawPage, 1), totalPages);

  return {
    page: clampedPage,
    totalPages,
    canPrev: clampedPage > 1,
    canNext: clampedPage < totalPages,
  };
}

/**
 * After removing an item (e.g. inserting a player into a tournament, which
 * removes the row from the rating-list result view), compute the page to
 * refetch so the user sees a populated table.
 *
 * Returns null when no results remain — caller should clear state instead.
 */
export function getPostInsertPage(
  currentPage: number,
  pageSize: number,
  newTotal: number,
): number | null {
  const safePageSize = safeSize(pageSize);
  const safeTotal = safeCount(newTotal);
  if (safeTotal === 0) return null;

  const newTotalPages = Math.ceil(safeTotal / safePageSize);
  const rawPage = Number.isFinite(currentPage) ? Math.trunc(currentPage) : 1;
  return Math.min(Math.max(rawPage, 1), newTotalPages);
}
