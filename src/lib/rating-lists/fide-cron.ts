import { Cron } from "croner";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { runJob } from "@/lib/jobs/runner";
import { FIDE_LIST_TYPES, type FideListType } from "./constants";

let jobs: Cron[] | null = null;

/**
 * Per-type cron schedules, staggered an hour apart on day-2 of each month
 * (Europe/Berlin). The DWZ cron runs at 03:00 every morning — see
 * dwz-cron.ts. Sequencing on day-2:
 *
 *   03:00 DWZ (daily; on no-change days just a download + hash check)
 *   04:00 FIDE_STANDARD
 *   05:00 FIDE_RAPID
 *   06:00 FIDE_BLITZ
 *
 * Each FIDE import takes ~2 min when the list is fresh, so an hour between
 * types is generous headroom even with the process-local sync lock queueing
 * concurrent calls.
 */
const FIDE_CRON_SCHEDULES: Record<FideListType, string> = {
  FIDE_STANDARD: "0 4 2 * *",
  FIDE_RAPID: "0 5 2 * *",
  FIDE_BLITZ: "0 6 2 * *",
};

const STALE_THRESHOLD_MS = 35 * 24 * 60 * 60 * 1000; // 35 days; FIDE is monthly

/**
 * Wrapper that records the run as a JobRun and calls notifyAdmin on failure.
 * Used by both the cron tick and the startup catch-up sync.
 */
async function runFideSyncAsCron(
  type: FideListType,
  fingerprintKey: string,
  contextSource: string,
) {
  try {
    await runJob({
      kind: "FIDE_SYNC",
      trigger: "CRON",
      work: async (log) => {
        const { syncFideRatingList } = await import("./fide-sync");
        const result = await syncFideRatingList(type, log);
        return {
          metadata: {
            fideListType: type,
            playerCount: result.playerCount,
            validityPeriod: result.validityPeriod,
            skipped: result.skipped,
          },
        };
      },
    });
  } catch (error) {
    console.error(`[FIDE Sync ${type}] Cron failed:`, error);
    void notifyAdmin({
      category: "IMPORT_FAILED",
      fingerprintKey,
      subject: `[OpenPairing] FIDE ${type} rating list sync failed`,
      error,
      context: { source: contextSource, fideListType: type },
    });
  }
}

/**
 * Parse FIDE_SYNC_TYPES env into the list of FideListType values to sync.
 * Default is all three FIDE lists (Standard + Rapid + Blitz). Set this env
 * explicitly to a subset (e.g. "STANDARD") on bandwidth-constrained
 * deployments that don't need Rapid/Blitz coverage. The FIDE_SYNC_ENABLED
 * opt-out still wins over this default.
 *
 * Accepts either short ("STANDARD,RAPID") or long ("FIDE_STANDARD") tokens.
 */
export function parseFideSyncTypes(raw: string | undefined): FideListType[] {
  if (!raw || raw.trim() === "") return [...FIDE_LIST_TYPES];

  const tokens = raw
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);

  const seen = new Set<FideListType>();
  for (const token of tokens) {
    const candidate = (token.startsWith("FIDE_") ? token : `FIDE_${token}`) as FideListType;
    if (!FIDE_LIST_TYPES.includes(candidate)) {
      throw new Error(
        `Invalid FIDE_SYNC_TYPES value: "${token}" (expected one of ${FIDE_LIST_TYPES.join(", ")})`,
      );
    }
    seen.add(candidate);
  }
  return [...seen];
}

/**
 * Check whether a FIDE sync is needed on startup for the given list type.
 * Returns true if no list of that type exists, or the latest import is at
 * least STALE_THRESHOLD_MS old. FIDE publishes monthly, so 35 days is the
 * "we missed at least one publication" threshold.
 */
export async function shouldFideSyncOnStartup(
  type: FideListType,
): Promise<boolean> {
  const latest = await db.ratingList.findFirst({
    where: { type },
    orderBy: { importedAt: "desc" },
    select: { importedAt: true },
  });
  if (!latest) return true;
  const age = Date.now() - latest.importedAt.getTime();
  return age >= STALE_THRESHOLD_MS;
}

/**
 * Start the monthly FIDE sync cron jobs.
 *
 * One Cron entry per enabled list type, staggered an hour apart on day-2
 * of each month (Europe/Berlin) per FIDE_CRON_SCHEDULES. FIDE publishes
 * lists on the 1st of each month; day-2 gives a buffer in case the upstream
 * is late.
 *
 * Splitting per type (vs the previous single-tick loop) means each import
 * gets its own cron entry, its own logged "scheduled at" time, and its own
 * window — so an unexpectedly slow run never delays the next type. On the
 * day-2 overlap with the (daily) DWZ run, the queue helper serializes them.
 *
 * On first startup, triggers an immediate sync if any enabled list type is
 * missing or stale (older than 35 days).
 */
export function startFideSyncCron(): void {
  if (jobs) return; // Already started (dev hot-reload protection)

  const types = parseFideSyncTypes(process.env.FIDE_SYNC_TYPES);

  jobs = types.map((type) =>
    new Cron(
      FIDE_CRON_SCHEDULES[type],
      { timezone: "Europe/Berlin" },
      () => runFideSyncAsCron(type, `fide-sync-cron-${type}`, "fide-cron"),
    ),
  );

  for (const type of types) {
    console.log(
      `[FIDE Sync ${type}] Cron scheduled: '${FIDE_CRON_SCHEDULES[type]}' Europe/Berlin`,
    );
  }

  void initialSyncIfNeeded(types);
}

async function initialSyncIfNeeded(types: FideListType[]): Promise<void> {
  for (const type of types) {
    const needed = await shouldFideSyncOnStartup(type).catch(() => false);
    if (!needed) {
      console.log(`[FIDE Sync ${type}] Data is fresh, skipping startup sync.`);
      continue;
    }
    console.log(`[FIDE Sync ${type}] Data is missing or stale, running sync...`);
    await runFideSyncAsCron(type, `fide-sync-startup-${type}`, "fide-startup");
  }
}
