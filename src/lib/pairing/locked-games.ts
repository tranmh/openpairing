/**
 * Editing a round that already has results (final review of
 * docs/plans/arbiter-flexibility.md, finding 5). Pure — shared by the two
 * pairing editors' routes and their clients.
 *
 * A round made by hand is often extended while it is under way: a late
 * player, a game forgotten, a bye turned into a game. Once one result is in
 * the round is IN_PROGRESS, and the editors refused every change. Now an
 * edit of an IN_PROGRESS round is accepted as long as it leaves every game
 * with an entered result exactly as it is ("locked"): same players, same
 * colours, same result — only its board number may follow the editor's
 * order. Deleting or re-pairing a locked game answers the explained,
 * class-ii PAIRING_HAS_RESULT block (workaround: clear the result first).
 *
 * "Entered" = any result other than NOT_PLAYED and the bye results: a bye
 * row (a player alone, or the placeholder bye rows of a round made by hand)
 * is not a game result and stays editable, as in "pair the rest"
 * (`isEnteredGameResult`, keep-paired.ts).
 *
 * Online play (docs/plans/online-play.md): a game played in the browser that
 * has started and was not aborted (`ACTIVE`, `PAUSED`, `FINISHED`) locks its
 * pairing / board the same way, result or not — its players are at the
 * board. An `ABORTED` game does not lock.
 */

import type { BlockInstance } from "@/lib/blocks/response";
import { hasEncounterGames } from "@/lib/encounter/games";

