import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { db } from "@/lib/db";
import {
  extractFideXmlToDisk,
  parseFideXmlStreamFromDisk,
  sniffFideValidityPeriod,
} from "./fide-parser";
import { bulkInsertRatingEntries } from "./bulk-insert";
import { captureRatingHistory } from "./capture-rating-history";
import { capturePercentileSnapshots } from "./capture-percentile-snapshots";
import { captureMilestoneCrossings } from "./capture-milestone-crossings";
import { FIDE_URLS, type FideListType } from "./constants";
import { withRatingListSyncLock } from "./sync-lock";
import { downloadWithRetry } from "./download-with-retry";

const FETCH_TIMEOUT_MS = 120_000;
// Modest retry: it heals transient drops, not a firewall block (the 2026-08
// incident — ratings.fide.com dropping our SYNs — fails all attempts alike,
// but downloadWithRetry then names the block instead of "fetch failed").
const DOWNLOAD_MAX_ATTEMPTS = 3;
const DOWNLOAD_RETRY_DELAY_MS = 5_000;
const BATCH_SIZE = 1000;

export interface FideSyncResult {
  playerCount: number;
  validityPeriod: string | null;
  skipped: boolean;
}

/**
 * Where the zip comes from. "download" is the cron/admin path; "file" feeds a
 * zip that was fetched elsewhere — ratings.fide.com blocks the production
 * server's IP (2026-07→), so an un-blocked machine downloads the list and
 * pushes the bytes in. Both paths run the identical pipeline below; only the
 * first ~10 lines differ.
 *
 * `cleanup` defaults to true: the uploaded zip is ~45 MB of scratch space that
 * nothing else references once the import ends, so the sync owns its deletion
 * on every exit path (success, skip, lock failure, parse failure).
 */
export type FideSyncSource =
  | { kind: "download" }
  | { kind: "file"; path: string; cleanup?: boolean };

/**
 * Import a FIDE rating list (Standard/Rapid/Blitz) — downloaded from FIDE or
 * read from a pre-fetched zip (see FideSyncSource) — parse it, and upsert the
 * rating list in the database. Mirrors syncDwzRatingList:
 *
 *   0. loadSourceBuffer — download with retry, or read the pushed file.
 *   1. Acquire the cross-type advisory lock — DWZ and FIDE syncs serialize
 *      against each other so two large imports cannot OOM the container.
 *   2. sniffFideValidityPeriod — streams just the XML header to find the
 *      period. If already imported, return early without writing.
 *   3. extractFideXmlToDisk — pipe JSZip's nodeStream into /tmp so the
 *      ~250 MB inflated XML never sits in V8 heap.
 *   4. parseFideXmlStreamFromDisk — SAX-stream the on-disk XML, emitting
 *      batches via callback. Each batch is inserted and discarded before
 *      the next is parsed, so peak in-memory entries is O(BATCH_SIZE)
 *      independent of the rating-list size.
 *
 * The disk-streaming design matters: the previous parseFideZipStream(buf)
 * path kept JSZip state proportional to the inflated XML on the heap and
 * OOMed at ~210k of ~500k rows on the 1.5 GB-heap prod container.
 */
export async function syncFideRatingList(
  type: FideListType,
  log: (line: string) => void = (line) => console.log(line),
  force: boolean = false,
  source: FideSyncSource = { kind: "download" },
): Promise<FideSyncResult> {
  try {
    return await withRatingListSyncLock(`FIDE Sync ${type}`, log, async () => {
      const result = await runSync(type, log, force, source);
      // Only FIDE Standard feeds the club directory (Elo attaches to clubs via a
      // FIDE-ID join — see refreshClubs/buildEloByFideId). Rapid and Blitz add
      // nothing to club aggregates, so don't pay for a full rebuild after them.
      // A skipped import left the data unchanged. Runs inside the sync lock per
      // refreshClubs' contract; never throws (refreshClubsForSync swallows).
      if (!result.skipped && type === "FIDE_STANDARD") {
        const { refreshClubsForSync } = await import(
          "@/lib/clubs/refresh-clubs"
        );
        await refreshClubsForSync(log);
      }
      // Unlike the club directory, the ranking directory carries per-type Rapid
      // and Blitz columns, so EVERY non-skipped FIDE import triggers it. Ordered
      // after the club refresh so region data joins against fresh Club rows.
      if (!result.skipped) {
        const { refreshRankingsForSync } = await import(
          "@/lib/rankings/refresh-rankings"
        );
        await refreshRankingsForSync(log);
      }
      return result;
    });
  } finally {
    // One cleanup site for every exit: the skip path returns before runSync's
    // own temp-file finally, and a lock failure never enters runSync at all.
    // Deleting here (rather than inside runSync) is what makes "no orphaned
    // 45 MB zip in /tmp" hold unconditionally.
    if (source.kind === "file" && source.cleanup !== false) {
      await rm(source.path, { force: true }).catch(() => {});
    }
  }
}

