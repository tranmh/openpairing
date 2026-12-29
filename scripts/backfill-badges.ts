/**
 * Idempotent backfill: award the achievement badges of every CLAIMED player
 * profile (docs/plans/player-journey-bundle.md, D2). Badges are written when
 * a tournament reaches COMPLETED and when a profile is claimed; this covers
 * the profiles claimed, and the tournaments finished, before the badge
 * writer shipped. Each profile is reconciled (src/lib/badges/award.ts): the
 * earned badges are added, per-tournament badges no longer earned removed,
 * cumulative ones kept. Unclaimed people get nothing; no profile is created.
 *
 * Run with:
 *   npx tsx scripts/backfill-badges.ts --dry-run   # counts only, writes nothing
 *   npx tsx scripts/backfill-badges.ts             # apply
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { backfillBadges } from "@/lib/badges/backfill";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  const totals = await backfillBadges({
    dryRun,
    log: (line) => console.log(`[backfill-badges] ${line}`),
  });
  console.log(
    `[backfill-badges] ${dryRun ? "(dry run) " : ""}` +
      `profiles=${totals.profiles} awarded=${totals.awarded} revoked=${totals.revoked}`,
  );
}

main()
  .catch((err) => {
    console.error("[backfill-badges] failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
