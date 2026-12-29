import { describe, it, expect } from "vitest";
import { assertZipWithinBudget } from "../zip-bomb-guard";

/**
 * Exact-budget boundary pins for the zip-bomb defense. The existing suite
 * only probed far from the limits, so `>` vs `>=` mutants on both checks
 * survived. Contract pinned here: a total of EXACTLY maxUncompressedBytes
 * and a count of EXACTLY maxEntries are ACCEPTED; one byte / one entry more
 * is rejected.
 */

function fakeZip(
  entries: Array<{ name: string; size?: number; dir?: boolean; noData?: boolean }>,
) {
  const files: Record<string, unknown> = {};
  for (const e of entries) {
    files[e.name] = {
      dir: e.dir ?? false,
      ...(e.noData ? {} : { _data: { uncompressedSize: e.size ?? 0 } }),
    };
  }
  return { files } as unknown as Parameters<typeof assertZipWithinBudget>[0];
}

describe("assertZipWithinBudget exact boundaries", () => {
  it("accepts a total of EXACTLY maxUncompressedBytes", () => {
    const z = fakeZip([
      { name: "a", size: 600 },
      { name: "b", size: 400 },
    ]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1000, maxEntries: 16 }),
    ).not.toThrow();
  });

  it("rejects one byte over the byte budget", () => {
    const z = fakeZip([
      { name: "a", size: 600 },
      { name: "b", size: 401 },
    ]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1000, maxEntries: 16 }),
    ).toThrow(/zip-bomb defense/);
  });

  it("accepts EXACTLY maxEntries file entries", () => {
    const z = fakeZip(Array.from({ length: 16 }, (_, i) => ({ name: `f${i}`, size: 1 })));
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1000, maxEntries: 16 }),
    ).not.toThrow();
  });

  it("rejects maxEntries + 1 file entries", () => {
    const z = fakeZip(Array.from({ length: 17 }, (_, i) => ({ name: `f${i}`, size: 1 })));
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1000, maxEntries: 16 }),
    ).toThrow(/zip-bomb defense/);
  });

  it("a single entry over the byte budget is rejected (no multi-entry requirement)", () => {
    const z = fakeZip([{ name: "bomb", size: 1001 }]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1000, maxEntries: 16 }),
    ).toThrow(/decompresses to more than 1000 bytes/);
  });

  it("directory entries do not count toward the BYTE budget either", () => {
    // The existing suite covered dirs vs maxEntries; pin the byte side too.
    const z = fakeZip([
      { name: "d/", size: 999_999, dir: true },
      { name: "d/a.txt", size: 10 },
    ]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1000, maxEntries: 16 }),
    ).not.toThrow();
  });

  it("entries without _data metadata are treated as size 0 (documented fallback)", () => {
    // Rule-3 guard note: JSZip always populates _data after loadAsync; the
    // `?? 0` fallback exists for version drift. An attacker cannot strip
    // _data — it is JSZip-internal, not attacker-controlled bytes. If the
    // field shape ever changes, the guard degrades open (accepts) — this pin
    // makes that trade-off visible.
    const z = fakeZip([{ name: "mystery.bin", noData: true }]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1, maxEntries: 16 }),
    ).not.toThrow();
  });

  it("entry-count check fires before the overflow entry's size is accumulated", () => {
    // 17 entries × 100 B = 1700 B fits the byte budget exactly, so only the
    // count check can fire — and it must fire BEFORE entry 17's size would
    // be added (the source increments and checks count first).
    const z = fakeZip(
      Array.from({ length: 17 }, (_, i) => ({ name: `f${i}`, size: 100 })),
    );
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 1700, maxEntries: 16 }),
    ).toThrow(/more than 16 entries/);
  });
});
