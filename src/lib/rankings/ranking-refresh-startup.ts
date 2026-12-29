import { db } from "@/lib/db";
import type { GameResult } from "@/generated/prisma/client";
import { runJob } from "@/lib/jobs/runner";

/** Over-the-board results the underrated-player detector aggregates. */
const PLAYED_RESULTS: GameResult[] = ["WHITE_WIN", "BLACK_WIN", "DRAW"];

/**
 * Cheap EXISTS: is there at least one over-the-board game (individual or team)
 * for the perf-gap self-heal to aggregate? Rides the game tables' PKs; used only
 * as the "don't rebuild an empty DB every restart" precondition.
 */
async function hasPlayedGame(): Promise<boolean> {
  const [individualGame, teamGame] = await Promise.all([
    db.pairing.findFirst({
      where: { result: { in: PLAYED_RESULTS } },
      select: { id: true },
    }),
    db.boardPairing.findFirst({
      where: { result: { in: PLAYED_RESULTS } },
      select: { id: true },
    }),
  ]);
  return Boolean(individualGame || teamGame);
}

/**
 * One-shot startup catch-up for the materialized ranking directory — the
 * RankingEntry twin of clubRefreshCatchupIfNeeded (see club-refresh-startup.ts
 * for the full rationale). Rebuilds when the directory is empty while
 * fully-imported rating data exists, so a normal restart is a two-query no-op.
 *
 * It ALSO self-heals a "schema-extension" deploy: a migration that adds derived
 * columns (e.g. the age-adjusted score) leaves them NULL on an already-populated
 * directory, and the plain empty-directory guard would never repopulate them —
 * the columns stayed empty on production until this catch-up was taught to
 * notice. So when the directory is non-empty but the age-adjusted columns are
 * entirely NULL *and* the data that should produce them exists (active rows with
 * both a rating and a birth year), we rebuild once. That precondition keeps a
 * genuinely score-less database (no birth years) from rebuilding every restart;
 * on a real list the first rebuild populates the columns and later restarts skip.
 *
 * Records a RANKING_REFRESH JobRun and runs under the rating-list sync lock.
 * Never throws.
 */
