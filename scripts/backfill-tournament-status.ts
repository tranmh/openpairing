/**
 * Idempotent backfill: flip every non-knockout Tournament whose scheduled
 * rounds are ALL completed to status COMPLETED (and revert a stale COMPLETED to
 * IN_PROGRESS when a round is no longer complete). Mirrors the automatic
 * transition that now runs on round completion — this fixes tournaments that
 * finished BEFORE that logic shipped (e.g. a live event stuck on "Laufend").
 *
 * Knockout formats are skipped (they manage their own completion).
 *
 * Run with:
 *   npx tsx scripts/backfill-tournament-status.ts --dry-run   # preview only
 *   npx tsx scripts/backfill-tournament-status.ts             # apply
 */
import "dotenv/config";
import { db } from "@/lib/db";
import {
  decideTournamentStatus,
  syncTournamentStatus,
  type TournamentStatus,
} from "@/lib/tournament-status";

const KNOCKOUT_TYPES = new Set(["KNOCKOUT", "KNOCKOUT_TEAM"]);
const dryRun = process.argv.includes("--dry-run");

async function main() {
  const tournaments = await db.tournament.findMany({
    select: { id: true, name: true, type: true, status: true, rounds: true },
    orderBy: { createdAt: "asc" },
  });

  let processed = 0;
  let changed = 0;
  let skippedKo = 0;

  for (const t of tournaments) {
    processed += 1;
    if (KNOCKOUT_TYPES.has(t.type)) {
      skippedKo += 1;
      continue;
    }

    const completedRounds = await db.round.count({
      where: { tournamentId: t.id, status: "COMPLETED" },
    });
    const next = decideTournamentStatus({
      currentStatus: t.status as TournamentStatus,
      totalRounds: t.rounds,
      completedRounds,
    });
    if (next === t.status) continue;

    changed += 1;
    console.log(
      `[backfill-tournament-status] ${dryRun ? "WOULD CHANGE" : "CHANGING"} ` +
        `"${t.name}" (${t.id}): ${t.status} -> ${next} ` +
        `(${completedRounds}/${t.rounds} rounds complete)`,
    );
    if (!dryRun) {
      await syncTournamentStatus(t.id);
    }
  }

  console.log(
    `[backfill-tournament-status] ${dryRun ? "(dry run) " : ""}` +
      `processed=${processed} changed=${changed} skippedKnockout=${skippedKo}`,
  );
}

main()
  .catch((err) => {
    console.error("[backfill-tournament-status] failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
