import { describe, it, expect } from "vitest";
import { getPaginationState, getPostInsertPage } from "../pagination-state";

/**
 * The pager of the rating-list search the arbiter adds players from (DSB
 * list, 90 000 rows). A broken pager (NaN pages, a "next" that never ends,
 * a page past the end after adding the last player of a page) hides
 * players from the arbiter.
 */

describe("getPaginationState", () => {
  it.each([
    [Number.NaN, "NaN (a page size read from a missing query param)"],
    [Number.POSITIVE_INFINITY, "Infinity"],
    [Number.NEGATIVE_INFINITY, "-Infinity"],
  ])("page size %s is coerced to 1: %s", (size) => {
    const s = getPaginationState(1, size, 3);
    expect(s).toEqual({ page: 1, totalPages: 3, canPrev: false, canNext: true });
  });

  it("a NaN total shows no pager (as total 0)", () => {
    expect(getPaginationState(1, 50, Number.NaN)).toEqual({ page: 1, totalPages: 0, canPrev: false, canNext: false });
  });

  it("an infinite total shows no pager rather than endless pages", () => {
    expect(getPaginationState(1, 50, Number.POSITIVE_INFINITY).totalPages).toBe(0);
  });

  it("fractional page size 2.9 counts as 2", () => {
    expect(getPaginationState(1, 2.9, 5).totalPages).toBe(3);
  });

  it("fractional total 100.7 counts as 100 rows", () => {
    expect(getPaginationState(1, 50, 100.7).totalPages).toBe(2);
  });

  it("page -Infinity falls back to page 1", () => {
    expect(getPaginationState(Number.NEGATIVE_INFINITY, 10, 30).page).toBe(1);
  });

  it("page +Infinity falls back to page 1 (not the last page)", () => {
    expect(getPaginationState(Number.POSITIVE_INFINITY, 10, 30).page).toBe(1);
  });

  it("the 500-player tournament maximum on 50-row pages: 10 pages, last has no next", () => {
    expect(getPaginationState(10, 50, 500)).toEqual({ page: 10, totalPages: 10, canPrev: true, canNext: false });
  });

  it("one row more than a full page needs a second page", () => {
    expect(getPaginationState(1, 50, 501).totalPages).toBe(11);
  });

  it("invariant: canPrev ⇔ page > 1 and canNext ⇔ page < totalPages for every page of every size", () => {
    for (const total of [1, 2, 49, 50, 51, 99, 100, 101, 999]) {
      for (const size of [1, 7, 25, 50]) {
        const pages = Math.ceil(total / size);
        for (let page = -1; page <= pages + 2; page++) {
          const s = getPaginationState(page, size, total);
          expect(s.page).toBeGreaterThanOrEqual(1);
          expect(s.page).toBeLessThanOrEqual(pages);
          expect(s.totalPages).toBe(pages);
          expect(s.canPrev).toBe(s.page > 1);
          expect(s.canNext).toBe(s.page < pages);
        }
      }
    }
  });
});

describe("getPostInsertPage: after the arbiter adds a player from the list", () => {
  it("adding the only player of the last page moves back one page", () => {
    // 51 rows on 50-row pages, arbiter on page 2 adds the single row there.
    expect(getPostInsertPage(2, 50, 50)).toBe(1);
  });

  it("adding a player from a full middle page stays on that page", () => {
    expect(getPostInsertPage(2, 50, 149)).toBe(2);
  });

  it("adding the very last player of the search: nothing to show", () => {
    expect(getPostInsertPage(1, 50, 0)).toBeNull();
  });

  it("a NaN new total: nothing to show (not NaN as a page)", () => {
    expect(getPostInsertPage(3, 50, Number.NaN)).toBeNull();
  });

  it("a NaN page size is coerced to 1", () => {
    expect(getPostInsertPage(9, Number.NaN, 4)).toBe(4);
  });

  it("a NaN current page falls back to page 1", () => {
    expect(getPostInsertPage(Number.NaN, 50, 120)).toBe(1);
  });

  it("agrees with getPaginationState's clamped page", () => {
    for (const [page, size, total] of [
      [3, 10, 25],
      [5, 10, 41],
      [1, 1, 1],
      [7, 3, 20],
    ]) {
      expect(getPostInsertPage(page, size, total)).toBe(getPaginationState(page, size, total).page);
    }
  });
});
