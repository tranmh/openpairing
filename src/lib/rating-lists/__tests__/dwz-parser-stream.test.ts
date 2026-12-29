import { describe, test, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import {
  parseDwzZipStream,
  sniffDwzListIdentity,
  type DwzParsedEntry,
} from "../dwz-parser";

const FIXTURE_LV9 = join(
  __dirname,
  "fixtures",
  "real",
  "LV-9-csv_v2.zip",
);
const FIXTURE_LV0 = join(
  __dirname,
  "fixtures",
  "real",
  "LV-0-csv_v2.zip",
);

// The real zips are not part of the public repository: tests reading them skip
// when absent (dwz-crafted-fixtures.test.ts covers the format there).
const lv9Buffer = () => readFileSync(FIXTURE_LV9);
const lv0Buffer = () => readFileSync(FIXTURE_LV0);

/**
 * Build a synthetic DWZ ZIP at runtime so we can exercise specific shapes
 * (empty file, missing vereine, large rows, etc.) without committing more
 * binary fixtures.
 */
async function makeZip(files: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) {
    // DWZ files are Windows-1252; for ASCII-only test content this is identical
    // to UTF-8, which is fine because our tests don't depend on high bytes.
    zip.file(name, content);
  }
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

const SPIELER_HEADER =
  "ID,VKZ,Mgl-Nr,Status,Spielername,Geschlecht,Spielberechtigung,Geburtsjahr,Letzte-Auswertung,DWZ,Index,FIDE-Elo,FIDE-Titel,FIDE-ID,FIDE-Land";

function makePlayerRow(opts: {
  id: number;
  vkz?: string;
  mglNr?: number;
  name?: string;
  letzteAuswertung?: string;
  dwz?: number;
}): string {
  const {
    id,
    vkz = "10614",
    mglNr = id,
    name = `Player,${id}`,
    letzteAuswertung = "202517",
    dwz = 1500,
  } = opts;
  return `${id},${vkz},${mglNr},A,"${name}",M,D,1990,${letzteAuswertung},${dwz},10,0,,,`;
}

describe.skipIf(!existsSync(FIXTURE_LV9))("parseDwzZipStream — real LV-9 fixture (961 players)", () => {
  test("emits all entries via onBatch and reports the total count", async () => {
    const collected: DwzParsedEntry[] = [];
    const result = await parseDwzZipStream(
      lv9Buffer(),
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 1000 },
    );

    expect(result.playerCount).toBe(collected.length);
    expect(collected.length).toBeGreaterThan(900);
    expect(collected.length).toBeLessThan(1000); // LV-9 has 960 data rows
  });

  test("returns the max Letzte-Auswertung as validityPeriod", async () => {
    const result = await parseDwzZipStream(lv9Buffer(), () => {}, {
      batchSize: 1000,
    });

    // The fixture is real; period is the latest week present.
    expect(result.validityPeriod).toMatch(/^\d{6}$/);
  });

  test("resolves club names from vereine.csv", async () => {
    const collected: DwzParsedEntry[] = [];
    await parseDwzZipStream(
      lv9Buffer(),
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 1000 },
    );

    // LV-9 = Saarland; at least one club name resolves.
    const withClub = collected.filter((e) => e.club !== null);
    expect(withClub.length).toBeGreaterThan(0);
  });

  test("never emits a batch larger than batchSize", async () => {
    const sizes: number[] = [];
    await parseDwzZipStream(
      lv9Buffer(),
      (batch) => {
        sizes.push(batch.length);
      },
      { batchSize: 100 },
    );

    expect(sizes.length).toBeGreaterThan(1); // multiple batches with size=100
    for (const s of sizes) expect(s).toBeLessThanOrEqual(100);
    // All batches except possibly the last are exactly batchSize.
    for (let i = 0; i < sizes.length - 1; i++) {
      expect(sizes[i]).toBe(100);
    }
  });

  test("awaits async onBatch before emitting the next batch", async () => {
    const order: string[] = [];
    let inFlight = 0;
    let maxConcurrent = 0;

    await parseDwzZipStream(
      lv9Buffer(),
      async (batch) => {
        inFlight++;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        order.push(`start:${batch.length}`);
        await new Promise((r) => setTimeout(r, 1));
        order.push(`end:${batch.length}`);
        inFlight--;
      },
      { batchSize: 200 },
    );

    expect(maxConcurrent).toBe(1);
    // Each start must be followed by its matching end before the next start.
    for (let i = 0; i < order.length; i += 2) {
      expect(order[i]).toMatch(/^start:/);
      expect(order[i + 1]).toMatch(/^end:/);
    }
  });
});

