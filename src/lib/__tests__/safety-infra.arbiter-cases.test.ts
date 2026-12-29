/**
 * Arbiter cases for the infrastructure behind the safety nets: row ids made
 * before a batched insert (src/lib/row-id.ts), the transaction limits of a
 * tournament-sized write (src/lib/tx-policy.ts) and the zip-bomb guard of
 * every uploaded archive (src/lib/zip-bomb-guard.ts) — rating lists and
 * description documents an arbiter uploads.
 */
import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { createManyInChunks, newRowId } from "../row-id";
import { ROUND_WRITE_TX, TOURNAMENT_WRITE_TX } from "../tx-policy";
import { assertZipWithinBudget } from "../zip-bomb-guard";

// ─── Row ids ─────────────────────────────────────────────────────────────────

describe("newRowId", () => {
  it("is shaped like Prisma's cuid(): 'c' + 24 lowercase base-36 characters", () => {
    for (let i = 0; i < 200; i++) expect(newRowId()).toMatch(/^c[0-9a-z]{24}$/);
  });

  it("10 000 ids of one restore are all distinct", () => {
    const ids = Array.from({ length: 10000 }, () => newRowId());
    expect(new Set(ids).size).toBe(10000);
  });

  it("ids made one after another sort in the order they were made (ORDER BY id keeps entry order)", () => {
    const ids = Array.from({ length: 3000 }, () => newRowId());
    for (let i = 1; i < ids.length; i++) expect(ids[i] > ids[i - 1]).toBe(true);
  });

  it("an id made a millisecond later sorts after, even when the counter would sort before", () => {
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(1_800_000_000_000);
      const a = newRowId();
      now.mockReturnValue(1_800_000_000_001);
      const b = newRowId();
      expect(b > a).toBe(true);
      expect(b.slice(1, 9) > a.slice(1, 9)).toBe(true);
    } finally {
      now.mockRestore();
    }
  });

  it("the time part is the clock in base 36 (8 characters)", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    try {
      expect(newRowId().slice(1, 9)).toBe((1_800_000_000_000).toString(36).padStart(8, "0"));
    } finally {
      now.mockRestore();
    }
  });
});

describe("createManyInChunks", () => {
  const collect = () => {
    const batches: number[][] = [];
    const fn = vi.fn(async ({ data }: { data: number[] }) => void batches.push(data));
    return { batches, fn };
  };

  it("no rows: no statement", async () => {
    const { fn } = collect();
    await createManyInChunks(fn, []);
    expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    [1, 500, [1]],
    [499, 500, [499]],
    [500, 500, [500]],
    [501, 500, [500, 1]],
    [1000, 500, [500, 500]],
    [7, 3, [3, 3, 1]],
    [3, 1, [1, 1, 1]],
  ])("%i rows in slices of %i → %j", async (n, size, expected) => {
    const { batches, fn } = collect();
    await createManyInChunks(fn, Array.from({ length: n }, (_, i) => i), size);
    expect(batches.map((b) => b.length)).toEqual(expected);
    expect(batches.flat()).toEqual(Array.from({ length: n }, (_, i) => i));
  });

  it("slices are written one after another, never in parallel (one transaction connection)", async () => {
    let inFlight = 0;
    let max = 0;
    await createManyInChunks(
      async () => {
        inFlight++;
        max = Math.max(max, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        inFlight--;
      },
      Array.from({ length: 30 }, (_, i) => i),
      10,
    );
    expect(max).toBe(1);
  });

  it("a failing slice stops the rest (nothing after it is written)", async () => {
    const fn = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("bind limit")).mockResolvedValue(undefined);
    await expect(createManyInChunks(fn, Array.from({ length: 30 }, (_, i) => i), 10)).rejects.toThrow("bind limit");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it.each([[0], [-1], [Number.NaN], [2.5]])("a slice size of %s is refused at once instead of looping forever", async (size) => {
    const { fn } = collect();
    await expect(createManyInChunks(fn, [1, 2, 3], size)).rejects.toThrow(RangeError);
    expect(fn).not.toHaveBeenCalled();
  });
});

// ─── Transaction limits ──────────────────────────────────────────────────────

describe("transaction limits", () => {
  it("both ceilings are above Prisma's defaults (maxWait 2 s, timeout 5 s), which failed a 92-player WAM", () => {
    for (const tx of [ROUND_WRITE_TX, TOURNAMENT_WRITE_TX]) {
      expect(tx.maxWait).toBeGreaterThan(2000);
      expect(tx.timeout).toBeGreaterThan(5000);
    }
  });

  it("a whole-tournament write (restore, copy, conversion) gets more time than one round", () => {
    expect(TOURNAMENT_WRITE_TX.timeout).toBeGreaterThan(ROUND_WRITE_TX.timeout);
  });

  it("the wait for a connection is shorter than the transaction itself", () => {
    expect(ROUND_WRITE_TX.maxWait).toBeLessThan(ROUND_WRITE_TX.timeout);
    expect(TOURNAMENT_WRITE_TX.maxWait).toBeLessThan(TOURNAMENT_WRITE_TX.timeout);
  });

  it("the documented values: round 10 s / 30 s, tournament 10 s / 120 s", () => {
    expect(ROUND_WRITE_TX).toEqual({ maxWait: 10_000, timeout: 30_000 });
    expect(TOURNAMENT_WRITE_TX).toEqual({ maxWait: 10_000, timeout: 120_000 });
  });
});

// ─── Zip-bomb guard on real archives ─────────────────────────────────────────

async function realZip(files: Record<string, string | null>): Promise<JSZip> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) {
    if (content === null) zip.folder(name);
    else zip.file(name, content);
  }
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return JSZip.loadAsync(bytes);
}

