import { db } from "@/lib/db";
import { parseDwzZipStream, sniffDwzListIdentity } from "./dwz-parser";
import { bulkInsertRatingEntries } from "./bulk-insert";
import { captureRatingHistory } from "./capture-rating-history";
import { capturePercentileSnapshots } from "./capture-percentile-snapshots";
import { captureMilestoneCrossings } from "./capture-milestone-crossings";
import { parseOrgStructureFromZip } from "./verband-parser";

/**
 * Shared DWZ ZIP-import pipeline.
 *
 * The Wertungsportal REST source (`dwz-rest-sync.ts`, anonymous
 * `GET /dwz/dwzliste/download/{fileName}`) delivers a ZIP archive in the
 * official DSB format (spieler.csv / vereine.csv / verbaende.csv).
 *
 * Everything downstream of the download lives here: identity sniff,
 * skip/resume/force handling, streamed batch inserts, the empty-import
 * guard, and the old-list swap.
 *
 * Two-pass design to keep peak memory bounded (the full DSB list has ~100k
 * rows and previously OOM'd the 1 GB container):
 *   1. sniffDwzListIdentity — streams the ZIP just to find the max
 *      last-evaluation week and a hash of the CSV contents. If the newest
 *      imported list has the same hash, we return without ever materializing
 *      entries or writing to the DB. The hash (not the week key) is the
 *      dedupe key: the Wertungsportal evaluates tournaments continuously, so
 *      content changes within a validity week and the daily cron must see
 *      that as new data.
 *   2. parseDwzZipStream — streams the ZIP a second time, emitting batches
 *      of N entries via callback. Each batch is inserted and discarded
 *      before the next is parsed, so peak in-memory entries is O(BATCH_SIZE).
 */

const BATCH_SIZE = 1000;

export interface DwzSyncResult {
  playerCount: number;
  validityPeriod: string | null;
  skipped: boolean;
}

export interface DwzZipImportContext {
  /** Where the buffer came from — used in log lines and error messages. */
  source: string;
  log: (line: string) => void;
  force: boolean;
}

/**
 * Import a DSB-format DWZ ZIP buffer into the database.
 *
 * Does NOT acquire the rating-list sync lock — `syncDwzRatingList` holds it
 * around whichever source it dispatches to.
 */
