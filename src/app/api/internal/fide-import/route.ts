import { createWriteStream } from "node:fs";
import { readdir, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifyInternalBearer } from "@/lib/internal-auth";
import { getBufferedOutput, startJobInBackground } from "@/lib/jobs/runner";
import { FIDE_LIST_TYPES, MAX_FIDE_UPLOAD_BYTES } from "@/lib/rating-lists/constants";
import { route } from "@/lib/api/route";

// Node runtime: this route spools the request body to disk and shells out to
// the streaming FIDE parser. force-dynamic because the status GET must never
// be cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Internal-only endpoint consumed by scripts/elo_fetch.sh via a shared Bearer
// secret. Errors are read by ops tooling, not humans, so technical English is
// intentional here (same convention as /api/internal/backup-status).

const typeSchema = z.enum(FIDE_LIST_TYPES);

const TEMP_PREFIX = "fide-upload-";
const STALE_TEMP_MS = 6 * 60 * 60 * 1000;
const OUTPUT_TAIL_BYTES = 16 * 1024;

function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/**
 * Remove `fide-upload-*.zip` leftovers older than 6 h. A crash between the
 * spool and the sync's own cleanup would otherwise leak up to 50 MB per
 * upload on a container whose /tmp is small. Best-effort: every failure is
 * swallowed so a permission hiccup can never fail the import.
 */
async function sweepStaleUploads(): Promise<void> {
  try {
    const names = await readdir(tmpdir());
    const cutoff = Date.now() - STALE_TEMP_MS;
    for (const name of names) {
      if (!name.startsWith(TEMP_PREFIX) || !name.endsWith(".zip")) continue;
      const path = join(tmpdir(), name);
      try {
        const info = await stat(path);
        if (info.mtimeMs < cutoff) await unlink(path);
      } catch {
        // Concurrent unlink or unreadable entry — nothing to do.
      }
    }
  } catch {
    // tmpdir unreadable: not worth failing the upload over.
  }
}

class UploadTooLargeError extends Error {}
class NotZipError extends Error {}
class EmptyUploadError extends Error {}

/**
 * Guard the streamed body: assert the ZIP magic on the first two bytes and
 * enforce the byte cap mid-stream, because Content-Length can be absent or
 * lying. Errors are tagged so the caller can map them to 400 vs 413.
 */
function createUploadGuard(): { guard: Transform; bytesWritten: () => number } {
  let total = 0;
  let magic: Buffer = Buffer.alloc(0);
  let magicChecked = false;

  const guard = new Transform({
    transform(chunk: Buffer, _enc, callback) {
      if (!magicChecked) {
        magic = Buffer.concat([magic, chunk.subarray(0, 2 - magic.length)]);
        if (magic.length >= 2) {
          magicChecked = true;
          // "PK" — the local-file-header signature every zip starts with.
          if (magic[0] !== 0x50 || magic[1] !== 0x4b) {
            callback(new NotZipError("Body is not a ZIP archive"));
            return;
          }
        }
      }
      total += chunk.length;
      if (total > MAX_FIDE_UPLOAD_BYTES) {
        callback(
          new UploadTooLargeError(
            `Upload exceeds the ${MAX_FIDE_UPLOAD_BYTES} byte limit`,
          ),
        );
        return;
      }
      callback(null, chunk);
    },
    flush(callback) {
      if (total === 0) {
        callback(new EmptyUploadError("Empty body"));
        return;
      }
      if (!magicChecked) {
        callback(new NotZipError("Body is not a ZIP archive"));
        return;
      }
      callback();
    },
  });

  return { guard, bytesWritten: () => total };
}

interface SpoolResult {
  path: string;
  bytes: number;
}

async function spoolBodyToDisk(
  body: ReadableStream<Uint8Array>,
  type: string,
): Promise<SpoolResult> {
  const path = join(
    tmpdir(),
    `${TEMP_PREFIX}${type}-${Date.now()}-${randomBytes(6).toString("hex")}.zip`,
  );
  const { guard, bytesWritten } = createUploadGuard();
  try {
    await pipeline(
      Readable.fromWeb(body as unknown as NodeWebReadableStream),
      guard,
      createWriteStream(path),
    );
  } catch (err) {
    await unlink(path).catch(() => {});
    throw err;
  }
  return { path, bytes: bytesWritten() };
}

