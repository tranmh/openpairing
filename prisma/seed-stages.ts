import type { PrismaClient } from "../src/generated/prisma/client.js";
import { PLAYER_POOL } from "./seed/players";
import { seedName, seedSlug } from "./seed/names";
import {
  createPlayers,
  createSwissRounds,
  createTiebreaks,
  resultToScore,
} from "./seed/helpers";
// ─── Real domain modules, imported rather than re-implemented ──────────────
// The seed's tsx runtime resolves `../src/...` relative imports (prisma/seed/
// helpers.ts already imports src/lib/knockout/bracket this way), and every
// module below is pure — no `@/lib/db` in its import graph — so the seed uses
// the SAME functions the app uses instead of a hand-rolled copy that would
// silently drift from them.
import { groupLabelForIndex, snakeGroupAssignment } from "../src/lib/stages/groups";
import type { StageNameTranslator } from "../src/lib/stages/stage-names";
import deMessages from "../messages/de.json";
import { buildGroupedRoundRobinSchedule } from "../src/lib/stages/grouped-rr";
import { orderQualifiersForSeeding } from "../src/lib/stages/seeding";
import {
  buildNextRoundSlots,
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  resolveByes,
} from "../src/lib/knockout/bracket";
import {
  finalizePlacementBracket,
  generatePlacementNextRound,
  generatePlacementRound1,
  generatePlacementRoundPairings,
  type PlacementRound,
  type PlacementSlotResult,
} from "../src/lib/knockout/placement-bracket";
import {
  stageCreateSchema,
  validatePipeline,
  type PipelineStageInput,
  type StageConfig,
  type TransitionRule,
} from "../src/lib/validations/stage";

/**
 * Multi-stage pipeline seed data (docs/plans/multi-stage-pipeline.md).
 *
 * Four `DEMO Mehrstufig …` tournaments, one per interesting point of the
 * pipeline life cycle:
 *
 *   1. SETUP          — pipeline authored, nothing generated (builder output).
 *   2. IN_PROGRESS    — stage 0 finished, next stage empty: the exact state in
 *                       which the arbiter's "Stufe abschließen" CTA appears.
 *   3. IN_PROGRESS    — transition already executed, bracket half played.
 *   4. COMPLETED      — Swiss → placement bracket, every place 1..8 decided.
 *
 * Consistency rules this module holds itself to:
 *
 *  - Every `Stage.config` / `transitionRule` is `z.parse`d against
 *    src/lib/validations/stage.ts before it is written, and every pipeline goes
 *    through `validatePipeline` — so a schema change breaks the seed loudly
 *    instead of leaving unloadable rows behind.
 *  - Group assignment is `snakeGroupAssignment`, qualifier seed order is
 *    `orderQualifiersForSeeding` (tier-major for a grouped predecessor), the
 *    grouped round-robin schedule is `buildGroupedRoundRobinSchedule` and the
 *    placement rounds come from the real placement engine. Nothing is
 *    hand-fabricated that a shipped pure function can produce.
 *  - Every `Round` carries `stageId`; bracket rounds carry `koBracketType` /
 *    `koRoundIndex` and their pairings `koBracketSlot` / `koMatchNumber`,
 *    exactly as `POST /api/tournaments/[id]/rounds` writes them.
 *  - `Tournament.type` mirrors stage 0's pairing system and `Tournament.rounds`
 *    is the SUM of the stages' planned rounds — the `from-preset` convention
 *    (src/app/api/tournaments/[id]/stages/from-preset/route.ts).
 *
 * Cleanup: nothing to add to the seed's clean-up (`seed/cleanup.ts`; offline:
 * the recorded tournament's removal). `Stage` cascades from
 * `Tournament`, `StageGroup`/`StageSlot` cascade from `Stage` (and `StageSlot`
 * additionally from `Player`/`Team`), and `Round.stageId` is `SetNull` — which
 * never fires here because the rounds are deleted before the tournament anyway.
 * Deleting the tournament therefore removes the whole pipeline.
 *
 * The one deliberate approximation: qualifier ORDER is derived from a plain
 * "score DESC, then starting rank ASC" ranking rather than from
 * `calculateStandings`, whose tiebreak chain needs the app's `@/lib/db`
 * singleton (a second connection pool, which the seed avoids on purpose — see
 * the `max: 1` comment in seed.ts). The frozen `StageSlot` rows are inert data
 * that nothing re-derives, so the two can never disagree at runtime.
 */