describe("parseDwzZipStream — synthetic edge cases", () => {
  test("emits zero batches when there are no data rows", async () => {
    const buffer = await makeZip({
      "spieler.csv": SPIELER_HEADER + "\n",
      "vereine.csv": "ZPS,LV,Verband,Vereinname\n",
    });

    const calls: number[] = [];
    const result = await parseDwzZipStream(
      buffer,
      (batch) => {
        calls.push(batch.length);
      },
      { batchSize: 100 },
    );

    expect(result.playerCount).toBe(0);
    expect(result.validityPeriod).toBeNull();
    expect(calls).toEqual([]);
  });

  test("works without vereine.csv (clubs are null)", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => makePlayerRow({ id: i + 1 }));
    const buffer = await makeZip({
      "spieler.csv": [SPIELER_HEADER, ...rows].join("\n"),
    });

    const collected: DwzParsedEntry[] = [];
    const result = await parseDwzZipStream(
      buffer,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 100 },
    );

    expect(result.playerCount).toBe(5);
    expect(collected.every((e) => e.club === null)).toBe(true);
  });

  test("throws when spieler.csv is missing", async () => {
    const buffer = await makeZip({
      "vereine.csv": "ZPS,LV,Verband,Vereinname\n",
    });

    await expect(
      parseDwzZipStream(buffer, () => {}, { batchSize: 100 }),
    ).rejects.toThrow(/spieler\.csv/);
  });

  test("validityPeriod is the max across rows, regardless of order", async () => {
    const buffer = await makeZip({
      "spieler.csv": [
        SPIELER_HEADER,
        makePlayerRow({ id: 1, letzteAuswertung: "202515" }),
        makePlayerRow({ id: 2, letzteAuswertung: "202517" }),
        makePlayerRow({ id: 3, letzteAuswertung: "202516" }),
      ].join("\n"),
    });

    const result = await parseDwzZipStream(buffer, () => {}, {
      batchSize: 100,
    });
    expect(result.validityPeriod).toBe("202517");
  });

  test("handles batchSize of 1", async () => {
    const buffer = await makeZip({
      "spieler.csv": [
        SPIELER_HEADER,
        makePlayerRow({ id: 1 }),
        makePlayerRow({ id: 2 }),
        makePlayerRow({ id: 3 }),
      ].join("\n"),
    });

    const sizes: number[] = [];
    const result = await parseDwzZipStream(
      buffer,
      (batch) => {
        sizes.push(batch.length);
      },
      { batchSize: 1 },
    );

    expect(result.playerCount).toBe(3);
    expect(sizes).toEqual([1, 1, 1]);
  });

  test("default batch size is 1000 when not specified", async () => {
    const rows = Array.from({ length: 1500 }, (_, i) =>
      makePlayerRow({ id: i + 1 }),
    );
    const buffer = await makeZip({
      "spieler.csv": [SPIELER_HEADER, ...rows].join("\n"),
    });

    const sizes: number[] = [];
    await parseDwzZipStream(buffer, (batch) => {
      sizes.push(batch.length);
    });

    expect(sizes.length).toBe(2);
    expect(sizes[0]).toBe(1000);
    expect(sizes[1]).toBe(500);
  });

  test("propagates errors thrown inside onBatch", async () => {
    const buffer = await makeZip({
      "spieler.csv": [
        SPIELER_HEADER,
        makePlayerRow({ id: 1 }),
        makePlayerRow({ id: 2 }),
      ].join("\n"),
    });

    await expect(
      parseDwzZipStream(
        buffer,
        () => {
          throw new Error("downstream failed");
        },
        { batchSize: 1 },
      ),
    ).rejects.toThrow("downstream failed");
  });

  test("handles CRLF line endings (Windows)", async () => {
    const buffer = await makeZip({
      "spieler.csv": [
        SPIELER_HEADER,
        makePlayerRow({ id: 1, name: "Alice,A" }),
        makePlayerRow({ id: 2, name: "Bob,B" }),
      ].join("\r\n"),
    });

    const collected: DwzParsedEntry[] = [];
    const result = await parseDwzZipStream(
      buffer,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 100 },
    );

    expect(result.playerCount).toBe(2);
    expect(collected.map((e) => e.name)).toEqual(["Alice,A", "Bob,B"]);
  });
});

