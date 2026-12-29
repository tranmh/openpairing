/**
 * The server half of the rating-list download (docs/plans/offline-single-
 * binary.md, Phase 3b, D; wire format in ./rating-list-transfer.ts): the
 * lists on offer and the gzip NDJSON stream of one list, read with a keyset
 * cursor (one short query per `STREAM_BATCH` rows, never one long
 * transaction; memory bounded by one batch and the gzip window), pulled by
 * the client's reading speed (a `ReadableStream` with `pull`).
 *
 * One download at a time per user (`claimDownloadSlot`; per process — exact
 * on the single replica, as the sync's rate limit).
 */
import { createGzip } from "node:zlib";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  APPROX_DB_BYTES_PER_ENTRY,
  checkpointLine,
  entryLine,
  footerLine,
  headerLine,
  SegmentHash,
  STREAM_BATCH,
  type RemoteListInfo,
} from "./rating-list-transfer";

type ListClient = Pick<PrismaClient, "ratingList" | "ratingListEntry">;

/** The visible lists (a list still being imported has `playerCount` 0 and is not offered). */
export async function listOfflineRatingLists(client: ListClient): Promise<RemoteListInfo[]> {
  const rows = await client.ratingList.findMany({
    where: { playerCount: { gt: 0 } },
    orderBy: [{ type: "asc" }, { importedAt: "desc" }],
    select: { id: true, type: true, validityPeriod: true, importedAt: true, playerCount: true, contentHash: true },
  });
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    validityPeriod: r.validityPeriod,
    importedAt: r.importedAt.toISOString(),
    entryCount: r.playerCount,
    contentHash: r.contentHash,
    approxBytes: r.playerCount * APPROX_DB_BYTES_PER_ENTRY,
  }));
}

const active = new Set<string>();

/** One concurrent download per user: false when one runs; `release` when the stream ends. */
export function claimDownloadSlot(userId: string): { release: () => void } | null {
  if (active.has(userId)) return null;
  active.add(userId);
  let done = false;
  return {
    release: () => {
      if (!done) {
        done = true;
        active.delete(userId);
      }
    },
  };
}

export function ratingListEtag(list: RemoteListInfo, after: string | null): string {
  return `"${list.id}-${Date.parse(list.importedAt)}-${after ?? "0"}"`;
}

/**
 * The NDJSON lines of `list` after `after`, as a gzip byte stream. `onEnd`
 * runs once when the stream finishes, fails or is cancelled (the client went
 * away: Next cancels the stream).
 *
 * Finding 79: no error of this stream may escape as an uncaught exception
 * of the server. The gzip transform has an `error` listener from its first
 * moment (an `error` event without one is thrown by the emitter), every write
 * after a cancel is skipped, a write / flush failure rejects the pull it
 * belongs to, and a failed query errors the stream (the client sees a cut
 * stream without footer and resumes).
 */
export function ratingListStream(
  client: ListClient,
  list: RemoteListInfo,
  after: string | null,
  onEnd: () => void,
  batch: number = STREAM_BATCH,
): ReadableStream<Uint8Array> {
  const gzip = createGzip();
  const hash = new SegmentHash();
  let cursor = after;
  let last: string | null = null;
  let finished = false;
  let cancelled = false;
  let failure: Error | null = null;
  const queue: Buffer[] = [];
  let ended = false;
  gzip.on("data", (chunk: Buffer) => queue.push(chunk));
  gzip.on("error", (err: Error) => {
    failure ??= err;
  });
  const gzipDone = new Promise<void>((resolve) => {
    gzip.once("end", resolve);
    gzip.once("close", resolve);
  });
  gzip.write(`${headerLine(list, after)}\n`, () => undefined);

  const end = () => {
    if (!ended) {
      ended = true;
      onEnd();
    }
  };
  /** Write `text` and flush it out of the compressor (so each batch leaves the server now: bounded memory). */
  const writeAndFlush = (text: string) =>
    new Promise<void>((resolve, reject) => {
      gzip.write(text, (err) => {
        if (err) return reject(err);
        if (cancelled || gzip.destroyed) return resolve();
        gzip.flush(() => resolve());
      });
    });

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (queue.length === 0) {
          if (failure) throw failure;
          if (cancelled) return;
          if (finished) {
            await gzipDone;
            if (failure) throw failure;
            if (queue.length === 0) {
              controller.close();
              end();
              return;
            }
            break;
          }
          const rows = await client.ratingListEntry.findMany({
            where: { ratingListId: list.id, ...(cursor ? { id: { gt: cursor } } : {}) },
            orderBy: { id: "asc" },
            take: batch,
            select: {
              id: true, name: true, title: true, rating: true, fideId: true, nationalId: true, birthDate: true,
              federation: true, sex: true, club: true, kFactor: true, pkz: true, dwzIndex: true, membershipActive: true,
            },
          });
          if (cancelled) return;
          let text = "";
          for (const r of rows) {
            const line = entryLine(r);
            hash.add(line);
            text += `${line}\n`;
          }
          if (rows.length) {
            cursor = rows[rows.length - 1].id;
            last = cursor;
          }
          if (rows.length < batch) {
            text += `${footerLine(hash.count, last, hash.hex())}\n`;
            finished = true;
            gzip.end(text);
          } else {
            text += `${checkpointLine(hash.count, cursor as string, hash.peek())}\n`;
            await writeAndFlush(text);
          }
        }
        controller.enqueue(new Uint8Array(queue.shift() as Buffer));
      } catch (err) {
        end();
        gzip.destroy();
        controller.error(err);
      }
    },
    cancel() {
      cancelled = true;
      gzip.destroy();
      end();
    },
  });
}
