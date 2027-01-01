/**
 * Moving player(s) from tournament A to tournament B of the SAME event
 * (docs/plans/arbiter-flexibility.md, Phase 4: at any time).
 *
 * Which move happens depends on who has started (a round that is not a
 * PENDING placeholder) — `planPlayerMove`:
 *
 * - Neither started: the row is re-pointed at B (`buildMovedPlayerData`,
 *   unchanged since before Phase 4).
 * - Only B started: the row is re-pointed at B and is a late entrant there
 *   (rating snapshot taken now, optional missed rounds as bye rows) — the
 *   acceptable block MOVE_DEST_STARTED.
 * - A started (B either way): A's row stays, withdrawn (`active: false`,
 *   `withdrawnAt`, a "moved to B" reason) with every game; B gets a NEW row
 *   (`buildCopiedPlayerData`) or, moving back, the withdrawn row B already
 *   holds for this person is reactivated (`findReactivationCandidate`) —
 *   the acceptable block MOVE_SOURCE_STARTED.
 *
 * Re-point semantics: a moved row keeps its identity (name, email, userId,
 * claimCode, pointsAdd, active). What MUST be reset is everything derived
 * from A's structure or seeding, because none of it is valid in B:
 *   - tournamentId          → now points at B
 *   - startingRank          → re-assigned within B's seed order
 *   - ratingNationalAtStart / ratingInternationalAtStart → the snapshot of
 *     A's round 1; re-taken when B's round 1 runs (or now, B started)
 *   - boardNumberPair       → board seating in A's (team) pairing; meaningless in B
 *   - koBracket             → bracket placement in A's knockout draw; meaningless in B
 *   - rankCorrection        → manual seed nudge specific to A's startingRank
 *   - group                 → A's WAM / Scheveningen group name
 *   - subgroupId            → a Swiss Subgroup row of A (would point into A)
 *
 * `applyPlayerMove` also deletes a re-pointed player's StageSlot rows (A's
 * stage rosters). Everything here is pure and tournament-type-agnostic; the
 * reads of the move are in `player-move/load.ts`, its `tx` writers in
 * `player-move/apply.ts`.
 */
import type { TournamentType } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { isSystem } from "@/lib/tournament-types";

export type MoveBlockReason =
  | "EMPTY_SELECTION"
  | "SAME_TOURNAMENT"
  | "NO_EVENT"
  | "NOT_SAME_EVENT"
  | "PLAYER_NOT_IN_SOURCE";

// Map a refusal from `assertMovable` to an HTTP status + i18n key (under the
// `apiError` namespace). 400 = bad request the caller built, 409 = state
// conflict (event mismatch), 404 = a requested player isn't in the source.
export const MOVE_REFUSALS: Record<MoveBlockReason, { status: number; key: string }> = {
  EMPTY_SELECTION: { status: 400, key: "moveEmptySelection" },
  SAME_TOURNAMENT: { status: 400, key: "moveSameTournament" },
  NO_EVENT: { status: 409, key: "moveNoEvent" },
  NOT_SAME_EVENT: { status: 409, key: "moveNotSameEvent" },
  PLAYER_NOT_IN_SOURCE: { status: 404, key: "movePlayerNotInSource" },
};

/** The `apiError` keys of `MOVE_REFUSALS` (src/i18n/__tests__/lib-message-keys.test.ts). */
export const MOVE_REFUSAL_KEYS: readonly string[] = Object.values(MOVE_REFUSALS).map((r) => r.key);

export interface MoveContext {
  // `startedRoundCount` is informational: a started tournament is no refusal (`planPlayerMove`).
  source: { id: string; eventId: string | null; startedRoundCount?: number };
  destination: { id: string; eventId: string | null; startedRoundCount?: number };
  requestedPlayerIds: string[];
  sourcePlayerIds: string[]; // player ids that actually belong to the source tournament
}

export type MoveCheck = { ok: true } | { ok: false; reason: MoveBlockReason };

/**
 * Evaluates whether the requested move is possible at all. Blocking reasons
 * are checked in a fixed precedence order; the first that applies is
 * returned so callers get a deterministic, single explanation. Whether A or
 * B started is no refusal (Phase 4): `planPlayerMove` decides the move.
 */
