/**
 * The games `upsets.ts` reads: every paired round of the tournament, the
 * single games of encounters and the boards of team matches included. Reads
 * through `db`. `publicView`: a team result the director holds back is left out.
 */
import { db } from "@/lib/db";
import { expandEncounter } from "@/lib/encounter/single-games";
import { buildKoRoundLabel, doubleElimLabels } from "@/lib/knockout";
import type { KoTranslator } from "@/lib/knockout/ranking";
import { publicBoardsOf } from "@/lib/league/held-results";
import { upsetsOf, type Upset, type UpsetGame } from "./upsets";

const PLAYER = {
  select: {
    id: true,
    name: true,
    ratingNational: true,
    ratingInternational: true,
    ratingNationalAtStart: true,
    ratingInternationalAtStart: true,
  },
} as const;

/** `t`: the texts of `knockout`, for the names of a bracket's rounds. */
export async function loadUpsets(tournamentId: string, t: KoTranslator, { publicView = false } = {}): Promise<Upset[]> {
  const DECIDED = { in: ["WHITE_WIN", "BLACK_WIN"] as ("WHITE_WIN" | "BLACK_WIN")[] };
  const [tournament, rounds] = await Promise.all([
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { sortingDisplay: true, koTotalRounds: true, koBracketFormat: true } }),
    db.round.findMany({
      where: { tournamentId, status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        koBracketType: true,
        koRoundIndex: true,
        koTiebreakStage: true,
        pairings: {
          // An encounter keeps its games beside the row's own result.
          where: { blackPlayerId: { not: null } },
          select: { id: true, boardNumber: true, result: true, encounterResults: true, whitePlayerId: true, blackPlayerId: true, whitePlayer: PLAYER, blackPlayer: PLAYER },
        },
        teamPairings: {
          select: {
            reportStatus: true,
            boardPairings: { where: { result: DECIDED }, select: { id: true, boardNumber: true, result: true, whitePlayer: PLAYER, blackPlayer: PLAYER } },
          },
        },
      },
    }),
  ]);

  const boards = rounds.flatMap((r) => r.teamPairings.flatMap((m) => m.boardPairings.map((b) => ({ ...b, roundNumber: r.roundNumber, status: m.reportStatus }))));
  const shown = publicView ? await publicBoardsOf(tournamentId, boards, (b) => b.status) : boards;
  const label = new Map(
    rounds.map((r) => [r.roundNumber, r.koBracketType ? buildKoRoundLabel(r, tournament.koTotalRounds ?? (r.koRoundIndex ?? 0) + 1, t, doubleElimLabels(tournament)) : String(r.roundNumber)]),
  );
  const games: UpsetGame[] = [
    ...rounds.flatMap((r) =>
      r.pairings.flatMap((p) =>
        expandEncounter(p).map((g, i) => ({
          id: `${p.id}-${i}`,
          roundNumber: r.roundNumber,
          round: label.get(r.roundNumber)!,
          board: p.boardNumber,
          result: g.result,
          white: g.whitePlayer,
          black: g.blackPlayer,
        })),
      ),
    ),
    ...shown.map((b) => ({ id: b.id, roundNumber: b.roundNumber, round: label.get(b.roundNumber)!, board: b.boardNumber, result: b.result, white: b.whitePlayer, black: b.blackPlayer })),
  ];
  return upsetsOf(games, tournament.sortingDisplay.startsWith("INT") ? "ELO" : "DWZ");
}
