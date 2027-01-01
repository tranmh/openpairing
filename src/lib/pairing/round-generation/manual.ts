import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nextPowerOf2 } from "@/lib/knockout";
import { buildExcludedRoundPairings, getByeResult } from "@/lib/pairing/converter";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";
import { blockAnswer, refusalAnswer } from "./block-answer";
import { unsupportedTeamOptionBlock } from "@/lib/blocks/generation";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound, placeholderGoneAnswer } from "./persist-round";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedPairing,
  type PlannedRoundFields,
  type PlanResult,
} from "./plan";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { loadSwissRoundGroups, writeSwissRoundGroups, type SwissRoundGroups } from "@/lib/swiss-groups/round";

/**
 * The hand-made round (`POST /api/tournaments/[id]/rounds?manual=1`) for all
 * seven tournament types — docs/plans/arbiter-flexibility.md, Phase 2.
 *
 * Whatever goes wrong with automatic generation, the arbiter can create the
 * next round and pair it by hand; the tournament then continues normally (the
 * following round is generated automatically again). The prelude has already
 * run every guard: for a hand-made round an unfinished earlier round and a
 * finished round-robin / WAM schedule are acknowledgeable blocks, a pending
 * stage transition and a type changed meanwhile never are.
 *
 * What the round is, per system of the active stage:
 *
 * - SWISS: one bye row per active player (excluded players get their
 *   announced bye), paired in the editor — the engine is skipped entirely.
 * - ROUND_ROBIN, WAM: an empty round appended after the schedule (the
 *   acknowledged SCHEDULE_ALREADY_GENERATED raised the planned rounds by one);
 *   before any schedule exists it is the manual round-robin mode's empty round.
 * - SWISS_TEAM, RR_TEAM: an empty round, filled in the team pairing editor
 *   (PATCH …/rounds/[n]/team-pairings).
 * - KNOCKOUT, KNOCKOUT_TEAM: an empty bracket round with the next
 *   `koRoundIndex` of its bracket side (winner bracket; double elimination:
 *   the side the arbiter picks, `?bracket=WINNER|LOSER`). The editor's order
 *   numbers its slots, so the normal advancement reads its winners.
 *
 * - WAM whose groups play a knockout: none. A match belongs to its group by
 *   its slot, which the editor would number anew.
 *
 * A PENDING placeholder for the round number (backup restore, a bye request)
 * is reused, locked first, so its exclusions survive.
 */
export async function generateManualRound(ctx: RoundGenerationContext): Promise<NextResponse> {
  const planned = await planManualRound(ctx);
  if (!planned.ok) return planned.response;
  return persistManualRound(ctx, planned.plan);
}

/** The hand-made round's plan: the round row's columns and, for Swiss, its bye rows. Reads only. */
export async function planManualRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { stageSystem } = ctx;
  if (ctx.groupKnockout) return refused(NextResponse.json({ error: ctx.t.tApi("manualRoundNotSupported") }, { status: 400 }));
  if (isSystem(stageSystem, "SWISS")) return planManualSwissRound(ctx);
  if (isSystem(stageSystem, "KNOCKOUT", "KNOCKOUT_TEAM")) return planManualKnockoutRound(ctx);
  if (isSystem(stageSystem, "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM")) {
    return planEmptyManualRound(ctx, {
      mode: MODE_BY_SYSTEM[stageSystem as keyof typeof MODE_BY_SYSTEM],
      data: isSystem(stageSystem, "WAM") ? { wamPhase: "GROUP" } : {},
    });
  }
  // PLACEMENT_BRACKET (a pipeline stage, not one of the seven types): its
  // bracket places every entrant and has no hand-made variant.
  return refused(NextResponse.json({ error: ctx.t.tApi("manualRoundNotSupported") }, { status: 400 }));
}

/**
 * Write a hand-made round: the round (a PENDING placeholder reused, locked
 * first), its rows, the tournament / stage side. The answer is the created
 * round as the views read it.
 */
export async function persistManualRound(ctx: RoundGenerationContext, plan: GenerationPlan): Promise<NextResponse> {
  const placeholderId = plan.data.placeholderRoundId;
  const koTotalRounds = plan.data.koTotalRounds;
  const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
    // A PENDING placeholder read by the plan: locked first (global lock order,
    // src/lib/rounds/lock.ts), its pairings and team matches dropped, its
    // exclusions kept. Without one: a PENDING round with this number created
    // since the read is discarded (a bye-request placeholder; normally a no-op).
    // Difference to verify (entropy round 2): Swiss clears only the Pairing rows — harmless: a Swiss round has no team matches.
    placeholder: {
      kind: "lockOrDiscard",
      id: typeof placeholderId === "string" ? placeholderId : null,
      clear: "pairingsAndTeamPairings",
    },
    beforeRounds: plan.data.groupWrite ? (tx) => writeSwissRoundGroups(tx, plan.data.groupWrite as unknown as SwissRoundGroups["write"]) : undefined,
    // The first knockout bracket round fixes the bracket's length.
    tournamentStep: { kind: "start", ...(typeof koTotalRounds === "number" ? { alsoSet: { koTotalRounds } } : {}) },
    // Swiss: a player withdrawn after the plan seeded their bye row (Phase 4
    // race, final review finding 7); the other systems' rounds start empty.
    recheckWithdrawn: "players",
    load: (rounds) => loadCreatedRound(rounds[0].id, plan.data.team === true),
    // Difference to verify (entropy round 2): published and audited even when the load found no round (Swiss and
    // Swiss team skip both then) — harmless: it is missing only if deleted right after the commit.
    publish: "all",
    audit: { meta: plan.data.audit as Record<string, unknown>, startingOrder: true },
  });
  if (persisted.status === "placeholderGone") return placeholderGoneAnswer(ctx);
  return NextResponse.json(persisted.loaded, { status: 201 });
}