/**
 * Human-readable provenance of the bytes, for log lines and the 0-entry
 * refusal: the effective URL for downloads, `upload:<basename>` for a pushed
 * file (the full path is operator noise once the bytes are in hand). Kept
 * separate from loadSourceBuffer so the caller never has to hold on to a
 * result object that also references the multi-MB zip.
 */
function describeSource(type: FideListType, source: FideSyncSource): string {
  if (source.kind === "file") return `upload:${basename(source.path)}`;
  const overrideKey = `FIDE_SYNC_URL_${type}` as const;
  return process.env[overrideKey] || FIDE_URLS[type];
}

/** Read the pre-fetched zip, or download it from FIDE with retry. */
async function loadSourceBuffer(
  type: FideListType,
  source: FideSyncSource,
  log: (line: string) => void,
): Promise<Buffer> {
  if (source.kind === "file") {
    let buffer: Buffer;
    try {
      buffer = await readFile(source.path);
    } catch (err) {
      // Name the path: the file is written by a separate process (the upload
      // route), so "which file" is the first thing an operator needs.
      throw new Error(
        `[FIDE Sync ${type}] Cannot read pre-fetched zip ${source.path}: ${String(err)}`,
      );
    }
    if (buffer.length === 0) {
      throw new Error(
        `[FIDE Sync ${type}] Pre-fetched zip ${source.path} is empty, refusing to import.`,
      );
    }
    log(
      `[FIDE Sync ${type}] Using pre-fetched zip ${source.path} ` +
        `(${(buffer.length / 1024 / 1024).toFixed(1)} MB) — no FIDE download.`,
    );
    return buffer;
  }

  const url = describeSource(type, source);
  log(`[FIDE Sync ${type}] Downloading from ${url}...`);
  const buffer = await downloadWithRetry(url, {
    label: `[FIDE Sync ${type}] Download`,
    timeoutMs: FETCH_TIMEOUT_MS,
    maxAttempts: DOWNLOAD_MAX_ATTEMPTS,
    retryDelayMs: DOWNLOAD_RETRY_DELAY_MS,
  });
  log(
    `[FIDE Sync ${type}] Downloaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB.`,
  );
  return buffer;
}

