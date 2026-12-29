import { once } from "node:events";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finished } from "node:stream/promises";
import { Client } from "pg";
import { from as copyFrom } from "pg-copy-streams";
import { encodeField, NEW_ID_SQL } from "@/lib/legacy-import/copy-insert";
import { analyzeCaptureSources } from "./capture-rating-history";
import { FIDE_LIST_TYPES, MAX_FIDE_UPLOAD_BYTES, type FideListType } from "./constants";
import { downloadWithRetry } from "./download-with-retry";
import {
  archiveMonthToDate,
  enumerateArchiveMonths,
  FIDE_ARCHIVE_EARLIEST_MONTH,
  fideArchiveUrl,
  isValidArchiveMonth,
  previousMonth,
} from "./fide-archive";
import {
  extractFideXmlToDisk,
  parseFideXmlStreamFromDisk,
  sniffFideValidityPeriod,
} from "./fide-parser";

/**
 * Historical FIDE rating backfill — docs/plans/fide-historical-rating-backfill.md.
 *
 * Feeds FIDE's archived monthly lists (Aug 2012 →) straight into
 * RatingHistorySnapshot. Deliberately NOT the live sync path: syncFideRatingList
 * keeps exactly one live RatingList per type (its final deleteMany), so running
 * an archive through it would replace the list tournaments rate against. The
 * backfill creates no RatingList/RatingListEntry rows at all.
 *
 * Nor can captureRatingHistory be reused: its changed-only compare is against
 * each subject's NEWEST snapshot — correct forward-only, wrong when inserting
 * months underneath existing live data. Here the compare is against the newest
 * snapshot STRICTLY BEFORE the month being imported, and months are processed
 * oldest→newest so that predecessor is the previous archive month.
 *
 * Idempotent + resumable: a month whose snapshots already exist (previous run
 * or the live capture — both key FIDE months to the 1st, UTC) is skipped before
 * any download; each month commits atomically, so an interrupted run resumes at
 * the failed month.
 *
 * Memory (1 GB prod container, see fide-sync.ts): zip buffer → XML on disk →
 * SAX-stream batches → COPY into a temp table. Peak heap is O(batchSize); the
 * changed-only INSERT…SELECT runs entirely server-side.
 *
 * Callers must hold the rating-list sync lock (scripts/backfill-fide-history.ts
 * does) — same contract as backfill-percentile-snapshots.ts.
 */

export interface BackfillFideHistoryOptions {
  /** List types to process. Default: all three FIDE types. */
  types?: readonly FideListType[];
  /** First month, "YYYY-MM". Default: FIDE_ARCHIVE_EARLIEST_MONTH. */
  from?: string;
  /** Last month, inclusive. Default: the previous calendar month (UTC). */
  to?: string;
  /** Politeness pause between archive downloads. Default 2000 ms. */
  delayMs?: number;
  /** Parser batch size (rows per COPY write). Default 5000. */
  batchSize?: number;
  /** Log the (type, month) grid without touching network or DB. */
  dryRun?: boolean;
  log?: (line: string) => void;
  /** Injectable fetch, forwarded to downloadWithRetry — for tests. */
  fetchFn?: typeof fetch;
}

export interface BackfillFideHistoryResult {
  monthsProcessed: number;
  monthsSkipped: number;
  inserted: number;
}

const DEFAULT_DELAY_MS = 2_000;
const DEFAULT_BATCH_SIZE = 5_000;
const TEMP_TABLE = "_tmp_fide_history_backfill";

const sleep = (ms: number) =>
  ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

/**
 * The month's changed-only insert. Candidates come from the COPY-loaded temp
 * table; `prev` is each subject's newest snapshot BEFORE this month, so
 * pre-existing newer live snapshots never poison the compare. ON CONFLICT
 * makes a replay of the same month a no-op. dwzIndex is NULL — identical to
 * what the live FIDE capture writes.
 */
const INSERT_SQL = `
  WITH candidates AS (
    SELECT DISTINCT ON ("subjectKey") "subjectKey", "rating"
    FROM "${TEMP_TABLE}"
    ORDER BY "subjectKey", "rating" DESC
  ),
  prev AS (
    SELECT DISTINCT ON ("subjectKey") "subjectKey", "rating"
    FROM "RatingHistorySnapshot"
    WHERE "type" = $1::"RatingListType" AND "observedAt" < $2
    ORDER BY "subjectKey", "observedAt" DESC
  )
  INSERT INTO "RatingHistorySnapshot"
    ("id", "type", "subjectKey", "rating", "dwzIndex", "validityPeriod", "observedAt")
  SELECT
    ${NEW_ID_SQL},
    $1::"RatingListType",
    c."subjectKey",
    c."rating",
    NULL,
    $3,
    $2
  FROM candidates c
  LEFT JOIN prev p ON p."subjectKey" = c."subjectKey"
  WHERE p."rating" IS DISTINCT FROM c."rating"
  ON CONFLICT ("type", "subjectKey", "observedAt") DO NOTHING
`;

