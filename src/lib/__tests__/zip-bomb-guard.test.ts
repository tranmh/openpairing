import { describe, it, expect } from "vitest";
import { assertZipWithinBudget } from "../zip-bomb-guard";

function fakeZip(entries: Array<{ name: string; size: number; dir?: boolean }>) {
  const files: Record<string, unknown> = {};
  for (const e of entries) {
    files[e.name] = {
      dir: e.dir ?? false,
      _data: { uncompressedSize: e.size },
    };
  }
  return { files } as unknown as Parameters<typeof assertZipWithinBudget>[0];
}

describe("assertZipWithinBudget", () => {
  it("accepts archives within both budgets", () => {
    const z = fakeZip([
      { name: "a.txt", size: 1_000_000 },
      { name: "b.txt", size: 2_000_000 },
    ]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 10_000_000, maxEntries: 16 }),
    ).not.toThrow();
  });

  it("rejects when total uncompressed size exceeds the budget (zip-bomb)", () => {
    const z = fakeZip([
      { name: "a.txt", size: 6_000_000 },
      { name: "b.txt", size: 6_000_000 },
    ]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 10_000_000, maxEntries: 16 }),
    ).toThrow(/zip-bomb defense/);
  });

  it("rejects when entry count exceeds the budget", () => {
    const z = fakeZip(
      Array.from({ length: 50 }, (_, i) => ({ name: `f${i}.txt`, size: 1 })),
    );
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 10_000_000, maxEntries: 16 }),
    ).toThrow(/zip-bomb defense/);
  });

  it("ignores directory entries when counting", () => {
    const z = fakeZip([
      { name: "d1/", size: 0, dir: true },
      { name: "d1/a.txt", size: 1_000 },
    ]);
    expect(() =>
      assertZipWithinBudget(z, { maxUncompressedBytes: 100_000, maxEntries: 1 }),
    ).not.toThrow();
  });
});