export async function rankingRefreshCatchupIfNeeded(): Promise<void> {
  try {
    const entryCount = await db.rankingEntry.count();

    // A schema-extension deploy leaves the age-adjusted columns NULL on an
    // already-populated directory. Detect that only when rebuildable data
    // exists, so a birth-year-less DB doesn't loop.
    let staleSchema = false;
    if (entryCount > 0) {
      const anyAgeAdjusted = await db.rankingEntry.count({
        where: {
          OR: [
            { dwzAgeAdjusted: { not: null } },
            { fideStdAgeAdjusted: { not: null } },
          ],
        },
      });
      if (anyAgeAdjusted === 0) {
        const rebuildable = await db.rankingEntry.findFirst({
          where: {
            active: true,
            birthYear: { not: null },
            OR: [{ dwz: { not: null } }, { fideStd: { not: null } }],
          },
          select: { id: true },
        });
        staleSchema = !!rebuildable;
      }
      if (!staleSchema) {
        // Same schema-extension trap for the underrated-player detector: the
        // perf-gap columns are NULL on an already-built directory until the
        // first rebuild that reads game data. Rebuild once when perfGameCount
        // is entirely NULL AND at least one over-the-board game exists to
        // aggregate; the game-exists precondition keeps a games-less install
        // from rebuilding every restart (same guard shape as the birth-year
        // one above). Residual: if games exist but none link to a keyed person,
        // the rebuild leaves the columns NULL and this can re-fire — expected
        // rare (DSB rows carry pkz/fideId) and self-limits once any link forms.
        const anyPerfGap = await db.rankingEntry.count({
          where: { perfGameCount: { not: null } },
        });
        if (anyPerfGap === 0 && (await hasPlayedGame())) {
          staleSchema = true;
        }
      }
      if (!staleSchema) {
        // Age-adjusted + perf-gap columns are fine, but a schema-extension
        // deploy can still leave the club talent-pipeline aggregates
        // unpopulated (Club.talentComputedAt NULL on every club). Repair those
        // directly from the already-populated RankingEntry — no full rebuild
        // needed — then stop.
        await talentCatchupIfNeeded();
        console.log(
          "[Ranking Refresh] Directory already populated, skipping startup catch-up.",
        );
        return;
      }
    }

    // Only fully-imported lists count as "data present" — an in-progress
    // import carries the playerCount=0 sentinel.
    const hasData = await db.ratingListEntry.findFirst({
      where: { ratingList: { playerCount: { gt: 0 } } },
      select: { id: true },
    });
    if (!hasData) {
      console.log(
        "[Ranking Refresh] No imported rating-list data yet, skipping startup catch-up.",
      );
      return;
    }

    console.log(
      staleSchema
        ? "[Ranking Refresh] Derived columns unpopulated (schema-extension deploy: age-adjusted or perf-gap); running startup catch-up..."
        : "[Ranking Refresh] Directory empty but rating data present; running startup catch-up...",
    );
    await runJob({
      kind: "RANKING_REFRESH",
      trigger: "CRON",
      work: async (log) => {
        const { withRatingListSyncLock } = await import(
          "@/lib/rating-lists/sync-lock"
        );
        const { refreshRankings } = await import("./refresh-rankings");
        const r = await withRatingListSyncLock(
          "Ranking Refresh (startup)",
          log,
          () => refreshRankings(),
        );
        log(
          `[Ranking Refresh] Done: persons=${r.personCount} dwz=${r.dwzCount} ` +
            `fideOnly=${r.fideOnlyCount} active=${r.activeCount} region=${r.regionMatchedCount} ` +
            `percentile=${r.percentileCount} delta12m=${r.deltaCount} perfGap=${r.perfGapCount}`,
        );
        return {
          metadata: {
            personCount: r.personCount,
            dwzCount: r.dwzCount,
            fideOnlyCount: r.fideOnlyCount,
            activeCount: r.activeCount,
            regionMatchedCount: r.regionMatchedCount,
            percentileCount: r.percentileCount,
            deltaCount: r.deltaCount,
            perfGapCount: r.perfGapCount,
          },
        };
      },
    });
  } catch (error) {
    console.error("[Ranking Refresh] startup catch-up failed:", error);
  }
}

/**
 * Club talent-pipeline self-heal: a schema-extension deploy that adds the
 * Nachwuchsschmiede-Index columns leaves them unpopulated on an already-built
 * directory. When every club with members still carries a NULL
 * `talentComputedAt` — and an active ranked club member exists to aggregate —
 * run the talent pass once directly (no full RankingEntry rebuild). The
 * member-exists precondition keeps a directory with no clubbed players from
 * re-running the pass every restart.
 */
async function talentCatchupIfNeeded(): Promise<void> {
  const clubsWithMembers = await db.club.count({
    where: { memberCount: { gt: 0 } },
  });
  if (clubsWithMembers === 0) return;

  const alreadyComputed = await db.club.count({
    where: { memberCount: { gt: 0 }, talentComputedAt: { not: null } },
  });
  if (alreadyComputed > 0) return;

  const hasClubMember = await db.rankingEntry.findFirst({
    where: { active: true, clubSlug: { not: null } },
    select: { id: true },
  });
  if (!hasClubMember) return;

  console.log(
    "[Ranking Refresh] Club talent-pipeline columns unpopulated (schema-extension deploy); running talent pass...",
  );
  await runJob({
    kind: "RANKING_REFRESH",
    trigger: "CRON",
    work: async (log) => {
      const { withRatingListSyncLock } = await import(
        "@/lib/rating-lists/sync-lock"
      );
      const { updateClubTalentAggregates } = await import(
        "@/lib/clubs/refresh-club-talent"
      );
      const r = await withRatingListSyncLock(
        "Club Talent Pipeline (startup)",
        log,
        () => updateClubTalentAggregates(),
      );
      log(
        `[Ranking Refresh] Club talent pass done: updated=${r.updatedCount} reset=${r.resetCount}`,
      );
      return {
        metadata: {
          clubTalentUpdated: r.updatedCount,
          clubTalentReset: r.resetCount,
        },
      };
    },
  });
}
