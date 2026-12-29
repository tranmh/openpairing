import { XMLParser } from "fast-xml-parser";
import { createReadStream, createWriteStream } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { pipeline } from "node:stream/promises";
import JSZip from "jszip";
import { SaxesParser } from "saxes";
import { FIDE_URLS, type FideListType } from "./constants";
import { assertZipWithinBudget } from "@/lib/zip-bomb-guard";

/**
 * FIDE Standard list inflates to ~250 MB (~1.6 M players × ~150 bytes).
 * 500 MB gives a 2× safety margin without permitting actual zip-bombs.
 */
const FIDE_ZIP_GUARD = {
  maxUncompressedBytes: 500 * 1024 * 1024,
  maxEntries: 64,
};

export interface ParsedRatingEntry {
  name: string;
  title: string | null;
  rating: number;
  fideId: string | null;
  nationalId: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  club: string | null;
  kFactor: number | null;
  /**
   * FIDE inactivity: <flag>i</flag> ("wi" for women) marks players with no
   * rated game in the last 12 months. Only the FIDE parsers set this; DWZ
   * carries the analogous state in DwzParsedEntry.membershipActive instead.
   */
  inactive?: boolean;
}

/** "i" and "wi" mean inactive; "w" alone is the women marker, not inactivity. */
function flagToInactive(flag: string | undefined | null): boolean {
  const f = flag ? String(flag).trim().toLowerCase() : "";
  return f === "i" || f === "wi";
}

export interface FideParseResult {
  entries: ParsedRatingEntry[];
  validityPeriod: string | null;
}

export interface FideParseStreamOptions {
  batchSize?: number;
}

export interface FideParseStreamResult {
  playerCount: number;
  validityPeriod: string | null;
}

export type FideOnBatch = (batch: ParsedRatingEntry[]) => Promise<void> | void;

const DEFAULT_BATCH_SIZE = 1000;

export async function fetchAndParseFideList(type: FideListType): Promise<FideParseResult> {
  const url = FIDE_URLS[type];
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch FIDE rating list: ${response.status} ${response.statusText}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  return parseFideZip(buffer);
}

/**
 * Buffered parse of a FIDE ZIP into the full entries array. Retained for the
 * existing manual-upload route + small unit fixtures. The streaming pipeline
 * does NOT call this — it uses parseFideZipStream to keep peak memory bounded.
 */
export async function parseFideZip(buffer: Buffer): Promise<FideParseResult> {
  const zip = await JSZip.loadAsync(buffer);
  assertZipWithinBudget(zip, FIDE_ZIP_GUARD);
  const xmlFile = findXmlFile(zip);
  if (!xmlFile) {
    throw new Error("No XML file found in the zip archive");
  }
  const xmlContent = await zip.files[xmlFile].async("text");
  return parseFideXml(xmlContent);
}

const XML_NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
};

/** Decodes exactly what an XML 1.0 parser decodes in text: the five
 *  predefined entities and numeric character references (&#252; / &#xFC;).
 *  Anything else (no DTD is ever accepted) is left as written. */
export function decodeXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
      return String.fromCodePoint(code);
    }
    return XML_NAMED_ENTITIES[ref] ?? whole;
  });
}

const XML_ENTITY_DECODER = {
  setExternalEntities: () => {},
  addInputEntities: () => {},
  reset: () => {},
  decode: decodeXmlEntities,
  setXmlVersion: () => {},
};