export function assertMovable(ctx: MoveContext): MoveCheck {
  const { source, destination, requestedPlayerIds, sourcePlayerIds } = ctx;

  if (requestedPlayerIds.length === 0) {
    return { ok: false, reason: "EMPTY_SELECTION" };
  }

  if (source.id === destination.id) {
    return { ok: false, reason: "SAME_TOURNAMENT" };
  }

  if (!source.eventId || !destination.eventId) {
    return { ok: false, reason: "NO_EVENT" };
  }

  if (source.eventId !== destination.eventId) {
    return { ok: false, reason: "NOT_SAME_EVENT" };
  }

  const sourceSet = new Set(sourcePlayerIds);
  if (requestedPlayerIds.some((id) => !sourceSet.has(id))) {
    return { ok: false, reason: "PLAYER_NOT_IN_SOURCE" };
  }

  return { ok: true };
}

/**
 * Builds the field-reset patch applied to a re-parented player. Only includes
 * fields that must change on the move — identity fields are intentionally
 * absent so an update with this patch can never clobber them.
 */
export function buildMovedPlayerData(opts: {
  destinationTournamentId: string;
  startingRank: number;
}): {
  tournamentId: string;
  startingRank: number;
  ratingNationalAtStart: null;
  ratingInternationalAtStart: null;
  boardNumberPair: null;
  koBracket: null;
  rankCorrection: null;
  group: null;
  subgroupId: null;
} {
  return {
    tournamentId: opts.destinationTournamentId,
    startingRank: opts.startingRank,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    boardNumberPair: null,
    koBracket: null,
    rankCorrection: null,
    group: null,
    subgroupId: null,
  };
}

export type MovePhase = "before-start" | "source-started" | "target-started" | "both-started";

export interface MovePlan {
  phase: MovePhase;
  /** `repoint`: the row moves; `withdraw-and-copy`: A keeps a withdrawn row, B gets one. */
  mode: "repoint" | "withdraw-and-copy";
  /** B started: the player is a late entrant there (snapshot now, missed rounds). */
  lateEntryInTarget: boolean;
  /** The acceptable blocks the arbiter acknowledges first (none before either started). */
  blocks: ("MOVE_SOURCE_STARTED" | "MOVE_DEST_STARTED")[];
}

export function planPlayerMove(input: { sourceStarted: boolean; destStarted: boolean }): MovePlan {
  const { sourceStarted, destStarted } = input;
  if (sourceStarted) {
    return {
      phase: destStarted ? "both-started" : "source-started",
      mode: "withdraw-and-copy",
      lateEntryInTarget: destStarted,
      blocks: ["MOVE_SOURCE_STARTED"],
    };
  }
  if (destStarted) {
    return { phase: "target-started", mode: "repoint", lateEntryInTarget: true, blocks: ["MOVE_DEST_STARTED"] };
  }
  return { phase: "before-start", mode: "repoint", lateEntryInTarget: false, blocks: [] };
}

/** The identity of a player row, as far as a move copies it. */
export interface MovablePlayer {
  name: string;
  email: string | null;
  title: string | null;
  ratingNational: number;
  ratingInternational: number;
  fideId: string | null;
  nationalId: string | null;
  birthDate: Date | null;
  federation: string | null;
  sex: string | null;
  club: string | null;
  clubNumber: number | null;
  klassenstufe: string | null;
  publicRemark: string | null;
  staffRemark: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  kFactor: number | null;
  type: string | null;
  userId: string | null;
  preferredLocale: string;
  profileConsent: string;
  photoConsent: boolean;
  acceptedRulesVersion: string | null;
  acceptedPrivacyVersion: string | null;
  entryFeeStatus: string;
  /** What the fee is, why, and how it was paid: it moves with the person. */
  feeAmount: { toString(): string } | null;
  feeTier: unknown;
  feeMethod: string | null;
  feePaidAt: Date | null;
  registeredBy: unknown;
}

/** The fields `buildCopiedPlayerData` copies: identity, ratings, links, consents. */
export const COPIED_PLAYER_FIELDS = [
  "name",
  "email",
  "title",
  "ratingNational",
  "ratingInternational",
  "fideId",
  "nationalId",
  "birthDate",
  "federation",
  "sex",
  "club",
  "clubNumber",
  "klassenstufe",
  // Both remarks travel with the person (docs/plans/jonas-swt-overwrite-remarks-age-class.md).
  "publicRemark",
  "staffRemark",
  "pkz",
  "dwzIndex",
  "kFactor",
  "type",
  "userId",
  "preferredLocale",
  "profileConsent",
  "photoConsent",
  "acceptedRulesVersion",
  "acceptedPrivacyVersion",
  "entryFeeStatus",
  "feeAmount",
  "feeTier",
  "feeMethod",
  "feePaidAt",
  "registeredBy",
] as const satisfies readonly (keyof MovablePlayer)[];