/** Audit `mode` of the hand-made round per system (`swiss-manual` / `round-robin-manual` predate Phase 2). */
const MODE_BY_SYSTEM = {
  SWISS: "swiss-manual",
  ROUND_ROBIN: "round-robin-manual",
  WAM: "wam-manual",
  SWISS_TEAM: "swiss-team-manual",
  RR_TEAM: "rr-team-manual",
  KNOCKOUT: "knockout-manual",
  KNOCKOUT_TEAM: "knockout-team-manual",
} as const;

/** The bracket side of a hand-made knockout round. */
export type ManualBracketSide = "WINNER" | "LOSER";

/** `?bracket=` of the request; null when absent or not a side. */
export function parseBracketSide(value: string | null): ManualBracketSide | null {
  return value === "WINNER" || value === "LOSER" ? value : null;
}

async function findPlaceholder(ctx: RoundGenerationContext) {
  return db.round.findFirst({
    where: { tournamentId: ctx.id, roundNumber: ctx.nextRoundNumber, status: "PENDING" },
    select: { id: true },
  });
}

const PLAYER_SELECT = {
  id: true,
  name: true,
  ratingNational: true,
  ratingInternational: true,
  startingRank: true,
} as const;

/** The created round as the views read it: individual pairings, or team matches. */
async function loadCreatedRound(roundId: string, team: boolean) {
  if (team) {
    return db.round.findUnique({
      where: { id: roundId },
      include: {
        teamPairings: {
          orderBy: TEAM_MATCH_ORDER,
          include: {
            homeTeam: { select: { id: true, name: true, shortName: true } },
            awayTeam: { select: { id: true, name: true, shortName: true } },
            boardPairings: {
              orderBy: { boardNumber: "asc" },
              include: { whitePlayer: { select: PLAYER_SELECT }, blackPlayer: { select: PLAYER_SELECT } },
            },
          },
        },
      },
    });
  }
  return db.round.findUnique({
    where: { id: roundId },
    include: {
      pairings: {
        orderBy: { boardNumber: "asc" },
        include: { whitePlayer: { select: PLAYER_SELECT }, blackPlayer: { select: PLAYER_SELECT } },
      },
    },
  });
}

/**
 * SWISS: skip the engine and seed every active player into a bye row of their
 * own, ordered by starting rank; the arbiter pairs them in the editor (which
 * can seat a bye player on another row's black side). Unblocks late rounds in
 * which no legal automatic pairing exists — without weakening any rule, since
 * the manual save already permits rematches. A single remaining active player
 * is allowed (they just get a bye).
 */
async function planManualSwissRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { id, tournament, nextRoundNumber, byeResult } = ctx;

  const allPlayers = await db.player.findMany({
    where: { tournamentId: id },
    orderBy: { startingRank: "asc" },
    select: { id: true, active: true },
  });
  // Announced byes: APPROVED (and arbiter AUTO) exclusions of a PENDING
  // placeholder pair the player out; PENDING requests await review.
  const placeholder = await findPlaceholder(ctx);
  const excludedRoundEntries = placeholder
    ? await db.excludedRound.findMany({
        where: { roundId: placeholder.id, status: { in: ["AUTO", "APPROVED"] } },
        select: { playerId: true },
      })
    : [];
  const excludedPlayerIds = new Set(excludedRoundEntries.map((e) => e.playerId));
  // A cut-seeded stage of a pipeline (final review, finding 11): only the
  // players its transition brought in — not the ones cut after the previous
  // stage. The stage's ranking reads exactly that roster.
  const roster = ctx.isMultiStage
    ? await db.stageSlot.findMany({
        where: { stageId: ctx.activeStage.id, entryRank: { not: null }, playerId: { not: null } },
        select: { playerId: true },
      })
    : [];
  const rosterIds = new Set(roster.map((slot) => slot.playerId));
  const players = allPlayers.filter(
    (p) => p.active && !excludedPlayerIds.has(p.id) && (rosterIds.size === 0 || rosterIds.has(p.id)),
  );
  if (players.length < 1) return refused(refusalAnswer(ctx, "minOneActivePlayerRequired"));
  const inGroups = await loadSwissRoundGroups(tournament, ctx.activeStage, ctx.t);
  if (!inGroups.ok) return inGroups;
  const { groupOf, write: groupWrite } = inGroups.groups;
  if (groupOf.size > 0) players.sort((a, b) => (groupOf.get(a.id) ?? 0) - (groupOf.get(b.id) ?? 0));

  const requestedByeResult = getByeResult(tournament.pointsForRequestedBye);

  const rows: PlannedPairing[] = [];
  let boardNumber = 1;
  for (const p of players) {
    rows.push({
      boardNumber: boardNumber++,
      whitePlayerId: p.id,
      blackPlayerId: null,
      result: byeResult,
      isManual: true,
    });
  }
  // A withdrawn player gets no row, not even the requested bye of an
  // exclusion still on file (FIDE C.04.2 Art. 3.2; D4 Q6).
  for (const row of buildExcludedRoundPairings({
    excludedPlayerIds: [...excludedPlayerIds].filter((pid) => allPlayers.some((p) => p.id === pid && p.active)),
    startBoardNumber: boardNumber,
    byeResult: requestedByeResult,
    roundId: "",
  })) {
    rows.push({
      boardNumber: row.boardNumber,
      whitePlayerId: row.whitePlayerId,
      blackPlayerId: row.blackPlayerId,
      result: row.result,
    });
  }

  return makePlan("manual", "swiss", nextRoundNumber, [plannedRound(nextRoundNumber, {}, rows)], {
    placeholderRoundId: placeholder?.id ?? null,
    team: false,
    audit: { mode: MODE_BY_SYSTEM.SWISS },
    ...(groupWrite ? { groupWrite } : {}),
  });
}

