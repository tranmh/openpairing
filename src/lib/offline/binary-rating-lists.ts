/**
 * Rating lists downloaded from openpairing.org into the binary
 * (docs/plans/offline-single-binary.md, Phase 3b, D; wire format in
 * ./rating-list-transfer.ts). Offline profile only.
 *
 * - **Disk first.** The data directory's free space must hold the list
 *   (`approxBytes`, ≈ 450 B per entry) twice plus a reserve: the new copy
 *   lands beside the old one until the swap.
 * - **Never half a list.** Entries go into a new local RatingList with
 *   `playerCount = 0` (search shows only `playerCount > 0`, the importer's
 *   own atomic-swap rule); the swap is one transaction: the count checked,
 *   `playerCount` set, the previous copy deleted.
 * - **Resumable / restartable.** A stream cut off by the network (reset,
 *   stalled: no byte for `STREAM_IDLE_TIMEOUT_MS`, broken gzip, a resume the
 *   server refuses while it still holds the old stream) resumes with
 *   `?after=<last inserted entry>`; nothing is inserted twice because
 *   `after` only moves after an insert committed. After `RESUME_ATTEMPTS`
 *   failed tries in a row without progress the download stops as
 *   `INTERRUPTED` with "received N of M"; the staging list and the point to
 *   resume from stay recorded (`resume`), so "Resume" continues there
 *   (finding 79). A crash or restart of the app starts that list over: the
 *   staging list is deleted at the next start, never half-committed.
 * - **Verified.** Every batch is inserted only after the checkpoint (or
 *   footer) that follows it verified the count and the SHA-256 of the entry
 *   lines received (format 2, ./rating-list-transfer.ts): nothing unverified
 *   reaches the database. The swap requires the list's total count.
 * - **The app stays usable.** PGlite is one session: each batch (5000 rows,
 *   one COPY + CHECKPOINT) is a short exclusive slice, and the import yields
 *   to the event loop between batches so waiting requests run.
 */
import { statfs } from "node:fs/promises";
import type { PrismaClient } from "@/generated/prisma/client";
import { bulkInsertRatingEntries, type BulkRatingEntry } from "@/lib/rating-lists/bulk-insert";
import { offlineDataLayout } from "./paths";
import {
  classifyLine,
  parseEntryLine,
  readLines,
  SegmentHash,
  STREAM_BATCH,
  StreamReadError,
  ungzipIfNeeded,
  type RemoteListInfo,
} from "./rating-list-transfer";
import type { SyncClient } from "./sync-client";
import { describeSyncError, SyncClientError } from "./sync-client";
import { canManageTournaments } from "@/lib/roles";

export const RATING_LISTS_SETTING_KEY = "offline.ratingLists";
/** Free space kept beyond the list itself. */
export const DISK_RESERVE_BYTES = 200 * 1024 * 1024;
const RESUME_ATTEMPTS = 5;

export interface LocalListRecord {
  remoteId: string;
  localId: string | null;
  /** The staging list of a download under way (deleted when it is not finished). */
  staging: string | null;
  type: RemoteListInfo["type"];
  validityPeriod: string | null;
  importedAt: string;
  contentHash: string | null;
  entryCount: number;
  baseUrl: string;
  downloadedAt: string | null;
  /**
   * An interrupted download of `staging`: where it resumes (the last entry
   * inserted and verified), how many entries it holds, and the server's
   * import time it belongs to (another import online → start over).
   */
  resume?: { after: string; received: number; importedAt: string } | null;
}

type Client = Pick<PrismaClient, "appSetting" | "ratingList" | "ratingListEntry" | "$transaction">;

export async function readListRecords(client: Pick<PrismaClient, "appSetting">): Promise<Record<string, LocalListRecord>> {
  const row = await client.appSetting.findUnique({ where: { key: RATING_LISTS_SETTING_KEY } });
  if (!row) return {};
  try {
    const v = JSON.parse(row.value) as { lists?: Record<string, LocalListRecord> };
    return v.lists ?? {};
  } catch {
    return {};
  }
}

async function writeListRecords(client: Pick<PrismaClient, "appSetting">, lists: Record<string, LocalListRecord>): Promise<void> {
  const value = JSON.stringify({ lists });
  await client.appSetting.upsert({ where: { key: RATING_LISTS_SETTING_KEY }, create: { key: RATING_LISTS_SETTING_KEY, value }, update: { value } });
}

async function updateRecord(client: Client, remoteId: string, patch: (r: LocalListRecord | undefined) => LocalListRecord | null): Promise<void> {
  const lists = await readListRecords(client);
  const next = patch(lists[remoteId]);
  if (next) lists[remoteId] = next;
  else delete lists[remoteId];
  await writeListRecords(client, lists);
}