export const POST = route(
  "POST /api/internal/fide-import",
  { ns: "common" },
  async (request) => {
    if (!verifyInternalBearer(request, "FIDE_IMPORT_SECRET")) return unauthorized();

    const params = new URL(request.url).searchParams;
    const parsedType = typeSchema.safeParse(params.get("type") ?? undefined);
    if (!parsedType.success) {
      return NextResponse.json(
        {
          error: `Invalid or missing type — expected one of ${FIDE_LIST_TYPES.join(", ")}`,
        },
        { status: 400 },
      );
    }
    const type = parsedType.data;
    const force = params.get("force") === "1";

    // Reject an oversized upload before touching the body so the client gets
    // the 413 without us reading (or spooling) 50+ MB. NaN when the header is
    // absent, so both this check and the truncation guard below skip cleanly.
    const rawContentLength = request.headers.get("content-length");
    const declared = rawContentLength ? Number(rawContentLength) : NaN;
    if (Number.isFinite(declared) && declared > MAX_FIDE_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `Upload exceeds the ${MAX_FIDE_UPLOAD_BYTES} byte limit` },
        { status: 413 },
      );
    }

    await sweepStaleUploads();

    if (!request.body) {
      return NextResponse.json({ error: "Empty body" }, { status: 400 });
    }

    let spooled: SpoolResult;
    try {
      spooled = await spoolBodyToDisk(request.body, type);
    } catch (err) {
      if (err instanceof UploadTooLargeError) {
        return NextResponse.json({ error: err.message }, { status: 413 });
      }
      if (err instanceof NotZipError || err instanceof EmptyUploadError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      return NextResponse.json(
        { error: `Failed to buffer upload: ${err instanceof Error ? err.message : String(err)}` },
        { status: 400 },
      );
    }

    // A body shorter than its Content-Length means an intermediary truncated
    // the upload but still ended the stream cleanly — exactly what Next's proxy
    // body buffering did at its 10 MB default cap (2026-08-04 prod incident;
    // /api/internal/ is excluded from the proxy matcher now). A truncated zip
    // would only fail minutes later inside the sync job, so reject it here.
    if (Number.isFinite(declared) && spooled.bytes !== declared) {
      await unlink(spooled.path).catch(() => {});
      return NextResponse.json(
        {
          error: `Truncated upload: received ${spooled.bytes} of ${declared} declared bytes`,
        },
        { status: 400 },
      );
    }

    // Cloudflare fronts the origin with a ~100 s read timeout, so the import
    // MUST run as a background JobRun and the response return immediately.
    // Never "simplify" this to a synchronous await. Poll GET ?id= for status.
    const { id } = await startJobInBackground({
      kind: "FIDE_SYNC",
      trigger: "MANUAL",
      work: async (log) => {
        const { syncFideRatingList } = await import("@/lib/rating-lists/fide-sync");
        log(
          `[FIDE Import] Received ${spooled.bytes} bytes for ${type} (source: elo_fetch.sh upload).`,
        );
        const result = await syncFideRatingList(type, log, force, {
          kind: "file",
          path: spooled.path,
          cleanup: true,
        });
        return {
          metadata: {
            fideListType: type,
            source: "upload",
            playerCount: result.playerCount,
            validityPeriod: result.validityPeriod,
            skipped: result.skipped,
          },
        };
      },
    });

    return NextResponse.json(
      { id, type, bytes: spooled.bytes, force },
      { status: 202 },
    );
  },
);

export const GET = route(
  "GET /api/internal/fide-import",
  { ns: "common" },
  async (request) => {
    if (!verifyInternalBearer(request, "FIDE_IMPORT_SECRET")) return unauthorized();

    const id = new URL(request.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing id parameter" }, { status: 400 });
    }

    const run = await db.jobRun.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        status: true,
        startedAt: true,
        finishedAt: true,
        output: true,
        error: true,
        metadata: true,
      },
    });

    // A 404 for foreign job kinds too: this token belongs to the FIDE upload
    // script and must not be able to read arbitrary job logs.
    if (!run || run.kind !== "FIDE_SYNC") {
      return NextResponse.json({ error: "Job run not found" }, { status: 404 });
    }

    // For a still-RUNNING job, the in-memory buffer is fresher than the
    // debounced DB column. Prefer the buffer if it exists.
    const liveBuffer = run.status === "RUNNING" ? getBufferedOutput(id) : "";
    const full = liveBuffer.length > run.output.length ? liveBuffer : run.output;
    const outputTruncated = full.length > OUTPUT_TAIL_BYTES;
    const output = outputTruncated ? full.slice(-OUTPUT_TAIL_BYTES) : full;

    return NextResponse.json({
      id: run.id,
      kind: run.kind,
      status: run.status,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      metadata: run.metadata,
      error: run.error,
      output,
      outputTruncated,
    });
  },
);