const BYE_RESULTS: ReadonlySet<string> = new Set(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"]);

/**
 * Editable round statuses of both pairing editors (pairings and team-pairings
 * PATCH): PAIRED, and IN_PROGRESS as long as the edit leaves every game (team
 * match) with an entered result as it is (final review of
 * docs/plans/arbiter-flexibility.md, finding 5; `lockedRowsTouched`,
 * `lockedTeamMatchesTouched`). A refused status answers the same in both
 * routes: the explained 409 ROUND_NOT_PAIRED (`roundNotPairedBlock`;
 * decision 2026-12-13, the individual editor used to answer a plain 400).
 */
export function isEditableStatus(status: string | null): boolean {
  return status === "PAIRED" || status === "IN_PROGRESS";
}

/**
 * ROUND_NOT_PAIRED: a round that is not PAIRED or IN_PROGRESS (`isEditableStatus`)
 * is not re-paired by either pairing editor (class ii). The way out names
 * the round — enter its results — for a round that has results (COMPLETED);
 * a PENDING placeholder has none, so it offers no way out (review F2).
 */
export function roundNotPairedBlock(roundNumber: number, status: string | null): BlockInstance {
  return {
    code: "ROUND_NOT_PAIRED",
    error: { ns: "tournamentApi", key: "editPairingsOnlyWhenPaired" },
    params: { roundNumber },
    ...(status === "PENDING"
      ? { workarounds: [] }
      : { workaroundParams: { enterResults: { roundNumber } } }),
  };
}

/** A result somebody entered (or forced): the game it belongs to is locked. */
export function isLockedResult(result: string | null | undefined): boolean {
  return result != null && result !== "NOT_PLAYED" && !BYE_RESULTS.has(result);
}

/** The online game statuses that lock their pairing: started and not aborted. */
export const LOCKING_ONLINE_STATUSES = ["ACTIVE", "PAUSED", "FINISHED"] as const;

/** The online game of a pairing / board, as the readers select it (`{ status }`). */
export type OnlineGameRef = { status: string } | null | undefined;

/** An online game that has started and was not aborted. */
export function isLockingOnlineGame(game: OnlineGameRef): boolean {
  return game != null && (LOCKING_ONLINE_STATUSES as readonly string[]).includes(game.status);
}

/**
 * A pairing (or knockout game) that stays as it is: an entered result, a
 * single game of an encounter that is entered, or an online game that has started (`isLockingOnlineGame`).
 */
export function isLockedGame(row: {
  result?: string | null;
  onlineGame?: OnlineGameRef;
  encounterResults?: unknown;
}): boolean {
  return isLockedResult(row.result) || hasEncounterGames(row) || isLockingOnlineGame(row.onlineGame);
}

/**
 * A team board with an entered result. A board without a black player is the
 * forfeit of a seat the short team could not staff, written by the generator
 * or the editor (`buildMatchBoards`, team-board-generator.ts) — nobody entered
 * it, so it never locks its match: rebuilding the match is how the arbiter
 * seats a late member there.
 */
export function isLockedBoard(board: {
  result: string;
  blackPlayerId?: string | null;
  /** The client's shape (round GET include): the black player, null when unseated. */
  blackPlayer?: unknown;
  /** The board's online game (online play); absent when not read. */
  onlineGame?: OnlineGameRef;
}): boolean {
  const unseated = board.blackPlayerId === null || board.blackPlayer === null;
  return !unseated && isLockedGame(board);
}

export interface LockableRow {
  id: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  /** The pairing's online game (online play); absent when not read. */
  onlineGame?: OnlineGameRef;
  /** The single games of an encounter; absent when not read. */
  encounterResults?: unknown;
}

export interface IndividualEditMutation {
  updates: readonly { pairingId: string; whitePlayerId: string; blackPlayerId: string | null }[];
  deletions: readonly string[];
}

/**
 * Individual pairing editor: the locked rows (`isLockedGame`) the edit would delete or
 * re-pair (other players, swapped colours). A board-only update of a locked
 * row is no change of the game and passes.
 */
export function lockedRowsTouched<R extends LockableRow>(
  rows: readonly R[],
  mutation: IndividualEditMutation,
): R[] {
  const deleted = new Set(mutation.deletions);
  const updates = new Map(mutation.updates.map((u) => [u.pairingId, u]));
  return rows.filter((row) => {
    if (!isLockedGame(row)) return false;
    if (deleted.has(row.id)) return true;
    const u = updates.get(row.id);
    return u !== undefined && (u.whitePlayerId !== row.whitePlayerId || u.blackPlayerId !== row.blackPlayerId);
  });
}

/**
 * Team pairing editor: the matches (by the id the editor addresses them by)
 * whose boards hold an entered result. `boards` are the round's boards with
 * the `TeamPairing` row they belong to; `rowIds` of a match are its game rows
 * (several in a knockout match).
 */
export function lockedTeamMatchIds(
  matches: readonly { id: string; rowIds: readonly string[] }[],
  boards: readonly { teamPairingId: string; result: string; blackPlayerId?: string | null; onlineGame?: OnlineGameRef }[],
): Set<string> {
  const lockedRows = new Set(boards.filter(isLockedBoard).map((b) => b.teamPairingId));
  return new Set(matches.filter((m) => m.rowIds.some((id) => lockedRows.has(id))).map((m) => m.id));
}

/**
 * Team pairing editor: the locked matches the edit would delete or replace.
 * An update of a team match replaces its rows and boards, so any update of a
 * locked match touches it (the editor never sends one for a locked line).
 */
export function lockedTeamMatchesTouched(
  locked: ReadonlySet<string>,
  mutation: { deletions: readonly string[]; updates: readonly { teamPairingId: string }[] },
): string[] {
  return [...new Set([...mutation.deletions, ...mutation.updates.map((u) => u.teamPairingId)])].filter((id) =>
    locked.has(id),
  );
}

/**
 * The explained block of an edit that would change a game (team match) with
 * a result: class ii, the way out names the round (enter results → clear the
 * result first). `games` lists the games as "White – Black".
 */
export function pairingHasResultBlock(roundNumber: number, games: string): BlockInstance {
  return {
    code: "PAIRING_HAS_RESULT",
    error: { ns: "tournamentApi", key: "pairingHasResult", params: { games } },
    params: { roundNumber, games },
    workaroundParams: { enterResults: { roundNumber } },
  };
}

/** "White – Black" for each game (a bye: the player alone), joined for a block's text. */
export function gamesLabel(
  rows: readonly { whitePlayerId: string; blackPlayerId: string | null }[],
  nameOf: (id: string) => string,
): string {
  return rows
    .map((r) => (r.blackPlayerId ? `${nameOf(r.whitePlayerId)} – ${nameOf(r.blackPlayerId)}` : nameOf(r.whitePlayerId)))
    .join(", ");
}
