// src/lib/dwz/rated-games.ts
//
// The games a DWZ evaluation reads, loaded once for two consumers:
//   - the DWZ XML export (GET /api/tournaments/[id]/export/dwz), which sends
//     them to the DSB;
//   - the official DWZ evaluation report (src/lib/dwz/official/load.ts).
//
// One continuous game list in real play order, across every stage of a
// pipeline (docs/plans/multi-stage-pipeline.md §Exports). Two properties make
// this correct without any stage bookkeeping:
//
//  - rounds are iterated by ascending GLOBAL round number, which is continuous
//    across stages, so qualifier games precede Stichkampf games precede
//    bracket games — and a multi-game knockout match, which is several rounds,
//    keeps its games in the order they were played;
//  - each round is read through BOTH collections instead of branching on
//    `isTeamTournament(tournament.type)`. `Pairing` (individual) and
//    `BoardPairing` (team boards, via `TeamPairing`) are separate tables and a
//    round only ever holds one of the two, so nothing is double-counted, while
//    a pipeline does not depend on `tournament.type` — which is pinned to
//    stage 0's system and cannot describe a later stage.
//
// Playoff/Stichkampf stages are deliberately included: their games are real
// classical games at the tournament's time control and the DSB rates them. The
// one exclusion is a KO *tiebreak sub-round* (`koTiebreakStage`), filtered in
// the query because those are rapid/blitz/Armageddon.
import type { GameResult, Prisma, TimeControlType } from "@/generated/prisma/client";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isQuickGame } from "@/lib/match-format/sections";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";

/** The `roundsList` argument of a tournament query: the DWZ-rated rounds. */
export const DWZ_RATED_ROUNDS = {
  // KO tiebreak rounds (koTiebreakStage set) are rapid/blitz/
  // Armageddon playoffs — never DWZ-rated classical games.
  where: { status: "COMPLETED", koTiebreakStage: null },
  // Real play order (see the header).
  orderBy: { roundNumber: "asc" },
  select: {
    roundNumber: true,
    // Board order inside a round: without it Postgres may return board
    // pairings in any order, so two exports of the same tournament could
    // differ. The DWZ portal does not care, but a diffable file does.
    pairings: {
      orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
      select: {
        whitePlayerId: true,
        blackPlayerId: true,
        result: true,
        encounterResults: true,
        gameFormat: true,
      },
    },
    teamPairings: {
      // The round's match order (matchNumber, then id).
      orderBy: TEAM_MATCH_ORDER,
      select: {
        gameFormat: true,
        boardPairings: {
          orderBy: { boardNumber: "asc" },
          select: {
            whitePlayerId: true,
            blackPlayerId: true,
            result: true,
            withdrawalForfeit: true,
          },
        },
      },
    },
  },
} satisfies Prisma.Tournament$roundsListArgs;

interface RatedGameSide {
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
}

/** One round as `DWZ_RATED_ROUNDS` loads it. */
export interface DwzRatedRound {
  roundNumber: number;
  /**
   * Not selected by `DWZ_RATED_ROUNDS` (its query already drops these rounds);
   * a caller that hands in rounds from elsewhere may set it, and a KO
   * tiebreak sub-round is then skipped here too.
   */
  koTiebreakStage?: string | null;
  /** A Swiss encounter (several games per pairing) carries them in `encounterResults`. */
  pairings: (RatedGameSide & { encounterResults?: unknown; gameFormat?: TimeControlType | null })[];
  teamPairings: { gameFormat?: TimeControlType | null; boardPairings: (RatedGameSide & { withdrawalForfeit?: boolean })[] }[];
}

/** One game of the continuous list. `blackPlayerId` null = a bye. */
export interface DwzRatedGame extends RatedGameSide {
  round: number;
}

/** A played game with its own format (null = the tournament's). */
export interface FormatGame extends DwzRatedGame {
  format: TimeControlType | null;
}

const WITHDRAWAL_FORFEITS: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"]);

/** The rounds' DWZ-rated games in play order: no rapid or blitz game of a match of several formats. */
export function dwzRatedGames(rounds: readonly DwzRatedRound[]): DwzRatedGame[] {
  return gamesOfEveryFormat(rounds)
    .filter((g) => !isQuickGame({ gameFormat: g.format }))
    .map(({ format: _format, ...game }) => game);
}

/** The rounds' games in play order, whatever their format: individual pairings, then team boards. */
export function gamesOfEveryFormat(rounds: readonly DwzRatedRound[]): FormatGame[] {
  const games: FormatGame[] = [];
  for (const round of rounds) {
    if (round.koTiebreakStage != null) continue;
    for (const pairing of round.pairings.flatMap(expandEncounter)) {
      games.push({ round: round.roundNumber, ...side(pairing), format: pairing.gameFormat ?? null });
    }
    for (const tp of round.teamPairings) {
      for (const bp of tp.boardPairings) {
        // League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): a forfeit written
        // by a team's withdrawal is no game of its players — not exported. A
        // game played at the board keeps its played result (the forfeit is its
        // official score only).
        if (bp.withdrawalForfeit && WITHDRAWAL_FORFEITS.has(bp.result)) continue;
        games.push({ round: round.roundNumber, ...side(bp), format: tp.gameFormat ?? null });
      }
    }
  }
  return games;
}

function side(game: RatedGameSide): RatedGameSide {
  return {
    whitePlayerId: game.whitePlayerId,
    blackPlayerId: game.blackPlayerId,
    result: game.result,
  };
}
