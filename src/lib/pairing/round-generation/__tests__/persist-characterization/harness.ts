/**
 * Driver of the persist characterization (docs/plans/entropy-refactoring-round-2.md,
 * Issue 2, step 0): builds a tournament in the in-memory world (world.ts),
 * the generation context the rounds POST hands to `generateRounds` after its
 * prelude (src/lib/pairing/round-generation/context.ts), runs the real
 * planner and persist (dispatch.ts) against the recording `db`, and returns
 * the ordered statement log with the answer.
 *
 * A test file using it must mock the boundaries listed in mocks.ts
 * (`@/lib/db` → the recorder, audit, notification, engine, Chess960 draw,
 * row ids, `next/server`).
 */
import type { RoundGenerationContext, StartingOrderOverride } from "@/lib/pairing/round-generation/context";
import { loadRoundTranslators } from "@/lib/pairing/round-generation/context";
import { generateRounds } from "@/lib/pairing/round-generation/dispatch";
import { simulateGenerationOverrides, type OverrideStep } from "@/lib/pairing/round-generation/overrides";
import { getByeResult } from "@/lib/pairing/converter";
import { isKnockoutSystem, isRoundRobinSystem, isSystem, isTeamTournament } from "@/lib/tournament-types";
import type { BlockInstance } from "@/lib/blocks/response";
import type { Stage, StageGroup, Tournament } from "@/generated/prisma/client";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { resetRowIds } from "./mocks";
import { emptyWorld, installWorld, type RoundRow, type World } from "./world";

export const TOURNAMENT_ID = "t1";

/** A tournament row of `type` with the columns every generator reads (Prisma defaults otherwise). */
export function tournamentRow(type: string, fields: Record<string, unknown> = {}): World["tournament"] {
  return {
    id: TOURNAMENT_ID,
    name: "Characterization",
    type,
    status: "SETUP",
    rounds: 5,
    boardCount: 2,
    replays: 1,
    rrMode: "standard",
    rrSortOrder: "rank",
    rrHostPlayerId: null,
    sortingDisplay: "NATIONAL_RATING",
    colorForHome: "WHITE",
    allBoardsSameColor: false,
    fideRatingType: "FIDE_STANDARD",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    matchPointsForBye: 2,
    pairingEngine: "BBP_PAIRINGS",
    pairingAlgorithm: "DUTCH",
    accelerationType: "NONE",
    initialColor: "AUTO",
    clubProtection: false,
    clubProtectionUntilRound: null,
    clubProtectionMinScore: null,
    fideMode: "NONE",
    chess960: false,
    chess960Mode: "ROUND",
    chess960Sp: null,
    koBracketFormat: null,
    koGrandFinalMode: null,
    koGamesPerMatch: 1,
    koSeedingMethod: "BY_RATING",
    koThirdPlaceMatch: false,
    koTotalRounds: null,
    koTiebreakPolicy: "MANUAL",
    unratedHandling: "KEEP",
    unratedDefaultRating: null,
    ...fields,
  };
}

/** A stage row (the implicit stage of a classic tournament unless told otherwise). */
export function stageRow(pairingSystem: string, fields: Record<string, unknown> = {}): World["stages"][number] {
  return {
    id: "stage-0",
    tournamentId: TOURNAMENT_ID,
    index: 0,
    name: "",
    pairingSystem,
    status: "PENDING",
    rounds: 5,
    config: {},
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
    ...fields,
  };
}

let injectedTournamentFields: Record<string, unknown> = {};

/** Run `fn` with `fields` set on every tournament it builds (invariants.test.ts: Chess960 on everywhere). */
export async function withTournamentFields<T>(fields: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  injectedTournamentFields = fields;
  try {
    return await fn();
  } finally {
    injectedTournamentFields = {};
  }
}

/** A fresh world (row ids counted from 1 again). */
export function newWorld(type: string, tournament: Record<string, unknown> = {}, stage: Record<string, unknown> = {}): World {
  resetRowIds();
  return emptyWorld(tournamentRow(type, { ...tournament, ...injectedTournamentFields }), stageRow(type, stage));
}

/** `count` players p1…pn, ratings descending (starting rank = rating order). */
export function addPlayers(world: World, count: number, extra: (i: number) => Record<string, unknown> = () => ({})): string[] {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = `p${world.players.length + 1}`;
    world.players.push({
      id,
      tournamentId: TOURNAMENT_ID,
      name: `P${world.players.length + 1}`,
      title: null,
      startingRank: world.players.length + 1,
      active: true,
      ratingNational: 2200 - world.players.length * 40,
      ratingInternational: 0,
      ratingNationalAtStart: null,
      ratingInternationalAtStart: null,
      clubNumber: null,
      subgroupId: null,
      group: null,
      ...extra(i),
    });
    ids.push(id);
  }
  return ids;
}