export function parseFideXml(xml: string): FideParseResult {
  // Reject DOCTYPE / external-entity declarations outright — fast-xml-parser
  // doesn't expand them by default, but the parser's behaviour around DTD
  // depends on version. The simplest, most defensive guard is to refuse any
  // input that contains a DOCTYPE or entity declaration so XXE / billion-
  // laughs payloads are rejected before any parser sees them.
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) {
    throw new Error("FIDE XML contains DOCTYPE/ENTITY declarations — refusing to parse");
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    isArray: (name) => name === "player",
    // Keep every value a string, as the streaming path (saxes) does: numeric
    // coercion dropped leading zeros of ids and turned "0000" into 0.
    parseTagValue: false,
    // Decode the predefined XML entities (&amp; &apos; …) and character
    // references like the streaming path does — a name "O&apos;Neill" must
    // land as "O'Neill". Safe: DOCTYPE / ENTITY declarations are refused
    // above, so no custom entity can ever be expanded.
    processEntities: true,
    entityDecoder: XML_ENTITY_DECODER,
  });
  const parsed = parser.parse(xml);

  const playersList = parsed.playerslist || parsed.players_list || parsed;
  const players = playersList?.player || playersList?.players?.player || [];

  const entries: ParsedRatingEntry[] = [];
  for (const p of players) {
    const ratingRaw = p.rating ?? p.rtg ?? "0";
    const rating = parseInt(String(ratingRaw), 10);
    if (isNaN(rating)) continue;
    entries.push(buildEntry(p, rating));
  }

  const validityPeriod = playersList?.["@_period"] || playersList?.period || null;

  return { entries, validityPeriod: validityPeriod ? String(validityPeriod) : null };
}

/**
 * Stream-parse a FIDE rating-list ZIP archive. Emits parsed players in
 * batches via `onBatch`. The full entries array is never held in memory —
 * peak is O(batchSize) plus at most one chunk's worth of in-flight entries
 * queued between awaits.
 *
 * @deprecated In the sync pipeline the ZIP-buffer path is replaced by the
 * disk-streaming path (parseFideXmlStreamFromDisk). Even with SAX, JSZip
 * keeps internal state proportional to the inflated XML size on the heap,
 * which OOMed prod at ~210k of ~500k entries. Retained for the manual-
 * upload route + small unit fixtures until that path is migrated.
 */
export async function parseFideZipStream(
  buffer: Buffer,
  onBatch: FideOnBatch,
  options: FideParseStreamOptions = {},
): Promise<FideParseStreamResult> {
  const zip = await JSZip.loadAsync(buffer);
  assertZipWithinBudget(zip, FIDE_ZIP_GUARD);
  const xmlKey = findXmlFile(zip);
  if (!xmlKey) {
    throw new Error("No XML file found in the zip archive");
  }

  const stream = zip.files[xmlKey].nodeStream("nodebuffer");
  try {
    return await parseFideXmlStreamCore(
      nodeStreamToAsyncIterable(stream),
      onBatch,
      options,
    );
  } finally {
    destroyStreamSafely(stream);
  }
}

/**
 * Disk-streaming variant. Opens `xmlPath` via fs.createReadStream and feeds
 * the bytes through the SAX core without ever touching JSZip. The sync
 * pipeline first extracts the inflated XML to /tmp, then calls this — so
 * peak heap is bounded to one input chunk + O(batchSize) parsed entries,
 * independent of the rating-list size.
 *
 * @param xmlPath Absolute path to a UTF-8 encoded FIDE players XML file.
 * @param onBatch Awaited per batch — provides backpressure.
 */
export async function parseFideXmlStreamFromDisk(
  xmlPath: string,
  onBatch: FideOnBatch,
  options: FideParseStreamOptions = {},
): Promise<FideParseStreamResult> {
  const stream = createReadStream(xmlPath);
  try {
    return await parseFideXmlStreamCore(
      nodeStreamToAsyncIterable(stream),
      onBatch,
      options,
    );
  } finally {
    destroyStreamSafely(stream);
  }
}

/**
 * Extract the inner XML of a FIDE rating-list ZIP archive to `destPath` on
 * disk via a pipe — JSZip's nodeStream → fs.createWriteStream. We never
 * call zip.async("string") or zip.async("nodebuffer"), both of which would
 * materialise the inflated XML in V8 heap.
 *
 * Used as the first half of the disk-streaming sync pipeline; the resulting
 * file is then parsed via parseFideXmlStreamFromDisk and removed in a
 * `finally`.
 */
export async function extractFideXmlToDisk(
  buffer: Buffer,
  destPath: string,
): Promise<void> {
  const zip = await JSZip.loadAsync(buffer);
  assertZipWithinBudget(zip, FIDE_ZIP_GUARD);
  const xmlKey = findXmlFile(zip);
  if (!xmlKey) {
    throw new Error("No XML file found in the zip archive");
  }
  await pipeline(
    zip.files[xmlKey].nodeStream("nodebuffer"),
    createWriteStream(destPath),
  );
}

