/**
 * The generation plan (docs/plans/arbiter-flexibility.md, Phase 5).
 *
 * Every round generator is split into `plan(ctx)` — reads, the engine run and
 * the pairing computation, no write at all — and `persist(ctx, plan)` — the
 * transaction and what follows it (answer, notification, audit). The plan is
 * plain JSON: the pairing preview (`POST /rounds?preview=1`) shows it and
 * hands it to the client inside a signed token, and the commit
 * (`POST /rounds` with `previewHash`) persists exactly that plan without
 * running the engine again (preview-hash.ts).
 *
 * The rows of a plan are the `data` of the create statements the generator
 * has always issued, minus the ids only the transaction knows (round id,
 * team-pairing id): `writePlannedRows` adds them. A key a generator never
 * wrote is never present (the column keeps its default).
 */
import type { GameResult, KoTiebreakStage, Prisma, TimeControlType } from "@/generated/prisma/client";
import type { NextResponse } from "next/server";
import { createManyInChunks, newRowId } from "@/lib/row-id";

/** One Pairing row of a planned round (`roundId` added on write). */
export interface PlannedPairing {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  isManual?: boolean;
  koBracketSlot?: number;
  koMatchNumber?: number;
  /** The section of a match the game belongs to (src/lib/match-format/stamp.ts). */
  gameFormat?: TimeControlType | null;
  gameTimeControl?: string | null;
  gameWeight?: number | null;
}

/** One BoardPairing row of a planned team match (`teamPairingId` added on write). */
export interface PlannedBoard {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  /**
   * The side the white player sits for (`BoardPairing.whiteIsHome`, altbach-day
   * FINDING-15). A preview token signed before the column existed carries
   * none: its rows get NULL and the readers infer the side (`boardWhiteIsHome`).
   */
  whiteIsHome: boolean;
}

/** One TeamPairing row and its boards (`roundId` added on write). */
export interface PlannedTeamMatch {
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore?: number;
  awayScore?: number;
  isManual?: boolean;
  koBracketSlot?: number;
  koMatchNumber?: number;
  gameFormat?: TimeControlType | null;
  gameTimeControl?: string | null;
  gameWeight?: number | null;
  boards: PlannedBoard[];
}

/**
 * A team match of a plan from its built boards (`buildMatchBoards`): the
 * boards, and — when a short side already lost boards by forfeit — the score
 * they decide (final review, finding 12). A complete match writes no score,
 * as before.
 */
export function plannedMatch(
  homeTeamId: string,
  awayTeamId: string,
  built: { boards: PlannedBoard[]; homeScore: number; awayScore: number },
  extra: Pick<PlannedTeamMatch, "isManual" | "koBracketSlot" | "koMatchNumber"> = {},
): PlannedTeamMatch {
  return {
    homeTeamId,
    awayTeamId,
    ...extra,
    ...(built.homeScore !== 0 || built.awayScore !== 0
      ? { homeScore: built.homeScore, awayScore: built.awayScore }
      : {}),
    boards: built.boards.map((b) => ({ ...b })),
  };
}

/** The Round columns a generator sets besides number / status / tournament / stage. */
export interface PlannedRoundFields {
  wamPhase?: string;
  koBracketType?: string;
  koRoundIndex?: number | null;
  koTiebreakStage?: KoTiebreakStage;
  koParentRoundNumber?: number;
}

export interface PlannedRound {
  roundNumber: number;
  fields: PlannedRoundFields;
  pairings: PlannedPairing[];
  teamMatches: PlannedTeamMatch[];
}

/** Which persist a plan belongs to (`persistRoundGeneration` dispatches on it). */
export type PlanGenerator =
  | "swiss"
  | "swiss-team"
  | "round-robin"
  | "rr-team"
  | "wam"
  | "playoff-round-robin"
  | "knockout-individual"
  | "knockout-double-elim"
  | "knockout-team"
  | "placement"
  | "manual"
  | "complete-bracket"
  // Regenerating a PAIRED Swiss round (full, or "pair the rest"): persisted
  // by the regenerate route, never by POST /rounds.
  | "swiss-regenerate";

/**
 * What the plan does: create rounds, or — a decided bracket — complete the
 * stage (and the tournament when the stage is the last one).
 */
export type PlanOutcome = "rounds" | "completeStage" | "completeTournament";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface GenerationPlan {
  version: 1;
  generator: PlanGenerator;
  /** The generator's branch (`first`, `advance`, `tiebreak`, `standard`, …). */
  variant: string;
  /** The round number the plan was made for (`ctx.nextRoundNumber`). */
  nextRoundNumber: number;
  outcome: PlanOutcome;
  rounds: PlannedRound[];
  /** Generator-specific values persist needs (placeholder id, koTotalRounds, …): JSON only. */
  data: { [key: string]: Json };
}

