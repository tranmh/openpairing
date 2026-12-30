/**
 * Pure validation and classification rules of the round result PATCH
 * (`PATCH /api/tournaments/[id]/rounds/[roundNumber]`), moved out of the route
 * handler (docs/plans/maintainability-refactoring.md, Issue 4, step D1).
 *
 * Every validator returns `null` when the input is acceptable, or the FIRST
 * error in the exact order the route has always checked it. An error carries
 * the `tournamentApi` i18n key as `code` plus its interpolation `params`; the
 * route translates it into the 400 body. No user-facing strings live here.
 */
import type { GameResult } from "@/generated/prisma/client";
import type { EncounterResultError } from "./encounter-entry";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import { isLockingOnlineGame, type OnlineGameRef } from "@/lib/pairing/locked-games";

/** A failed result / lineup validation: a `tournamentApi` i18n key and its params. */
export type ResultValidationError =
  | { code: "pairingNotInRound"; params: { pairingId: string } }
  | { code: "cannotUpdateByeResult"; params?: undefined }
  | { code: "boardPairingNotInRound"; params: { boardPairingId: string } }
  | { code: "cannotUpdateByeBoardResult"; params?: undefined }
  | { code: "cannotChangeLineupAfterResult"; params?: undefined }
  | { code: "playerNotInHomeTeam"; params: { playerId: string } }
  | { code: "playerNotInAwayTeam"; params: { playerId: string } }
  | { code: "duplicatePlayerOnBoards"; params?: undefined }
  | EncounterResultError;

/**
 * Every code a validator here can return (exhaustive both ways: the object
 * must name each `ResultValidationError` code, and nothing else).
 * src/i18n/__tests__/lib-message-keys.test.ts checks each exists.
 */
export const RESULT_VALIDATION_CODES = Object.keys({
  pairingNotInRound: true,
  cannotUpdateByeResult: true,
  boardPairingNotInRound: true,
  cannotUpdateByeBoardResult: true,
  cannotChangeLineupAfterResult: true,
  playerNotInHomeTeam: true,
  playerNotInAwayTeam: true,
  duplicatePlayerOnBoards: true,
  encounterGameOutOfRange: true,
  encounterDrawNotAllowed: true,
  encounterGameNotNeeded: true,
  encounterPreviousGameOpen: true,
  encounterClearLaterGames: true,
  encounterGameRequired: true,
  encounterNotPlayedHere: true,
} satisfies Record<ResultValidationError["code"], true>);

/**
 * Individual results: every `pairingId` must belong to the round, and a bye
 * pairing (no black player) cannot take a result. Checked entry by entry, so
 * the first offending entry decides which error wins.
 */
export function validateIndividualResults(
  pairings: readonly { id: string; blackPlayerId: string | null }[],
  results: readonly { pairingId: string }[],
): ResultValidationError | null {
  const roundPairingIds = new Set(pairings.map((p) => p.id));
  const byePairingIds = new Set(
    pairings.filter((p) => p.blackPlayerId === null).map((p) => p.id),
  );
  for (const r of results) {
    if (!roundPairingIds.has(r.pairingId)) {
      return { code: "pairingNotInRound", params: { pairingId: r.pairingId } };
    }
    if (byePairingIds.has(r.pairingId)) {
      return { code: "cannotUpdateByeResult" };
    }
  }
  return null;
}

/**
 * Team board results: every `boardPairingId` must belong to one of the round's
 * team pairings, and no board without an opponent can take a result — a
 * board of a bye team pairing (`awayTeamId === null`), or a board only one
 * side could staff (no black player: the forfeit win written at pairing,
 * `buildMatchBoards`), which, like an individual bye, the round-status rules
 * skip and the pairing view shows without a result select. Checked entry by
 * entry.
 */
