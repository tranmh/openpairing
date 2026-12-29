import JSZip from "jszip";
import { createHash } from "node:crypto";
import type { ParsedRatingEntry } from "./fide-parser";
import { assertZipWithinBudget } from "@/lib/zip-bomb-guard";
import { parseQuotedCsvLine } from "@/lib/parsers/csv-line";

export { parseQuotedCsvLine };

/** DWZ LV-N CSV ZIP — full file ~30 MB. 200 MB cap leaves headroom. */
const DWZ_ZIP_GUARD = {
  maxUncompressedBytes: 200 * 1024 * 1024,
  maxEntries: 32,
};

export interface DwzParsedEntry extends ParsedRatingEntry {
  pkz: string | null;
  dwzIndex: number | null;
  /** Active/passive playing right at this club, from the `Status` column
   *  (A = active, P = passive). A DSB player has one row per club and exactly
   *  one active membership — the active club is the authoritative playing
   *  club. `null` when the source leaves Status empty. */
  membershipActive: boolean | null;
}

export interface DwzParseStreamOptions {
  batchSize?: number;
}

export interface DwzParseStreamResult {
  playerCount: number;
  validityPeriod: string | null;
}

export type DwzOnBatch = (batch: DwzParsedEntry[]) => Promise<void> | void;

const DEFAULT_BATCH_SIZE = 1000;

/**
 * Stream-parse a DWZ CSV ZIP archive (the official DSB format served as
 * LV-N-csv_v2.zip by the legacy download and LV-N-dwzliste.zip by the
 * Wertungsportal REST export — identical inner structure).
 *
 * Emits parsed players in batches via `onBatch`. The full entries array is
 * never held in memory — peak is O(batchSize). This matters because LV-0 has
 * ~100k rows and the previous buffered parser pushed total heap usage past
 * the 1 GB container limit on production.
 *
 * The await on `onBatch` provides backpressure: we don't read more than the
 * next batchSize rows ahead of the consumer (e.g. DB inserts).
 */
export async function parseDwzZipStream(
  buffer: Buffer,
  onBatch: DwzOnBatch,
  options: DwzParseStreamOptions = {},
): Promise<DwzParseStreamResult> {
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const zip = await JSZip.loadAsync(buffer);
  assertZipWithinBudget(zip, DWZ_ZIP_GUARD);

  const spielerFile = findFile(zip, "spieler.csv");
  if (!spielerFile) {
    throw new Error("No spieler.csv found in the ZIP archive");
  }

  // vereine.csv is tiny (~80 KB even for full DSB) — load to a Map up-front.
  const vereineFile = findFile(zip, "vereine.csv");
  const clubMap = vereineFile
    ? parseVereine(
        new TextDecoder("windows-1252").decode(
          await vereineFile.async("uint8array"),
        ),
      )
    : new Map<string, string>();

  let batch: DwzParsedEntry[] = [];
  let total = 0;
  let maxAuswertung = "";
  let lineIndex = 0;
  let splitCols: SplitNameColumns | null = null;

  await streamCsvLines(spielerFile.nodeStream("nodebuffer"), async (line) => {
    const idx = lineIndex++;
    if (idx === 0) {
      splitCols = resolveSplitNameColumns(line); // header
      return;
    }
    if (!line) return;

    const fields = parseQuotedCsvLine(line);
    if (fields.length < 10) return;

    const name = fields[COL.NAME].trim();
    if (!name) return;

    const auswertung = fields[COL.LETZTE_AUSWERTUNG]?.trim() ?? "";
    if (auswertung > maxAuswertung) maxAuswertung = auswertung;

    batch.push(buildEntry(fields, clubMap, splitCols));
    total++;

    if (batch.length >= batchSize) {
      const flush = batch;
      batch = [];
      await onBatch(flush);
    }
  });

  if (batch.length > 0) {
    await onBatch(batch);
  }

  return {
    playerCount: total,
    validityPeriod: maxAuswertung || null,
  };
}

export interface DwzListIdentity {
  /** Max Letzte-Auswertung across all rows (YYYYWW), or null. */
  validityPeriod: string | null;
  /** SHA-256 (hex) over the uncompressed CSV contents — see below. */
  contentHash: string;
}

