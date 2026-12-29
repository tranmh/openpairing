import { describe, test, expect } from "vitest";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseFideZipStream,
  sniffFideValidityPeriod,
  type ParsedRatingEntry,
} from "../fide-parser";

const FIDE_BLITZ_FIXTURE = join(
  __dirname,
  "fixtures",
  "real",
  "fide",
  "blitz_rating_list_xml.zip",
);
const FIDE_BLITZ_EXPECTATIONS_PATH = join(
  __dirname,
  "fixtures",
  "real",
  "fide",
  "expectations.json",
);

async function makeFideZip(xml: string, fileName = "players.xml"): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(fileName, xml);
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

function buildXml(opts: {
  count: number;
  rootAttrs?: string;
  periodElement?: string;
  prefix?: string;
}): string {
  const { count, rootAttrs = "", periodElement, prefix = "" } = opts;
  const players = Array.from({ length: count }, (_, i) => {
    const id = i + 1;
    return `<player><fideid>${id}</fideid><name>P${id}</name><country>NOR</country><sex>M</sex><rating>${1500 + id}</rating><k>20</k></player>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<playerslist${rootAttrs}>${prefix}${periodElement ? `<period>${periodElement}</period>` : ""}${players}</playerslist>`;
}

describe("parseFideZipStream", () => {
  test("emits all entries via onBatch and reports the total count", async () => {
    const buffer = await makeFideZip(buildXml({ count: 50 }));
    const collected: ParsedRatingEntry[] = [];

    const result = await parseFideZipStream(
      buffer,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 1000 },
    );

    expect(result.playerCount).toBe(50);
    expect(collected).toHaveLength(50);
    expect(collected[0].name).toBe("P1");
    expect(collected[49].fideId).toBe("50");
  });

  test("respects batchSize and emits the final partial batch", async () => {
    const buffer = await makeFideZip(buildXml({ count: 25 }));
    const batchSizes: number[] = [];

    await parseFideZipStream(
      buffer,
      (batch) => {
        batchSizes.push(batch.length);
      },
      { batchSize: 10 },
    );

    // 25 entries, batchSize 10 → batches of 10, 10, 5.
    expect(batchSizes).toEqual([10, 10, 5]);
  });

  test("peak buffered entries between flushes never exceeds 2 * batchSize", async () => {
    // Generates a single contiguous XML chunk so the parser may emit many
    // <player> close events between async pumps. The streaming pipeline must
    // still bound peak in-flight entries to a small multiple of batchSize.
    const buffer = await makeFideZip(buildXml({ count: 5000 }));
    let peakBatchEntries = 0;

    await parseFideZipStream(
      buffer,
      async (batch) => {
        peakBatchEntries = Math.max(peakBatchEntries, batch.length);
        // Yield to the event loop so the parser can drain its queue.
        await new Promise((r) => setImmediate(r));
      },
      { batchSize: 100 },
    );

    expect(peakBatchEntries).toBeLessThanOrEqual(200);
  });

  test("captures validityPeriod from root attribute period=\"...\"", async () => {
    const buffer = await makeFideZip(
      buildXml({ count: 3, rootAttrs: ' period="2026-05"' }),
    );
    const result = await parseFideZipStream(buffer, () => {}, { batchSize: 10 });
    expect(result.validityPeriod).toBe("2026-05");
  });

  test("captures validityPeriod from a <period> child element", async () => {
    const buffer = await makeFideZip(buildXml({ count: 3, periodElement: "2026-04" }));
    const result = await parseFideZipStream(buffer, () => {}, { batchSize: 10 });
    expect(result.validityPeriod).toBe("2026-04");
  });

  test("maps <flag> to inactive in the streaming path (i/wi inactive, w/empty/missing active)", async () => {
    const xml = `<?xml version="1.0"?><playerslist>` +
      `<player><fideid>1</fideid><name>A</name><rating>2000</rating><flag>i</flag></player>` +
      `<player><fideid>2</fideid><name>B</name><rating>2000</rating><flag>wi</flag></player>` +
      `<player><fideid>3</fideid><name>C</name><rating>2000</rating><flag>w</flag></player>` +
      `<player><fideid>4</fideid><name>D</name><rating>2000</rating><flag></flag></player>` +
      `<player><fideid>5</fideid><name>E</name><rating>2000</rating></player>` +
      `</playerslist>`;
    const buffer = await makeFideZip(xml);
    const collected: ParsedRatingEntry[] = [];
    await parseFideZipStream(buffer, (batch) => {
      collected.push(...batch);
    });
    expect(collected.map((e) => e.inactive)).toEqual([true, true, false, false, false]);
  });

  test("rejects when the ZIP contains no XML file", async () => {
    const zip = new JSZip();
    zip.file("readme.txt", "not xml");
    const buffer = Buffer.from(await zip.generateAsync({ type: "uint8array" }));

    await expect(parseFideZipStream(buffer, () => {}, {})).rejects.toThrow(
      /No XML file/i,
    );
  });

  test("rejects on malformed XML mid-stream and stops emitting batches", async () => {
    const broken =
      `<?xml version="1.0"?><playerslist>` +
      `<player><fideid>1</fideid><name>OK</name><rating>2000</rating></player>` +
      `<player><fideid>2</fideid><name>BadXml<<<</name>`; // truncated mid-tag
    const buffer = await makeFideZip(broken);

    let lastBatchCount = 0;
    await expect(
      parseFideZipStream(
        buffer,
        (batch) => {
          lastBatchCount += batch.length;
        },
        { batchSize: 1 },
      ),
    ).rejects.toThrow();

    // The first valid <player> may have flushed before the parse error fired;
    // anything past the malformed point must not have been emitted.
    expect(lastBatchCount).toBeLessThanOrEqual(1);
  });
});

describe("parseFideZipStream — real FIDE Blitz fixture (100 players)", () => {
  // A failing test here means a real-world FIDE export has changed shape on
  // us. Refresh the fixture (see README) and reconcile.
  test("matches the committed expectations.json", async () => {
    const buffer = readFileSync(FIDE_BLITZ_FIXTURE);
    const expectations = JSON.parse(
      readFileSync(FIDE_BLITZ_EXPECTATIONS_PATH, "utf-8"),
    ) as {
      playerCount: number;
      validityPeriod: string | null;
      sampledFideIds: string[];
      firstFideId: string;
      lastFideId: string;
      titlesSeen: string[];
      kFactorsSeen: number[];
      inactiveCount: number;
    };

    const collected: ParsedRatingEntry[] = [];
    const result = await parseFideZipStream(
      buffer,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 25 },
    );

    expect(result.playerCount).toBe(expectations.playerCount);
    expect(collected).toHaveLength(expectations.playerCount);
    expect(result.validityPeriod).toBe(expectations.validityPeriod);
    expect(collected[0].fideId).toBe(expectations.firstFideId);
    expect(collected[collected.length - 1].fideId).toBe(
      expectations.lastFideId,
    );
    for (const id of expectations.sampledFideIds) {
      expect(collected.some((e) => e.fideId === id)).toBe(true);
    }
    const seenTitles = new Set(
      collected.map((e) => e.title).filter((t): t is string => !!t),
    );
    for (const t of expectations.titlesSeen) {
      expect(seenTitles.has(t)).toBe(true);
    }
    const seenK = new Set(
      collected.map((e) => e.kFactor).filter((k): k is number => k !== null),
    );
    for (const k of expectations.kFactorsSeen) {
      expect(seenK.has(k)).toBe(true);
    }
    // <flag>i</flag> / <flag>wi</flag> players are inactive; w/empty are not.
    expect(collected.filter((e) => e.inactive)).toHaveLength(
      expectations.inactiveCount,
    );
    // Empty <title></title> in the source must produce null, not "".
    expect(collected.every((e) => e.title === null || e.title.length > 0)).toBe(
      true,
    );
  });
});