export function validateTeamBoardResults(
  teamPairings: readonly {
    awayTeamId: string | null;
    boardPairings: readonly { id: string; blackPlayerId?: string | null }[];
  }[],
  boardResults: readonly { boardPairingId: string }[],
): ResultValidationError | null {
  const allBoardPairingIds = new Set(
    teamPairings.flatMap((tp) => tp.boardPairings.map((bp) => bp.id)),
  );
  const byeBoardPairingIds = new Set(
    teamPairings
      .flatMap((tp) =>
        tp.boardPairings.filter((bp) => tp.awayTeamId === null || bp.blackPlayerId === null),
      )
      .map((bp) => bp.id),
  );
  for (const r of boardResults) {
    if (!allBoardPairingIds.has(r.boardPairingId)) {
      return { code: "boardPairingNotInRound", params: { boardPairingId: r.boardPairingId } };
    }
    if (byeBoardPairingIds.has(r.boardPairingId)) {
      return { code: "cannotUpdateByeBoardResult" };
    }
  }
  return null;
}

/** A team pairing as the lineup validator reads it. */
export interface LineupTeamPairing {
  boardPairings: readonly {
    id: string;
    /** Named by the LINEUP_AFTER_RESULT block (`lineupResultBoard`). */
    boardNumber?: number;
    result: GameResult;
    whitePlayerId: string;
    blackPlayerId: string | null;
    /** The side white sat for when the board was seated (`BoardPairing.whiteIsHome`). */
    whiteIsHome?: boolean | null;
    /** The board's online game (online play; `LINEUP_PAIRING_INCLUDE`); absent when not read. */
    onlineGame?: OnlineGameRef;
  }[];
  homeTeam: { members: readonly { playerId: string }[] };
  awayTeam: { members: readonly { playerId: string }[] } | null;
}

/**
 * A board whose players stay: it has a result, or (online play) a game
 * played in the browser that has started and was not aborted — its moves
 * belong to the players seated when it started.
 */
function lineupLocked(board: { result: GameResult; onlineGame?: OnlineGameRef }): boolean {
  return board.result !== "NOT_PLAYED" || isLockingOnlineGame(board.onlineGame);
}

/** One requested board lineup change. */
export interface LineupUpdate {
  boardPairingId: string;
  whitePlayerId: string;
  blackPlayerId: string;
}

/**
 * Lineup edits. Two passes, in this order:
 *
 * 1. Per update (in request order): the board belongs to the round, it has no
 *    result yet, and the new white / black players belong to the teams that
 *    sit on those colours (the side recorded on the board decides which team
 *    is "white" there — `boardWhiteIsHome`; the new players must be on that
 *    team's roster now).
 * 2. Per team pairing (in round order) touched by at least one update: after
 *    applying the proposed changes, no player appears on two boards.
 */