/**
 * Cheap first pass: stream the ZIP to find the max Letzte-Auswertung AND a
 * content hash. The sync skips re-importing when the hash of the newest
 * imported list matches — the Wertungsportal evaluates continuously, so the
 * week key alone is too coarse for the daily sync's change detection.
 *
 * The hash covers the UNCOMPRESSED bytes of spieler.csv, vereine.csv and
 * verbaende.csv (fixed order, name+presence framing): the portal regenerates
 * the archive at most every 15 minutes, so raw ZIP bytes differ on every
 * regeneration via entry mtimes even when nothing changed. Org files are
 * included so a club rename alone still counts as changed content.
 */
export async function sniffDwzListIdentity(
  buffer: Buffer,
): Promise<DwzListIdentity> {
  const zip = await JSZip.loadAsync(buffer);
  // Same budget as parseDwzZipStream: the import pipeline runs the sniff pass
  // FIRST, so without this check a zip-bomb would be fully decompressed here
  // before the second pass's guard ever runs (guard added in 429d1a4, sniff
  // added later in 15ee86c without it).
  assertZipWithinBudget(zip, DWZ_ZIP_GUARD);
  const spielerFile = findFile(zip, "spieler.csv");
  if (!spielerFile) {
    throw new Error("No spieler.csv found in the ZIP archive");
  }

  const hash = createHash("sha256");
  hash.update("\0spieler.csv:1\0");

  let maxAuswertung = "";
  let lineIndex = 0;

  await streamCsvLines(
    spielerFile.nodeStream("nodebuffer"),
    (line) => {
      const idx = lineIndex++;
      if (idx === 0 || !line) return;
      const fields = parseQuotedCsvLine(line);
      if (fields.length < 10) return;
      const auswertung = fields[COL.LETZTE_AUSWERTUNG]?.trim() ?? "";
      if (auswertung > maxAuswertung) maxAuswertung = auswertung;
    },
    (chunk) => hash.update(chunk),
  );

  // Tiny files (~80 KB even for full DSB) — buffering them is fine. The
  // presence flag in the frame keeps "file missing" distinct from "file empty".
  for (const name of ["vereine.csv", "verbaende.csv"]) {
    const file = findFile(zip, name);
    hash.update(`\0${name}:${file ? "1" : "0"}\0`);
    if (file) hash.update(await file.async("nodebuffer"));
  }

  return {
    validityPeriod: maxAuswertung || null,
    contentHash: hash.digest("hex"),
  };
}

/**
 * Decode a Node Readable byte-stream as Windows-1252 and invoke `onLine` for
 * each newline-terminated line (CRLF or LF). Awaits async `onLine` between
 * lines so consumer backpressure works.
 *
 * Windows-1252 is single-byte fixed-width, so cross-chunk byte boundaries are
 * always at code-point boundaries — TextDecoder({stream:true}) is still used
 * for correctness (and to be safe if the encoding is ever changed).
 */
async function streamCsvLines(
  stream: NodeJS.ReadableStream,
  onLine: (line: string) => Promise<void> | void,
  onChunk?: (chunk: Buffer) => void,
): Promise<void> {
  const decoder = new TextDecoder("windows-1252");
  let pending = "";

  for await (const chunk of nodeStreamToAsyncIterable(stream)) {
    onChunk?.(chunk);
    pending += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = pending.indexOf("\n")) >= 0) {
      let line = pending.slice(0, nl);
      pending = pending.slice(nl + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      await onLine(line.trim());
    }
  }

  pending += decoder.decode();
  if (pending.length > 0) {
    for (const raw of pending.split(/\r?\n/)) {
      if (raw.length > 0) await onLine(raw.trim());
    }
  }
}

/**
 * Bridge a Node.js Readable stream to an async iterable.
 *
 * JSZip ships readable-stream 2.x which predates Symbol.asyncIterator, so
 * we cannot `for await` its streams directly. The queue-and-wake pattern
 * here is the standard event→async-iterator adapter; consumer awaits each
 * chunk and we resolve the next promise as data arrives.
 */