/** `plan()` either has a plan or answers what generation would have answered (a block, a 400). */
export type PlanResult = { ok: true; plan: GenerationPlan } | { ok: false; response: NextResponse };

/** A plan step that answers instead of planning (what generation answers there). */
export function refused(response: NextResponse): PlanResult {
  return { ok: false, response };
}

export function makePlan(
  generator: PlanGenerator,
  variant: string,
  nextRoundNumber: number,
  rounds: PlannedRound[],
  data: GenerationPlan["data"] = {},
  outcome: PlanOutcome = "rounds",
): PlanResult {
  return { ok: true, plan: { version: 1, generator, variant, nextRoundNumber, outcome, rounds, data } };
}

export function plannedRound(
  roundNumber: number,
  fields: PlannedRoundFields = {},
  pairings: PlannedPairing[] = [],
  teamMatches: PlannedTeamMatch[] = [],
): PlannedRound {
  return { roundNumber, fields, pairings, teamMatches };
}

/** Drop keys whose value is `undefined` (a key the generator never wrote stays absent). */
function defined<T extends object>(row: T): T {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as T;
}

type RowWriter = Pick<Prisma.TransactionClient, "pairing" | "teamPairing" | "boardPairing">;

/**
 * The Pairing / TeamPairing / BoardPairing rows of a planned round, in plan
 * order, written in batches (altbach-day FINDING-19 / FINDING-27): all
 * pairings in one `createMany`, all team matches in one (their ids made here
 * so that the boards can name them, `newRowId`, increasing in plan order),
 * then all boards in one — three statements (per 500 rows) instead of one
 * per row, which kept a large round's transaction open past its limit. A
 * team match's `matchNumber` is its place in the plan (not part of the
 * plan's rows).
 */
export async function writePlannedRows(tx: RowWriter, roundId: string, round: PlannedRound): Promise<void> {
  const pairings = round.pairings.map((p) => ({ ...defined(p), roundId }));
  if (pairings.length > 0) await createManyInChunks((args) => tx.pairing.createMany(args), pairings);
  // A planned round is a new round (or one whose rows were just deleted): its
  // matches are numbered 1..n in plan order (`TeamPairing.matchNumber`, the
  // order every reader lists them in — src/lib/team/match-order.ts).
  const matches: Prisma.TeamPairingCreateManyInput[] = [];
  const boards: Prisma.BoardPairingCreateManyInput[] = [];
  for (const [index, m] of round.teamMatches.entries()) {
    const { boards: matchBoards, ...match } = m;
    const id = newRowId();
    matches.push({ id, roundId, ...defined(match), matchNumber: index + 1 });
    for (const b of matchBoards) boards.push({ ...defined(b), teamPairingId: id });
  }
  if (matches.length > 0) await createManyInChunks((args) => tx.teamPairing.createMany(args), matches);
  if (boards.length > 0) await createManyInChunks((args) => tx.boardPairing.createMany(args), boards);
}

type RoundWriter = RowWriter & Pick<Prisma.TransactionClient, "round">;

/**
 * A bracket round with no game to play (follow-up F-A7): every row is a bye —
 * the walkovers of withdrawn opponents (FINDING-07). Nobody can enter a
 * result in it, so it is created COMPLETED; left PAIRED it blocked the next
 * round for good (PREVIOUS_ROUND_INCOMPLETE). Knockout (single and double
 * elimination, every bracket) and KNOCKOUT_TEAM; every other system pairs
 * two players or teams in every round.
 */
export function isByeOnlyBracketRound(round: PlannedRound): boolean {
  if (round.fields.koBracketType == null) return false;
  const rows = round.pairings.length + round.teamMatches.length;
  return (
    rows > 0 &&
    round.pairings.every((p) => p.blackPlayerId === null) &&
    round.teamMatches.every((m) => m.awayTeamId === null)
  );
}

/**
 * Create a planned round of the active stage and its rows: the Round row
 * (`status: "PAIRED"` — COMPLETED for a bracket round of byes only,
 * `isByeOnlyBracketRound` —, the plan's columns, the stage and its system),
 * then `writePlannedRows`.
 */
export async function createPlannedRound(
  tx: RoundWriter,
  where: { tournamentId: string; stageId: string; pairingSystem: Prisma.RoundUncheckedCreateInput["pairingSystem"] },
  round: PlannedRound,
) {
  const created = await tx.round.create({
    data: {
      roundNumber: round.roundNumber,
      status: isByeOnlyBracketRound(round) ? "COMPLETED" : "PAIRED",
      tournamentId: where.tournamentId,
      ...defined(round.fields),
      stageId: where.stageId,
      pairingSystem: where.pairingSystem,
    },
  });
  await writePlannedRows(tx, created.id, round);
  return created;
}