export async function importDwzZipBuffer(
  buffer: Buffer,
  { source, log, force }: DwzZipImportContext,
): Promise<DwzSyncResult> {
  // Pass 1: cheap scan for the list identity (validity period + content hash)
  // so we can skip the expensive second pass if this content is already
  // imported.
  log(`[DWZ Sync] Sniffing list identity...`);
  const { validityPeriod, contentHash } = await sniffDwzListIdentity(buffer);
  log(
    `[DWZ Sync] Validity period: ${validityPeriod ?? "(none)"}, content hash: ${contentHash.slice(0, 12)}…`,
  );

  // Decide whether to skip / resume / create, keyed by the CONTENT HASH.
  // playerCount==0 is the "in progress / failed mid-insert" sentinel — RESUME
  // into the same row. skipDuplicates + partial unique indexes make
  // re-inserts idempotent. Changed content (even within the same validity
  // week) misses the lookup and imports as a fresh row — re-importing into an
  // existing row could never refresh values, precisely because those
  // re-inserts are duplicate-skipped.
  const existing = await db.ratingList.findFirst({
    where: { type: "DWZ", contentHash },
  });
  let ratingList: { id: string };
  if (existing && existing.playerCount > 0 && !force) {
    log(`[DWZ Sync] Content unchanged since last import, skipping.`);
    return {
      playerCount: existing.playerCount,
      validityPeriod,
      skipped: true,
    };
  }
  if (existing && existing.playerCount > 0) {
    log(`[DWZ Sync] Content already imported, forcing re-import.`);
    ratingList = existing;
  } else if (existing) {
    log(`[DWZ Sync] Incomplete prior import of this content, resuming.`);
    ratingList = existing;
  } else {
    ratingList = await db.ratingList.create({
      data: { type: "DWZ", validityPeriod, contentHash, playerCount: 0 },
    });
  }

  // Pass 2: stream-parse and insert each batch as it lands. We never hold
  // the full entries[] in memory. On any failure the playerCount=0 row is the
  // documented resume sentinel — the next run of identical content continues
  // into the same row. It can never become a permanent orphan: the content
  // hash identifies it even without a validity period, and a later
  // changed-content import's delete-old swap removes it.
  log(`[DWZ Sync] Streaming entries in batches of ${BATCH_SIZE}...`);
  let totalInserted = 0;
  const { playerCount } = await parseDwzZipStream(
    buffer,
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
          pkz: e.pkz,
          dwzIndex: e.dwzIndex,
          membershipActive: e.membershipActive,
        })),
      );
      totalInserted += batch.length;
      if (totalInserted % 10_000 === 0) {
        const heapMb = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(0);
        log(
          `[DWZ Sync] ...${totalInserted} entries inserted (heap ${heapMb} MB)`,
        );
      }
    },
    { batchSize: BATCH_SIZE },
  );

  // Guard against silent corruption: a 0-entry parse is indistinguishable
  // from the "in progress" sentinel (playerCount=0) once written, and would
  // cause every future sync to retry forever. Real DWZ lists are never empty.
  if (playerCount === 0) {
    throw new Error(
      `[DWZ Sync] Parsed 0 entries from ${source}, refusing to import.`,
    );
  }

  await db.ratingList.update({
    where: { id: ratingList.id },
    data: { playerCount },
  });

  // Refresh the DSB organization hierarchy (Verband tree + per-club org
  // codes) from the same ZIP — vereine.csv/verbaende.csv were previously
  // parsed-and-dropped. Tiny tables (~216 + ~2400 rows), replaced
  // wholesale. Best-effort: a failure must not abort the import.
  try {
    const org = await parseOrgStructureFromZip(buffer);
    if (org) {
      await db.$transaction([
        db.verband.deleteMany({}),
        db.verband.createMany({ data: org.verbaende }),
        db.clubOrg.deleteMany({}),
        db.clubOrg.createMany({ data: org.clubs }),
      ]);
      log(
        `[DWZ Sync] Organization hierarchy refreshed (${org.verbaende.length} Verbände, ${org.clubs.length} clubs).`,
      );
    } else {
      log(
        `[DWZ Sync] No verbaende.csv in archive — organization hierarchy unchanged.`,
      );
    }
  } catch (err) {
    log(`[DWZ Sync] Organization refresh failed (non-fatal): ${String(err)}`);
  }

  // Capture the career-DWZ change-log BEFORE deleting the old lists — it reads
  // from this list's just-inserted entries and inserts only subjects whose
  // rating/index moved. Best-effort: history is a nicety, so a capture failure
  // must not abort the import or the delete-old swap below.
  try {
    await captureRatingHistory({
      ratingListId: ratingList.id,
      type: "DWZ",
      validityPeriod,
      log,
    });
  } catch (err) {
    log(`[DWZ Sync] Rating-history capture failed (non-fatal): ${String(err)}`);
  }

  // Jahrgang-percentile capture — same contract as the history capture
  // above (reads this list's entries, best-effort, monthly grid inside).
  try {
    await capturePercentileSnapshots({
      ratingListId: ratingList.id,
      type: "DWZ",
      validityPeriod,
      log,
    });
  } catch (err) {
    log(`[DWZ Sync] Percentile capture failed (non-fatal): ${String(err)}`);
  }

  // Milestone-crossing capture — same best-effort contract (records the first
  // time a subject reached each 1200…2200 threshold; near-zero rows in steady
  // state). Runs after the history capture, but is insensitive to that
  // ordering (censoring only reads the existing crossing table + history).
  try {
    await captureMilestoneCrossings({
      ratingListId: ratingList.id,
      type: "DWZ",
      validityPeriod,
      log,
    });
  } catch (err) {
    log(`[DWZ Sync] Milestone capture failed (non-fatal): ${String(err)}`);
  }

  // Now safe to delete old DWZ lists (excluding the one we just completed)
  await db.ratingList.deleteMany({
    where: { type: "DWZ", id: { not: ratingList.id } },
  });

  log(`[DWZ Sync] Import complete: ${playerCount} players.`);
  return { playerCount, validityPeriod, skipped: false };
}