/** The select a route reads the copied fields with. */
export const MOVABLE_PLAYER_SELECT = Object.fromEntries(COPIED_PLAYER_FIELDS.map((f) => [f, true])) as Record<
  (typeof COPIED_PLAYER_FIELDS)[number],
  true
>;

/**
 * The new row in B when A has started. Identity, ratings, club, federation,
 * the user / profile link and the consents are copied — the consents too, so
 * profile, export and erasure (which filter rows by consent) see both rows.
 * Not copied: the claim code (unique per row; a new one is made on demand),
 * `pointsAdd`, A's seeding / grouping / withdrawal. The rating snapshot is
 * taken now when B started (a late entrant), otherwise at B's round 1.
 */
export function buildCopiedPlayerData(
  source: MovablePlayer,
  opts: { destinationTournamentId: string; startingRank: number; destStarted: boolean },
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const field of COPIED_PLAYER_FIELDS) data[field] = source[field] ?? null;
  // A JSON column: null would need Prisma.JsonNull; absent is the column default.
  if (data.registeredBy === null) delete data.registeredBy;
  if (data.feeTier === null) delete data.feeTier;
  return {
    ...data,
    tournamentId: opts.destinationTournamentId,
    startingRank: opts.startingRank,
    active: true,
    ...(opts.destStarted ? lateEntrySnapshot(source) : { ratingNationalAtStart: null, ratingInternationalAtStart: null }),
  };
}

/** A row that joins a started B: the at-start snapshot is taken now. */
export function lateEntrySnapshot(player: { ratingNational: number; ratingInternational: number }): {
  ratingNationalAtStart: number;
  ratingInternationalAtStart: number;
} {
  return { ratingNationalAtStart: player.ratingNational, ratingInternationalAtStart: player.ratingInternational };
}

/** A's row once the player moved on: withdrawn, every game kept. */
export function buildWithdrawnSourceData(opts: { now: Date; reason: string }): {
  active: false;
  withdrawnAt: Date;
  withdrawnReason: string;
} {
  return { active: false, withdrawnAt: opts.now, withdrawnReason: opts.reason };
}

/** Reactivating the withdrawn row B holds for a player moving back. */
export function buildReactivatedData(): { active: true; withdrawnAt: null; withdrawnReason: null } {
  return { active: true, withdrawnAt: null, withdrawnReason: null };
}

export interface ReactivationCandidate {
  id: string;
  active: boolean;
  userId: string | null;
  fideId: string | null;
  nationalId: string | null;
  /** Compared when both rows carry it (a userId match needs the same name). */
  name?: string | null;
  /** Compared when both rows carry it (a differing birth date: two people). */
  birthDate?: Date | null;
}

type ReactivationIdentity = Pick<ReactivationCandidate, "userId" | "fideId" | "nationalId" | "name" | "birthDate">;

const trimmed = (v: string | null | undefined): string => (v ?? "").trim();
const differs = (a: string | null | undefined, b: string | null | undefined): boolean =>
  trimmed(a) !== "" && trimmed(b) !== "" && trimmed(a) !== trimmed(b);
const normName = (v: string | null | undefined): string => trimmed(v).replace(/\s+/g, " ").toLowerCase();

/**
 * Two people, whatever key matched: an id both rows carry differs, or the
 * birth date (the identity rule of `isSamePerson`, src/lib/event/moved-out.ts).
 */
function contradicts(mover: ReactivationIdentity, c: ReactivationIdentity): boolean {
  return (
    differs(mover.userId, c.userId) ||
    differs(mover.fideId, c.fideId) ||
    differs(mover.nationalId, c.nationalId) ||
    (mover.birthDate != null && c.birthDate != null && mover.birthDate.getTime() !== c.birthDate.getTime())
  );
}

/**
 * Moving back (B → A after A → B): the withdrawn row A still holds for this
 * person is reactivated instead of creating a third row — when it is found
 * unambiguously. The recorded move link (a PLAYER_MOVED audit naming the
 * mover as the copy of a row) wins; otherwise exactly one withdrawn row with
 * the same userId, else the same FIDE id, else the same national id. Two or
 * more matches on a key are ambiguous → null (a new row is created).
 *
 * A row that contradicts the mover (another FIDE id / national id / account,
 * another birth date) is never a match; a userId match also needs the same
 * name when both carry one — one account manages several players (a parent
 * with children), as in `isSamePerson`.
 */
