import { describe, test, expect, vi } from "vitest";
import * as fs from "node:fs";
import * as fsPromises from "node:fs/promises";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseFideXmlStreamFromDisk,
  parseFideZipStream,
  type ParsedRatingEntry,
} from "../fide-parser";

// Spies around the real fs readers: the disk parser must stream its input,
// never read the whole file into a Buffer first.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    createReadStream: vi.fn(actual.createReadStream),
    readFileSync: vi.fn(actual.readFileSync),
    readFile: vi.fn(actual.readFile),
  };
});
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

const CRAFTED_TINY = join(
  __dirname,
  "fixtures",
  "crafted",
  "fide-tiny-5-players.xml",
);

describe("parseFideXmlStreamFromDisk", () => {
  test("emits all entries from an on-disk XML and reports validity period", async () => {
    const collected: ParsedRatingEntry[] = [];
    const result = await parseFideXmlStreamFromDisk(
      CRAFTED_TINY,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 1000 },
    );

    expect(result.playerCount).toBe(5);
    expect(collected).toHaveLength(5);
    expect(result.validityPeriod).toBe("2026-05");

    expect(collected[0].fideId).toBe("1");
    expect(collected[0].name).toBe("Alice");
    expect(collected[0].title).toBe("WGM");
    expect(collected[0].rating).toBe(2400);
    expect(collected[0].sex).toBe("F");
    expect(collected[0].federation).toBe("NOR");
    expect(collected[0].kFactor).toBe(10);

    // Empty <title></title> must yield null, not "".
    expect(collected[1].title).toBeNull();

    expect(collected[4].fideId).toBe("5");
    expect(collected[4].kFactor).toBe(40);
  });

  test("respects batchSize and emits the final partial batch", async () => {
    // Build a larger fixture on disk so we can cross batch boundaries.
    const players = Array.from({ length: 25 }, (_, i) => {
      const id = i + 1;
      return `<player><fideid>${id}</fideid><name>P${id}</name><country>NOR</country><sex>M</sex><rating>${1500 + id}</rating><k>20</k></player>`;
    }).join("");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<playerslist period="2026-06">${players}</playerslist>`;

    const dir = mkdtempSync(join(tmpdir(), "fide-disk-stream-"));
    const path = join(dir, "list.xml");
    writeFileSync(path, xml);

    const batchSizes: number[] = [];
    const result = await parseFideXmlStreamFromDisk(
      path,
      (batch) => {
        batchSizes.push(batch.length);
      },
      { batchSize: 10 },
    );

    expect(result.playerCount).toBe(25);
    expect(batchSizes).toEqual([10, 10, 5]);
  });

  test("rejects when the XML file does not exist", async () => {
    await expect(
      parseFideXmlStreamFromDisk("/tmp/nonexistent-fide-xml.xml", () => {}, {
        batchSize: 100,
      }),
    ).rejects.toThrow();
  });

  test("rejects malformed XML mid-stream", async () => {
    const broken =
      `<?xml version="1.0"?><playerslist>` +
      `<player><fideid>1</fideid><name>OK</name><rating>2000</rating></player>` +
      `<player><fideid>2</fideid><name>BadXml<<<</name>`;
    const dir = mkdtempSync(join(tmpdir(), "fide-disk-stream-bad-"));
    const path = join(dir, "broken.xml");
    writeFileSync(path, broken);

    let lastBatchCount = 0;
    await expect(
      parseFideXmlStreamFromDisk(
        path,
        (batch) => {
          lastBatchCount += batch.length;
        },
        { batchSize: 1 },
      ),
    ).rejects.toThrow();
    // First valid <player> may have flushed before the parse error fired.
    expect(lastBatchCount).toBeLessThanOrEqual(1);
  });

  test("uses a streaming file read (no full-file Buffer)", async () => {
    // The whole point of this function is that the on-disk XML is fed via
    // fs.createReadStream rather than read into a Buffer first: a full read
    // stops bounding peak heap.
    vi.mocked(fs.createReadStream).mockClear();
    vi.mocked(fs.readFileSync).mockClear();
    vi.mocked(fs.readFile).mockClear();
    vi.mocked(fsPromises.readFile).mockClear();

    const result = await parseFideXmlStreamFromDisk(CRAFTED_TINY, async () => {});

    expect(result.playerCount).toBe(5);
    expect(fs.createReadStream).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fs.createReadStream).mock.calls[0][0]).toBe(CRAFTED_TINY);
    expect(fs.readFileSync).not.toHaveBeenCalled();
    expect(fs.readFile).not.toHaveBeenCalled();
    expect(fsPromises.readFile).not.toHaveBeenCalled();
  });
});

describe("parseFideZipStream — backwards compatibility", () => {
  // The ZIP-buffer entry point must remain exported and functional
  // for the manual-upload route until that path is migrated.
  test("still parses a ZIP buffer end-to-end", async () => {
    const JSZip = (await import("jszip")).default;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<playerslist period="2026-05"><player><fideid>1</fideid><name>X</name><rating>2000</rating><k>20</k><sex>M</sex><country>NOR</country></player></playerslist>`;
    const zip = new JSZip();
    zip.file("list.xml", xml);
    const buf = Buffer.from(await zip.generateAsync({ type: "uint8array" }));

    const collected: ParsedRatingEntry[] = [];
    const result = await parseFideZipStream(
      buf,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 100 },
    );
    expect(result.playerCount).toBe(1);
    expect(result.validityPeriod).toBe("2026-05");
    expect(collected[0].fideId).toBe("1");
  });
});