function nodeStreamToAsyncIterable(
  stream: NodeJS.ReadableStream,
): AsyncIterable<Buffer> {
  return {
    [Symbol.asyncIterator]() {
      const queue: Buffer[] = [];
      let done = false;
      let error: Error | null = null;
      let wake: (() => void) | null = null;

      const ping = () => {
        if (wake) {
          const w = wake;
          wake = null;
          w();
        }
      };

      stream.on("data", (chunk: Buffer | string) => {
        queue.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        ping();
      });
      stream.on("end", () => {
        done = true;
        ping();
      });
      stream.on("error", (err: Error) => {
        error = err;
        ping();
      });

      return {
        async next(): Promise<IteratorResult<Buffer>> {
          while (queue.length === 0 && !done && !error) {
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
          if (error) throw error;
          if (queue.length > 0) {
            return { value: queue.shift()!, done: false };
          }
          return { value: undefined as never, done: true };
        },
      };
    },
  };
}

/**
 * Indices of the authoritative split-name columns (Vorname/Nachname) within a
 * row, when the export provides them. Resolved from the header by name, never
 * hard-coded — see `resolveSplitNameColumns`.
 */
interface SplitNameColumns {
  vorname: number;
  nachname: number;
}

function buildEntry(
  fields: string[],
  clubMap: Map<string, string>,
  splitCols: SplitNameColumns | null,
): DwzParsedEntry {
  const vkz = fields[COL.VKZ].trim();
  const mglNr = fields[COL.MGL_NR].trim();
  const dwzStr = fields[COL.DWZ].trim();
  const indexStr = fields[COL.INDEX]?.trim();

  const geschlecht = fields[COL.GESCHLECHT]?.trim().toUpperCase();
  const sex =
    geschlecht === "W"
      ? "F"
      : geschlecht === "M"
        ? "M"
        : geschlecht === "D"
          ? "D"
          : null;

  const fideId = fields[COL.FIDE_ID]?.trim();
  const fideTitel = fields[COL.FIDE_TITEL]?.trim();
  const fideLand = fields[COL.FIDE_LAND]?.trim();
  const geburtsjahr = fields[COL.GEBURTSJAHR]?.trim();

  // Status column: A = active playing club, P = passive. Empty → unknown.
  const status = fields[COL.STATUS]?.trim().toUpperCase();
  const membershipActive =
    status === "A" ? true : status === "P" ? false : null;

  // Prefer the authoritative split columns (Vorname/Nachname) the 2026-06
  // export appends, rebuilding the "Nachname,Vorname" form the rest of the app
  // (and the DWZ XML export's splitName) expects. This makes the surname/
  // forename boundary exact instead of guessing it from the combined column 4.
  // Fall back to the combined column when either split value is missing.
  let name = fields[COL.NAME].trim();
  if (splitCols) {
    const vorname = fields[splitCols.vorname]?.trim() ?? "";
    const nachname = fields[splitCols.nachname]?.trim() ?? "";
    if (vorname && nachname) name = `${nachname},${vorname}`;
  }

  return {
    name,
    title: fideTitel || null,
    rating: parseInt(dwzStr, 10) || 0,
    fideId: fideId && fideId !== "0" ? fideId : null,
    nationalId: vkz && mglNr ? `${vkz}-${mglNr}` : null,
    // "0" / "0000" = birth year not on file (the FIDE parser's sentinels too);
    // kept, it would be written to the player as the year 0.
    birthDate: geburtsjahr && !/^0+$/.test(geburtsjahr) ? geburtsjahr : null,
    federation: fideLand || null,
    sex,
    club: clubMap.get(vkz) || null,
    kFactor: null,
    membershipActive,
    pkz: fields[COL.ID]?.trim() || null,
    dwzIndex: indexStr
      ? Number.isNaN(parseInt(indexStr, 10))
        ? null
        : parseInt(indexStr, 10)
      : null,
  };
}

function findFile(zip: JSZip, name: string): JSZip.JSZipObject | null {
  const key = Object.keys(zip.files).find(
    (k) => k.toLowerCase().endsWith(name.toLowerCase()) && !zip.files[k].dir,
  );
  return key ? zip.files[key] : null;
}

/**
 * Parse vereine.csv into a Map of ZPS code → club name.
 * Format: ZPS,LV,Verband,Vereinname
 */
export function parseVereine(content: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = content.split(/\r?\n/);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const fields = parseQuotedCsvLine(line);
    if (fields.length < 4) continue;

    const zps = fields[0].trim();
    const name = fields[3].trim();
    if (zps && name) {
      map.set(zps, name);
    }
  }

  return map;
}