export function findReactivationCandidate(
  mover: ReactivationIdentity,
  candidates: readonly ReactivationCandidate[],
  linkedRowIds: readonly string[] = [],
): string | null {
  const withdrawn = candidates.filter((c) => !c.active);
  const linked = withdrawn.filter((c) => linkedRowIds.includes(c.id));
  if (linked.length === 1) return linked[0].id;
  for (const key of ["userId", "fideId", "nationalId"] as const) {
    const value = mover[key]?.trim();
    if (!value) continue;
    const matches = withdrawn.filter(
      (c) =>
        c[key]?.trim() === value &&
        !contradicts(mover, c) &&
        !(key === "userId" && normName(mover.name) !== "" && normName(c.name) !== "" && normName(mover.name) !== normName(c.name)),
    );
    if (matches.length === 1) return matches[0].id;
    if (matches.length > 1) return null;
  }
  return null;
}

/** The rounds of a tournament that count as started (PENDING rounds are placeholders). */
export const startedWhere = (tournamentId: string) => ({ tournamentId, status: { not: "PENDING" as const } });

/**
 * A group is a WAM's (F-A5): anywhere else it would be a stray value — the
 * route answers 400 validationFailed with this issue.
 */
export function moveGroupIssue(
  group: string | undefined,
  destinationType: TournamentType,
): { path: string[]; message: string } | null {
  if (group !== undefined && !isSystem(destinationType, "WAM")) {
    return { path: ["group"], message: "group: the destination is not a WAM" };
  }
  return null;
}

/**
 * The move link of a mover: the rows of `fromTournamentId` that recorded
 * `PLAYER_MOVED` audits (of the mover's tournament) name as the source of
 * the mover's row — the row the mover was copied from.
 */
export function moveLinkedRowIds(
  moveAudits: readonly { payload: unknown }[],
  fromTournamentId: string,
  moverId: string,
): string[] {
  return moveAudits.flatMap((a) => {
    const meta = (a.payload as { meta?: { fromTournamentId?: string; moves?: { sourcePlayerId: string; targetPlayerId: string }[] } })?.meta;
    if (meta?.fromTournamentId !== fromTournamentId) return [];
    return (meta.moves ?? []).filter((m) => m.targetPlayerId === moverId).map((m) => m.sourcePlayerId);
  });
}

/** Moving back: a mover whose withdrawn row in the target is reactivated. */
export interface Reactivation {
  sourcePlayerId: string;
  targetPlayerId: string;
  name: string;
}

/** The reactivations of the movers, in their order. */
export function reactivationsOf(
  ordered: readonly { id: string; name: string }[],
  reactivate: ReadonlyMap<string, string>,
): Reactivation[] {
  return ordered
    .filter((p) => reactivate.has(p.id))
    .map((p) => ({ sourcePlayerId: p.id, targetPlayerId: reactivate.get(p.id)!, name: p.name }));
}

/**
 * The explained block of each acceptable phase (consequence names both
 * tournaments). Moving back, the consequence ends with `returning` — who
 * returns to their earlier entry, with its games — and the body lists them
 * (`reactivations`), so the arbiter knows before accepting. Its `error` is
 * the block's reason, not a refusal: the block is acceptable (Altbach
 * FINDING-23 — the old texts said players "can no longer be moved").
 */
export function phaseBlock(
  code: "MOVE_SOURCE_STARTED" | "MOVE_DEST_STARTED",
  names: { source: string; target: string },
  back: { returning: string; reactivations: Reactivation[] },
): BlockInstance {
  const params = { ...names, returning: back.returning };
  return {
    code,
    error: { ns: "blocks", key: `reason.${code}`, params },
    params,
    extra: { reactivations: back.reactivations },
  };
}

/**
 * The phase as of the Tournament rows against the one the writes followed:
 * a round of either side paired since then answers the block it now needs
 * (none when the phase is unchanged).
 */
export function phaseChangeBlockCode(
  recheck: MovePlan,
  lockedPlan: MovePlan,
): "MOVE_SOURCE_STARTED" | "MOVE_DEST_STARTED" | undefined {
  if (recheck.phase !== lockedPlan.phase) {
    return recheck.blocks.find((c) => !lockedPlan.blocks.includes(c)) ?? recheck.blocks[0] ?? lockedPlan.blocks[0];
  }
  return undefined;
}

/** A game of a moved player without a result in the source's open round (MOVE_OPEN_GAME). */
export function openGameBlock(
  open: { players: string[]; round: number },
  ordered: readonly { id: string; name: string }[],
  sourceName: string,
): BlockInstance {
  const names = ordered.filter((p) => open.players.includes(p.id)).map((p) => p.name).join(", ");
  const params = { names, round: open.round, source: sourceName };
  return {
    code: "MOVE_OPEN_GAME",
    error: { ns: "blocks", key: "reason.MOVE_OPEN_GAME", params },
    params,
  };
}
