/**
 * The bracket ranking on a score-table surface (follow-up F-A8): the public
 * `standings.json`, the kiosk standings snapshot and the public standings page
 * of a single-stage knockout print the rows of the score table (names,
 * ratings, points), but a knockout is ranked by its bracket — the winner of a
 * tied match, a player with a bye, the champion with fewer points than the
 * runner-up. `loadBracketRanks` reads the ranks the arbiter standings show
 * (`calculateKoStandings` / `calculateTeamKoStandings`, `bracket-ranking.ts`;
 * a placement stage of a pipeline: its engine), `rankRowsByBracket` puts them
 * on the rows.
 *
 * KNOCKOUT (single elimination, both double-elimination grand-final modes),
 * KNOCKOUT_TEAM, and a KNOCKOUT / KNOCKOUT_TEAM / PLACEMENT_BRACKET stage of a
 * pipeline. Every other system keeps its score ranking (`null`).
 */
import type { StagePairingSystem } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { calculateKoStandings, calculateTeamKoStandings } from "@/lib/knockout/ko-calculator";
import { loadStageContext } from "@/lib/stages/active-stage";
import { getStageEngine } from "@/lib/stages/registry";
import { isBracketSystem, isKnockoutSystem, isTeamSystem } from "@/lib/tournament-types";

export async function loadBracketRanks(
  tournamentId: string,
  system: StagePairingSystem | string,
  /**
   * `publicView`: a public surface (the public standings page, the kiosk
   * standings, the public crosstable's progress table) — a team match whose
   * captain report the division holds back has no winner yet (team leagues,
   * Phase 6 item 7). The dashboard leaves it unset.
   */
  options: { stageId?: string; upToRound?: number; publicView?: boolean } = {},
): Promise<Map<string, number> | null> {
  if (!isBracketSystem(system)) return null;
  if (isKnockoutSystem(system)) {
    const standings = isTeamSystem(system)
      ? await calculateTeamKoStandings(tournamentId, options)
      : await calculateKoStandings(tournamentId, options);
    return new Map(standings.entries.map((e) => [e.playerId, e.rank]));
  }
  // A placement bracket exists only as a stage of a pipeline.
  if (!options.stageId) return null;
  const [tournament, stage] = await Promise.all([
    db.tournament.findUnique({ where: { id: tournamentId } }),
    db.stage.findUnique({ where: { id: options.stageId } }),
  ]);
  if (!tournament || !stage) return null;
  const ctx = await loadStageContext(tournament, stage);
  const ranking = await getStageEngine(stage.pairingSystem).rankStage(options.publicView ? { ...ctx, publicView: true } : ctx);
  // Not `slotEntrantId` (stages/slot-entrant.ts): the team id wins here and an entry
  // with neither id is keyed `undefined`, not `null`.
  // Difference to verify (entropy round 2): the reverse precedence of every other
  // coalescing site (`playerId ?? teamId`).
  // eslint-disable-next-line stage-scope/no-hand-written-slot-entrant -- reversed precedence and an `undefined` key, pinned by slot-entrant-id-characterization.test.ts
  return new Map(ranking.map((e) => [(e.teamId ?? e.playerId)!, e.rank]));
}

/**
 * The rows ranked and ordered by the bracket: a row the bracket does not
 * know (an entrant who never played it) goes last, behind every ranked one.
 * Rows of one rank keep their order (the score table's).
 */
export function rankRowsByBracket<R extends { rank: number }>(
  rows: readonly R[],
  idOf: (row: R) => string,
  ranks: ReadonlyMap<string, number>,
): R[] {
  // Behind every ranked row: the count of ranked rows, or the worst rank they
  // hold when the bracket's ranks leave a gap on this table (only some of the
  // bracket's entrants are rows here).
  let ranked = 0;
  let worst = 0;
  for (const row of rows) {
    const rank = ranks.get(idOf(row));
    if (rank === undefined) continue;
    ranked += 1;
    worst = Math.max(worst, rank);
  }
  const after = Math.max(ranked, worst);
  return rows
    .map((row) => ({ ...row, rank: ranks.get(idOf(row)) ?? after + 1 }))
    .sort((a, b) => a.rank - b.rank);
}

/**
 * A score table (`loadScoreStandings`: individual rows by `playerId`, team
 * rows by `teamId`) with its rows ranked and ordered by the bracket
 * (follow-up F-B6: the reports page's standings, two-column standings and
 * crosstable, their Excel twins, the public crosstable). Every other system
 * gets the table itself back, without a query.
 */
export async function rankStandingsByBracket<
  S extends { rows: readonly ({ rank: number } & ({ playerId: string } | { teamId: string }))[] },
>(
  standings: S,
  tournamentId: string,
  system: StagePairingSystem | string,
  options: { stageId?: string; upToRound?: number } = {},
): Promise<S> {
  const ranks = await loadBracketRanks(tournamentId, system, options);
  if (!ranks) return standings;
  const team = isTeamSystem(system);
  const rows = rankRowsByBracket(
    standings.rows,
    (row) => (team ? (row as { teamId: string }).teamId : (row as { playerId: string }).playerId),
    ranks,
  );
  return { ...standings, rows };
}
