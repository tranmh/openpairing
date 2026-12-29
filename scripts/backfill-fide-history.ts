/**
 * One-shot FIDE historical rating backfill —
 * docs/plans/fide-historical-rating-backfill.md.
 *
 * Downloads FIDE's archived monthly rating lists (Aug 2012 →) and flattens
 * them into RatingHistorySnapshot, so rating charts / percentiles / milestones
 * reach back 14 years instead of starting at this deployment's first sync.
 * Creates NO RatingList rows — the live list tournaments rate against is
 * untouched.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────
 *   npx tsx scripts/backfill-fide-history.ts [options]
 *
 *   --types=A,B          subset of FIDE_STANDARD,FIDE_RAPID,FIDE_BLITZ
 *                        (default: all three)
 *   --from=YYYY-MM       first month (default 2012-08, the archive start)
 *   --to=YYYY-MM         last month, inclusive (default: previous month)
 *   --delay-ms=N         pause between downloads (default 2000)
 *   --batch-size=N       parser rows per COPY write (default 5000)
 *   --dry-run            print the planned grid, touch nothing
 *   --rebuild-derived    afterwards rebuild PercentileSnapshot (recompute)
 *                        + MilestoneCrossing from the extended history
 *   --rebuild-derived-only  skip the backfill, only rebuild derived tables
 *
 * Idempotent + resumable: months whose snapshots already exist are skipped
 * before any download; each month commits atomically — rerun after a crash
 * and it resumes at the failed month.
 *
 * If FIDE blocks the server IP (docs/plans/fide-elo-import.md), run from a
 * non-blocked machine against the production DATABASE_URL, set HTTPS_PROXY,
 * or point FIDE_ARCHIVE_BASE_URL at a mirror.
 */
import "dotenv/config";
import { backfillFideHistory } from "@/lib/rating-lists/backfill-fide-history";
import { FIDE_LIST_TYPES, type FideListType } from "@/lib/rating-lists/constants";
import { withRatingListSyncLock } from "@/lib/rating-lists/sync-lock";
import { backfillMilestoneCrossings } from "@/lib/rankings/backfill-milestone-crossings";
import { backfillPercentileSnapshots } from "@/lib/rankings/backfill-percentile-snapshots";

interface CliOptions {
  types?: FideListType[];
  from?: string;
  to?: string;
  delayMs?: number;
  batchSize?: number;
  dryRun: boolean;
  rebuildDerived: boolean;
  rebuildDerivedOnly: boolean;
}

function usage(): never {
  console.error(
    "Usage: npx tsx scripts/backfill-fide-history.ts " +
      "[--types=FIDE_STANDARD,FIDE_RAPID,FIDE_BLITZ] [--from=YYYY-MM] [--to=YYYY-MM] " +
      "[--delay-ms=N] [--batch-size=N] [--dry-run] [--rebuild-derived] [--rebuild-derived-only]",
  );
  process.exit(1);
}

function parsePositiveInt(value: string, flag: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) {
    console.error(`${flag} must be a non-negative integer, got "${value}"`);
    usage();
  }
  return n;
}

function parseCli(argv: string[]): CliOptions {
  const opts: CliOptions = {
    dryRun: false,
    rebuildDerived: false,
    rebuildDerivedOnly: false,
  };
  for (const arg of argv) {
    const [flag, value] = arg.includes("=")
      ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
      : [arg, ""];
    switch (flag) {
      case "--types": {
        const types = value.split(",").filter(Boolean) as FideListType[];
        const bad = types.find((t) => !FIDE_LIST_TYPES.includes(t));
        if (bad || types.length === 0) {
          console.error(`--types: unknown type "${bad ?? ""}" (valid: ${FIDE_LIST_TYPES.join(",")})`);
          usage();
        }
        opts.types = types;
        break;
      }
      case "--from":
        opts.from = value;
        break;
      case "--to":
        opts.to = value;
        break;
      case "--delay-ms":
        opts.delayMs = parsePositiveInt(value, "--delay-ms");
        break;
      case "--batch-size":
        opts.batchSize = parsePositiveInt(value, "--batch-size");
        break;
      case "--dry-run":
        opts.dryRun = true;
        break;
      case "--rebuild-derived":
        opts.rebuildDerived = true;
        break;
      case "--rebuild-derived-only":
        opts.rebuildDerivedOnly = true;
        break;
      default:
        console.error(`Unknown argument: ${arg}`);
        usage();
    }
  }
  return opts;
}

async function rebuildDerived(): Promise<void> {
  // recompute: the backfill extends history UNDERNEATH existing percentile
  // rows, so the whole changed-only chain must be rebuilt oldest-first —
  // exactly the scenario the option was added for (Portal64 legacy import).
  await backfillPercentileSnapshots(console.log, { recompute: true });
  await backfillMilestoneCrossings(console.log);
}

async function main(): Promise<void> {
  const opts = parseCli(process.argv.slice(2));

  if (opts.dryRun) {
    await backfillFideHistory({ ...opts, dryRun: true });
    return;
  }

  await withRatingListSyncLock("FIDE History Backfill", console.log, async () => {
    if (!opts.rebuildDerivedOnly) {
      await backfillFideHistory({
        types: opts.types,
        from: opts.from,
        to: opts.to,
        delayMs: opts.delayMs,
        batchSize: opts.batchSize,
      });
    }
    if (opts.rebuildDerived || opts.rebuildDerivedOnly) {
      await rebuildDerived();
    }
  });
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