/** `count` teams t1…tn of `boards` players each (team i: ti.1 … ti.b). */
export function addTeams(world: World, count: number, boards = 2): string[] {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = world.teams.length + 1;
    const id = `t${n}`;
    const members = [];
    for (let b = 1; b <= boards; b++) {
      const player = {
        id: `t${n}.${b}`,
        tournamentId: TOURNAMENT_ID,
        name: `T${n}.${b}`,
        title: null,
        startingRank: world.players.length + 1,
        active: true,
        ratingNational: 2200 - n * 60 - b * 10,
        ratingInternational: 0,
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
        clubNumber: null,
        subgroupId: null,
        group: null,
      };
      world.players.push(player);
      members.push({ teamId: id, playerId: player.id, boardNumber: b, player });
    }
    world.teams.push({ id, tournamentId: TOURNAMENT_ID, name: `T${n}`, shortName: null, startingRank: n, active: true, members });
    ids.push(id);
  }
  return ids;
}

export interface GenerationOptions {
  nextRoundNumber: number;
  /** Index of the active stage in `world.stages` (default 0). */
  stageIndex?: number;
  manual?: boolean;
  manualBracketSide?: "WINNER" | "LOSER" | null;
  /** Acknowledged blocks: the prelude's `simulateGenerationOverrides` makes the steps and the planned state. */
  acknowledged?: BlockInstance["code"][];
  startingOrderOverride?: StartingOrderOverride | null;
  isMultiStage?: boolean;
  /** The id of the stage after the active one (null: terminal). */
  nextStageId?: string | null;
}

let injectedAcknowledgements: BlockInstance["code"][] = [];

/**
 * Run `fn` with `codes` acknowledged on top of every generation's own
 * (invariants.test.ts: PARTICIPANTS_NOT_SORTED changes no planned state, so
 * its only trace is the BLOCK_OVERRIDDEN entry `writeAcceptedOverrides`
 * writes — wherever the generator calls it).
 */
export async function withAcknowledged<T>(codes: BlockInstance["code"][], fn: () => Promise<T>): Promise<T> {
  injectedAcknowledgements = codes;
  try {
    return await fn();
  } finally {
    injectedAcknowledgements = [];
  }
}

let injectedStartingOrder: StartingOrderOverride | null = null;

/**
 * Run `fn` with every round-1 generation forced over an unsorted start (the
 * prelude's `startingOrderOverride`, a fresh copy per generation) unless the
 * generation states its own (invariants.test.ts: which generators record the
 * override on their own ROUND_GENERATED entry).
 */
export async function withForcedStart<T>(override: StartingOrderOverride, fn: () => Promise<T>): Promise<T> {
  injectedStartingOrder = override;
  try {
    return await fn();
  } finally {
    injectedStartingOrder = null;
  }
}

/** The latest non-PENDING round before `nextRoundNumber`: the prelude's `predecessorRoundId`. */
function predecessor(world: World, nextRoundNumber: number): string | null {
  if (nextRoundNumber === 1) return null;
  const before = world.rounds
    .filter((r) => r.status !== "PENDING" && r.roundNumber < nextRoundNumber)
    .sort((a, b) => b.roundNumber - a.roundNumber);
  return before[0]?.id ?? null;
}

