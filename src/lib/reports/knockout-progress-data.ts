// src/lib/reports/knockout-progress-data.ts
//
// Loader of a bracket's progress table (follow-up F-C3): the dashboard report,
// the Excel export and the public crosstable page's progress view read it.
// Like the score tables' progress (`progress-data.ts`) it folds the COMPLETED
// rounds (up to `upToRound`), and it ranks by the bracket exactly as the
// standings do (`loadBracketRanks`, the arbiter standings' ranks) as of the
// same round.
import type { StagePairingSystem } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { individualBracketRounds, teamBracketRounds } from "@/lib/knockout/bracket-ranking";
import { loadBracketRanks } from "@/lib/standings/bracket-ranks";
import { loadPublicBracketMatches } from "@/lib/league/held-results";
import { isTeamSystem } from "@/lib/tournament-types";
import {
  buildKnockoutProgressTable,
  type KnockoutProgressRoundInput,
  type KnockoutProgressTable,
} from "./knockout-progress";

export interface KnockoutProgressLoadOptions {
  /** A stage of a pipeline: its rounds only. Absent: the whole (single-stage) tournament. */
  stageId?: string;
  /** Fold only completed rounds up to (and incl.) this round number. */
  upToRound?: number;
  /**
   * The public crosstable page (team leagues, Phase 6 item 7): a team match
   * whose captain report the division holds back is open — no result, no
   * winner — in its cells and in the ranks. The dashboard report and the
   * Excel export leave it unset.
   */
  publicView?: boolean;
}

const ROUND_SELECT = {
  roundNumber: true,
  koBracketType: true,
  koRoundIndex: true,
  koTiebreakStage: true,
  koParentRoundNumber: true,
  koManualResolutions: true,
} as const;

/**
 * The progress table of a KNOCKOUT / KNOCKOUT_TEAM tournament, or of a
 * KNOCKOUT / KNOCKOUT_TEAM / PLACEMENT_BRACKET stage (`system` = the stage's
 * pairing system, or the tournament's type).
 */
export async function loadKnockoutProgressTable(
  tournamentId: string,
  system: StagePairingSystem | string,
  opts: KnockoutProgressLoadOptions = {},
): Promise<KnockoutProgressTable> {
  const team = isTeamSystem(system);
  const where = {
    tournamentId,
    status: "COMPLETED" as const,
    ...(opts.stageId ? { stageId: opts.stageId } : {}),
    ...(opts.upToRound !== undefined ? { roundNumber: { lte: opts.upToRound } } : {}),
  };

  const [tournament, rounds, entrants] = await Promise.all([
    db.tournament.findUnique({
      where: { id: tournamentId },
      select: { koTotalRounds: true, koBracketFormat: true },
    }),
    team
      ? db.round
          .findMany({
            where,
            orderBy: { roundNumber: "asc" },
            select: {
              ...ROUND_SELECT,
              teamPairings: {
                select: {
                  koBracketSlot: true,
                  koMatchNumber: true,
                  gameWeight: true,
                  homeTeamId: true,
                  awayTeamId: true,
                  homeScore: true,
                  awayScore: true,
                  // Read only for a public view (no change to the dashboard's query).
                  ...(opts.publicView ? { reportStatus: true as const } : {}),
                  boardPairings: { select: { result: true } },
                },
              },
            },
          })
          // No extra tick unless public: the dashboard's query order stays as it was.
          .then((rows) =>
            opts.publicView
              ? loadPublicBracketMatches(tournamentId, rows).then((shown) => teamBracketRounds(shown) as KnockoutProgressRoundInput[])
              : (teamBracketRounds(rows) as KnockoutProgressRoundInput[]),
          )
      : db.round
          .findMany({
            where,
            orderBy: { roundNumber: "asc" },
            select: {
              ...ROUND_SELECT,
              pairings: {
                select: {
                  koBracketSlot: true,
                  koMatchNumber: true,
                  gameWeight: true,
                  whitePlayerId: true,
                  blackPlayerId: true,
                  result: true,
                },
                orderBy: { koMatchNumber: "asc" },
              },
            },
          })
          .then((rows) =>
            individualBracketRounds(rows).map((round, i) => ({
              ...round,
              // The ranking's games plus each game's result (colour, forfeit).
              games: round.games.map((g, j) => ({ ...g, result: rows[i].pairings[j].result })),
            })),
          ),
    team
      ? db.team.findMany({
          where: { tournamentId },
          orderBy: { startingRank: "asc" },
          select: { id: true, name: true, active: true },
        })
      : db.player.findMany({
          where: { tournamentId },
          orderBy: { startingRank: "asc" },
          select: { id: true, name: true, active: true },
        }),
  ]);

  const lastRound = rounds.length > 0 ? Math.max(...rounds.map((r) => r.roundNumber)) : null;
  const ranks =
    lastRound === null
      ? null
      : await loadBracketRanks(tournamentId, system, {
          stageId: opts.stageId,
          upToRound: lastRound,
          ...(opts.publicView ? { publicView: true } : {}),
        });

  return buildKnockoutProgressTable({
    entrants: entrants.map((e) => ({ id: e.id, name: e.name, ...(e.active === false ? { withdrawn: true } : {}) })),
    rounds,
    ranks: ranks ?? new Map(),
    team,
    // A stage's bracket depth is its own: derived from its rounds.
    koTotalRounds: opts.stageId ? null : (tournament?.koTotalRounds ?? null),
    doubleElimination: !opts.stageId && tournament?.koBracketFormat === "DOUBLE_ELIMINATION",
  });
}
