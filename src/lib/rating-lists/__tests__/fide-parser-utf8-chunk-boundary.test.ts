// UTF-8 multibyte characters split across stream chunk boundaries.
//
// The SAX core consumes the byte stream chunk-by-chunk. Decoding each chunk
// independently (`chunk.toString("utf-8")`) corrupts any multibyte character
// whose bytes straddle a chunk boundary: the first chunk's trailing partial
// sequence and the next chunk's leading remainder each decode to U+FFFD, so
// "Müller" becomes "M��ller" — silently stored to the DB. A
// stateful decoder (node:string_decoder) must carry the partial sequence
// across chunks.
//
// The disk path is deterministic to test: fs.createReadStream reads 64 KiB
// (65536-byte) chunks, so we lay out the XML such that the two bytes of "ü"
// (0xC3 0xBC) sit exactly at indices 65535 and 65536.

import { describe, test, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseFideXmlStreamFromDisk,
  type ParsedRatingEntry,
} from "../fide-parser";

const CHUNK = 64 * 1024; // fs.createReadStream default highWaterMark

/** Builds an XML file where the "ü" of "Müller" straddles the first 64 KiB
 *  chunk boundary, byte-exactly. Pure ASCII except that one character. */
function buildBoundaryXml(): string {
  const head = `<?xml version="1.0" encoding="UTF-8"?>\n<playerslist period="2026-06"><!--`;
  const beforeUmlaut = `--><player><fideid>42</fideid><name>M`;
  const padLen =
    CHUNK - 1 - Buffer.byteLength(head) - Buffer.byteLength(beforeUmlaut);
  const xml =
    head +
    "x".repeat(padLen) +
    beforeUmlaut +
    `üller, Hans</name><rating>2100</rating><country>GER</country></player></playerslist>`;
  // Self-check the layout: 0xC3 (first byte of ü) at index 65535, 0xBC after.
  const bytes = Buffer.from(xml, "utf-8");
  expect(bytes[CHUNK - 1]).toBe(0xc3);
  expect(bytes[CHUNK]).toBe(0xbc);
  return xml;
}

describe("parseFideXmlStreamFromDisk — UTF-8 chunk-boundary decoding", () => {
  test("a 2-byte character split across the 64 KiB read boundary survives intact", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fide-utf8-boundary-"));
    const path = join(dir, "boundary.xml");
    writeFileSync(path, buildBoundaryXml());

    const collected: ParsedRatingEntry[] = [];
    const result = await parseFideXmlStreamFromDisk(
      path,
      (batch) => {
        collected.push(...batch);
      },
      { batchSize: 10 },
    );

    expect(result.playerCount).toBe(1);
    expect(collected[0].fideId).toBe("42");
    // The whole point: no U+FFFD replacement characters in the stored name.
    expect(collected[0].name).toBe("Müller, Hans");
  });
});
