/**
 * The rules of a player edit (`/api/tournaments/[id]/players/[playerId]`):
 * what the PUT round-trips and audits, which rating / start-rating / title
 * changes it makes (they feed the FIDE `RATING_TITLE_EDIT` gate and the
 * RATING_UPDATED_MANUALLY audit), the PATCH's update data and which audit it
 * writes, and the DELETE's "has games" decision. The route keeps the guards,
 * the transactions and the audit entries.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { roundList } from "@/lib/blocks/params";
import { syncAtStartOnUpdate } from "@/lib/pairing/rating-snapshot";

/**
 * Editable form fields that callers (UI + API consumers) expect to see
 * round-tripped on the PUT response, and that the audit log diffs on
 * every player edit. Distinct from the snapshot-only atStart fields
 * (those are selected separately for the freeze-policy helper) and
 * from server-managed columns like `id` / `tournamentId` /
 * `startingRank` (added back below when building the response select).
 *
 * Adding a field to `playerFormSchema` (src/lib/validations/player.ts)
 * generally means adding it here too — otherwise the PUT response
 * drops it and downstream code (e.g. e2e tests, the player edit form
 * re-hydration path) sees `undefined`.
 */
export const PLAYER_AUDIT_FIELDS = {
  name: true,
  email: true,
  title: true,
  ratingNational: true,
  ratingInternational: true,
  fideId: true,
  nationalId: true,
  federation: true,
  sex: true,
  club: true,
  clubNumber: true,
  klassenstufe: true,
  publicRemark: true,
  // Staff-only; the public audit feed redacts it (src/lib/audit/registry.ts).
  staffRemark: true,
  pkz: true,
  dwzIndex: true,
  kFactor: true,
  group: true,
  type: true,
  pointsAdd: true,
  boardNumberPair: true,
  active: true,
  birthDate: true,
} as const;

interface LiveRatings {
  ratingNational: number;
  ratingInternational: number;
}

interface AtStartRatings {
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
}

export type RatingDelta = {
  ratingNational?: { old: number; new: number };
  ratingInternational?: { old: number; new: number };
};

export type AtStartDelta = Record<string, { old: number | null; new: number }>;

/**
 * Freeze policy: Start rating is frozen once > 0, but may be initialized
 * once when currently NULL or 0 (set-once). The helper decides per-field
 * whether ratingNationalAtStart / ratingInternationalAtStart should also
 * be written based on the new live values.
 *
 * `refreezeAtStart` is the arbiter's explicit escape hatch: the frozen
 * value was WRONG (typical case: a late entry whose snapshot was stamped
 * from a stale rating-list value at insert), so both atStart columns are
 * overwritten with the corrected live ratings. Audited by the route.
 */
export function atStartSyncFor(
  refreezeAtStart: boolean | undefined,
  existing: AtStartRatings,
  validated: LiveRatings,
): { ratingNationalAtStart?: number; ratingInternationalAtStart?: number } {
  return refreezeAtStart
    ? {
        ratingNationalAtStart: validated.ratingNational,
        ratingInternationalAtStart: validated.ratingInternational,
      }
    : syncAtStartOnUpdate(
        {
          ratingNationalAtStart: existing.ratingNationalAtStart,
          ratingInternationalAtStart: existing.ratingInternationalAtStart,
        },
        {
          ratingNational: validated.ratingNational,
          ratingInternational: validated.ratingInternational,
        },
      );
}

/** The live ratings the edit changes, old and new. */
export function ratingDeltaOf(existing: LiveRatings, validated: LiveRatings): RatingDelta {
  const ratingDelta: RatingDelta = {};
  if (validated.ratingNational !== existing.ratingNational) {
    ratingDelta.ratingNational = {
      old: existing.ratingNational,
      new: validated.ratingNational,
    };
  }
  if (validated.ratingInternational !== existing.ratingInternational) {
    ratingDelta.ratingInternational = {
      old: existing.ratingInternational,
      new: validated.ratingInternational,
    };
  }
  return ratingDelta;
}

/** The start ratings a refreeze changes, old and new (none without a refreeze). */
export function atStartDeltaOf(
  refreezeAtStart: boolean | undefined,
  existing: AtStartRatings,
  validated: LiveRatings,
): AtStartDelta {
  const atStartDelta: AtStartDelta = {};
  if (refreezeAtStart) {
    if (existing.ratingNationalAtStart !== validated.ratingNational) {
      atStartDelta.ratingNationalAtStart = {
        old: existing.ratingNationalAtStart,
        new: validated.ratingNational,
      };
    }
    if (existing.ratingInternationalAtStart !== validated.ratingInternational) {
      atStartDelta.ratingInternationalAtStart = {
        old: existing.ratingInternationalAtStart,
        new: validated.ratingInternational,
      };
    }
  }
  return atStartDelta;
}

/**
 * `title: undefined` means "not written" for Prisma (no change); empty
 * string and null are both "no title" — don't flag those as edits.
 */
export function isTitleChange(validatedTitle: string | null | undefined, existingTitle: string | null): boolean {
  return validatedTitle !== undefined && (validatedTitle || null) !== (existingTitle || null);
}

/**
 * FIDE Mode hard lock: once rounds are generated, a player's rating(s)
 * and title are pairing-relevant data under C.04 — changing them while
 * ACTIVE is blocked (`RATING_TITLE_EDIT`). Every other player-field edit
 * stays allowed, and before round 1 (no generated rounds) rating/title
 * edits stay allowed too.
 */
