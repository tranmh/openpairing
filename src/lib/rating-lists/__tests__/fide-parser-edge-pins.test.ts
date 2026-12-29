// Edge-behavior pins for the FIDE parsers, covering H1 gaps the main suites
// leave open: blank vs missing <rating>, the <rtg> alias, duplicate fideids,
// whitespace trimming, and birthday sentinel handling on the STREAM path
// (the buffered path pins most of these already in fide-parser.test.ts —
// the two paths use separate builders, so each needs its own pin).

import { describe, test, expect } from "vitest";
import JSZip from "jszip";
import { parseFideXml, parseFideZipStream, type ParsedRatingEntry } from "../fide-parser";

async function streamParse(xml: string): Promise<ParsedRatingEntry[]> {
  const zip = new JSZip();
  zip.file("players.xml", xml);
  const buffer = Buffer.from(await zip.generateAsync({ type: "uint8array" }));
  const collected: ParsedRatingEntry[] = [];
  await parseFideZipStream(buffer, (batch) => {
    collected.push(...batch);
  });
  return collected;
}

const wrap = (players: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><playerslist>${players}</playerslist>`;

describe("blank vs missing <rating> (both paths agree)", () => {
  const players =
    `<player><fideid>1</fideid><name>Blank</name><rating></rating></player>` +
    `<player><fideid>2</fideid><name>Missing</name></player>`;

  test("stream path: empty <rating></rating> drops the row; missing tag keeps it at 0", async () => {
    const entries = await streamParse(wrap(players));
    expect(entries.map((e) => e.fideId)).toEqual(["2"]);
    expect(entries[0].rating).toBe(0);
  });

  test("buffered path behaves identically", () => {
    const { entries } = parseFideXml(wrap(players));
    expect(entries.map((e) => e.fideId)).toEqual(["2"]);
    expect(entries[0].rating).toBe(0);
  });
});

describe("<rtg> alias for <rating>", () => {
  const players = `<player><fideid>7</fideid><name>Alias</name><rtg>1875</rtg></player>`;

  test("stream path reads <rtg>", async () => {
    const entries = await streamParse(wrap(players));
    expect(entries).toHaveLength(1);
    expect(entries[0].rating).toBe(1875);
  });

  test("buffered path reads <rtg>", () => {
    const { entries } = parseFideXml(wrap(players));
    expect(entries).toHaveLength(1);
    expect(entries[0].rating).toBe(1875);
  });
});

describe("duplicate fideids pass through unmerged", () => {
  // Dedup is the INSERT layer's job (partial unique indexes + skipDuplicates
  // in batch-insert / bulk-insert); the parser must not collapse rows.
  const players =
    `<player><fideid>99</fideid><name>First</name><rating>2000</rating></player>` +
    `<player><fideid>99</fideid><name>Second</name><rating>2100</rating></player>`;

  test("stream path keeps both rows", async () => {
    const entries = await streamParse(wrap(players));
    expect(entries.map((e) => [e.fideId, e.name])).toEqual([
      ["99", "First"],
      ["99", "Second"],
    ]);
  });

  test("buffered path keeps both rows", () => {
    const { entries } = parseFideXml(wrap(players));
    expect(entries).toHaveLength(2);
  });
});

describe("whitespace + sentinel handling on the stream path", () => {
  test("name/federation/fideid are trimmed; internal spacing is preserved", async () => {
    const entries = await streamParse(
      wrap(
        `<player><fideid> 5 </fideid><name>  Van der Wiel,  John  </name><country> NED </country><rating>2400</rating></player>`,
      ),
    );
    expect(entries[0].fideId).toBe("5");
    expect(entries[0].federation).toBe("NED");
    // Trim only — internal double spaces are source data, normalization is
    // the search layer's job (normalizeGermanName).
    expect(entries[0].name).toBe("Van der Wiel,  John");
  });

  test("birthday sentinels '0000' and '0' → null; full date truncates to year", async () => {
    const entries = await streamParse(
      wrap(
        `<player><fideid>1</fideid><name>A</name><rating>1</rating><birthday>0000</birthday></player>` +
          `<player><fideid>2</fideid><name>B</name><rating>1</rating><birthday>0</birthday></player>` +
          `<player><fideid>3</fideid><name>C</name><rating>1</rating><birthday>1990-11-30</birthday></player>` +
          `<player><fideid>4</fideid><name>D</name><rating>1</rating><birthday>1985</birthday></player>`,
      ),
    );
    expect(entries.map((e) => e.birthDate)).toEqual([null, null, "1990", "1985"]);
  });

  test("k-factor '0' or garbage → null (parseInt || null), valid values pass", async () => {
    const entries = await streamParse(
      wrap(
        `<player><fideid>1</fideid><name>A</name><rating>1</rating><k>0</k></player>` +
          `<player><fideid>2</fideid><name>B</name><rating>1</rating><k>abc</k></player>` +
          `<player><fideid>3</fideid><name>C</name><rating>1</rating><k>40</k></player>`,
      ),
    );
    expect(entries.map((e) => e.kFactor)).toEqual([null, null, 40]);
  });
});

describe("DOCTYPE rejection parity", () => {
  const evil =
    `<?xml version="1.0"?><!DOCTYPE playerslist [<!ENTITY x "y">]>` +
    `<playerslist><player><fideid>1</fideid><name>&x;</name><rating>1</rating></player></playerslist>`;

  test("buffered parseFideXml refuses DOCTYPE/ENTITY input", () => {
    expect(() => parseFideXml(evil)).toThrow(/DOCTYPE|ENTITY/i);
  });

  test("stream path rejects DOCTYPE input too (saxes errors on the DTD)", async () => {
    await expect(streamParse(evil)).rejects.toThrow();
  });
});