export type ListUpdateState = "not-downloaded" | "current" | "update-available";

/** Is the local copy of a remote list current? A new import online is a new list row with a new id or content hash. */
export function listUpdateState(remote: RemoteListInfo, records: Record<string, LocalListRecord>): ListUpdateState {
  const exact = records[remote.id];
  if (exact?.localId) return exact.contentHash === remote.contentHash ? "current" : "update-available";
  const sameKind = Object.values(records).find((r) => r.localId && r.type === remote.type && r.validityPeriod === remote.validityPeriod);
  return sameKind ? "update-available" : "not-downloaded";
}

export type RatingListImportCode = "DISK_FULL" | "LIST_CHANGED" | "VERIFY_FAILED" | "COUNT_MISMATCH" | "STREAM_BROKEN" | "INTERRUPTED" | "ARBITER_ACCOUNT_REQUIRED";

export class RatingListImportError extends Error {
  constructor(readonly code: RatingListImportCode, readonly params: Record<string, string | number> = {}) {
    super(code);
    this.name = "RatingListImportError";
  }
}

/**
 * openpairing.org hands rating lists to an arbiter account only
 * (docs/plans/offline-arbiter-activity.md). The connected account as the
 * connect stored it (the connect itself refuses a non-arbiter token, so this
 * catches a stored connection from before that rule or with a changed role):
 * refused here, before any request. An account demoted after the connect is
 * refused by the server with the same code (403 ARBITER_ACCOUNT_REQUIRED).
 */
export function arbiterAccountRefusal(account: { role: string } | null | undefined): RatingListImportError | null {
  return account && !canManageTournaments(account.role) ? new RatingListImportError("ARBITER_ACCOUNT_REQUIRED") : null;
}

export interface ImportProgress {
  received: number;
  total: number;
}

export interface ImportDeps {
  client: Client;
  sync: SyncClient;
  /** Batch insert (default `bulkInsertRatingEntries`: PGlite COPY in the profile). */
  insert?: (entries: BulkRatingEntry[]) => Promise<void>;
  /** Free bytes where the database lives (default: statfs of the data directory). */
  freeBytes?: () => Promise<number>;
  onProgress?: (p: ImportProgress) => void;
  yieldBetweenBatches?: () => Promise<void>;
  now?: () => Date;
  /** Test seam: the wait before a resume (default 0.5 s, doubling, at most 8 s). */
  sleep?: (ms: number) => Promise<void>;
}

async function dataDirFreeBytes(): Promise<number> {
  const s = await statfs(/*turbopackIgnore: true*/ offlineDataLayout().root);
  return Number(s.bavail) * Number(s.bsize);
}

const yieldToEventLoop = () => new Promise<void>((r) => setImmediate(r));

/** Delete staging lists a killed download left behind (start-up and before a new download). */
export async function discardStagingLists(client: Client): Promise<number> {
  const lists = await readListRecords(client);
  let n = 0;
  for (const r of Object.values(lists)) {
    if (!r.staging) continue;
    await client.ratingList.deleteMany({ where: { id: r.staging, playerCount: 0 } });
    r.staging = null;
    r.resume = null;
    n++;
  }
  // A record of a list that was never complete here (only an interrupted download) goes with its staging list.
  for (const [id, r] of Object.entries(lists)) if (!r.localId && !r.staging) delete lists[id];
  if (n) await writeListRecords(client, lists);
  return n;
}

/** The interrupted download of `remote` that can continue: its staging list and resume point (null: start over). */
async function resumableStaging(client: Client, remote: RemoteListInfo): Promise<{ staging: string; after: string; received: number } | null> {
  const r = (await readListRecords(client))[remote.id];
  if (!r?.staging || !r.resume || r.resume.importedAt !== remote.importedAt) return null;
  const exists = await client.ratingList.count({ where: { id: r.staging, playerCount: 0 } });
  if (!exists) return null;
  // The entries actually there decide (a batch committed after the record was written is counted too).
  const received = await client.ratingListEntry.count({ where: { ratingListId: r.staging } });
  return received === r.resume.received ? { staging: r.staging, after: r.resume.after, received } : null;
}

/**
 * Download `remote` and swap it in. Returns the new local list id.
 * Throws `RatingListImportError` / `SyncClientError`. A download the network
 * interrupted (`INTERRUPTED`) keeps its staging list and resume point for
 * `{ resume: true }`; every other failure deletes the staging list.
 */
