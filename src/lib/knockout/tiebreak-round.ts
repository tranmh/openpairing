import type { KoMatchResult } from "./types";
import type { KoTeamMatchResult } from "./team-knockout";
import type { KoTiebreakStage } from "@/generated/prisma/client";
import { gamesForStage } from "./tiebreak-policy";

/**
 * Pairings to insert for a tiebreak sub-round, generated from the list of
 * tied matches and the chosen stage. Caller writes them to the DB inside
 * the same transaction as the new Round row.
 *
 * Each tied match yields `gamesForStage(stage)` pairings. Colors alternate
 * within a 2-game block (player A is white in game 1, black in game 2),
 * starting from the SAME player as in the parent classical match's last
 * game — i.e., the parent's white plays white in game 1 of the tiebreak
 * block. This is the simplest reasonable convention; the arbiter can swap
 * via the existing pairing-edit UI before the games are played if local
 * rules require otherwise.
 *
 * Armageddon: a single asymmetric game. The score-aggregation layer in
 * `advancePlayers({ armageddon: true })` enforces draw-odds for black.
 */
export interface TiebreakPairingDraft {
  whitePlayerId: string;
  blackPlayerId: string;
  boardNumber: number;        // 1 for individual KO; carries through for team
  koBracketSlot: number;      // inherited from the parent tied match
  koMatchNumber: number;      // game-within-match index (1-based)
}

export function buildIndividualTiebreakPairings(
  tiedMatches: KoMatchResult[],
  stage: KoTiebreakStage,
): TiebreakPairingDraft[] {
  const games = gamesForStage(stage);
  const out: TiebreakPairingDraft[] = [];
  for (const m of tiedMatches) {
    for (let g = 1; g <= games; g++) {
      const aIsWhite = g % 2 === 1;
      out.push({
        whitePlayerId: aIsWhite ? m.playerAId : m.playerBId,
        blackPlayerId: aIsWhite ? m.playerBId : m.playerAId,
        boardNumber: 1,
        koBracketSlot: m.slotNumber,
        koMatchNumber: g,
      });
    }
  }
  return out;
}

/**
 * Team variant. For RAPID/BLITZ stages every board replays at the new time
 * control (caller passes `boardCount`). For ARMAGEDDON only board 1 plays
 * — top-board Armageddon, asymmetric draw odds for the away team.
 */
export function buildTeamTiebreakPairings(
  tiedMatches: KoTeamMatchResult[],
  stage: KoTiebreakStage,
  boardCount: number,
): Array<TiebreakPairingDraft & { homeTeamId: string; awayTeamId: string }> {
  const games = gamesForStage(stage);
  const boards = stage === "ARMAGEDDON" ? 1 : boardCount;
  const out: Array<
    TiebreakPairingDraft & { homeTeamId: string; awayTeamId: string }
  > = [];

  for (const m of tiedMatches) {
    for (let g = 1; g <= games; g++) {
      const homeIsWhite = g % 2 === 1;
      for (let b = 1; b <= boards; b++) {
        // Within a team match, even-numbered boards have reversed colors
        // by convention (board 2: away player white). For the tiebreak
        // round we keep that same per-board pattern, just with the games-
        // within-match alternation layered on top.
        const boardReversed = b % 2 === 0;
        const whiteFromHome = homeIsWhite !== boardReversed; // XOR
        out.push({
          whitePlayerId: "", // filled by caller from team rosters
          blackPlayerId: "",
          boardNumber: b,
          koBracketSlot: m.slotNumber,
          koMatchNumber: g,
          homeTeamId: whiteFromHome ? m.homeTeamId : m.awayTeamId,
          awayTeamId: whiteFromHome ? m.awayTeamId : m.homeTeamId,
        });
      }
    }
  }
  return out;
}
