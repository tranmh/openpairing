// Zip-bomb guard wiring for the FIDE ZIP entry points (BUG-001 family).
//
// assertZipWithinBudget itself is unit-tested in src/lib/__tests__/
// zip-bomb-guard.test.ts; these tests pin that ALL FOUR FIDE ZIP entry
// points actually invoke it. The DWZ side proved this guard can silently
// go missing on later-added passes (BUG-001: sniffDwzValidityPeriod ran
// unguarded); the FIDE sync runs sniffFideValidityPeriod as pass 1 and
// extractFideXmlToDisk as pass 2, both BEFORE any parse-time guard could
// fire — so each must carry its own budget check.
//
// The entry-count cap (64 for FIDE) is used as the trigger because it can
// be tripped with a few KB of fixture — no large buffers, keeping the
// suite memory-bounded per the import-perf constraint.

import { describe, test, expect } from "vitest";
import JSZip from "jszip";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractFideXmlToDisk,
  parseFideZip,
  parseFideZipStream,
  sniffFideValidityPeriod,
} from "../fide-parser";

const TINY_XML =
  `<?xml version="1.0"?><playerslist period="2026-06">` +
  `<player><fideid>1</fideid><name>A</name><rating>2000</rating></player>` +
  `</playerslist>`;

/** A valid-looking archive that simply has too many entries (65 > cap 64). */
async function makeOverBudgetZip(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("players.xml", TINY_XML);
  for (let i = 0; i < 64; i++) {
    zip.file(`padding-${i}.txt`, "x");
  }
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

describe("FIDE ZIP entry points enforce the zip-bomb budget", () => {
  test("sniffFideValidityPeriod rejects an over-budget archive (pass 1 of the sync)", async () => {
    const buffer = await makeOverBudgetZip();
    await expect(sniffFideValidityPeriod(buffer)).rejects.toThrow(
      /zip-bomb defense/,
    );
  });

  test("extractFideXmlToDisk rejects the same archive before writing anything (pass 2)", async () => {
    const buffer = await makeOverBudgetZip();
    const dest = join(mkdtempSync(join(tmpdir(), "fide-guard-")), "out.xml");
    await expect(extractFideXmlToDisk(buffer, dest)).rejects.toThrow(
      /zip-bomb defense/,
    );
  });

  test("parseFideZipStream rejects it without emitting a batch (manual-upload stream path)", async () => {
    const buffer = await makeOverBudgetZip();
    const batches: unknown[] = [];
    await expect(
      parseFideZipStream(buffer, (b) => {
        batches.push(b);
      }),
    ).rejects.toThrow(/zip-bomb defense/);
    expect(batches).toEqual([]);
  });

  test("parseFideZip (buffered manual-upload path) rejects it too", async () => {
    const buffer = await makeOverBudgetZip();
    await expect(parseFideZip(buffer)).rejects.toThrow(/zip-bomb defense/);
  });

  test("an in-budget archive still sniffs normally (guard does not over-reject)", async () => {
    const zip = new JSZip();
    zip.file("players.xml", TINY_XML);
    const buffer = Buffer.from(await zip.generateAsync({ type: "uint8array" }));
    await expect(sniffFideValidityPeriod(buffer)).resolves.toBe("2026-06");
  });
});
