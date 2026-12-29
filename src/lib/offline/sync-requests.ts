/**
 * The request bodies of the offline sync's server routes
 * (docs/plans/offline-single-binary.md, Phase 3a, "Wire format"), and the
 * size-capped read of a push body. The payload itself is checked by
 * `syncPayloadSchema` (./sync-payload.ts) after this.
 */
import { createGunzip } from "node:zlib";
import { z } from "zod";
import { DEVICE_LABEL_MAX } from "./checkout";
import { SYNC_PAYLOAD_MAX_BYTES } from "./sync-payload";

/** The binary's versions (`appVersion` is informational: shown in the audit entry). */
export const syncClientSchema = z.object({
  backupVersion: z.string().min(1).max(20),
  migrationHead: z.string().min(1).max(200),
  appVersion: z.string().max(100).optional(),
  /** Phase 3b: the binary's installation (Phase 3c counts it); validated, never trusted for anything else. */
  installationId: z.string().uuid().optional(),
  os: z.enum(["linux-x64", "win-x64", "other"]).optional(),
});

/** `POST …/offline/checkout` */
export const checkoutBodySchema = z.object({
  device: z.string().trim().min(1).max(DEVICE_LABEL_MAX),
  client: syncClientSchema.optional(),
});

/** A client-made id of one push: a retry repeats it. */
const pushId = z.string().regex(/^[A-Za-z0-9_-]{8,100}$/);

/** `POST …/offline/push` (the payload is checked separately: it is large). */
export const pushBodySchema = z.object({
  payload: z.unknown(),
  baseRevision: z.number().int().min(0),
  pushId,
  client: syncClientSchema,
});

/** `POST …/offline/checkin`: the payload is optional ("check in without changes"). */
export const checkinBodySchema = pushBodySchema.extend({ payload: z.unknown().optional() });

/** `DELETE …/offline/checkout` (break-glass): why. */
export const releaseBodySchema = z.object({ reason: z.string().trim().min(1).max(500) });

/** The body of a push is larger than `SYNC_PAYLOAD_MAX_BYTES`. */
export class SyncBodyTooLargeError extends Error {
  constructor() {
    super("sync body too large");
    this.name = "SyncBodyTooLargeError";
  }
}

/**
 * The body as JSON, refused past `max` bytes (by `Content-Length` before
 * reading, and while reading for a chunked body). A body that is not JSON
 * throws the parser's SyntaxError.
 *
 * Phase 3b: a body sent with `Content-Encoding: gzip` (the binary compresses
 * large payloads) is inflated as a stream; the cap applies to the INFLATED
 * size too, so a small gzip bomb is refused like a large body. A broken gzip
 * stream reads as malformed (SyntaxError → 400).
 */
export async function readSyncBody(request: Request, max: number = SYNC_PAYLOAD_MAX_BYTES): Promise<unknown> {
  const declared = Number(request.headers?.get?.("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) throw new SyncBodyTooLargeError();
  const encoding = (request.headers?.get?.("content-encoding") ?? "").trim().toLowerCase();
  if (encoding && encoding !== "identity" && encoding !== "gzip") throw new SyntaxError(`unsupported content-encoding ${encoding}`);
  if (!request.body) {
    const text = await request.text();
    return JSON.parse(text);
  }
  const raw = await readCapped(request.body, max);
  if (encoding !== "gzip") return JSON.parse(raw.toString("utf-8"));
  return JSON.parse((await gunzipCapped(raw, max)).toString("utf-8"));
}

async function readCapped(body: ReadableStream<Uint8Array>, max: number): Promise<Buffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new SyncBodyTooLargeError();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Inflate `input`, refused past `max` inflated bytes. */
export function gunzipCapped(input: Buffer, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const gunzip = createGunzip();
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    gunzip.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max && !done) {
        done = true;
        gunzip.destroy();
        reject(new SyncBodyTooLargeError());
        return;
      }
      chunks.push(chunk);
    });
    gunzip.on("end", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
    gunzip.on("error", () => {
      if (!done) {
        done = true;
        reject(new SyntaxError("broken gzip body"));
      }
    });
    gunzip.end(input);
  });
}