/**
 * The seed's demo data is German (stage names "Vorrunde", "K.o.-Runde", …), so
 * its group labels come from the German bundle — the label the app writes for
 * a German arbiter ("Gruppe A").
 */
const seedStageNames: StageNameTranslator = (key, values) => {
  let node: unknown = deMessages.stages;
  for (const segment of key.split(".")) node = (node as Record<string, unknown>)[segment];
  return String(node).replace(/\{(\w+)\}/g, (_m, name: string) => values?.[name] ?? "");
};

type GameResult = "WHITE_WIN" | "BLACK_WIN" | "DRAW" | "BYE" | "NOT_PLAYED";

export interface StageSeedContext {
  /**
   * seed.ts's local tournament factory (publicSlug/geocoding/createdAt
   * defaults). Passed in rather than re-implemented so these four tournaments
   * are indistinguishable from every other `DEMO …` row.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createTournament: (input: Record<string, any> & { name: string }) => Promise<{ id: string }>;
  adminId: string;
  arbiterId: string;
  log: (line: string) => void;
}

// ─── Small deterministic helpers ───────────────────────────────────────────

/**
 * Decisive (never drawn) result for a bracket game. A drawn knockout or
 * placement match has no winner, which would stall the reconstruction in
 * src/lib/stages/placement.ts / the KO engine — seeded brackets must always
 * advance somebody.
 */
function decisiveResult(seed: number): "WHITE_WIN" | "BLACK_WIN" {
  return ((seed * 2654435761) >>> 0) % 100 < 60 ? "WHITE_WIN" : "BLACK_WIN";
}

/** Deterministic, weighted round-robin result (mirrors helpers.pickResult). */
function groupResult(seed: number): "WHITE_WIN" | "DRAW" | "BLACK_WIN" {
  const v = ((seed * 2654435761) >>> 0) % 100;
  if (v < 42) return "WHITE_WIN";
  if (v < 68) return "DRAW";
  return "BLACK_WIN";
}

/**
 * Points scored per entrant across every pairing of a stage. Read back from the
 * database so it reflects exactly what was persisted, whichever helper wrote it.
 */
async function stageScores(
  prisma: PrismaClient,
  stageId: string,
): Promise<Map<string, number>> {
  const pairings = await prisma.pairing.findMany({
    where: { round: { stageId } },
    select: { whitePlayerId: true, blackPlayerId: true, result: true },
  });
  const scores = new Map<string, number>();
  const add = (id: string, points: number) =>
    scores.set(id, (scores.get(id) ?? 0) + points);
  for (const p of pairings) {
    const white = resultToScore(p.result as Parameters<typeof resultToScore>[0]);
    add(p.whitePlayerId, white);
    if (p.blackPlayerId) add(p.blackPlayerId, 1 - white);
  }
  return scores;
}

/**
 * Rank a set of entrants: score DESC, then original seed (array position) ASC.
 * See the module doc for why this stands in for `calculateStandings`.
 */
function rankBySeededScore(
  entrantIds: string[],
  seedOrder: string[],
  scores: Map<string, number>,
): string[] {
  const position = new Map(seedOrder.map((id, i) => [id, i]));
  return [...entrantIds].sort((a, b) => {
    const diff = (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
    if (diff !== 0) return diff;
    return (position.get(a) ?? 0) - (position.get(b) ?? 0);
  });
}

// ─── Stage / slot writers ──────────────────────────────────────────────────

interface StageSpec {
  index: number;
  name: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  /** Planned rounds. Bracket stages carry log2(entry size), as `from-preset` writes. */
  rounds: number;
  config: StageConfig;
  transitionRule: TransitionRule | null;
  /** StageGroup count for a grouped round-robin stage (>= 2). */
  groupCount?: number;
}

/**
 * Persist one authored pipeline. Every stage is validated against the CRUD
 * payload schema first, then the pipeline as a whole against
 * `validatePipeline` — the same two gates `POST /stages` applies.
 */
async function createPipeline(
  prisma: PrismaClient,
  tournamentId: string,
  specs: StageSpec[],
): Promise<Array<{ id: string; spec: StageSpec; groupIds: string[] }>> {
  for (const spec of specs) {
    stageCreateSchema.parse({
      name: spec.name,
      rounds: spec.rounds,
      config: spec.config,
      transitionRule: spec.transitionRule,
    });
  }

  const candidate: PipelineStageInput[] = specs.map((spec) => ({
    index: spec.index,
    pairingSystem: spec.config.pairingSystem,
    transitionRule: spec.transitionRule,
    groupCount: spec.groupCount,
    nonPow2:
      spec.config.pairingSystem === "PLACEMENT_BRACKET" ? spec.config.nonPow2 : undefined,
  }));
  const issues = validatePipeline(candidate);
  if (issues.length > 0) {
    throw new Error(
      `Seed pipeline for tournament ${tournamentId} is invalid: ${JSON.stringify(issues)}`,
    );
  }

  const created: Array<{ id: string; spec: StageSpec; groupIds: string[] }> = [];
  for (const spec of specs) {
    const stage = await prisma.stage.create({
      data: {
        tournamentId,
        index: spec.index,
        name: spec.name,
        pairingSystem: spec.config.pairingSystem,
        status: spec.status,
        rounds: spec.rounds,
        config: spec.config,
        // `transitionRule` is omitted (SQL NULL) on the terminal stage, exactly
        // as `ensureImplicitStage` / the backfill migration do it.
        ...(spec.transitionRule ? { transitionRule: spec.transitionRule } : {}),
      },
    });

    const groupIds: string[] = [];
    for (let g = 0; g < (spec.groupCount ?? 0); g++) {
      const group = await prisma.stageGroup.create({
        data: { stageId: stage.id, index: g, label: groupLabelForIndex(g, seedStageNames) },
      });
      groupIds.push(group.id);
    }

    created.push({ id: stage.id, spec, groupIds });
  }
  return created;
}

/** Stage-0 roster: one slot per player in start-rank order, no provenance. */
async function seedInitialSlots(
  prisma: PrismaClient,
  stageId: string,
  playerIds: string[],
  groupIds: string[] = [],
): Promise<void> {
  const assignment =
    groupIds.length > 1 ? snakeGroupAssignment(playerIds.length, groupIds.length) : null;
  await prisma.stageSlot.createMany({
    data: playerIds.map((playerId, i) => ({
      stageId,
      seed: i + 1,
      playerId,
      ...(assignment ? { groupId: groupIds[assignment[i]] } : {}),
    })),
  });
}

/** Stamp a stage onto every stage-less round of a tournament. */
async function stampRounds(
  prisma: PrismaClient,
  tournamentId: string,
  stageId: string,
): Promise<void> {
  await prisma.round.updateMany({
    where: { tournamentId, stageId: null },
    data: { stageId },
  });
}

// ─── Entry point ───────────────────────────────────────────────────────────

export async function seedStagePipelines(
  prisma: PrismaClient,
  ctx: StageSeedContext,
): Promise<void> {
  await seedSetupPipeline(prisma, ctx);
  await seedTransitionPipeline(prisma, ctx);
  await seedGroupsToKoPipeline(prisma, ctx);
  await seedPlacementPipeline(prisma, ctx);
}

// ─── 1. SETUP: authored but untouched ──────────────────────────────────────

async function seedSetupPipeline(
  prisma: PrismaClient,
  ctx: StageSeedContext,
): Promise<void> {
  const SWISS_ROUNDS = 4;
  const KO_ROUNDS = 2; // log2(4 qualifiers)

  const tour = await ctx.createTournament({
    name: seedName("Mehrstufig Schweizer → KO (Setup)"),
    type: "SWISS",
    status: "SETUP",
    rounds: SWISS_ROUNDS + KO_ROUNDS,
    createdById: ctx.adminId,
    timeControlType: "STANDARD",
    timeControl: "90+30",
    location: "Dresden, Germany",
    organizer: "Dresdner Schachverein",
    publicSlug: seedSlug("mehrstufig-swiss-ko-setup"),
    koBracketFormat: "SINGLE_ELIMINATION",
    koSeedingMethod: "BY_RATING",
    koGamesPerMatch: 1,
  });

  const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 12);
  await createTiebreaks(prisma, tour.id, ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"]);

  const stages = await createPipeline(prisma, tour.id, [
    {
      index: 0,
      name: "Vorrunde",
      status: "PENDING",
      rounds: SWISS_ROUNDS,
      config: { pairingSystem: "SWISS" },
      transitionRule: {
        kind: "TOP_K",
        k: 4,
        seeding: "PRESERVE_RANK",
        tieAtCut: "TIEBREAK",
      },
    },
    {
      index: 1,
      name: "K.o.-Runde",
      status: "PENDING",
      rounds: KO_ROUNDS,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      transitionRule: null,
    },
  ]);

  // Stage 0 shows the builder's SETUP preview roster; the KO stage has none
  // until the cut runs.
  await seedInitialSlots(prisma, stages[0].id, playerIds);
  ctx.log("  Stage pipeline: Swiss(4) → KO(top 4), SETUP, 12 players, no rounds.");
}

// ─── 2. IN_PROGRESS at the cut: the "Stufe abschließen" state ──────────────

async function seedTransitionPipeline(
  prisma: PrismaClient,
  ctx: StageSeedContext,
): Promise<void> {
  const SWISS_ROUNDS = 3;
  const KO_ROUNDS = 2; // log2(4 qualifiers)

  const tour = await ctx.createTournament({
    name: seedName("Mehrstufig Schweizer → KO (Übergang)"),
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: SWISS_ROUNDS + KO_ROUNDS,
    createdById: ctx.arbiterId,
    timeControlType: "RAPID",
    timeControl: "15+10",
    location: "Hannover, Germany",
    organizer: "SV Hannover",
    publicSlug: seedSlug("mehrstufig-swiss-ko-uebergang"),
    koBracketFormat: "SINGLE_ELIMINATION",
    koSeedingMethod: "BY_RATING",
    koGamesPerMatch: 1,
  });

  const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 4, 10);
  await createTiebreaks(prisma, tour.id, [
    "POINTS",
    "BUCHHOLZ",
    "BUCHHOLZ_CUT1",
    "SONNEBORN_BERGER",
  ]);

  const stages = await createPipeline(prisma, tour.id, [
    {
      index: 0,
      name: "Vorrunde",
      status: "ACTIVE",
      rounds: SWISS_ROUNDS,
      config: { pairingSystem: "SWISS" },
      transitionRule: {
        kind: "TOP_K",
        k: 4,
        seeding: "PRESERVE_RANK",
        tieAtCut: "TIEBREAK",
      },
    },
    {
      index: 1,
      name: "K.o.-Runde",
      status: "PENDING",
      rounds: KO_ROUNDS,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      transitionRule: null,
    },
  ]);

  await seedInitialSlots(prisma, stages[0].id, playerIds);
  // All planned Swiss rounds played → `allPlannedRoundsComplete` is true, so
  // `loadStagePipelineSummary` raises the transition CTA and POST /rounds
  // refuses to generate past the cut.
  await createSwissRounds(prisma, tour.id, playerIds, SWISS_ROUNDS, SWISS_ROUNDS);
  await stampRounds(prisma, tour.id, stages[0].id);
  // The KO stage deliberately has NO StageSlots: the roster is materialized by
  // the close, which is what the arbiter is about to trigger.
  ctx.log(
    "  Stage pipeline: Swiss(3/3 gespielt) → KO(top 4) PENDING, transition CTA due.",
  );
}

// ─── 3. Groups → KO, bracket half played ───────────────────────────────────

async function seedGroupsToKoPipeline(
  prisma: PrismaClient,
  ctx: StageSeedContext,
): Promise<void> {
  const GROUP_COUNT = 4;
  const PER_GROUP = 4;
  const PLAYERS = GROUP_COUNT * PER_GROUP; // 16
  const ADVANCE_PER_GROUP = 2;
  const QUALIFIERS = GROUP_COUNT * ADVANCE_PER_GROUP; // 8
  const RR_ROUNDS = PER_GROUP - 1; // 3 (Berger length of the largest group)
  const KO_ROUNDS = 3; // log2(8)

  const tour = await ctx.createTournament({
    name: seedName("Mehrstufig Gruppen → KO (Finale läuft)"),
    type: "ROUND_ROBIN",
    status: "IN_PROGRESS",
    rounds: RR_ROUNDS + KO_ROUNDS,
    createdById: ctx.adminId,
    timeControlType: "STANDARD",
    timeControl: "90+30",
    location: "Basel, Switzerland",
    organizer: "Schachgesellschaft Basel",
    publicSlug: seedSlug("mehrstufig-gruppen-ko-finale"),
    koBracketFormat: "SINGLE_ELIMINATION",
    koSeedingMethod: "BY_RATING",
    koGamesPerMatch: 1,
    // Written by the rounds route when the bracket opens; the KO stage engine
    // reads it to decide whether the bracket is already decided.
    koTotalRounds: KO_ROUNDS,
  });

  const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, PLAYERS);
  await createTiebreaks(prisma, tour.id, [
    "POINTS",
    "SONNEBORN_BERGER",
    "DIRECT_ENCOUNTER",
  ]);