/**
 * ROUND_ROBIN, WAM, SWISS_TEAM, RR_TEAM: an empty round. Individual rounds are
 * filled in the pairing editor (PATCH …/pairings), team rounds in the team
 * pairing editor (PATCH …/team-pairings).
 */
async function planEmptyManualRound(
  ctx: RoundGenerationContext,
  opts: { mode: string; data: PlannedRoundFields },
): Promise<PlanResult> {
  const placeholder = await findPlaceholder(ctx);
  return makePlan("manual", "empty", ctx.nextRoundNumber, [plannedRound(ctx.nextRoundNumber, opts.data)], {
    placeholderRoundId: placeholder?.id ?? null,
    team: isTeamSystem(ctx.stageSystem),
    audit: { mode: opts.mode },
  });
}

/**
 * KNOCKOUT / KNOCKOUT_TEAM: an empty bracket round. Its `koRoundIndex` is the
 * next one of its side among the stage's classical bracket rounds (tiebreak
 * sub-rounds share their parent's index), so labels and the double
 * elimination intake schedule stay continuous. The first bracket round sets
 * `koTotalRounds` from the active field, as the automatic first round does.
 */
async function planManualKnockoutRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { id, tournament, activeStage, stageSystem, nextRoundNumber } = ctx;
  const team = isSystem(stageSystem, "KNOCKOUT_TEAM");
  const doubleElim = tournament.koBracketFormat === "DOUBLE_ELIMINATION";
  if (team && doubleElim) {
    return refused(blockAnswer(unsupportedTeamOptionBlock({ option: "DOUBLE_ELIMINATION" }), id, ctx.t));
  }
  let side: ManualBracketSide = "WINNER";
  if (doubleElim) {
    if (!ctx.manualBracketSide) {
      return refused(NextResponse.json(
        { error: ctx.t.tApi("koBracketSideRequired"), code: "KO_BRACKET_SIDE_REQUIRED" },
        { status: 400 },
      ));
    }
    side = ctx.manualBracketSide;
  }

  const last = await db.round.findFirst({
    where: {
      tournamentId: id,
      stageId: activeStage.id,
      koBracketType: side,
      koTiebreakStage: null,
      status: { not: "PENDING" },
    },
    orderBy: { koRoundIndex: "desc" },
    select: { koRoundIndex: true },
  });
  const koRoundIndex = last ? (last.koRoundIndex ?? 0) + 1 : 0;

  // The bracket's length, fixed by its first round (labels Final / Semifinal…).
  let koTotalRounds: number | null = null;
  if (tournament.koTotalRounds === null || tournament.koTotalRounds === undefined) {
    const field = team
      ? await db.team.count({ where: { tournamentId: id, active: true } })
      : await db.player.count({ where: { tournamentId: id, active: true } });
    koTotalRounds = Math.max(1, Math.log2(nextPowerOf2(Math.max(field, 2))));
  }

  const placeholder = await findPlaceholder(ctx);
  return makePlan(
    "manual",
    "knockout",
    nextRoundNumber,
    [plannedRound(nextRoundNumber, { koBracketType: side, koRoundIndex })],
    {
      placeholderRoundId: placeholder?.id ?? null,
      koTotalRounds,
      team,
      audit: {
        mode: team ? MODE_BY_SYSTEM.KNOCKOUT_TEAM : MODE_BY_SYSTEM.KNOCKOUT,
        bracket: side,
        koRoundIndex,
      },
    },
  );
}