/**
 * Column indexes in spieler.csv (v2 format):
 * 0: ID, 1: VKZ, 2: Mgl-Nr, 3: Status, 4: Spielername, 5: Geschlecht,
 * 6: Spielberechtigung, 7: Geburtsjahr, 8: Letzte-Auswertung, 9: DWZ,
 * 10: Index, 11: FIDE-Elo, 12: FIDE-Titel, 13: FIDE-ID, 14: FIDE-Land
 *
 * The 2026-06 Wertungsportal export additionally appends two authoritative
 * name columns on the right — 15: Vorname, 16: Nachname — used in preference to
 * splitting the combined column 4. These are resolved by header label (see
 * `resolveSplitNameColumns`), not by fixed index, so older 15-column files and
 * any future re-ordering degrade gracefully to the combined column.
 *
 * The Wertungsportal's REST ZIP export (GET /dwz/dwzliste/download/{fileName})
 * serves the identical layout — only header labels differ (e.g. column 8 is
 * titled WocheLetztesRatingturnier instead of Letzte-Auswertung, same YYYYWW
 * values). Parsing is index-based, so both sources go through this parser.
 */
const COL = {
  ID: 0,
  VKZ: 1,
  MGL_NR: 2,
  STATUS: 3,
  NAME: 4,
  GESCHLECHT: 5,
  GEBURTSJAHR: 7,
  LETZTE_AUSWERTUNG: 8,
  DWZ: 9,
  INDEX: 10,
  FIDE_ELO: 11,
  FIDE_TITEL: 12,
  FIDE_ID: 13,
  FIDE_LAND: 14,
} as const;

/**
 * Locate the appended Vorname/Nachname columns by their header labels, so the
 * authoritative split is used only when the export actually provides it.
 *
 * Matching is exact (trim + lowercase): the combined column 4 parses to the
 * single token "Name,Vorname" (lowercased "name,vorname"), which does NOT equal
 * "vorname", so it never masquerades as the split forename column. Returns null
 * when either label is absent (legacy 15-column files) — callers then fall back
 * to the combined column.
 */
export function resolveSplitNameColumns(
  headerLine: string,
): SplitNameColumns | null {
  const headers = parseQuotedCsvLine(headerLine).map((h) =>
    h.trim().toLowerCase(),
  );
  const vorname = headers.indexOf("vorname");
  const nachname = headers.indexOf("nachname");
  if (vorname === -1 || nachname === -1) return null;
  return { vorname, nachname };
}

export interface DwzParseResult {
  entries: DwzParsedEntry[];
  validityPeriod: string | null;
}

/**
 * Buffered parse of spieler.csv content into the full entries array.
 *
 * Retained for the in-process unit tests that drive specific edge cases by
 * passing a string directly. The streaming pipeline does NOT call this — it
 * uses parseDwzZipStream + buildEntry to keep peak memory bounded.
 */
export function parseSpieler(
  content: string,
  clubMap: Map<string, string>,
): DwzParseResult {
  const lines = content.split(/\r?\n/);
  if (lines.length < 2) {
    throw new Error(
      "spieler.csv must have at least a header row and one data row",
    );
  }

  const entries: DwzParsedEntry[] = [];
  let maxAuswertung = "";
  const splitCols = resolveSplitNameColumns(lines[0]);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const fields = parseQuotedCsvLine(line);
    if (fields.length < 10) continue;

    const name = fields[COL.NAME].trim();
    if (!name) continue;

    const auswertung = fields[COL.LETZTE_AUSWERTUNG]?.trim() ?? "";
    if (auswertung > maxAuswertung) maxAuswertung = auswertung;

    entries.push(buildEntry(fields, clubMap, splitCols));
  }

  return {
    entries,
    validityPeriod: maxAuswertung || null,
  };
}