export async function backfillFideHistory(
  options: BackfillFideHistoryOptions = {},
): Promise<BackfillFideHistoryResult> {
  const log = options.log ?? ((line: string) => console.log(line));
  const types = options.types ?? FIDE_LIST_TYPES;
  const from = options.from ?? FIDE_ARCHIVE_EARLIEST_MONTH;
  const to = options.to ?? previousMonth();
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;

  for (const [label, value] of [["--from", from], ["--to", to]] as const) {
    if (!isValidArchiveMonth(value)) {
      throw new Error(`${label}: invalid month "${value}" — expected "YYYY-MM"`);
    }
  }
  if (from < FIDE_ARCHIVE_EARLIEST_MONTH) {
    throw new Error(
      `--from ${from} predates the FIDE XML archive (earliest: ${FIDE_ARCHIVE_EARLIEST_MONTH})`,
    );
  }
  if (to < from) {
    throw new Error(`--to ${to} is before --from ${from}`);
  }
  const unknownType = types.find((t) => !FIDE_LIST_TYPES.includes(t));
  if (unknownType) {
    throw new Error(`Unknown FIDE list type "${unknownType}"`);
  }

  const months = enumerateArchiveMonths(from, to);
  const result: BackfillFideHistoryResult = {
    monthsProcessed: 0,
    monthsSkipped: 0,
    inserted: 0,
  };

  if (options.dryRun) {
    for (const type of types) {
      log(`[FIDE Backfill] DRY RUN ${type}: ${months.length} month(s) ${from} → ${to}`);
      log(`[FIDE Backfill] DRY RUN ${type}: e.g. ${fideArchiveUrl(type, months[0])}`);
    }
    return result;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = new Client({ connectionString });
  await client.connect();
  let downloadedAnything = false;

  try {
    for (const type of types) {
      for (const month of months) {
        const observedAt = archiveMonthToDate(month);

        const existing = await client.query(
          `SELECT 1 FROM "RatingHistorySnapshot"
           WHERE "type" = $1::"RatingListType" AND "observedAt" = $2
           LIMIT 1`,
          [type, observedAt],
        );
        if ((existing.rowCount ?? 0) > 0) {
          result.monthsSkipped++;
          log(`[FIDE Backfill] ${type} ${month}: already present, skipping.`);
          continue;
        }

        if (downloadedAnything) await sleep(delayMs);
        downloadedAnything = true;

        const inserted = await backfillOneMonth(client, {
          type,
          month,
          observedAt,
          batchSize,
          log,
          fetchFn: options.fetchFn,
        });
        result.monthsProcessed++;
        result.inserted += inserted;
      }
    }
    log(
      `[FIDE Backfill] Done: processed=${result.monthsProcessed} ` +
        `skipped=${result.monthsSkipped} inserted=${result.inserted}`,
    );
    return result;
  } finally {
    await client.end().catch(() => {});
  }
}

async function backfillOneMonth(
  client: Client,
  args: {
    type: FideListType;
    month: string;
    observedAt: Date;
    batchSize: number;
    log: (line: string) => void;
    fetchFn?: typeof fetch;
  },
): Promise<number> {
  const { type, month, observedAt, batchSize, log } = args;
  const prefix = `[FIDE Backfill] ${type} ${month}:`;

  const url = fideArchiveUrl(type, month);
  log(`${prefix} downloading ${url}...`);
  let buffer: Buffer | null = await downloadWithRetry(url, {
    label: `${prefix} download`,
    fetchFn: args.fetchFn,
  });
  if (buffer.length > MAX_FIDE_UPLOAD_BYTES) {
    throw new Error(
      `${prefix} archive is ${(buffer.length / 1024 / 1024).toFixed(1)} MB — ` +
        `over the ${MAX_FIDE_UPLOAD_BYTES / 1024 / 1024} MB cap, refusing.`,
    );
  }
  log(`${prefix} downloaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB.`);

  const declaredPeriod = await sniffFideValidityPeriod(buffer);
  if (declaredPeriod && declaredPeriod !== month) {
    // Keyed by the REQUESTED month regardless — the skip check, resume logic,
    // and chronological ordering all depend on the deterministic grid.
    log(
      `${prefix} WARNING — file declares period ${declaredPeriod}, ` +
        `recording under requested month ${month}.`,
    );
  }

  const xmlPath = join(tmpdir(), `fide-backfill-${type}-${month}-${Date.now()}.xml`);
  await extractFideXmlToDisk(buffer, xmlPath);
  buffer = null; // free the zip + JSZip state before the parse (see fide-sync.ts)

  try {
    await analyzeCaptureSources(client, ["RatingHistorySnapshot"], prefix, log);

    await client.query("BEGIN");
    try {
      await client.query(
        `CREATE TEMPORARY TABLE "${TEMP_TABLE}"
           ("subjectKey" text NOT NULL, "rating" integer NOT NULL)
         ON COMMIT DROP`,
      );

      const copyStream = client.query(
        copyFrom(
          `COPY "${TEMP_TABLE}" ("subjectKey", "rating") FROM STDIN WITH (FORMAT csv, NULL '\\N')`,
        ),
      );

      let playerCount = 0;
      try {
        const parsed = await parseFideXmlStreamFromDisk(
          xmlPath,
          async (batch) => {
            let payload = "";
            for (const entry of batch) {
              if (!entry.fideId) continue;
              payload += `${encodeField(entry.fideId)},${entry.rating}\n`;
            }
            if (payload.length === 0) return;
            // events.once rejects if the stream errors while we wait — no hang.
            if (!copyStream.write(payload)) await once(copyStream, "drain");
          },
          { batchSize },
        );
        playerCount = parsed.playerCount;
        copyStream.end();
        await finished(copyStream);
      } catch (err) {
        copyStream.destroy(err instanceof Error ? err : new Error(String(err)));
        throw err;
      }

      if (playerCount === 0) {
        // An empty archive is a broken download, not an empty month — fail the
        // month so the rerun retries it instead of recording a bogus baseline.
        throw new Error(`${prefix} archive parsed to 0 players, refusing.`);
      }

      await client.query(`ANALYZE "${TEMP_TABLE}"`);
      const res = await client.query(INSERT_SQL, [type, observedAt, month]);
      await client.query("COMMIT");

      const inserted = res.rowCount ?? 0;
      log(`${prefix} ${playerCount} players parsed, ${inserted} changed snapshot(s).`);
      return inserted;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    }
  } finally {
    await rm(xmlPath, { force: true }).catch(() => {});
  }
}
