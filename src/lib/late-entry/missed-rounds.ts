/**
 * Late entry — the rounds an entrant missed (docs/plans/arbiter-flexibility.md,
 * Phase 4). Pure: what a late entrant needs, whether a requested set of
 * missed-round results is valid, and the bye rows that store them.
 *
 * A missed round is stored as a bye row in that (COMPLETED) round: a
 * `Pairing` with no opponent and a zero / half / full-point bye result for a
 * player, a `TeamPairing` with no away team for a team. Every reader already
 * understands these rows — standings and tiebreaks (an unplayed round: the
 * Buchholz virtual opponent), the Swiss engine input (the entrant lands in the
 * score group of their points), TRF (`Z` / `H` / `+`), DWZ (not rated).
 * `Player.pointsAdd` is not used: the Swiss engine never sees it.
 *
 * Only systems that pair round by round from the scores take them (Swiss,
 * Swiss team). A round robin, WAM or a bracket has a fixed schedule: a late
 * entrant is added but not paired automatically — the route answers an
 * explained notice with the ways out (`lateEntryNotice`).
 */
import { z } from "zod";
import type { GameResult, RoundStatus } from "@/generated/prisma/client";
import type { BlockCode, WorkaroundId } from "@/lib/blocks/definitions";
import { getByeResult } from "@/lib/pairing/converter";
import { isBracketSystem, isSwissSystem, isTeamSystem, type SystemInput } from "@/lib/tournament-types";

/** The results a missed round can carry. */
export const LATE_ENTRY_RESULTS = ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"] as const;
export type LateEntryResult = (typeof LATE_ENTRY_RESULTS)[number] & GameResult;

export const missedRoundSchema = z.object({
  roundNumber: z.number().int().min(1),
  result: z.enum(LATE_ENTRY_RESULTS),
});
export type MissedRound = z.infer<typeof missedRoundSchema>;

/** At creation (add player / team, bulk import, registration approval, move). */
export const missedRoundsSchema = z.array(missedRoundSchema).max(200);

/** An edit of an existing entrant: `result: null` removes the bye of that round. */
export const missedRoundEditSchema = z.object({
  roundNumber: z.number().int().min(1),
  result: z.enum(LATE_ENTRY_RESULTS).nullable(),
});
export type MissedRoundEdit = z.infer<typeof missedRoundEditSchema>;

/** Body of `PUT …/players/[playerId]/missed-rounds` and `PUT …/teams/[teamId]/missed-rounds`. */
export const missedRoundsBodySchema = z.object({
  missedRounds: z.array(missedRoundEditSchema).min(1).max(200),
  acknowledge: z.array(z.string()).optional(),
  breakGlass: z.boolean().optional(),
});

/**
 * - `before-start`: no round was paired yet — nothing to do.
 * - `byes`: an individual Swiss entrant; missed rounds become bye rows.
 * - `team-byes`: a Swiss team; missed rounds become team bye rows.
 * - `roster`: a player of a team tournament joins a team's roster; the team
 *   played the missed rounds, the player needs no rows.
 * - `not-paired`: a fixed schedule or bracket (round robin, WAM, knockout and
 *   their team forms) — added, but not paired automatically.
 */
export type LateEntryKind = "before-start" | "byes" | "team-byes" | "roster" | "not-paired";

export interface LateEntrySituation {
  kind: LateEntryKind;
  /** Round numbers of the COMPLETED rounds (ascending): the rounds a late entrant may get a bye in. */
  completedRounds: number[];
  /** The lowest PAIRED / IN_PROGRESS round, which the entrant is not in. */
  openRound: number | null;
}

export interface RoundState {
  roundNumber: number;
  status: RoundStatus;
}

export function lateEntrySituation(input: {
  entity: "player" | "team";
  /** The system in effect (the active stage's). */
  system: SystemInput;
  /** The rounds of the stage in effect. */
  rounds: readonly RoundState[];
  /**
   * Whether the tournament started, when the stage in effect has no round
   * yet (an appended knockout stage waiting for its first round). Defaults
   * to "a round of `rounds` is not PENDING".
   */
  started?: boolean;
}): LateEntrySituation {
  const started = input.rounds.filter((r) => r.status !== "PENDING");
  const completedRounds = started
    .filter((r) => r.status === "COMPLETED")
    .map((r) => r.roundNumber)
    .sort((a, b) => a - b);
  const open = started
    .filter((r) => r.status === "PAIRED" || r.status === "IN_PROGRESS")
    .map((r) => r.roundNumber)
    .sort((a, b) => a - b);
  const openRound = open.length > 0 ? open[0] : null;
  if (!(input.started ?? started.length > 0)) return { kind: "before-start", completedRounds: [], openRound: null };

  let kind: LateEntryKind;
  if (input.entity === "player" && isTeamSystem(input.system)) kind = "roster";
  else if (isSwissSystem(input.system)) kind = input.entity === "team" ? "team-byes" : "byes";
  else kind = "not-paired";
  return { kind, completedRounds, openRound };
}

/** An explained notice (a `blocks` definition the route renders with `blockPayload`). */
export interface LateEntryNotice {
  code: Extract<
    BlockCode,
    "LATE_ENTRY_NOT_PAIRED" | "LATE_ENTRY_OPEN_ROUND" | "REINSTATED_OPEN_ROUND" | "REINSTATED_OPEN_ROUND_SEVERAL"
  >;
  params: Record<string, string | number>;
  workarounds: WorkaroundId[];
}