describe("sniffDwzListIdentity", () => {
  test.skipIf(!existsSync(FIXTURE_LV9))("returns the max Letzte-Auswertung and a sha256 content hash", async () => {
    const { validityPeriod, contentHash } = await sniffDwzListIdentity(
      lv9Buffer(),
    );
    expect(validityPeriod).toMatch(/^\d{6}$/);
    expect(contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("null validityPeriod when all rows have empty Letzte-Auswertung — hash still present", async () => {
    const buffer = await makeZip({
      "spieler.csv": [
        SPIELER_HEADER,
        makePlayerRow({ id: 1, letzteAuswertung: "" }),
        makePlayerRow({ id: 2, letzteAuswertung: "" }),
      ].join("\n"),
    });

    const identity = await sniffDwzListIdentity(buffer);
    expect(identity.validityPeriod).toBeNull();
    expect(identity.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("null validityPeriod on empty data", async () => {
    const buffer = await makeZip({
      "spieler.csv": SPIELER_HEADER + "\n",
    });

    expect((await sniffDwzListIdentity(buffer)).validityPeriod).toBeNull();
  });

  test("throws when spieler.csv is missing", async () => {
    const buffer = await makeZip({
      "vereine.csv": "ZPS,LV,Verband,Vereinname\n",
    });

    await expect(sniffDwzListIdentity(buffer)).rejects.toThrow(
      /spieler\.csv/,
    );
  });

  const FILES = {
    "spieler.csv": [
      SPIELER_HEADER,
      makePlayerRow({ id: 1 }),
      makePlayerRow({ id: 2 }),
    ].join("\n"),
    "vereine.csv": 'ZPS,LV,Verband,Vereinname\n10614,9,C,"SC Test"\n',
    "verbaende.csv": "VKZ,Name\n9,Saarland\n",
  };

  test("ZIP regeneration metadata (mtimes, entry order) does not change the hash", async () => {
    // The portal regenerates the archive at most every 15 min — identical
    // content, fresh zip metadata. The hash must see through that, or the
    // daily sync would re-import unchanged data every day.
    const zipA = new JSZip();
    for (const [name, content] of Object.entries(FILES)) {
      zipA.file(name, content, { date: new Date("2026-01-01T00:00:00Z") });
    }
    const zipB = new JSZip();
    for (const [name, content] of Object.entries(FILES).reverse()) {
      zipB.file(name, content, { date: new Date("2026-06-15T12:34:56Z") });
    }
    const bufA = Buffer.from(await zipA.generateAsync({ type: "uint8array" }));
    const bufB = Buffer.from(await zipB.generateAsync({ type: "uint8array" }));
    expect(bufA.equals(bufB)).toBe(false); // metadata really differs

    const a = await sniffDwzListIdentity(bufA);
    const b = await sniffDwzListIdentity(bufB);
    expect(a.contentHash).toBe(b.contentHash);
  });

  test("a changed player row changes the hash even when the validity week is unchanged", async () => {
    const base = await sniffDwzListIdentity(await makeZip(FILES));
    const changed = await sniffDwzListIdentity(
      await makeZip({
        ...FILES,
        "spieler.csv": [
          SPIELER_HEADER,
          makePlayerRow({ id: 1, dwz: 1510 }), // same week key, new DWZ
          makePlayerRow({ id: 2 }),
        ].join("\n"),
      }),
    );
    expect(changed.validityPeriod).toBe(base.validityPeriod);
    expect(changed.contentHash).not.toBe(base.contentHash);
  });

  test("an org-only change (vereine.csv) changes the hash", async () => {
    const base = await sniffDwzListIdentity(await makeZip(FILES));
    const renamed = await sniffDwzListIdentity(
      await makeZip({
        ...FILES,
        "vereine.csv": 'ZPS,LV,Verband,Vereinname\n10614,9,C,"SC Umbenannt"\n',
      }),
    );
    expect(renamed.contentHash).not.toBe(base.contentHash);
  });

  test("a missing org file hashes differently from an empty one", async () => {
    const { "verbaende.csv": _dropped, ...withoutVerbaende } = FILES;
    const missing = await sniffDwzListIdentity(await makeZip(withoutVerbaende));
    const empty = await sniffDwzListIdentity(
      await makeZip({ ...withoutVerbaende, "verbaende.csv": "" }),
    );
    expect(missing.contentHash).not.toBe(empty.contentHash);
  });
});

describe("parseDwzZipStream — real LV-0 (full DSB) memory bound", () => {
  // Skipped by default unless RUN_MEMORY_TESTS=1 because parsing 100k entries
  // is slow on watch mode. Run via `RUN_MEMORY_TESTS=1 npx vitest run dwz-parser-stream`
  // to exercise the full file.
  const itMaybe = process.env.RUN_MEMORY_TESTS === "1" && existsSync(FIXTURE_LV0) ? test : test.skip;

  itMaybe("processes ~99k entries with a small bounded peak heap", async () => {
    const baseline = process.memoryUsage().heapUsed;
    let peakDelta = 0;
    let total = 0;

    await parseDwzZipStream(
      lv0Buffer(),
      (batch) => {
        total += batch.length;
        const delta = process.memoryUsage().heapUsed - baseline;
        if (delta > peakDelta) peakDelta = delta;
        // Drop reference to batch immediately — simulates the sync inserting
        // and discarding. If the parser is truly streaming, this lets V8 GC.
      },
      { batchSize: 1000 },
    );

    expect(total).toBeGreaterThan(90_000);
    expect(total).toBeLessThan(110_000);

    // Bound is generous (50 MB) because V8 heap sizing is non-deterministic,
    // but it is FAR below the ~150 MB peak the non-streaming parser produced.
    // The point is to fail loudly if someone re-introduces a full-array buffer.
    expect(peakDelta).toBeLessThan(50 * 1024 * 1024);
  }, 60_000);
});
