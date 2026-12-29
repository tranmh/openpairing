/**
 * Pure decisions of the move dialog (docs/plans/arbiter-flexibility.md,
 * Phase 4): the request body and whether the chosen target has started.
 */
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import type { MissedRound } from "./late-entry-logic";
import { isSystem } from "@/lib/tournament-types";

/** A sibling tournament of the event a player can be moved to. */
export interface MoveTarget {
  id: string;
  name: string;
  type: string;
  /** A round of the target was paired: the moved players join it as late entrants. */
  started?: boolean;
}

/** Body of POST /api/tournaments/[id]/players/move. */
export interface MoveBody {
  destinationTournamentId: string;
  playerIds: string[];
  missedRounds?: MissedRound[];
  acknowledge?: string[];
  /** A WAM target: the group the players join (F-A5). */
  group?: string;
}

/** A requested WAM group not applied to a row reactivated on a move back (src/lib/player-move/apply.ts). */
export interface MoveGroupKept {
  name: string;
  group: string | null;
  requested: string;
  reason: string;
  rounds: string;
  /** Its only pairing rows in the target are byes — bound all the same. */
  byesOnly: boolean;
}

/** 200 answer of the move. */
export interface MoveResult {
  count: number;
  phase?: string;
  moves?: {
    sourcePlayerId: string;
    targetPlayerId: string;
    mode: string;
    missedRounds: unknown[];
    groupKept?: MoveGroupKept;
  }[];
  notice?: BlockPayload | null;
}

/**
 * The notices of a move whose requested WAM group was not applied to a
 * returning player (review F8): one per kept group, `player.moveGroupKept`
 * or, for a row paired only by byes, `player.moveGroupKeptByes`.
 */
export function keptGroupNotices(
  result: MoveResult,
): { key: "moveGroupKept" | "moveGroupKeptByes"; params: { name: string; group: string; requested: string; rounds: string } }[] {
  return (result.moves ?? []).flatMap((m) =>
    m.groupKept
      ? [
          {
            key: m.groupKept.byesOnly ? ("moveGroupKeptByes" as const) : ("moveGroupKept" as const),
            params: {
              name: m.groupKept.name,
              group: m.groupKept.group ?? "",
              requested: m.groupKept.requested,
              rounds: m.groupKept.rounds,
            },
          },
        ]
      : [],
  );
}

/**
 * The move body: before either tournament started exactly
 * `{ destinationTournamentId, playerIds }`; `missedRounds` (a started target)
 * and `acknowledge` (accepted blocks) only when there are any.
 */
export function moveBody(input: {
  destinationTournamentId: string;
  playerIds: readonly string[];
  missedRounds: readonly MissedRound[];
  acknowledge: readonly string[];
  /** The WAM group chosen ("" or absent: none). */
  group?: string;
}): MoveBody {
  return {
    destinationTournamentId: input.destinationTournamentId,
    playerIds: [...input.playerIds],
    ...(input.missedRounds.length > 0 ? { missedRounds: [...input.missedRounds] } : {}),
    ...(input.acknowledge.length > 0 ? { acknowledge: [...input.acknowledge] } : {}),
    ...(input.group ? { group: input.group } : {}),
  };
}

/**
 * Does the dialog read the target's late entry? A started target (missed
 * rounds, notice) and a WAM (its groups, F-A5) — started or not.
 */
export function moveTargetNeedsLateEntry(targets: readonly MoveTarget[], id: string): boolean {
  const target = targets.find((m) => m.id === id);
  return target !== undefined && (target.started === true || isSystem(target.type, "WAM"));
}

/** Has the chosen target started? (False for no choice.) */
export function moveTargetStarted(targets: readonly MoveTarget[], id: string): boolean {
  return targets.find((m) => m.id === id)?.started === true;
}