/**
 * What the arbiter must know after adding a late entrant — not a refusal, the
 * entrant IS added:
 * - a fixed schedule / bracket does not pair them automatically
 *   (`LATE_ENTRY_NOT_PAIRED`): create a round by hand, convert to Swiss
 *   (round robin / WAM; Phase 3), or — knockout round 1 still PAIRED — place
 *   them into a free bye slot in the pairing editor;
 * - Swiss with a round already paired (`LATE_ENTRY_OPEN_ROUND`): they are not
 *   in that round; pair them by hand while it is paired, or give them a bye
 *   for it once it is completed.
 */
export function lateEntryNotice(
  situation: LateEntrySituation,
  opts: { system: SystemInput; koFirstRoundPaired?: boolean },
): LateEntryNotice | null {
  if (situation.kind === "not-paired") {
    if (isBracketSystem(opts.system)) {
      return {
        code: "LATE_ENTRY_NOT_PAIRED",
        params: {},
        workarounds: opts.koFirstRoundPaired ? ["placeInByeSlot", "createRoundByHand"] : ["createRoundByHand"],
      };
    }
    return { code: "LATE_ENTRY_NOT_PAIRED", params: {}, workarounds: ["createRoundByHand", "convertToSwiss"] };
  }
  if ((situation.kind === "byes" || situation.kind === "team-byes") && situation.openRound !== null) {
    return { code: "LATE_ENTRY_OPEN_ROUND", params: { round: situation.openRound }, workarounds: ["openPairings"] };
  }
  return null;
}

/** `tournamentApi` keys `validateMissedRounds` answers (src/i18n/__tests__/lib-message-keys.test.ts). */
export const LATE_ENTRY_MESSAGE_KEYS = [
  "missedRoundNotCompleted",
  "missedRoundDuplicate",
  "missedRoundHasGame",
  "missedRoundsNotApplicable",
  "missedRoundHalfByeTeam",
] as const;
export type LateEntryMessageKey = (typeof LATE_ENTRY_MESSAGE_KEYS)[number];

export interface LateEntryViolation {
  key: LateEntryMessageKey;
  params: Record<string, number>;
}

/**
 * The first reason a requested set of missed rounds is refused (400), or null.
 * Only COMPLETED rounds, each once, none where the entrant has a game against
 * an opponent; a team takes a zero-point bye or the tournament's bye (a team
 * bye scores `matchPointsForBye` / `pointsForBye` × boards — there is no half
 * of it). The writer repeats the round and game checks under the round lock.
 */
export function validateMissedRounds(input: {
  kind: LateEntryKind;
  rounds: readonly RoundState[];
  missedRounds: readonly { roundNumber: number; result: LateEntryResult | null }[];
  /** Round numbers where the entrant has a game against an opponent. */
  gameRounds?: ReadonlySet<number>;
}): LateEntryViolation | null {
  if (input.missedRounds.length === 0) return null;
  if (input.kind !== "byes" && input.kind !== "team-byes") {
    return { key: "missedRoundsNotApplicable", params: {} };
  }
  const status = new Map(input.rounds.map((r) => [r.roundNumber, r.status]));
  const seen = new Set<number>();
  for (const m of input.missedRounds) {
    if (seen.has(m.roundNumber)) return { key: "missedRoundDuplicate", params: { round: m.roundNumber } };
    seen.add(m.roundNumber);
    if (status.get(m.roundNumber) !== "COMPLETED") {
      return { key: "missedRoundNotCompleted", params: { round: m.roundNumber } };
    }
    if (input.gameRounds?.has(m.roundNumber)) {
      return { key: "missedRoundHasGame", params: { round: m.roundNumber } };
    }
    if (input.kind === "team-byes" && m.result === "HALF_POINT_BYE") {
      return { key: "missedRoundHalfByeTeam", params: { round: m.roundNumber } };
    }
  }
  return null;
}

/**
 * FIDE mode: a missed round scores zero, or the tournament's requested-bye
 * value (C.04 — an arbiter-awarded bye is a requested bye). Anything else is
 * an explained block whose acceptance revokes FIDE mode (break-glass).
 */
export function fideAllowedLateEntryResults(pointsForRequestedBye: number): LateEntryResult[] {
  const requested = getByeResult(pointsForRequestedBye) as LateEntryResult;
  return requested === "ZERO_POINT_BYE" ? ["ZERO_POINT_BYE"] : ["ZERO_POINT_BYE", requested];
}

/** The missed rounds FIDE mode does not allow (empty = allowed). */
export function fideLateEntryViolations(
  missedRounds: readonly { roundNumber: number; result: LateEntryResult | null }[],
  pointsForRequestedBye: number,
): number[] {
  const allowed = new Set<string>(fideAllowedLateEntryResults(pointsForRequestedBye));
  return missedRounds.filter((m) => m.result !== null && !allowed.has(m.result)).map((m) => m.roundNumber);
}

export interface LateEntryByeRow {
  roundId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: null;
  result: LateEntryResult;
}

/**
 * The bye rows of one player: one per missed round, on the board after the
 * round's last board. Throws for a round it is not given (the writer resolves
 * every round under its lock first).
 */
export function buildLateEntryByeRows(input: {
  playerId: string;
  missedRounds: readonly MissedRound[];
  rounds: ReadonlyMap<number, { id: string; lastBoard: number }>;
}): LateEntryByeRow[] {
  return [...input.missedRounds]
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .map((m) => {
      const round = input.rounds.get(m.roundNumber);
      if (!round) throw new Error(`buildLateEntryByeRows: round ${m.roundNumber} not resolved`);
      return {
        roundId: round.id,
        boardNumber: round.lastBoard + 1,
        whitePlayerId: input.playerId,
        blackPlayerId: null,
        result: m.result,
      };
    });
}
