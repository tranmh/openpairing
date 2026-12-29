// Encoding + malformed-archive edges for the streaming DWZ parser (batch 07).
//
// The existing stream suite builds ASCII-only synthetic ZIPs ("our tests don't
// depend on high bytes"), so the Windows-1252 decode path — the whole reason
// the decoder exists, DSB files are windows-1252 — was never exercised with a
// real high byte. These tests pin it with bytes where windows-1252 and
// ISO-8859-1/UTF-8 genuinely disagree, plus clean failure on corrupt archives.

import { describe, test, expect } from "vitest";
import JSZip from "jszip";
import { parseDwzZipStream, type DwzParsedEntry } from "../dwz-parser";

const SPIELER_HEADER =
  "ID,VKZ,Mgl-Nr,Status,Spielername,Geschlecht,Spielberechtigung,Geburtsjahr,Letzte-Auswertung,DWZ,Index,FIDE-Elo,FIDE-Titel,FIDE-ID,FIDE-Land";

/** Encode `content` as Windows-1252 bytes and wrap it in a ZIP. */
async function makeZipCp1252(files: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) {
    // latin1 encoding covers 0xA0-0xFF identically to windows-1252 (umlauts);
    // the 0x80-0x9F range (Š/ž/€…) differs, so those bytes are injected
    // explicitly below via \x-escapes, which latin1 maps 1:1 to bytes.
    zip.file(name, Buffer.from(content, "latin1"), { binary: true });
  }
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

async function collectEntries(buffer: Buffer): Promise<DwzParsedEntry[]> {
  const collected: DwzParsedEntry[] = [];
  await parseDwzZipStream(buffer, (batch) => {
    collected.push(...batch);
  });
  return collected;
}

describe("parseDwzZipStream — Windows-1252 decoding (DSB file encoding)", () => {
  test("decodes umlauts in player names from raw 1252 bytes", async () => {
    // ü = 0xFC, ö = 0xF6 — identical in latin1, so the fixture round-trips.
    const buffer = await makeZipCp1252({
      "spieler.csv": [
        SPIELER_HEADER,
        '1,10614,1,A,"M\xFCller,G\xFCnther",M,D,1985,202517,1800,20,0,,,',
        '2,10614,2,A,"K\xF6nig,J\xF6rg",M,D,1979,202517,1700,15,0,,,',
      ].join("\n"),
    });

    const entries = await collectEntries(buffer);
    expect(entries.map((e) => e.name)).toEqual(["Müller,Günther", "König,Jörg"]);
  });

  test("decodes the 0x80-0x9F range where windows-1252 differs from ISO-8859-1", async () => {
    // 0x8E = Ž and 0x9E = ž in windows-1252; in ISO-8859-1 these are C1
    // control characters. A latin1-decoding regression would corrupt every
    // Slavic name in the DSB list.
    const buffer = await makeZipCp1252({
      "spieler.csv": [
        SPIELER_HEADER,
        '1,10614,1,A,"\x8Eukova,Bo\x9Eena",W,D,1992,202517,1900,30,0,,,',
      ].join("\n"),
    });

    const entries = await collectEntries(buffer);
    expect(entries[0].name).toBe("Žukova,Božena");
  });

  test("decodes umlauts in club names from vereine.csv", async () => {
    const buffer = await makeZipCp1252({
      "spieler.csv": [
        SPIELER_HEADER,
        '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
      ].join("\n"),
      "vereine.csv": [
        "ZPS,LV,Verband,Vereinname",
        '10614,1,106,"SV T\xFCbingen-L\xFCstnau"',
      ].join("\n"),
    });

    const entries = await collectEntries(buffer);
    expect(entries[0].club).toBe("SV Tübingen-Lüstnau");
  });

  test("split Vorname/Nachname columns work through the STREAM path too", async () => {
    // The split-name resolution was only tested via the buffered parseSpieler;
    // the streaming path resolves the header on line 0 — pin it end-to-end.
    const header17 =
      'ID,ZPS,Mitgliedsnummer,Status,"Name,Vorname",Geschlecht,Spielberechtigung,' +
      "Geburtsjahr,Letzte Auswertung,DWZ,Index,FIDE-Elozahl,FIDE-Titel,FIDE-ID,FIDE-Land,Vorname,Nachname";
    const buffer = await makeZipCp1252({
      "spieler.csv": [
        header17,
        '1,10614,1,A,"M\xFCller,Anna,Maria",W,,1990,202517,1500,10,,,,,Anna Maria,M\xFCller',
      ].join("\n"),
    });

    const entries = await collectEntries(buffer);
    expect(entries[0].name).toBe("Müller,Anna Maria");
  });
});

describe("parseDwzZipStream — corrupt archives fail cleanly", () => {
  test("rejects a truncated ZIP (no hang, no partial batches)", async () => {
    const intact = await makeZipCp1252({
      "spieler.csv": [
        SPIELER_HEADER,
        '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
      ].join("\n"),
    });
    const truncated = intact.subarray(0, Math.floor(intact.length / 2));

    const batches: unknown[] = [];
    await expect(
      parseDwzZipStream(Buffer.from(truncated), (b) => {
        batches.push(b);
      }),
    ).rejects.toThrow();
    expect(batches).toEqual([]);
  });

  test("rejects a non-ZIP buffer", async () => {
    await expect(
      parseDwzZipStream(Buffer.from("this is definitely not a zip"), () => {}),
    ).rejects.toThrow();
  });
});
