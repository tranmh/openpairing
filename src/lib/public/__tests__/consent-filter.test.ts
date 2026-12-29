/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import {
  buildOptOutIndex,
  EMPTY_OPT_OUT_INDEX,
  filterOptedOut,
  isOptedOut,
  isSubjectOptedOut,
  loadOptOutIndex,
} from "../consent-filter";

const mockFindMany = vi.mocked(db.playerProfile.findMany);

/** The loader selects only profileKey; the cast keeps the mock honest without
 *  materializing the full PlayerProfile row type. */
function optOutRows(...keys: string[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return keys.map((profileKey) => ({ profileKey })) as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue(optOutRows());
});

describe("buildOptOutIndex", () => {
  test("empty pool → the shared EMPTY index", () => {
    expect(buildOptOutIndex([])).toBe(EMPTY_OPT_OUT_INDEX);
    expect(buildOptOutIndex([]).isEmpty).toBe(true);
  });

  test("fide keys land in fideIds verbatim", () => {
    const index = buildOptOutIndex(["fide-4650891"]);
    expect([...index.fideIds]).toEqual(["4650891"]);
    expect(index.isEmpty).toBe(false);
  });

  test("dsb keys drop the DWZ index — a hyphenated PKZ survives intact", () => {
    const index = buildOptOutIndex(["dsb-10-029-3", "dsb-C0101-12"]);
    expect([...index.pkzs].sort()).toEqual(["10-029", "C0101"]);
  });

  test("nat keys land in nationalIds", () => {
    expect([...buildOptOutIndex(["nat-XYZ-7"]).nationalIds]).toEqual(["XYZ-7"]);
  });

  test("email keys and malformed keys are ignored (no rating-list identity)", () => {
    const index = buildOptOutIndex(["email-deadbeef1234", "garbage", "dsb-", ""]);
    expect(index.isEmpty).toBe(true);
  });

  test("mixed pool indexes every kind at once", () => {
    const index = buildOptOutIndex([
      "fide-1",
      "dsb-10-029-3",
      "nat-N1",
      "email-abc",
    ]);
    expect(index.fideIds.has("1")).toBe(true);
    expect(index.pkzs.has("10-029")).toBe(true);
    expect(index.nationalIds.has("N1")).toBe(true);
  });
});

describe("isOptedOut", () => {
  const index = buildOptOutIndex(["fide-4650891", "dsb-10-029-3", "nat-N1"]);

  test("matches an exact FIDE id", () => {
    expect(isOptedOut(index, { fideId: "4650891" })).toBe(true);
    expect(isOptedOut(index, { fideId: "4650892" })).toBe(false);
  });

  test("matches a DSB player on the bare PKZ, whatever the DWZ index", () => {
    // The erasure was recorded as dsb-10-029-3; the directory row has since
    // moved on to index 4 — still the same human.
    expect(isOptedOut(index, { pkz: "10-029" })).toBe(true);
  });

  test("a different PKZ that merely shares a prefix does NOT match", () => {
    expect(isOptedOut(index, { pkz: "10-0290" })).toBe(false);
    expect(isOptedOut(index, { pkz: "10" })).toBe(false);
  });

  test("matches a national id", () => {
    expect(isOptedOut(index, { nationalId: "N1" })).toBe(true);
  });

  test("either identity matching is enough", () => {
    expect(isOptedOut(index, { fideId: "9999", pkz: "10-029" })).toBe(true);
  });

  test("ids are trimmed before comparison", () => {
    expect(isOptedOut(index, { pkz: " 10-029 " })).toBe(true);
  });

  test("null / empty ids never match", () => {
    expect(isOptedOut(index, { fideId: null, pkz: null })).toBe(false);
    expect(isOptedOut(index, { fideId: "", pkz: "" })).toBe(false);
  });

  test("the empty index never matches anything", () => {
    expect(
      isOptedOut(EMPTY_OPT_OUT_INDEX, { fideId: "1", pkz: "10-029" }),
    ).toBe(false);
  });
});

describe("loadOptOutIndex", () => {
  test("runs exactly ONE consent-indexed query", async () => {
    mockFindMany.mockResolvedValue(optOutRows("fide-1"));
    const index = await loadOptOutIndex();

    expect(mockFindMany).toHaveBeenCalledTimes(1);
    expect(mockFindMany.mock.calls[0][0]).toEqual({
      where: { consent: "OPT_OUT" },
      select: { profileKey: true },
    });
    expect(index.fideIds.has("1")).toBe(true);
  });
});

describe("filterOptedOut", () => {
  const subjectOf = (row: { fideId?: string | null; pkz?: string | null }) => row;

  test("an empty page never touches the DB", async () => {
    expect(await filterOptedOut([], subjectOf)).toEqual([]);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("an empty OPT_OUT pool returns every row (one query, no per-row work)", async () => {
    const rows = [{ pkz: "A" }, { pkz: "B" }];
    expect(await filterOptedOut(rows, subjectOf)).toEqual(rows);
    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });

  test("drops the opted-out rows and keeps order", async () => {
    mockFindMany.mockResolvedValue(optOutRows("dsb-10-029-3", "fide-77"));
    const rows = [
      { pkz: "10-028", fideId: null },
      { pkz: "10-029", fideId: null },
      { pkz: null, fideId: "77" },
      { pkz: "10-030", fideId: null },
    ];
    expect(await filterOptedOut(rows, subjectOf)).toEqual([
      { pkz: "10-028", fideId: null },
      { pkz: "10-030", fideId: null },
    ]);
  });

  test("does NOT backfill — the page just gets shorter", async () => {
    mockFindMany.mockResolvedValue(optOutRows("fide-1", "fide-2"));
    const rows = [{ fideId: "1" }, { fideId: "2" }, { fideId: "3" }];
    expect(await filterOptedOut(rows, subjectOf)).toHaveLength(1);
    // No second query to refill the two hidden slots.
    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });

  test("a pre-loaded index is reused instead of re-querying", async () => {
    const index = buildOptOutIndex(["fide-1"]);
    const rows = [{ fideId: "1" }, { fideId: "2" }];
    expect(await filterOptedOut(rows, subjectOf, index)).toEqual([{ fideId: "2" }]);
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});

describe("isSubjectOptedOut", () => {
  test("no identity at all → false without a query", async () => {
    expect(await isSubjectOptedOut({ pkz: null, fideId: null })).toBe(false);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("true for an erased DSB player (index-agnostic)", async () => {
    mockFindMany.mockResolvedValue(optOutRows("dsb-10-029-7"));
    expect(await isSubjectOptedOut({ pkz: "10-029", fideId: null })).toBe(true);
  });

  test("false for an untouched player", async () => {
    mockFindMany.mockResolvedValue(optOutRows("dsb-10-029-7"));
    expect(await isSubjectOptedOut({ pkz: "10-030", fideId: null })).toBe(false);
  });
});