describe("assertZipWithinBudget on archives loaded by JSZip", () => {
  it("reads the uncompressed size of a real archive: 1 MB of zeros (a few KB compressed) over a 512 KB budget is refused", async () => {
    const zip = await realZip({ "list.csv": "0".repeat(1_000_000) });
    expect(() => assertZipWithinBudget(zip, { maxUncompressedBytes: 512_000, maxEntries: 10 })).toThrow(/zip-bomb/);
  });

  it("the same archive under a 2 MB budget passes", async () => {
    const zip = await realZip({ "list.csv": "0".repeat(1_000_000) });
    expect(() => assertZipWithinBudget(zip, { maxUncompressedBytes: 2_000_000, maxEntries: 10 })).not.toThrow();
  });

  it("the sizes of all entries add up: three 400 KB files over a 1 MB budget are refused", async () => {
    const zip = await realZip({ a: "a".repeat(400_000), b: "b".repeat(400_000), c: "c".repeat(400_000) });
    expect(() => assertZipWithinBudget(zip, { maxUncompressedBytes: 1_000_000, maxEntries: 10 })).toThrow(/decompresses/);
  });

  it("a real archive of 11 small files over a budget of 10 entries is refused", async () => {
    const files = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}.txt`, "x"]));
    const zip = await realZip(files);
    expect(() => assertZipWithinBudget(zip, { maxUncompressedBytes: 1_000_000, maxEntries: 10 })).toThrow(/more than 10 entries/);
  });

  it("folders do not count as entries in a real archive", async () => {
    const zip = await realZip({ "a/": null, "b/": null, "a/x.txt": "x" });
    expect(() => assertZipWithinBudget(zip, { maxUncompressedBytes: 10, maxEntries: 1 })).not.toThrow();
  });

  it("an empty archive passes", async () => {
    const zip = await realZip({});
    expect(() => assertZipWithinBudget(zip, { maxUncompressedBytes: 0, maxEntries: 0 })).not.toThrow();
  });

  it("the guard reads metadata only: no entry is decompressed", async () => {
    const zip = await realZip({ "big.txt": "z".repeat(200_000) });
    const entry = zip.files["big.txt"];
    const spy = vi.spyOn(entry, "async");
    assertZipWithinBudget(zip, { maxUncompressedBytes: 1_000_000, maxEntries: 5 });
    expect(spy).not.toHaveBeenCalled();
  });
});
