import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseDwzZipStream,
  sniffDwzListIdentity,
  type DwzParsedEntry,
} from "../dwz-parser";
import { parseOrgStructureFromZip } from "../verband-parser";

/**
 * The DWZ zip parsers on hand-built archives with invented players
 * (fixtures/crafted/dwz/README.md). The real exports are not part of the
 * public repository, so this is what covers the format when they are absent.
 */

const FIXTURE_DIR = join(__dirname, "fixtures", "crafted", "dwz");

async function parseAll(buffer: Buffer, batchSize?: number) {
  const entries: DwzParsedEntry[] = [];
  const sizes: number[] = [];
  const result = await parseDwzZipStream(
    buffer,
    (batch) => {
      entries.push(...batch);
      sizes.push(batch.length);
    },
    { batchSize },
  );
  return { entries, sizes, result };
}

describe.each([
  {
    file: "LV-Z-csv_v2.zip",
    pkz: "99000001",
    title: "WFM",
    federation: "GER",
  },
  {
    file: "LV-Z-dwzliste.zip",
    pkz: "NU9900001",
    title: null,
    federation: null,
  },
])("crafted DWZ zip $file", ({ file, pkz, title, federation }) => {
  const buffer = readFileSync(join(FIXTURE_DIR, file));

  test("parses every membership row and the validity week", async () => {
    const { entries, result } = await parseAll(buffer);
    expect(result).toEqual({ playerCount: 13, validityPeriod: "202617" });
    expect(entries).toHaveLength(13);
    expect(new Set(entries.map((e) => e.pkz)).size).toBe(12);
    expect(entries.filter((e) => e.membershipActive === true)).toHaveLength(11);
    expect(entries.filter((e) => e.membershipActive === false)).toHaveLength(2);
  });

  test("maps a row field by field, club name joined from vereine.csv", async () => {
    const { entries } = await parseAll(buffer);
    expect(entries[0]).toEqual({
      name: "Musterfrau,Änne",
      title,
      rating: 2210,
      fideId: "99000001",
      nationalId: "Z0101-1",
      birthDate: "1988",
      federation,
      sex: "F",
      club: "SC Musterstadt 1900 e.V.",
      kFactor: null,
      membershipActive: false,
      pkz,
      dwzIndex: 48,
    });
    expect(entries[1]).toMatchObject({
      pkz,
      nationalId: "Z0201-7",
      club: "SK Übungsheim",
      membershipActive: true,
    });
  });

  test("decodes windows-1252, the 0x80-0x9F range included", async () => {
    const { entries } = await parseAll(buffer);
    const names = entries.map((e) => e.name);
    expect(names).toContain("Größenwahn,Emil");
    expect(names).toContain("Šablone,Tomáš");
    expect(names).toContain("von der Vorlage,Käthe");
  });

  test("a player without DWZ has rating 0 and no index", async () => {
    const { entries } = await parseAll(buffer);
    expect(entries.find((e) => e.name === "Niemand,Kai")).toMatchObject({
      rating: 0,
      dwzIndex: null,
      birthDate: null,
      fideId: null,
    });
  });

  test("emits batches of at most batchSize", async () => {
    const { sizes } = await parseAll(buffer, 5);
    expect(sizes).toEqual([5, 5, 3]);
  });

  test("sniffDwzListIdentity agrees with the full parse", async () => {
    const identity = await sniffDwzListIdentity(buffer);
    expect(identity.validityPeriod).toBe("202617");
    expect(identity.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("resolves the association tree of the clubs", async () => {
    const org = await parseOrgStructureFromZip(buffer);
    expect(org?.verbaende).toEqual([
      { code: "000", lvCode: "0", parentCode: null, name: "Deutschland" },
      { code: "Z00", lvCode: "Z", parentCode: "000", name: "Schachverband Märchenland" },
      { code: "Z01", lvCode: "Z", parentCode: "Z00", name: "Bezirk Nirgendwo" },
    ]);
    expect(org?.clubs).toEqual([
      { zps: "Z0101", lvCode: "Z00", bezirkCode: "Z01" },
      { zps: "Z0102", lvCode: "Z00", bezirkCode: "Z01" },
      { zps: "Z0201", lvCode: "Z00", bezirkCode: null },
    ]);
  });
});
