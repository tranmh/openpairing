import { describe, test, expect } from "vitest";
import { getPaginationState, getPostInsertPage } from "../pagination-state";

describe("getPaginationState", () => {
  test("total=0 → totalPages=0, no pagination affordance", () => {
    const s = getPaginationState(1, 50, 0);
    expect(s).toEqual({
      page: 1,
      totalPages: 0,
      canPrev: false,
      canNext: false,
    });
  });

  test("total equals page size exactly → single page", () => {
    const s = getPaginationState(1, 50, 50);
    expect(s).toEqual({
      page: 1,
      totalPages: 1,
      canPrev: false,
      canNext: false,
    });
  });

  test("total less than page size → single page", () => {
    const s = getPaginationState(1, 50, 23);
    expect(s.totalPages).toBe(1);
    expect(s.canPrev).toBe(false);
    expect(s.canNext).toBe(false);
  });

  test("SV Altbach reproduction: 59 / 50 → 2 pages, page 1 has next", () => {
    const s = getPaginationState(1, 50, 59);
    expect(s).toEqual({
      page: 1,
      totalPages: 2,
      canPrev: false,
      canNext: true,
    });
  });

  test("SV Altbach reproduction: 59 / 50 → 2 pages, page 2 has prev", () => {
    const s = getPaginationState(2, 50, 59);
    expect(s).toEqual({
      page: 2,
      totalPages: 2,
      canPrev: true,
      canNext: false,
    });
  });

  test("large dataset: 366 / 50 → 8 pages", () => {
    expect(getPaginationState(1, 50, 366).totalPages).toBe(8);
    expect(getPaginationState(8, 50, 366).canNext).toBe(false);
    expect(getPaginationState(8, 50, 366).canPrev).toBe(true);
  });

  test("middle page: both prev and next available", () => {
    const s = getPaginationState(5, 50, 366);
    expect(s.canPrev).toBe(true);
    expect(s.canNext).toBe(true);
  });

  test("page beyond totalPages clamps to last page", () => {
    const s = getPaginationState(99, 50, 59);
    expect(s.page).toBe(2);
    expect(s.canNext).toBe(false);
  });

  test("negative page clamps to 1", () => {
    const s = getPaginationState(-5, 50, 59);
    expect(s.page).toBe(1);
    expect(s.canPrev).toBe(false);
  });

  test("zero page clamps to 1", () => {
    const s = getPaginationState(0, 50, 59);
    expect(s.page).toBe(1);
  });

  test("non-integer page is truncated", () => {
    const s = getPaginationState(2.7, 50, 200);
    expect(s.page).toBe(2);
  });

  test("NaN page falls back to 1", () => {
    const s = getPaginationState(Number.NaN, 50, 59);
    expect(s.page).toBe(1);
  });

  test("pageSize=0 is coerced to 1 (no Infinity)", () => {
    const s = getPaginationState(1, 0, 100);
    expect(s.totalPages).toBe(100);
    expect(Number.isFinite(s.totalPages)).toBe(true);
  });

  test("negative pageSize is coerced to 1", () => {
    const s = getPaginationState(1, -10, 100);
    expect(s.totalPages).toBe(100);
  });

  test("negative total is treated as 0", () => {
    const s = getPaginationState(1, 50, -5);
    expect(s.totalPages).toBe(0);
    expect(s.canPrev).toBe(false);
    expect(s.canNext).toBe(false);
  });

  test("page=1, total=1 → no pagination needed", () => {
    const s = getPaginationState(1, 50, 1);
    expect(s).toEqual({
      page: 1,
      totalPages: 1,
      canPrev: false,
      canNext: false,
    });
  });
});

describe("getPostInsertPage", () => {
  // Scenario: arbiter inserts a player on page N. newTotal = total - 1.
  // Helper returns the page to refetch so results stay populated,
  // or null when there are no more results.

  test("newTotal 0 → null (nothing to show)", () => {
    expect(getPostInsertPage(1, 50, 0)).toBeNull();
  });

  test("stays on current page when it's still valid", () => {
    // SV Altbach: user on page 1 of 59, inserts one → 58 remain,
    // page 1 still has room (59 → 58, still 2 pages).
    expect(getPostInsertPage(1, 50, 58)).toBe(1);
  });

  test("stays on page 2 when still valid after insert", () => {
    expect(getPostInsertPage(2, 50, 58)).toBe(2);
  });

  test("moves to last page when current page no longer exists", () => {
    // 51 items = 2 pages. Insert one → 50 items = 1 page. User was on
    // page 2, now should be on page 1.
    expect(getPostInsertPage(2, 50, 50)).toBe(1);
  });

  test("moves to last page when user is far beyond end", () => {
    expect(getPostInsertPage(99, 50, 58)).toBe(2);
  });

  test("page=1 with newTotal>0 stays at page 1", () => {
    expect(getPostInsertPage(1, 50, 1)).toBe(1);
  });

  test("invalid pageSize coerced", () => {
    expect(getPostInsertPage(1, 0, 10)).toBe(1);
  });
});
