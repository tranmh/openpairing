/**
 * Who may do what with a game outside a tournament (docs/plans/club-rating.md).
 * Pure; the routes and the page ask the same function.
 *
 * | rule      | on entry  | counts once                                        |
 * |-----------|-----------|----------------------------------------------------|
 * | OPPONENT  | PENDING   | the opponent confirms; an admin if they have no account |
 * | IMMEDIATE | CONFIRMED | at once, until the opponent objects                |
 * | ADMIN     | PENDING   | an admin confirms                                  |
 *
 * An objection makes a game DISPUTED: it stops counting until an admin decides.
 */
import type { ClubGameConfirmation, ClubGameStatus } from "@/generated/prisma/client";

export const GAME_ACTIONS = ["confirm", "dispute", "reject", "edit", "delete"] as const;
export type GameAction = (typeof GAME_ACTIONS)[number];

export interface GameFacts {
  status: ClubGameStatus;
  confirmation: ClubGameConfirmation;
  whiteMemberId: string;
  blackMemberId: string;
  createdByMemberId: string;
  /** An admin has decided this game before: no further objection. */
  decidedByAdmin: boolean;
  opponentHasAccount: boolean;
}

export interface GameViewer {
  memberId: string | null;
  isAdmin: boolean;
}

export function initialStatus(confirmation: ClubGameConfirmation): ClubGameStatus {
  return confirmation === "IMMEDIATE" ? "CONFIRMED" : "PENDING";
}

/** The player who did not enter the game. */
export function opponentOf(game: Pick<GameFacts, "whiteMemberId" | "blackMemberId" | "createdByMemberId">): string {
  return game.createdByMemberId === game.whiteMemberId ? game.blackMemberId : game.whiteMemberId;
}

export function allowedActions(game: GameFacts, viewer: GameViewer): ReadonlySet<GameAction> {
  const actions = new Set<GameAction>();
  const isOpponent = viewer.memberId !== null && viewer.memberId === opponentOf(game);
  const isCreator = viewer.memberId !== null && viewer.memberId === game.createdByMemberId;
  const pending = game.status === "PENDING";
  const adminConfirms = pending && (game.confirmation === "ADMIN" || (game.confirmation === "OPPONENT" && !game.opponentHasAccount));
  // Counts at once and nobody has decided it: the opponent may object, the creator correct a slip.
  const openImmediate = game.status === "CONFIRMED" && game.confirmation === "IMMEDIATE" && !game.decidedByAdmin;

  if (isOpponent && pending && game.confirmation === "OPPONENT") actions.add("confirm");
  if (isOpponent && (pending || openImmediate)) actions.add("dispute");
  if (isCreator && (pending || openImmediate)) actions.add("edit").add("delete");
  if (viewer.isAdmin) {
    actions.add("edit").add("delete");
    if (adminConfirms || game.status === "DISPUTED" || game.status === "REJECTED") actions.add("confirm");
    if (adminConfirms || game.status === "DISPUTED") actions.add("reject");
  }
  return actions;
}

/** The status a decision leads to. */
export const STATUS_AFTER: Record<"confirm" | "dispute" | "reject", ClubGameStatus> = {
  confirm: "CONFIRMED",
  dispute: "DISPUTED",
  reject: "REJECTED",
};