export function validateLineupUpdates(
  teamPairings: readonly LineupTeamPairing[],
  updates: readonly LineupUpdate[],
): ResultValidationError | null {
  for (const update of updates) {
    const tp = teamPairings.find((tp) =>
      tp.boardPairings.some((bp) => bp.id === update.boardPairingId),
    );
    if (!tp) {
      return { code: "boardPairingNotInRound", params: { boardPairingId: update.boardPairingId } };
    }

    const bp = tp.boardPairings.find((bp) => bp.id === update.boardPairingId);
    if (bp && lineupLocked(bp)) {
      return { code: "cannotChangeLineupAfterResult" };
    }

    // Check players belong to the correct teams
    const homePlayerIds = new Set(tp.homeTeam.members.map((m) => m.playerId));
    const awayPlayerIds = new Set(tp.awayTeam?.members.map((m) => m.playerId) ?? []);

    // Which team sits on white: the side recorded on the board.
    const currentBp = tp.boardPairings.find((b) => b.id === update.boardPairingId)!;
    const currentWhiteIsHome = boardWhiteIsHome(currentBp, homePlayerIds, awayPlayerIds);

    if (currentWhiteIsHome) {
      if (!homePlayerIds.has(update.whitePlayerId)) {
        return { code: "playerNotInHomeTeam", params: { playerId: update.whitePlayerId } };
      }
      if (!awayPlayerIds.has(update.blackPlayerId)) {
        return { code: "playerNotInAwayTeam", params: { playerId: update.blackPlayerId } };
      }
    } else {
      if (!awayPlayerIds.has(update.whitePlayerId)) {
        return { code: "playerNotInAwayTeam", params: { playerId: update.whitePlayerId } };
      }
      if (!homePlayerIds.has(update.blackPlayerId)) {
        return { code: "playerNotInHomeTeam", params: { playerId: update.blackPlayerId } };
      }
    }
  }

  // Check for duplicate players on same team match after proposed updates
  for (const tp of teamPairings) {
    const affectedBpIds = new Set(
      updates
        .filter((u) => tp.boardPairings.some((bp) => bp.id === u.boardPairingId))
        .map((u) => u.boardPairingId),
    );
    if (affectedBpIds.size === 0) continue;

    // Build proposed state: use update values for affected boards, existing values for others.
    // A board sent twice ends with its LAST update (applyLineupUpdates writes
    // them in request order), so that is the state checked.
    const lastUpdate = new Map(updates.map((u) => [u.boardPairingId, u] as const));
    const proposedPlayers: string[] = [];
    for (const bp of tp.boardPairings) {
      const update = lastUpdate.get(bp.id);
      if (update) {
        proposedPlayers.push(update.whitePlayerId, update.blackPlayerId);
      } else {
        proposedPlayers.push(bp.whitePlayerId);
        if (bp.blackPlayerId) proposedPlayers.push(bp.blackPlayerId);
      }
    }

    const seen = new Set<string>();
    for (const pid of proposedPlayers) {
      if (seen.has(pid)) {
        return { code: "duplicatePlayerOnBoards" };
      }
      seen.add(pid);
    }
  }

  return null;
}

/** One requested result: the pairing / board pairing id and the new result. */
export interface ResultChange {
  id: string;
  result: GameResult;
}

/** One requested result with the result stored before it (`null` when unknown). */
export interface ClassifiedChange {
  id: string;
  from: GameResult | null;
  to: GameResult;
}

/**
 * True when writing `next` over `prev` overrides an already entered result:
 * a prior result exists, is not NOT_PLAYED, and differs from the new one.
 * Bye results (BYE, HALF_POINT_BYE, ...) count as entered results.
 */
function isResultOverride(prev: GameResult | undefined, next: GameResult): boolean {
  return Boolean(prev && prev !== "NOT_PLAYED" && prev !== next);
}

/**
 * Classifies the requested changes against the stored results, for the
 * auto-backup gate and the audit entry. Counts per REQUEST ENTRY: the same
 * pairing sent twice with a new result counts as two overrides.
 */
export function classifyChanges(
  before: ReadonlyMap<string, GameResult>,
  changes: readonly ResultChange[],
): { overrideCount: number; changes: ClassifiedChange[] } {
  return {
    overrideCount: changes.filter((c) => isResultOverride(before.get(c.id), c.result)).length,
    changes: changes.map((c) => ({ id: c.id, from: before.get(c.id) ?? null, to: c.result })),
  };
}

/**
 * The board the LINEUP_AFTER_RESULT block names when `validateLineupUpdates`
 * answers `cannotChangeLineupAfterResult`: the first update (request order)
 * whose board already has a result — the update that validator stopped at,
 * since every update before it passed all of its checks. Null when no
 * updated board of the round has a result (or carries no board number).
 */
export function lineupResultBoard(
  teamPairings: readonly LineupTeamPairing[],
  updates: readonly LineupUpdate[],
): number | null {
  for (const update of updates) {
    for (const tp of teamPairings) {
      const bp = tp.boardPairings.find((b) => b.id === update.boardPairingId);
      if (bp && lineupLocked(bp)) return bp.boardNumber ?? null;
    }
  }
  return null;
}