export function needsRatingTitleGate(
  roundCount: number,
  edit: { titleChanged: boolean; ratingDelta: RatingDelta; atStartDelta: AtStartDelta },
): boolean {
  return (
    roundCount > 0 &&
    (edit.titleChanged ||
      Object.keys(edit.ratingDelta).length > 0 ||
      Object.keys(edit.atStartDelta).length > 0)
  );
}

/**
 * RATING_UPDATED_MANUALLY, the rating-after-rounds case — downstream tools
 * (rating-recompute scripts, FIDE reports) key off this specific event.
 */
export function isManualRatingUpdate(roundCount: number, ratingDelta: RatingDelta, atStartDelta: AtStartDelta): boolean {
  return (
    roundCount > 0 &&
    (Object.keys(ratingDelta).length > 0 ||
      Object.keys(atStartDelta).length > 0)
  );
}

/** The update data of a player PATCH, from its allowed fields only. */
export function buildPlayerPatchData(body: {
  active?: boolean;
  group?: string | null;
  subgroupId?: string | null;
}): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (body.active !== undefined) {
    data.active = body.active;
    // Reinstating also clears a portal withdrawal (withdrawnAt is what the
    // portal reads), or the portal keeps saying "already withdrawn".
    if (body.active) {
      data.withdrawnAt = null;
      data.withdrawnReason = null;
    }
  }
  if (body.group !== undefined) {
    data.group = body.group;
  }
  // Swiss subgroup assignment (0-or-1 group per player; null = unassign).
  // The route checks first that a non-null id is a subgroup of the tournament.
  if (body.subgroupId !== undefined) {
    data.subgroupId = body.subgroupId;
  }
  return data;
}

/**
 * Which audits a player PATCH writes, in order. The active toggle is the
 * canonical "withdraw / reinstate" semantic on mid-event players
 * (PLAYER_WITHDRAWN / PLAYER_REINSTATED); a group or subgroup change goes
 * under PLAYER_UPDATED so the diff is captured uniformly. A PATCH that does
 * both writes both, so it is audited twice, the toggle first. Nothing
 * changed: no audit.
 */
export type PlayerPatchAuditEntry =
  | { kind: "status"; type: "PLAYER_REINSTATED" | "PLAYER_WITHDRAWN"; active: boolean }
  | {
      kind: "update";
      before: { group: string | null; subgroupId: string | null };
      after: { group: unknown; subgroupId: unknown };
    };

export function playerPatchAudit(
  data: Record<string, unknown>,
  before: { active: boolean; group: string | null; subgroupId: string | null },
): PlayerPatchAuditEntry[] {
  const entries: PlayerPatchAuditEntry[] = [];
  if (typeof data.active === "boolean" && data.active !== before.active) {
    entries.push({ kind: "status", type: data.active ? "PLAYER_REINSTATED" : "PLAYER_WITHDRAWN", active: data.active });
  }
  if (
    ("group" in data && data.group !== before.group) ||
    ("subgroupId" in data && data.subgroupId !== before.subgroupId)
  ) {
    entries.push({
      kind: "update",
      before: { group: before.group, subgroupId: before.subgroupId },
      after: {
        group: "group" in data ? data.group : before.group,
        subgroupId:
          "subgroupId" in data ? data.subgroupId : before.subgroupId,
      },
    });
  }
  return entries;
}

type GameRound = { round: { roundNumber: number } };
type BoardGameRound = { teamPairing: { round: { roundNumber: number } } };

/**
 * The player's games, in Pairing (individual) and BoardPairing (team). Games
 * only: a bye row (no opponent — a missed round of a late entrant, a pairing
 * bye) affects nobody else and cascades with the player.
 */
export async function loadPlayerGames(
  tx: Prisma.TransactionClient,
  playerId: string,
): Promise<{ games: GameRound[]; boardGames: BoardGameRound[] }> {
  const gameWhere = {
    OR: [{ whitePlayerId: playerId, blackPlayerId: { not: null } }, { blackPlayerId: playerId }],
  };
  const games = await tx.pairing.findMany({
    where: gameWhere,
    select: { round: { select: { roundNumber: true } } },
  });
  const boardGames = await tx.boardPairing.findMany({
    where: gameWhere,
    select: { teamPairing: { select: { round: { select: { roundNumber: true } } } } },
  });
  return { games, boardGames };
}

/**
 * Both game tables cascade on delete, so a player with any game is refused:
 * the explained DELETE_PLAYER_WITH_GAMES block (class ii) offers withdrawing
 * instead (docs/plans/arbiter-flexibility.md, Phase 4). A late entrant
 * without games stays deletable after the start (null).
 */
export function deletePlayerWithGamesBlock(input: {
  name: string;
  games: readonly GameRound[];
  boardGames: readonly BoardGameRound[];
}): BlockInstance | null {
  const { games, boardGames } = input;
  if (games.length > 0 || boardGames.length > 0) {
    return {
      code: "DELETE_PLAYER_WITH_GAMES",
      error: { ns: "tournamentApi", key: "cannotDeletePlayerWithPairings" },
      params: {
        name: input.name,
        rounds: roundList([
          ...games.map((g) => g.round.roundNumber),
          ...boardGames.map((g) => g.teamPairing.round.roundNumber),
        ]),
      },
    };
  }
  return null;
}