  const stages = await createPipeline(prisma, tour.id, [
    {
      index: 0,
      name: "Gruppenphase",
      status: "COMPLETED",
      rounds: RR_ROUNDS,
      config: { pairingSystem: "ROUND_ROBIN", groupCount: GROUP_COUNT },
      transitionRule: {
        kind: "TOP_K_PER_GROUP",
        k: ADVANCE_PER_GROUP,
        seeding: "CROSS_GROUP_SNAKE",
        tieAtCut: "TIEBREAK",
      },
      groupCount: GROUP_COUNT,
    },
    {
      index: 1,
      name: "K.o.-Runde",
      status: "ACTIVE",
      rounds: KO_ROUNDS,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      transitionRule: null,
    },
  ]);
  const groupStage = stages[0];
  const koStage = stages[1];

  await seedInitialSlots(prisma, groupStage.id, playerIds, groupStage.groupIds);

  // Membership per group — the same serpentine walk `assignSlotsToGroups` uses.
  const assignment = snakeGroupAssignment(PLAYERS, GROUP_COUNT);
  const groupMembers: string[][] = Array.from({ length: GROUP_COUNT }, () => []);
  playerIds.forEach((id, i) => groupMembers[assignment[i]].push(id));

  // Round n of a grouped stage is the UNION of every group's Berger round n.
  const schedule = buildGroupedRoundRobinSchedule(
    groupMembers.map((entrantIds, groupIndex) => ({ groupIndex, entrantIds })),
    1,
  );
  for (const groupedRound of schedule) {
    const round = await prisma.round.create({
      data: {
        tournamentId: tour.id,
        roundNumber: groupedRound.stageRoundNumber,
        status: "COMPLETED",
        stageId: groupStage.id,
      },
    });
    let board = 1;
    for (const pairing of groupedRound.pairings) {
      const result: GameResult = pairing.blackId
        ? groupResult(groupedRound.stageRoundNumber * 100 + board)
        : "BYE";
      await prisma.pairing.create({
        data: {
          roundId: round.id,
          boardNumber: board++,
          whitePlayerId: pairing.whiteId,
          blackPlayerId: pairing.blackId,
          result,
        },
      });
    }
  }