export async function importRemoteRatingList(deps: ImportDeps, remote: RemoteListInfo, opts: { resume?: boolean } = {}): Promise<string> {
  const { client, sync } = deps;
  const insert = deps.insert ?? bulkInsertRatingEntries;
  const free = await (deps.freeBytes ?? dataDirFreeBytes)();
  const needed = remote.approxBytes * 2 + DISK_RESERVE_BYTES;
  if (free < needed) throw new RatingListImportError("DISK_FULL", { freeMb: Math.floor(free / 1e6), neededMb: Math.ceil(needed / 1e6) });

  const resumeFrom = opts.resume ? await resumableStaging(client, remote) : null;
  let stagingId: string;
  if (resumeFrom) {
    stagingId = resumeFrom.staging;
  } else {
    await discardStagingLists(client);
    const staging = await client.ratingList.create({
      data: { type: remote.type, validityPeriod: remote.validityPeriod, contentHash: remote.contentHash, playerCount: 0 },
      select: { id: true },
    });
    stagingId = staging.id;
  }
  await updateRecord(client, remote.id, (r) => ({
    remoteId: remote.id,
    localId: r?.localId ?? null,
    staging: stagingId,
    type: remote.type,
    validityPeriod: remote.validityPeriod,
    importedAt: remote.importedAt,
    contentHash: r?.contentHash ?? null,
    entryCount: r?.entryCount ?? 0,
    baseUrl: sync.baseUrl,
    downloadedAt: r?.downloadedAt ?? null,
    resume: resumeFrom ? r?.resume ?? null : null,
  }));
  try {
    const received = await streamInto(deps, remote, stagingId, insert, resumeFrom);
    return await swapIn(deps, remote, stagingId, received);
  } catch (err) {
    if (err instanceof RatingListImportError && err.code === "INTERRUPTED") throw err;
    await client.ratingList.deleteMany({ where: { id: stagingId } });
    await updateRecord(client, remote.id, (r) => (r ? (r.localId ? { ...r, staging: null, resume: null } : null) : null));
    throw err;
  }
}

/** A line that is not one of the format's lines: the data is wrong (VERIFY_FAILED), not the transport. */
function classifyOrRefuse(line: string): ReturnType<typeof classifyLine> {
  try {
    return classifyLine(line);
  } catch {
    throw new RatingListImportError("VERIFY_FAILED");
  }
}

/** Why a try of the stream failed, and whether another try from `after` may help. */
function isRetryable(err: unknown): boolean {
  // VERIFY_FAILED is not: the data itself is wrong (the transport has its own checks), the download starts over.
  if (err instanceof RatingListImportError) return err.code === "STREAM_BROKEN";
  if (err instanceof SyncClientError) {
    if (err.kind === "network" || err.kind === "timeout") return true;
    if (err.kind !== "http") return false;
    const status = err.details.status ?? 0;
    // The server still holds the stream this one replaces (it notices the cut a moment later).
    if (status === 429) return err.code === "DOWNLOAD_RUNNING";
    return status >= 500 || status === 408;
  }
  // fetch's "terminated", a broken gzip member, a stalled or aborted read: the transport, not the data.
  // Anything else (a bug, a refused line) is not retried.
  return err instanceof StreamReadError;
}

/** An insert of a verified batch failed: the laptop's database, never retried. */
class LocalWriteFailure {
  constructor(readonly error: unknown) {}
}