/** The context the rounds POST prelude (prelude.ts) builds, from the world as it is now. */
export async function makeCtx(world: World, opts: GenerationOptions): Promise<RoundGenerationContext> {
  const t = await loadRoundTranslators();
  const stage = structuredClone(world.stages[opts.stageIndex ?? 0]) as unknown as Stage;
  const stageSystem = stage.pairingSystem;
  const isMultiStage = opts.isMultiStage ?? world.stages.length > 1;
  let tournament = structuredClone(world.tournament) as unknown as Tournament;
  let activeStage = stage;
  let acceptedOverrides: OverrideStep[] = [];
  const acknowledged = [...(opts.acknowledged ?? []), ...injectedAcknowledgements];
  if (acknowledged.length > 0) {
    ({ tournament, activeStage, steps: acceptedOverrides } = simulateGenerationOverrides({
      tournament,
      activeStage,
      isMultiStage,
      overrides: acknowledged.map((code) => ({ code }) as BlockInstance),
      nextRoundNumber: opts.nextRoundNumber,
    }));
  }
  const stageGroups = structuredClone(world.stageGroups.filter((g) => g.stageId === stage.id)) as unknown as StageGroup[];
  const nextStage = opts.nextStageId ? (world.stages.find((s) => s.id === opts.nextStageId) as unknown as Stage) : null;
  const ids = world.players.map((p) => p.id);
  const withdrawn = world.players.filter((p) => !p.active).map((p) => p.id);
  const startingOrderOverride =
    opts.startingOrderOverride !== undefined
      ? opts.startingOrderOverride
      : injectedStartingOrder && opts.nextRoundNumber === 1
        ? structuredClone(injectedStartingOrder)
        : null;
  return {
    id: TOURNAMENT_ID,
    session: { user: { id: "u1", role: "ARBITER" } } as unknown as RoundGenerationContext["session"],
    tournament,
    force: Boolean(startingOrderOverride),
    engineOverride: null,
    startingOrderOverride,
    manual: opts.manual ?? false,
    manualBracketSide: opts.manualBracketSide ?? null,
    unratedLottery: false,
    acceptedOverrides,
    activeStage,
    stageSystem,
    stageSwissOverrides: {},
    isMultiStage,
    nextStageAfterActive: nextStage,
    isPlayoffRoundRobin: Boolean(stage.isPlayoff) && isSystem(stageSystem, "ROUND_ROBIN"),
    isKnockout: isKnockoutSystem(stageSystem),
    isPlacement: isSystem(stageSystem, "PLACEMENT_BRACKET"),
    rrMode: isRoundRobinSystem(stageSystem) ? String(tournament.rrMode ?? "standard") : null,
    stageGroups,
    tournamentRoundsSync: (totalRounds: number) => (isMultiStage ? {} : { rounds: totalRounds }),
    nextRoundNumber: opts.nextRoundNumber,
    participantIds: opts.nextRoundNumber === 1 ? ids : null,
    withdrawnParticipantIds: withdrawn,
    // As the prelude: the withdrawn teams of a team type (`null` otherwise).
    withdrawnTeamIds: isTeamTournament(tournament.type)
      ? world.teams.filter((t) => t.active === false).map((t) => t.id)
      : null,
    predecessorRoundId: predecessor(world, opts.nextRoundNumber),
    byeResult: getByeResult(tournament.pointsForBye),
    t,
  };
}

/** One generation as recorded: every statement, the side effects, the answer. */
export interface Recording {
  /** The active stage's pairing system the generation dispatched on. */
  stageSystem: string;
  log: string[];
  status: number | "threw";
  body: unknown;
  /** Whether a forced unsorted start was attached to a ROUND_GENERATED entry (null: none was forced). */
  startingOrderRecorded: boolean | null;
}

/**
 * Run `generateRounds` (dispatch.ts: plan, then persist) on the world. The
 * log covers the planner's reads, the transaction and what follows its
 * commit; it is cleared first, so a scenario may run earlier generations
 * (unpinned) before the one it records.
 */
export async function generate(world: World, opts: GenerationOptions): Promise<Recording> {
  recorder.reset();
  installWorld(world);
  const ctx = await makeCtx(world, opts);
  try {
    const response = (await generateRounds(ctx)) as unknown as { status: number; body: unknown };
    return {
      stageSystem: ctx.stageSystem,
      log: [...recorder.log],
      status: response.status,
      body: response.body,
      startingOrderRecorded: ctx.startingOrderOverride ? Boolean(ctx.startingOrderOverride.recorded) : null,
    };
  } catch (err) {
    return {
      stageSystem: ctx.stageSystem,
      log: [...recorder.log],
      status: "threw",
      body: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      startingOrderRecorded: null,
    };
  }
}

export type ResultRule = (round: RoundRow, game: { whitePlayerId: string; blackPlayerId: string | null }) => string;

export const whiteWins: ResultRule = () => "WHITE_WIN";

/**
 * Play every open round: each game gets `rule`'s result (a bye keeps its
 * own), each team match the home team wins every board, and the round is
 * COMPLETED.
 */
export function playOpenRounds(world: World, rule: ResultRule = whiteWins): void {
  for (const round of world.rounds) {
    if (round.status !== "PAIRED" && round.status !== "IN_PROGRESS") continue;
    for (const game of round.pairings) {
      if (game.blackPlayerId !== null) game.result = rule(round, game);
    }
    for (const match of round.teamPairings) {
      if (match.awayTeamId === null) continue;
      for (const board of match.boardPairings) {
        if (board.blackPlayerId !== null) board.result = board.whiteIsHome === false ? "BLACK_WIN" : "WHITE_WIN";
      }
      match.homeScore = match.boardPairings.length;
      match.awayScore = 0;
    }
    round.status = "COMPLETED";
  }
}