async function parseFideXmlStreamCore(
  source: AsyncIterable<Buffer>,
  onBatch: FideOnBatch,
  options: FideParseStreamOptions,
): Promise<FideParseStreamResult> {
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const parser = new SaxesParser({ xmlns: false });

  let validityPeriod: string | null = null;
  let total = 0;
  let currentBatch: ParsedRatingEntry[] = [];
  const flushQueue: ParsedRatingEntry[][] = [];
  let parserError: Error | null = null;

  let currentPlayer: Record<string, string> | null = null;
  let currentField: string | null = null;
  let currentText = "";
  let inPeriodElement = false;

  parser.on("error", (err) => {
    parserError = err instanceof Error ? err : new Error(String(err));
  });

  parser.on("opentag", (node) => {
    const name = node.name;
    if (name === "playerslist" || name === "players_list") {
      const attrs = node.attributes as Record<string, string>;
      const period = attrs?.period;
      if (period && !validityPeriod) validityPeriod = String(period);
      return;
    }
    if (name === "player") {
      currentPlayer = {};
      currentField = null;
      currentText = "";
      return;
    }
    if (currentPlayer) {
      currentField = name;
      currentText = "";
    } else if (name === "period") {
      inPeriodElement = true;
      currentText = "";
    }
  });

  parser.on("text", (text) => {
    if (currentField !== null || inPeriodElement) {
      currentText += text;
    }
  });

  parser.on("closetag", (node) => {
    const name = node.name;
    if (name === "player" && currentPlayer) {
      const entry = buildStreamEntry(currentPlayer);
      if (entry) {
        currentBatch.push(entry);
        total++;
        if (currentBatch.length >= batchSize) {
          flushQueue.push(currentBatch);
          currentBatch = [];
        }
      }
      currentPlayer = null;
      currentField = null;
      currentText = "";
      return;
    }
    if (currentPlayer && currentField === name) {
      currentPlayer[name] = currentText.trim();
      currentField = null;
      currentText = "";
      return;
    }
    if (inPeriodElement && name === "period") {
      if (!validityPeriod) {
        const trimmed = currentText.trim();
        validityPeriod = trimmed.length > 0 ? trimmed : null;
      }
      inPeriodElement = false;
      currentText = "";
    }
  });

  // Stateful decoder: a multibyte UTF-8 character whose bytes straddle a
  // chunk boundary must NOT be decoded per-chunk — chunk.toString("utf-8")
  // would emit U+FFFD replacement characters on both sides of the split,
  // silently corrupting names. StringDecoder buffers the partial sequence
  // and prepends it to the next chunk.
  const decoder = new StringDecoder("utf-8");
  for await (const chunk of source) {
    parser.write(decoder.write(chunk));
    if (parserError) throw parserError;
    while (flushQueue.length > 0) {
      await onBatch(flushQueue.shift()!);
    }
  }
  const decoderTail = decoder.end();
  if (decoderTail) parser.write(decoderTail);
  parser.close();
  if (parserError) throw parserError;

  while (flushQueue.length > 0) {
    await onBatch(flushQueue.shift()!);
  }
  if (currentBatch.length > 0) {
    await onBatch(currentBatch);
  }

  return { playerCount: total, validityPeriod };
}

/**
 * Cheap first pass: stream the ZIP just to find the validity period. Used by
 * the sync to skip re-importing an already-imported period without paying
 * for the full parse + DB writes.
 *
 * Bails out as soon as we see the first <player> open tag — by that point
 * any header period (root attribute or <period> child) has already been
 * captured. If FIDE never publishes a period for this list, returns null.
 */