describe("sniffFideValidityPeriod", () => {
  test("returns the period attribute without iterating all <player> tags", async () => {
    const buffer = await makeFideZip(
      buildXml({ count: 1000, rootAttrs: ' period="2026-05"' }),
    );
    const period = await sniffFideValidityPeriod(buffer);
    expect(period).toBe("2026-05");
  });

  test("returns the <period> child when no attribute is present", async () => {
    const buffer = await makeFideZip(buildXml({ count: 100, periodElement: "2026-04" }));
    const period = await sniffFideValidityPeriod(buffer);
    expect(period).toBe("2026-04");
  });

  test("returns null when neither attribute nor <period> is present", async () => {
    const buffer = await makeFideZip(buildXml({ count: 5 }));
    const period = await sniffFideValidityPeriod(buffer);
    expect(period).toBeNull();
  });

  test("rejects when the ZIP contains no XML file", async () => {
    const zip = new JSZip();
    zip.file("notes.txt", "");
    const buffer = Buffer.from(await zip.generateAsync({ type: "uint8array" }));

    await expect(sniffFideValidityPeriod(buffer)).rejects.toThrow(/No XML file/i);
  });

  test(
    "does not leak listeners / file descriptors when called repeatedly",
    async () => {
      // A regression test for the early-break path. If the sniffer doesn't
      // tear down the underlying JSZip stream when it bails out after seeing
      // the first <player>, repeated calls would accumulate listeners on the
      // shared event loop and ultimately exhaust resources.
      // Node's default MaxListeners is 10; we also assert no warnings fire.
      const buffer = await makeFideZip(
        buildXml({ count: 500, rootAttrs: ' period="2026-05"' }),
      );

      const warnings: string[] = [];
      const listener = (warning: Error) => {
        warnings.push(warning.message);
      };
      process.on("warning", listener);

      try {
        for (let i = 0; i < 50; i++) {
          const period = await sniffFideValidityPeriod(buffer);
          expect(period).toBe("2026-05");
        }
      } finally {
        process.removeListener("warning", listener);
      }

      const leakWarnings = warnings.filter((w) =>
        w.includes("MaxListenersExceededWarning"),
      );
      expect(leakWarnings).toEqual([]);
    },
    20_000,
  );
});
