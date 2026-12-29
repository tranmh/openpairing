/**
 * "Export everything" (Phase 5 A): the streamed zip writer — what it writes
 * reads back with a real zip reader (JSZip: names, contents, CRCs), one
 * entry at a time from an async source; file names safe and unique.
 */
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { tournamentFileName, zipStream, type ZipEntry } from "../export-everything";

async function bytes(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

describe("zipStream", () => {
  it("writes entries one by one as the source yields them; a zip reader reads them back intact", async () => {
    const pulled: string[] = [];
    const big = Buffer.from(JSON.stringify({ rows: Array.from({ length: 5000 }, (_, i) => ({ i, name: `Spieler ${i} — Ähnlich` })) }));
    async function* source(): AsyncGenerator<ZipEntry> {
      for (const [name, data] of [
        ["tournaments/001-Club.json", big],
        ["tournaments/002-Blitz_Ü50.json", Buffer.from('{"a":1}')],
        ["manifest.json", Buffer.from("{}")],
      ] as const) {
        pulled.push(name);
        yield { name, data, date: new Date("2026-12-18T10:00:00Z") };
      }
    }
    const stream = zipStream(source());
    expect(pulled).toEqual([]); // nothing is read before the response is
    const zip = await JSZip.loadAsync(await bytes(stream), { checkCRC32: true });
    expect(Object.keys(zip.files)).toEqual(["tournaments/001-Club.json", "tournaments/002-Blitz_Ü50.json", "manifest.json"]);
    expect(await zip.file("tournaments/001-Club.json")!.async("string")).toBe(big.toString());
    expect(await zip.file("tournaments/002-Blitz_Ü50.json")!.async("string")).toBe('{"a":1}');
  });

  it("an empty export is a valid empty zip", async () => {
    async function* none(): AsyncGenerator<ZipEntry> {}
    const zip = await JSZip.loadAsync(await bytes(zipStream(none())));
    expect(Object.keys(zip.files)).toEqual([]);
  });
});

describe("tournamentFileName", () => {
  it("numbered, safe characters, never empty", () => {
    expect(tournamentFileName(0, "Club Championship 2026/27")).toBe("tournaments/001-Club_Championship_2026_27.json");
    expect(tournamentFileName(41, "???")).toBe("tournaments/042-tournament.json");
    expect(tournamentFileName(2, "Ü50 Blitz")).toBe("tournaments/003-U50_Blitz.json");
  });
});