  // ── Transition: top 2 per group, cross-group (tier-major) seed order ──
  const scores = await stageScores(prisma, groupStage.id);
  const qualifiers = groupMembers.flatMap((members, groupIndex) =>
    rankBySeededScore(members, playerIds, scores)
      .slice(0, ADVANCE_PER_GROUP)
      .map((entrantId, i) => ({ entrantId, rank: i + 1, groupIndex })),
  );
  const rule: TransitionRule = {
    kind: "TOP_K_PER_GROUP",
    k: ADVANCE_PER_GROUP,
    seeding: "CROSS_GROUP_SNAKE",
    tieAtCut: "TIEBREAK",
  };
  // A1, B1, C1, D1, A2, B2, C2, D2 — the only order whose standard bracket has
  // no same-group first-round match (src/lib/stages/seeding.ts).
  const seeded = orderQualifiersForSeeding(qualifiers, rule);
  if (seeded.length !== QUALIFIERS) {
    throw new Error(`Expected ${QUALIFIERS} qualifiers, got ${seeded.length}`);
  }
  await prisma.stageSlot.createMany({
    data: seeded.map((q, i) => ({
      stageId: koStage.id,
      seed: i + 1,
      entryRank: q.rank,
      playerId: q.entrantId,
    })),
  });

  // ── KO stage: quarter-finals played, semi-finals paired ──
  const bracketIds = seeded.map((q) => q.entrantId);
  const quarterFinals = resolveByes(generateBracketFromPlayerIds(bracketIds));
  const qfPairings = generateKoRoundPairings(quarterFinals.playableSlots, 1);
  const qfRound = await prisma.round.create({
    data: {
      tournamentId: tour.id,
      roundNumber: RR_ROUNDS + 1, // continuous global numbering: 4
      status: "COMPLETED",
      koBracketType: "WINNER",
      koRoundIndex: 0,
      stageId: koStage.id,
    },
  });
  const qfWinners: string[] = [];
  for (const match of qfPairings.matches) {
    const result = decisiveResult(400 + match.slotNumber);
    await prisma.pairing.create({
      data: {
        roundId: qfRound.id,
        boardNumber: match.boardNumber,
        whitePlayerId: match.whitePlayerId,
        blackPlayerId: match.blackPlayerId,
        result,
        koBracketSlot: match.slotNumber,
        koMatchNumber: match.matchNumber,
      },
    });
    qfWinners.push(
      result === "WHITE_WIN" ? match.whitePlayerId : match.blackPlayerId!,
    );
  }