export async function sniffFideValidityPeriod(buffer: Buffer): Promise<string | null> {
  const zip = await JSZip.loadAsync(buffer);
  assertZipWithinBudget(zip, FIDE_ZIP_GUARD);
  const xmlKey = findXmlFile(zip);
  if (!xmlKey) {
    throw new Error("No XML file found in the zip archive");
  }

  const stream = zip.files[xmlKey].nodeStream("nodebuffer");
  const parser = new SaxesParser({ xmlns: false });

  let validityPeriod: string | null = null;
  let inPeriodElement = false;
  let currentText = "";
  let done = false;
  let parserError: Error | null = null;

  // Reject DOCTYPE — see comment in parseFideZipStream above.
  parser.on("doctype", () => {
    parserError = new Error("FIDE XML contains DOCTYPE — refusing to parse");
  });

  parser.on("error", (err) => {
    parserError = err instanceof Error ? err : new Error(String(err));
  });

  parser.on("opentag", (node) => {
    const name = node.name;
    if (name === "playerslist" || name === "players_list") {
      const attrs = node.attributes as Record<string, string>;
      const period = attrs?.period;
      if (period) validityPeriod = String(period);
    } else if (name === "period" && !validityPeriod) {
      inPeriodElement = true;
      currentText = "";
    } else if (name === "player") {
      done = true;
    }
  });

  parser.on("text", (text) => {
    if (inPeriodElement) currentText += text;
  });

  parser.on("closetag", (node) => {
    if (inPeriodElement && node.name === "period") {
      const trimmed = currentText.trim();
      if (!validityPeriod && trimmed.length > 0) validityPeriod = trimmed;
      inPeriodElement = false;
    }
  });

  try {
    // Same stateful decoding as parseFideXmlStreamCore — a <period> value
    // whose bytes straddle an inflate-chunk boundary must not be corrupted.
    const decoder = new StringDecoder("utf-8");
    for await (const chunk of nodeStreamToAsyncIterable(stream)) {
      if (done) break;
      parser.write(decoder.write(chunk));
      if (parserError) throw parserError;
    }
  } finally {
    // Free the unzip buffers immediately. The async iterator's return()
    // would also fire on break, but explicit destroy() makes the intent
    // visible and survives any iterator-protocol differences.
    destroyStreamSafely(stream);
  }

  return validityPeriod;
}

function destroyStreamSafely(stream: NodeJS.ReadableStream): void {
  // The JSZip nodeStream is a legacy Readable-1.x; destroy() is best-effort.
  const maybeDestroyable = stream as NodeJS.ReadableStream & {
    destroy?: (err?: Error) => void;
  };
  try {
    maybeDestroyable.destroy?.();
  } catch {
    // Don't let cleanup mask the caller's result/error.
  }
}

function buildEntry(p: Record<string, unknown>, rating: number): ParsedRatingEntry {
  const birthRaw = p.birthday == null ? "" : String(p.birthday).trim();
  return {
    name: String(p.name ?? "").trim(),
    title: p.title ? String(p.title).trim() || null : null,
    rating,
    fideId: p.fideid ? String(p.fideid).trim() || null : null,
    nationalId: null,
    // Same sentinels as the streaming path: "0000" / "0" mean unknown.
    birthDate:
      birthRaw && birthRaw !== "0000" && birthRaw !== "0" ? birthRaw.substring(0, 4) : null,
    federation: p.country ? String(p.country).trim() : null,
    sex: p.sex ? String(p.sex).trim() : null,
    club: null,
    kFactor: p.k ? parseInt(String(p.k), 10) || null : null,
    inactive: flagToInactive(p.flag == null ? null : String(p.flag)),
  };
}

function buildStreamEntry(fields: Record<string, string>): ParsedRatingEntry | null {
  const ratingRaw = fields.rating ?? fields.rtg ?? "0";
  const rating = parseInt(ratingRaw, 10);
  if (isNaN(rating)) return null;
  const titleRaw = fields.title?.trim();
  const birthRaw = fields.birthday?.trim();
  return {
    name: (fields.name ?? "").trim(),
    title: titleRaw ? titleRaw : null,
    rating,
    fideId: fields.fideid ? fields.fideid.trim() : null,
    nationalId: null,
    birthDate: birthRaw && birthRaw !== "0000" && birthRaw !== "0" ? birthRaw.substring(0, 4) : null,
    federation: fields.country ? fields.country.trim() : null,
    sex: fields.sex ? fields.sex.trim() : null,
    club: null,
    kFactor: fields.k ? parseInt(fields.k, 10) || null : null,
    inactive: flagToInactive(fields.flag),
  };
}

function findXmlFile(zip: JSZip): string | null {
  return (
    Object.keys(zip.files).find(
      (name) => /\.xml$/i.test(name) && !zip.files[name].dir,
    ) ?? null
  );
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
