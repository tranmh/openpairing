/**
 * Rating lists from openpairing.org to the binary (docs/plans/offline-
 * single-binary.md, Phase 3b, D). The offline profile never fetches from
 * DSB / FIDE; it downloads the lists the server already imported.
 *
 * **Wire format** (`application/x-ndjson`, gzip on the wire as
 * `Content-Encoding: gzip`): one JSON value per line —
 *
 *   {"t":"h","format":2,"list":{…RemoteRatingList},"after":<entry id|null>}
 *   ["<entry id>", name, title, rating, fideId, nationalId, birthDate,
 *    federation, sex, club, kFactor, pkz, dwzIndex, membershipActive]   × batch
 *   {"t":"c","count":n,"last":"<entry id>","sha256":"<hex>"}             after every full batch
 *   …
 *   {"t":"end","count":n,"last":"<entry id|null>","sha256":"<hex>"}
 *
 * Format 2 (finding 79): a checkpoint line after every full batch carries the
 * count and the SHA-256 of every entry line of the response so far. The
 * laptop inserts a batch only once its checkpoint (or the footer) verified
 * it, so nothing unverified ever lands in the database — a resumed download
 * continues after the last VERIFIED entry, and a stream cut anywhere loses at
 * most one unverified batch, which the resume fetches again.
 *
 * Entries come in id order from a keyset cursor (`id > after`, batches of
 * `STREAM_BATCH`): bounded memory on the server, no long transaction (each
 * batch is one short query), and a download cut off by the network resumes
 * with `?after=<last id received>`. `sha256` covers the entry lines of THIS
 * response (each line's text and a `\n`), so the client verifies exactly what
 * it received; a truncated stream has no footer and is never committed.
 * `ETag` = list id + import time (a list row is immutable: a new import is a
 * new row) + cursor. Arrays instead of objects keep a 1 M-row DWZ list to
 * ≈ 25 MB compressed.
 *
 * **Import on the laptop** (`importRemoteRatingList`, ./binary-rating-lists.ts):
 * into a new local RatingList with `playerCount = 0` (invisible to search,
 * the importer's own atomic-swap rule), batches through `bulkInsertRatingEntries`
 * (the PGlite COPY path, a CHECKPOINT per batch) with a yield between them,
 * then in one transaction: `playerCount` set, the previous local copy deleted.
 * Search never sees a half list.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { BulkRatingEntry } from "@/lib/rating-lists/bulk-insert";

export const RATING_STREAM_FORMAT = 2;
/** Rows per cursor query on the server and per bulk insert on the laptop. */
export const STREAM_BATCH = 5000;
/** A rough size per entry in the laptop's database (row + indexes), for the disk check. */
export const APPROX_DB_BYTES_PER_ENTRY = 450;

/** The entry columns in wire order (after the id). */
export const ENTRY_WIRE_COLUMNS = [
  "name",
  "title",
  "rating",
  "fideId",
  "nationalId",
  "birthDate",
  "federation",
  "sex",
  "club",
  "kFactor",
  "pkz",
  "dwzIndex",
  "membershipActive",
] as const;

export type WireEntryRow = { id: string } & Omit<BulkRatingEntry, "ratingListId">;

/** One entry as its wire line (no newline). */
export function entryLine(e: WireEntryRow): string {
  return JSON.stringify([e.id, ...ENTRY_WIRE_COLUMNS.map((c) => e[c] ?? null)]);
}

