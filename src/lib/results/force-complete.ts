/**
 * Stuck-round recovery: `PATCH /api/tournaments/[id]/rounds/[n]`
 * `{ action: "forceComplete" }` (docs/plans/arbiter-flexibility.md, Phase 1).
 *
 * A round the arbiter cannot finish (a game never played, a result that will
 * never be reported) blocks the next round for good. Forcing it writes one
 * chosen result to every game that is still open and lets the normal round-
 * status rule complete the round. Pure: which games are open, which result
 * fills them, the block that asks to accept it. The transaction body is
 * ./force-complete-tx.ts.
 */
import { koGamesOfRound, type KoGamesConfig } from "@/lib/knockout/round-games";
import type { GameResult, KoTiebreakStage, TournamentType } from "@/generated/prisma/client";
import { isAcknowledged } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import type { EncounterConfig } from "@/lib/encounter/config";
import { encounterState, fillEncounter, hasWinner } from "@/lib/encounter/games";
import { classifyMatch, gamesForStage } from "@/lib/knockout";
import type { ResultWrite } from "./encounter-entry";
import { isBracketRound, type RoundSystemShape } from "./round-system";

/**
 * Results an open game may be forced to. Default DOUBLE_FORFEIT: 0–0, both
 * sides lose by forfeit — the existing result value that scores nothing for
 * either side, and an honest record of a game that was not played.
 */
export const FORCE_COMPLETE_RESULTS = [
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
] as const satisfies readonly GameResult[];

export type ForceCompleteResult = (typeof FORCE_COMPLETE_RESULTS)[number];

export const DEFAULT_FORCE_COMPLETE_RESULT: ForceCompleteResult = "DOUBLE_FORFEIT";

/** An individual game as the selection reads it. */
export interface ForceGameRow {
  id: string;
  result: GameResult;
  whitePlayerId: string;
  blackPlayerId: string | null;
  boardNumber: number;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  gameWeight?: number | null;
}

/**
 * Individual rounds (SWISS, ROUND_ROBIN, WAM, KNOCKOUT): the ids of the games
 * to force. A bye row (no black player) is never open. A bracket round
 * (`isBracketRound`, the round's own system): only the
 * games of matches that are still undecided ("ongoing") — the remaining games
 * of a match already decided early stay unplayed, exactly as the KO round-
 * status rule (`individualRoundStatusAfterEntry`) already treats them.
 */
export function openIndividualGames(
  pairings: readonly ForceGameRow[],
  round: { koTiebreakStage: KoTiebreakStage | null } & RoundSystemShape,
  tournament: { type: TournamentType } & KoGamesConfig,
): string[] {
  const open = (p: ForceGameRow) => p.result === "NOT_PLAYED" && p.blackPlayerId !== null;
  // The round's own system decides (round-system.ts): a knockout stage of a
  // Swiss pipeline keeps tournament.type SWISS.
  if (!isBracketRound(round, tournament.type)) return pairings.filter(open).map((p) => p.id);

  const gamesPerMatch = round.koTiebreakStage
    ? gamesForStage(round.koTiebreakStage)
    : koGamesOfRound(tournament, round);
  const playAll = tournament.koPlayAllGames === true && !round.koTiebreakStage;
  const slots = new Map<number, ForceGameRow[]>();
  for (const p of pairings) {
    const slot = p.koBracketSlot ?? p.boardNumber;
    slots.set(slot, [...(slots.get(slot) ?? []), p]);
  }
  const ids: string[] = [];
  for (const games of slots.values()) {
    const status = classifyMatch(
      games.map((g) => ({
        result: g.result,
        whitePlayerId: g.whitePlayerId,
        blackPlayerId: g.blackPlayerId,
        koMatchNumber: g.koMatchNumber,
        gameWeight: g.gameWeight,
      })),
      gamesPerMatch,
      { playAll },
    );
    if (status.status === "ongoing") ids.push(...games.filter(open).map((g) => g.id));
  }
  return ids;
}

