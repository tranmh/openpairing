/**
 * The rank column (086-089) of a TRF export's `001` lines.
 *
 * TRF16 (FIDE C.04 Annex 2) defines it as the player's rank; Swiss-Manager and
 * SwissChess write the place in the standings after the rounds in the file
 * (the final place once the tournament is over). The export used to write the
 * starting number there (Altbach FINDING-02). The ranks come from the same
 * standings the app shows for the exported scope: the standings GET of a
 * single-stage tournament (`loadClassicStandings`, completed rounds only — the
 * TRF holds the completed rounds too), or the exported stage's standings
 * (`loadStageStandings`) for one stage of a pipeline.
 */
import type { TournamentType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { loadClassicStandings } from "@/lib/standings/classic-standings";
import { loadStageStandings } from "@/lib/stages/standings";

/** playerId → rank in the standings of the exported scope. */
export type TrfRanks = ReadonlyMap<string, number>;

/** Ranks of standings rows, skipping rows without a player (team rows). */
function ranksOf(rows: readonly { rank: number }[]): Map<string, number> {
  const ranks = new Map<string, number>();
  for (const row of rows) {
    const playerId = "playerId" in row ? row.playerId : undefined;
    if (typeof playerId === "string" && playerId) ranks.set(playerId, row.rank);
  }
  return ranks;
}

/**
 * The standings ranks of the exported scope: the whole tournament when
 * `stageId` is null, else that stage of a pipeline (a grouped stage ranks
 * within each group, as its standings do). Players the standings do not list
 * are placed after the listed ones by the builder (`assignTrfRanks`).
 */
export async function loadTrfRanks(
  tournamentId: string,
  type: TournamentType,
  stageId: string | null,
): Promise<TrfRanks> {
  if (!stageId) {
    const classic = await loadClassicStandings(tournamentId, type);
    return classic.category === "individual" ? ranksOf(classic.standings.rows) : new Map();
  }
  const [tournament, stage] = await Promise.all([
    db.tournament.findUnique({ where: { id: tournamentId } }),
    db.stage.findUnique({ where: { id: stageId } }),
  ]);
  if (!tournament || !stage) return new Map();
  const standings = await loadStageStandings(tournament, stage);
  if (standings.variant === "grouped") {
    return ranksOf(
      standings.groups.flatMap((group): readonly { rank: number }[] =>
        "rows" in group.standings ? group.standings.rows : [],
      ),
    );
  }
  if (standings.variant === "score" && "rows" in standings.standings) {
    return ranksOf(standings.standings.rows);
  }
  return new Map();
}