/** A rating list's id (cuid online; any URL-safe id is accepted — it goes into a path). */
export const RATING_LIST_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const remoteListSchema = z.object({
  id: z.string().regex(RATING_LIST_ID),
  type: z.enum(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ", "NATIONAL", "DWZ"]),
  validityPeriod: z.string().nullable(),
  importedAt: z.string(),
  entryCount: z.number().int().min(0),
  contentHash: z.string().nullable(),
  approxBytes: z.number().int().min(0),
});
export type RemoteListInfo = z.infer<typeof remoteListSchema>;

const headerSchema = z.object({ t: z.literal("h"), format: z.literal(RATING_STREAM_FORMAT), list: remoteListSchema, after: z.string().nullable() });
const footerSchema = z.object({ t: z.literal("end"), count: z.number().int().min(0), last: z.string().nullable(), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const checkpointSchema = z.object({ t: z.literal("c"), count: z.number().int().min(1), last: z.string().min(1).max(40), sha256: z.string().regex(/^[0-9a-f]{64}$/) });

const s = z.string().max(500).nullable();
const n = z.number().int().nullable();
const wireRowSchema = z.tuple([
  z.string().min(1).max(40),
  z.string().max(500),
  s,
  z.number().int(),
  s,
  s,
  s,
  s,
  s,
  s,
  n,
  s,
  n,
  z.boolean().nullable(),
]);

/** Parse one entry line into a bulk-insert row for `ratingListId` (throws on a malformed line). */
export function parseEntryLine(line: string, ratingListId: string): { id: string; entry: BulkRatingEntry } {
  const row = wireRowSchema.parse(JSON.parse(line));
  const entry = { ratingListId } as Record<string, unknown>;
  ENTRY_WIRE_COLUMNS.forEach((c, i) => (entry[c] = row[i + 1]));
  return { id: row[0], entry: entry as unknown as BulkRatingEntry };
}

/** Running hash of the entry lines of one response. */
export class SegmentHash {
  private readonly h = createHash("sha256");
  count = 0;
  add(line: string): void {
    this.h.update(line);
    this.h.update("\n");
    this.count++;
  }
  /** The digest so far; the hash goes on (a checkpoint). */
  peek(): string {
    return this.h.copy().digest("hex");
  }
  hex(): string {
    return this.h.digest("hex");
  }
}

export function headerLine(list: RemoteListInfo, after: string | null): string {
  return JSON.stringify({ t: "h", format: RATING_STREAM_FORMAT, list, after });
}

export function footerLine(count: number, last: string | null, sha256: string): string {
  return JSON.stringify({ t: "end", count, last, sha256 });
}

/** The checkpoint after a full batch: count and hash of every entry line of the response so far. */
export function checkpointLine(count: number, last: string, sha256: string): string {
  return JSON.stringify({ t: "c", count, last, sha256 });
}

export type StreamLine =
  | { kind: "header"; list: RemoteListInfo; after: string | null }
  | { kind: "entry"; line: string }
  | { kind: "checkpoint"; count: number; last: string; sha256: string }
  | { kind: "end"; count: number; last: string | null; sha256: string };

/** Classify a line of the stream (entry lines are parsed later, in batches). */
export function classifyLine(line: string): StreamLine {
  if (line.startsWith("[")) return { kind: "entry", line };
  const v = JSON.parse(line) as { t?: string };
  if (v.t === "h") {
    const h = headerSchema.parse(v);
    return { kind: "header", list: h.list, after: h.after };
  }
  if (v.t === "c") {
    const c = checkpointSchema.parse(v);
    return { kind: "checkpoint", count: c.count, last: c.last, sha256: c.sha256 };
  }
  const f = footerSchema.parse(v);
  return { kind: "end", count: f.count, last: f.last, sha256: f.sha256 };
}

/** Reading the byte stream failed (connection cut, stalled, broken gzip): the transport, not the data. */
export class StreamReadError extends Error {
  constructor(readonly cause: unknown) {
    super(`stream read failed: ${(cause as Error)?.message ?? String(cause)}`);
    this.name = "StreamReadError";
  }
}

/** The longest line accepted (an entry line is a few hundred bytes; a header well below this). */
export const MAX_LINE_BYTES = 64 * 1024;

/**
 * Split a byte stream into lines (UTF-8, `\n`). The stream is cancelled when
 * the consumer stops early (a `break`, a `return`, or a throw in its loop
 * body) — never left half-read with its connection open — and a read error
 * reaches the consumer as the loop's exception, a `StreamReadError`
 * (finding 79). A line longer
 * than `MAX_LINE_BYTES` is an error, not a growing buffer.
 */
export async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buf = "";
  let finished = false;
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (err) {
        throw new StreamReadError(err);
      }
      const { done, value } = chunk;
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line) yield line;
      }
      if (buf.length > MAX_LINE_BYTES) throw new Error("line too long");
    }
    finished = true;
    buf += decoder.decode();
    if (buf) yield buf;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/**
 * The stream's text bytes: `fetch` over HTTP already undoes the
 * `Content-Encoding: gzip` of the wire, an in-process or proxied answer may
 * not — the gzip magic (1f 8b) decides (the NDJSON itself starts with `{`).
 */
export async function ungzipIfNeeded(body: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  const reader = body.getReader();
  let first: ReadableStreamReadResult<Uint8Array>;
  try {
    first = await reader.read();
  } catch (err) {
    reader.releaseLock();
    throw new StreamReadError(err);
  }
  const head = first.value ?? new Uint8Array();
  const rest = new ReadableStream<Uint8Array>({
    start(controller) {
      if (!first.done && head.byteLength) controller.enqueue(head);
      if (first.done) controller.close();
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  const gzipped = head.byteLength >= 2 && head[0] === 0x1f && head[1] === 0x8b;
  return gzipped ? rest.pipeThrough(new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>) : rest;
}