/** Team rounds (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM): every open board that has two players. */
export function openTeamBoards(
  boards: readonly { id: string; result: GameResult; blackPlayerId: string | null }[],
): string[] {
  return boards.filter((b) => b.result === "NOT_PLAYED" && b.blackPlayerId !== null).map((b) => b.id);
}

/**
 * What forcing writes for the open games. In a round of encounters every
 * game still needed gets the forced result (the games already entered stay);
 * without draws only a result with a winner can be forced.
 */
export function forcedWrites(
  rows: readonly { id: string; encounterResults?: unknown }[],
  openIds: readonly string[],
  result: ForceCompleteResult,
  config: EncounterConfig | null,
): { ok: true; writes: ResultWrite[] } | { ok: false; error: { code: "encounterDrawNotAllowed" } } {
  if (!config) return { ok: true, writes: openIds.map((pairingId) => ({ pairingId, result })) };
  if (openIds.length > 0 && !config.drawsAllowed && !hasWinner(result)) {
    return { ok: false, error: { code: "encounterDrawNotAllowed" } };
  }
  const stored = new Map(rows.map((r) => [r.id, r.encounterResults]));
  return {
    ok: true,
    writes: openIds.map((pairingId) => {
      const encounterResults = fillEncounter(stored.get(pairingId), result, config);
      return { pairingId, result: encounterState(encounterResults, config).result, encounterResults };
    }),
  };
}

/**
 * The tournament the open-game selection judges an individual round by: the
 * tournament as read, or a single-game Swiss when the row is missing.
 */
export function forceCompleteTournament(
  tournament: ({ type: TournamentType } & KoGamesConfig) | null,
): { type: TournamentType } & KoGamesConfig {
  return tournament ?? { type: "SWISS" as TournamentType, koGamesPerMatch: 1 };
}

/**
 * Open games make forcing the explained FORCE_COMPLETE_ROUND block until the
 * arbiter accepts it (`acknowledge: ["FORCE_COMPLETE_ROUND"]` / `?ack=`). A
 * round without open games only has its status recomputed: nothing to accept.
 */
export function forceCompleteNeedsAck(openGames: number, acks: ReadonlySet<string>): boolean {
  return openGames > 0 && !isAcknowledged("FORCE_COMPLETE_ROUND", acks);
}

/** The FORCE_COMPLETE_ROUND block; `resultLabel` is the forced result, translated by the route. */
export function forceCompleteBlock(roundNumber: number, openGames: number, resultLabel: string): BlockInstance {
  return {
    code: "FORCE_COMPLETE_ROUND" as const,
    error: { ns: "tournamentApi", key: "roundForceCompleteNeedsAck", params: { roundNumber } },
    params: { roundNumber, openGames, result: resultLabel },
  };
}

/**
 * Team leagues (Phase 4 review finding M1): a round of a division in league
 * mode whose matches still wait for their lineups (`matchAwaitsLineups`, no
 * board rows) is not complete on its own. Forcing it is the explained
 * FORCE_COMPLETE_MISSING_LINEUPS block (class i), naming the matches; once
 * accepted, each such match is decided as it stands — no board, 0–0, neither
 * team at the board: both lose by forfeit (the forfeit-loss match points,
 * `teamMatchUnplayed`). Reopening the round lets its lineups in again.
 */
export function forceCompleteNeedsLineupAck(awaiting: number, acks: ReadonlySet<string>): boolean {
  return awaiting > 0 && !isAcknowledged("FORCE_COMPLETE_MISSING_LINEUPS", acks);
}

/** The FORCE_COMPLETE_MISSING_LINEUPS block; `matches` = "Home – Away, …" (`awaitingMatchNames`). */
export function forceCompleteMissingLineupsBlock(roundNumber: number, count: number, matches: string): BlockInstance {
  return {
    code: "FORCE_COMPLETE_MISSING_LINEUPS" as const,
    error: { ns: "tournamentApi", key: "roundForceCompleteMissingLineups", params: { roundNumber, matches } },
    params: { roundNumber, count, matches },
  };
}
