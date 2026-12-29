// Zip-bomb guard wiring for the DWZ ZIP entry points.
//
// assertZipWithinBudget itself is unit-tested in src/lib/__tests__/
// zip-bomb-guard.test.ts; these tests pin that BOTH DWZ ZIP entry points
// actually invoke it. This matters because importDwzZipBuffer runs
// sniffDwzValidityPeriod as pass 1 — before parseDwzZipStream's guard ever
// executes — so an unguarded sniff would decompress a bomb in full first
// (BUG-001: the guard landed in 429d1a4 but the sniff pass added later in
// 15ee86c omitted it).
//
// The entry-count cap (32) is used as the trigger because it can be tripped
// with a few KB of fixture — no large buffers, keeping the suite
// memory-bounded per the import-perf constraint.

import { describe, test, expect } from "vitest";
import JSZip from "jszip";
import { parseDwzZipStream, sniffDwzListIdentity } from "../dwz-parser";

const SPIELER_HEADER =
  "ID,VKZ,Mgl-Nr,Status,Spielername,Geschlecht,Spielberechtigung,Geburtsjahr,Letzte-Auswertung,DWZ,Index,FIDE-Elo,FIDE-Titel,FIDE-ID,FIDE-Land";

/** A valid-looking archive that simply has too many entries (33 > cap 32). */
async function makeOverBudgetZip(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "spieler.csv",
    [
      SPIELER_HEADER,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\n"),
  );
  for (let i = 0; i < 32; i++) {
    zip.file(`padding-${i}.csv`, "x");
  }
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

describe("DWZ ZIP entry points enforce the zip-bomb budget", () => {
  test("sniffDwzListIdentity rejects an over-budget archive (pass 1 of the import)", async () => {
    const buffer = await makeOverBudgetZip();
    await expect(sniffDwzListIdentity(buffer)).rejects.toThrow(
      /zip-bomb defense/,
    );
  });

  test("parseDwzZipStream rejects the same archive without emitting a batch", async () => {
    const buffer = await makeOverBudgetZip();
    const batches: unknown[] = [];
    await expect(
      parseDwzZipStream(buffer, (b) => {
        batches.push(b);
      }),
    ).rejects.toThrow(/zip-bomb defense/);
    expect(batches).toEqual([]);
  });

  test("an in-budget archive still sniffs normally (guard does not over-reject)", async () => {
    const zip = new JSZip();
    zip.file(
      "spieler.csv",
      [
        SPIELER_HEADER,
        '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
      ].join("\n"),
    );
    zip.file("vereine.csv", "ZPS,LV,Verband,Vereinname\n");
    const buffer = Buffer.from(await zip.generateAsync({ type: "uint8array" }));
    await expect(
      sniffDwzListIdentity(buffer).then((i) => i.validityPeriod),
    ).resolves.toBe("202517");
  });
});