async function runSync(
  type: FideListType,
  log: (line: string) => void,
  force: boolean,
  source: FideSyncSource,
): Promise<FideSyncResult> {
  const origin = describeSource(type, source);
  // Deliberately the ONLY reference to the compressed zip, so nulling it
  // before the parse (see below) actually frees those MBs.
  let buffer: Buffer | null = await loadSourceBuffer(type, source, log);

  log(`[FIDE Sync ${type}] Sniffing validity period...`);
  const validityPeriod = await sniffFideValidityPeriod(buffer);
  log(`[FIDE Sync ${type}] Validity period: ${validityPeriod ?? "(none)"}`);

  // Decide whether to skip / resume / create. playerCount==0 is the
  // "in progress / failed mid-insert" sentinel — RESUME into the same row.
  // skipDuplicates + partial unique indexes make re-inserts idempotent.
  let ratingList: { id: string };
  if (validityPeriod) {
    const existing = await db.ratingList.findFirst({
      where: { type, validityPeriod },
    });
    if (existing && existing.playerCount > 0 && !force) {
      log(`[FIDE Sync ${type}] Period ${validityPeriod} already imported, skipping.`);
      return {
        playerCount: existing.playerCount,
        validityPeriod,
        skipped: true,
      };
    }
    if (existing && existing.playerCount > 0) {
      log(
        `[FIDE Sync ${type}] Period ${validityPeriod} already imported, forcing re-import.`,
      );
      ratingList = existing;
    } else if (existing) {
      log(
        `[FIDE Sync ${type}] Period ${validityPeriod} has incomplete prior import, resuming.`,
      );
      ratingList = existing;
    } else {
      ratingList = await db.ratingList.create({
        data: { type, validityPeriod, playerCount: 0 },
      });
    }
  } else {
    ratingList = await db.ratingList.create({
      data: { type, validityPeriod, playerCount: 0 },
    });
  }

  // CAVEAT: this assumes /tmp inside the container is backed by the
  // writable image layer (disk-backed overlayfs), not tmpfs. If /tmp is
  // tmpfs, the ~250 MB inflated XML lands in RAM again and the rewrite
  // gains nothing. Verify with `docker exec <container> df -h /tmp`
  // before relying on the heap cap in production.
  const ts = Date.now();
  const xmlPath = join(tmpdir(), `fide-${type}-${ts}.xml`);
  log(`[FIDE Sync ${type}] Extracting XML to ${xmlPath}...`);
  await extractFideXmlToDisk(buffer, xmlPath);

  // Drop the buffer reference so V8 can collect both the Buffer itself
  // and any JSZip state that closed over it before we start the parse.
  buffer = null;

  let totalInserted = 0;
  let playerCount = 0;
  try {
    log(
      `[FIDE Sync ${type}] Streaming entries in batches of ${BATCH_SIZE} from disk...`,
    );
    const result = await parseFideXmlStreamFromDisk(
      xmlPath,
      async (batch) => {
        await bulkInsertRatingEntries(
          batch.map((e) => ({
            ratingListId: ratingList.id,
            name: e.name,
            title: e.title,
            rating: e.rating,
            fideId: e.fideId,
            nationalId: e.nationalId,
            birthDate: e.birthDate,
            federation: e.federation,
            sex: e.sex,
            club: e.club,
            kFactor: e.kFactor,
            pkz: null,
            dwzIndex: null,
            // FIDE <flag>i|wi</flag> = no rated game in 12 months. Mirrors
            // the DSB playing-right semantics well enough for filtering.
            membershipActive: !e.inactive,
          })),
        );
        totalInserted += batch.length;
        if (totalInserted % 10_000 === 0) {
          const heapMb = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(0);
          log(
            `[FIDE Sync ${type}] ...${totalInserted} entries inserted (heap ${heapMb} MB)`,
          );
        }
      },
      { batchSize: BATCH_SIZE },
    );
    playerCount = result.playerCount;
  } finally {
    await rm(xmlPath, { force: true }).catch(() => {});
  }

  // Same guard as DWZ: a 0-entry parse is indistinguishable from the
  // "in progress" sentinel (playerCount=0) once written, and would cause
  // every future sync to retry forever. Real FIDE lists are never empty.
  if (playerCount === 0) {
    throw new Error(
      `[FIDE Sync ${type}] Parsed 0 entries from ${origin}, refusing to import.`,
    );
  }

  await db.ratingList.update({
    where: { id: ratingList.id },
    data: { playerCount },
  });

  // Capture the Elo change-log BEFORE the delete below — reads this list's
  // just-inserted entries (keyed by fideId) and records only subjects whose
  // rating moved. Best-effort: never abort the import on a capture failure.
  try {
    await captureRatingHistory({
      ratingListId: ratingList.id,
      type,
      validityPeriod,
      log,
    });
  } catch (err) {
    log(`[FIDE Sync ${type}] Rating-history capture failed (non-fatal): ${String(err)}`);
  }

  // Jahrgang-percentile capture — same contract as the history capture above
  // (reads this list's entries, best-effort, monthly grid inside).
  try {
    await capturePercentileSnapshots({
      ratingListId: ratingList.id,
      type,
      validityPeriod,
      log,
    });
  } catch (err) {
    log(`[FIDE Sync ${type}] Percentile capture failed (non-fatal): ${String(err)}`);
  }

  // Milestone-crossing capture — same best-effort contract (first time a
  // subject reached each 1200…2200 threshold; near-zero rows in steady state).
  try {
    await captureMilestoneCrossings({
      ratingListId: ratingList.id,
      type,
      validityPeriod,
      log,
    });
  } catch (err) {
    log(`[FIDE Sync ${type}] Milestone capture failed (non-fatal): ${String(err)}`);
  }

  // Per-type cleanup: only remove old rows of THIS list type so a
  // FIDE_RAPID sync never wipes an existing FIDE_STANDARD list.
  await db.ratingList.deleteMany({
    where: { type, id: { not: ratingList.id } },
  });

  log(`[FIDE Sync ${type}] Import complete: ${playerCount} players.`);
  return { playerCount, validityPeriod, skipped: false };
}