  const semiFinals = resolveByes(
    buildNextRoundSlots(quarterFinals.nextRoundTemplate, qfWinners),
  );
  const sfPairings = generateKoRoundPairings(semiFinals.playableSlots, 1);
  const sfRound = await prisma.round.create({
    data: {
      tournamentId: tour.id,
      roundNumber: RR_ROUNDS + 2, // 5
      status: "PAIRED",
      koBracketType: "WINNER",
      koRoundIndex: 1,
      stageId: koStage.id,
    },
  });
  for (const match of sfPairings.matches) {
    await prisma.pairing.create({
      data: {
        roundId: sfRound.id,
        boardNumber: match.boardNumber,
        whitePlayerId: match.whitePlayerId,
        blackPlayerId: match.blackPlayerId,
        result: "NOT_PLAYED",
        koBracketSlot: match.slotNumber,
        koMatchNumber: match.matchNumber,
      },
    });
  }

  ctx.log(
    "  Stage pipeline: 4 Gruppen à 4 (3 Runden) → KO(8), Viertelfinale gespielt, Halbfinale ausgelost.",
  );
}

// ─── 4. COMPLETED: Swiss → placement bracket ───────────────────────────────

async function seedPlacementPipeline(
  prisma: PrismaClient,
  ctx: StageSeedContext,
): Promise<void> {
  const PLAYERS = 8;
  const SWISS_ROUNDS = 3;
  const PLACEMENT_ROUNDS = 3; // log2(8)

  const tour = await ctx.createTournament({
    name: seedName("Mehrstufig Schweizer → Platzierung (Abgeschlossen)"),
    type: "SWISS",
    status: "COMPLETED",
    rounds: SWISS_ROUNDS + PLACEMENT_ROUNDS,
    createdById: ctx.arbiterId,
    timeControlType: "RAPID",
    timeControl: "15+10",
    location: "Rotterdam, Netherlands",
    organizer: "Rotterdam Chess Club",
    publicSlug: seedSlug("mehrstufig-swiss-platzierung"),
    koGamesPerMatch: 1,
    descriptionDe:
      "Dreirundiges Schweizer Vorturnier, anschließend ein Platzierungsbracket, das jeden Platz 1–8 ausspielt.",
    descriptionEn:
      "Three-round Swiss qualifier followed by a placement bracket that plays out every place 1–8.",
  });

  const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 12, PLAYERS);
  await createTiebreaks(prisma, tour.id, ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"]);

  const stages = await createPipeline(prisma, tour.id, [
    {
      index: 0,
      name: "Vorrunde",
      status: "COMPLETED",
      rounds: SWISS_ROUNDS,
      config: { pairingSystem: "SWISS" },
      // k === roster size: everybody enters the placement bracket, which is what
      // makes places 1..8 decidable (`computeQualifiers` accepts k === n).
      transitionRule: {
        kind: "TOP_K",
        k: PLAYERS,
        seeding: "PRESERVE_RANK",
        tieAtCut: "TIEBREAK",
      },
    },
    {
      index: 1,
      name: "Platzierungsrunde",
      status: "COMPLETED",
      rounds: PLACEMENT_ROUNDS,
      config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" },
      transitionRule: null,
    },
  ]);
  const swissStage = stages[0];
  const placementStage = stages[1];

  await seedInitialSlots(prisma, swissStage.id, playerIds);
  await createSwissRounds(prisma, tour.id, playerIds, SWISS_ROUNDS, SWISS_ROUNDS);
  await stampRounds(prisma, tour.id, swissStage.id);

  // Transition: PRESERVE_RANK over an ungrouped stage = plain ranking order.
  const scores = await stageScores(prisma, swissStage.id);
  const ranked = rankBySeededScore(playerIds, playerIds, scores);
  await prisma.stageSlot.createMany({
    data: ranked.map((playerId, i) => ({
      stageId: placementStage.id,
      seed: i + 1,
      entryRank: i + 1,
      playerId,
    })),
  });

  // Placement bracket: winners take the upper half of their place range, losers
  // the lower half — persisted exactly as the rounds route does it
  // (koBracketType "PLACEMENT" + koRoundIndex + koBracketSlot/koMatchNumber).
  let plan: PlacementRound = generatePlacementRound1(ranked, { nonPow2: "BYES" });
  let finalPlaces: Array<{ playerId: string; rank: number }> = [];
  for (let i = 0; i < PLACEMENT_ROUNDS; i++) {
    const pairings = generatePlacementRoundPairings(plan, 1);
    const round = await prisma.round.create({
      data: {
        tournamentId: tour.id,
        roundNumber: SWISS_ROUNDS + 1 + i, // 4, 5, 6 — continuous numbering
        status: "COMPLETED",
        koBracketType: "PLACEMENT",
        koRoundIndex: plan.roundIndex,
        stageId: placementStage.id,
      },
    });

    const results: PlacementSlotResult[] = [];
    for (const match of pairings.matches) {
      const isBye = match.blackPlayerId === null;
      const result: GameResult = isBye
        ? "BYE"
        : decisiveResult((i + 1) * 1000 + match.slotNumber);
      await prisma.pairing.create({
        data: {
          roundId: round.id,
          boardNumber: match.boardNumber,
          whitePlayerId: match.whitePlayerId,
          blackPlayerId: match.blackPlayerId,
          result,
          koBracketSlot: match.slotNumber,
          koMatchNumber: match.matchNumber,
        },
      });
      if (!isBye) {
        results.push({
          slotNumber: match.slotNumber,
          winnerId:
            result === "WHITE_WIN" ? match.whitePlayerId : match.blackPlayerId!,
        });
      }
    }

    if (i < PLACEMENT_ROUNDS - 1) {
      plan = generatePlacementNextRound(plan, results);
    } else {
      finalPlaces = finalizePlacementBracket(plan, results);
    }
  }

  const places = new Set(finalPlaces.map((entry) => entry.rank));
  if (finalPlaces.length !== PLAYERS || places.size !== PLAYERS) {
    throw new Error(
      `Placement bracket did not decide ${PLAYERS} distinct places (got ${finalPlaces.length} entries, ${places.size} distinct)`,
    );
  }

  ctx.log(
    `  Stage pipeline: Swiss(3) → Platzierungsbracket(8), abgeschlossen, Plätze 1–${PLAYERS} entschieden.`,
  );
}