async function streamInto(
  deps: ImportDeps,
  remote: RemoteListInfo,
  ratingListId: string,
  insert: (e: BulkRatingEntry[]) => Promise<void>,
  resumeFrom: { after: string; received: number } | null,
): Promise<number> {
  let after: string | null = resumeFrom?.after ?? null;
  let received = resumeFrom?.received ?? 0;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** Insert a verified batch and remember where a resume continues. */
  const commit = async (batch: BulkRatingEntry[], last: string | null) => {
    if (batch.length === 0) return;
    try {
      await insert(batch);
    } catch (err) {
      throw new LocalWriteFailure(err);
    }
    received += batch.length;
    after = last;
    await updateRecord(deps.client, remote.id, (r) => (r ? { ...r, resume: { after: last as string, received, importedAt: remote.importedAt } } : r ?? null));
    deps.onProgress?.({ received, total: remote.entryCount });
    await (deps.yieldBetweenBatches ?? yieldToEventLoop)();
  };

  let failures = 0;
  for (;;) {
    const before = received;
    let body: ReadableStream<Uint8Array> | null = null;
    try {
      const res = await deps.sync.ratingListStream(remote.id, after);
      if (!res.body) throw new RatingListImportError("STREAM_BROKEN");
      body = res.body;
      const hash = new SegmentHash();
      let pending: BulkRatingEntry[] = [];
      let pendingLast: string | null = null;
      let footer = false;
      for await (const line of readLines(await ungzipIfNeeded(body))) {
        const c = classifyOrRefuse(line);
        if (c.kind === "header") {
          if (c.list.id !== remote.id || c.list.importedAt !== remote.importedAt) throw new RatingListImportError("LIST_CHANGED");
          if (c.after !== after) throw new RatingListImportError("STREAM_BROKEN");
          continue;
        }
        if (c.kind === "entry") {
          if (footer) throw new RatingListImportError("VERIFY_FAILED");
          hash.add(c.line);
          let parsed: ReturnType<typeof parseEntryLine>;
          try {
            parsed = parseEntryLine(c.line, ratingListId);
          } catch {
            throw new RatingListImportError("VERIFY_FAILED");
          }
          const { id, entry } = parsed;
          pending.push(entry);
          pendingLast = id;
          // A server that never checkpoints cannot make the laptop buffer without bound.
          if (pending.length > 2 * STREAM_BATCH) throw new RatingListImportError("VERIFY_FAILED");
          continue;
        }
        const sha = c.kind === "checkpoint" ? hash.peek() : hash.hex();
        if (c.count !== hash.count || c.sha256 !== sha || (pending.length > 0 && c.last !== pendingLast)) throw new RatingListImportError("VERIFY_FAILED");
        await commit(pending, pendingLast);
        pending = [];
        if (c.kind === "end") footer = true;
      }
      if (!footer) throw new RatingListImportError("STREAM_BROKEN");
      return received;
    } catch (thrown) {
      if (thrown instanceof LocalWriteFailure) throw thrown.error;
      if (!isRetryable(thrown)) throw thrown;
      if (received > before) failures = 0;
      failures++;
      if (failures >= RESUME_ATTEMPTS) {
        const reason = thrown instanceof RatingListImportError ? thrown.code : thrown instanceof SyncClientError ? describeSyncError(thrown).code : "NETWORK";
        throw new RatingListImportError("INTERRUPTED", { received, total: remote.entryCount, reason });
      }
      await sleep(Math.min(500 * 2 ** (failures - 1), 8000));
    } finally {
      // Never leave a connection half-read (the loop above cancels on its own exits; this covers a throw before it started).
      if (body && !body.locked) await body.cancel().catch(() => undefined);
    }
  }
}

async function swapIn(deps: ImportDeps, remote: RemoteListInfo, stagingId: string, received: number): Promise<string> {
  const { client } = deps;
  const records = await readListRecords(client);
  const previous = new Set(
    Object.values(records)
      .filter((r) => r.localId && (r.remoteId === remote.id || (r.type === remote.type && r.validityPeriod === remote.validityPeriod)))
      .map((r) => r.localId as string),
  );
  await client.$transaction(async (tx) => {
    const count = await tx.ratingListEntry.count({ where: { ratingListId: stagingId } });
    if (count !== remote.entryCount) throw new RatingListImportError("COUNT_MISMATCH", { expected: remote.entryCount, got: count });
    await tx.ratingList.update({ where: { id: stagingId }, data: { playerCount: count, importedAt: new Date(remote.importedAt) } });
    if (previous.size) await tx.ratingList.deleteMany({ where: { id: { in: [...previous] } } });
  });
  void received;
  const lists = await readListRecords(client);
  for (const [rid, r] of Object.entries(lists)) if (r.localId && previous.has(r.localId) && rid !== remote.id) delete lists[rid];
  lists[remote.id] = {
    remoteId: remote.id,
    localId: stagingId,
    staging: null,
    resume: null,
    type: remote.type,
    validityPeriod: remote.validityPeriod,
    importedAt: remote.importedAt,
    contentHash: remote.contentHash,
    entryCount: remote.entryCount,
    baseUrl: deps.sync.baseUrl,
    downloadedAt: (deps.now ? deps.now() : new Date()).toISOString(),
  };
  await writeListRecords(client, lists);
  return stagingId;
}

/** Remove a downloaded list from this computer. */
export async function deleteDownloadedList(client: Client, remoteId: string): Promise<boolean> {
  const lists = await readListRecords(client);
  const r = lists[remoteId];
  if (!r) return false;
  const ids = [r.localId, r.staging].filter((x): x is string => Boolean(x));
  if (ids.length) await client.ratingList.deleteMany({ where: { id: { in: ids } } });
  delete lists[remoteId];
  await writeListRecords(client, lists);
  return true;
}
