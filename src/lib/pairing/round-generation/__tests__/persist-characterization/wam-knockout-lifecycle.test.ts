/**
 * A WAM whose groups are played, with a knockout stage appended (A9,
 * docs/plans/open-issues-after-refactoring.md; the owner's decision of
 * 2026-12-13: the WAM knockout phase is delivered on stages).
 *
 * The life of such a tournament, end to end over the real code: the WAM
 * stage's ranking (the WAM stage engine's shape: one block per `Player.group`
 * label, `groupIndex` by sorted label, `groupRank`) → the per-group cut the
 * conversion writes (`knockoutCutRule`: TOP_K_PER_GROUP, CROSS_GROUP_SNAKE)
 * through `computeQualifiers` → the knockout stage's slots → its rounds
 * through the existing knockout generators (`generateRounds`, the rounds
 * POST after its prelude; no generator of its own) → decided — single
 * elimination, and double elimination with both grand-final modes. Plus the
 * edges: a withdrawn group player (the next one of the group is promoted),
 * a tie at the cut (the cut-tie policy decides), and stepping back (the
 * knockout's first round deleted and generated again; the WAM stage
 * reopened).
 *
 * The crossing the 2026-04 plan (docs/plans/wam-knockout-phase.md) asked for
 * — A1–B2 and B1–A2, no two players of one group in the first round — holds
 * for these two groups whatever the scores across groups say (for an odd
 * number of groups it does not: open issue A30, cross-group-snake-odd-groups
 * test). Three groups of unequal sizes, one group, withdrawals, a tie the
 * arbiter resolves, backup / restore and a test copy run over the real
 * routes in route-characterization/wam-knockout-pipeline.characterization.test.ts.
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("next/server", async () => (await import("./mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => (await import("./mocks")).auditMock());
vi.mock("@/lib/notify/round-published", async () => (await import("./mocks")).roundPublishedMock());
vi.mock("@/lib/pairing/engine", async () => (await import("./mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { computeQualifiers, type QualifierPreview } from "@/lib/stages/transition";
import { knockoutCutRule } from "@/lib/tournament-conversion-apply";
import type { StageRanking } from "@/lib/stages/types";
import { addPlayers, generate, newWorld, playOpenRounds, type ResultRule } from "./harness";
import { pairingRow, roundRow, type World } from "./world";

const GROUP_A = ["p1", "p2", "p3", "p4"];
const GROUP_B = ["p5", "p6", "p7", "p8"];

/**
 * The WAM stage's ranking as `createWamStageEngine().rankStage` gives it: group
 * A then group B, each by its WAM table. The scores across groups deliberately
 * disagree with the group ranks (B1 outscored A1, A2 outscored B2), so a
 * score-sorted seeding would pair the two group winners' groups wrongly.
 */
function wamRanking(over: Partial<Record<string, Partial<StageRanking[number]>>> = {}): StageRanking {
  const block = (ids: string[], groupIndex: number, label: string, scores: number[]) =>
    ids.map((playerId, i) => ({
      playerId,
      rank: i + 1,
      score: scores[i],
      tiebreaks: [],
      group: label,
      groupIndex,
      groupLabel: label,
      groupRank: i + 1,
      ...over[playerId],
    }));
  return [...block(GROUP_A, 0, "A", [2.5, 2, 1, 0.5]), ...block(GROUP_B, 1, "B", [3, 1.5, 1, 0.5])];
}

/** The qualifiers of a cut of `cutSize` (the conversion's rule for a two-group WAM). */
function cut(ranking: StageRanking, cutSize = 4): QualifierPreview {
  return computeQualifiers({
    stageId: "stage-0",
    nextStageId: "stage-1",
    kind: "individual",
    rule: knockoutCutRule({ cutSize, perGroup: cutSize / 2 }),
    ranking,
  });
}

/** One played WAM group round: inside each group, the first named player wins. */
function playedGroupRound(world: World, roundNumber: number, pairs: [string, string][]): void {
  const round = roundRow({ id: `round-${roundNumber}`, roundNumber, status: "COMPLETED", pairingSystem: "WAM", wamPhase: "GROUP" });
  pairs.forEach(([white, black], i) =>
    round.pairings.push(pairingRow(round.id, { boardNumber: i + 1, whitePlayerId: white, blackPlayerId: black, result: "WHITE_WIN" })),
  );
  world.rounds.push(round);
}

/**
 * A WAM of two groups of four, its three group rounds played and closed, and
 * the appended knockout stage seeded from `preview` (what `executeTransition`
 * writes: one slot per qualifier, `entryRank` = the group rank).
 */
function wamWithKnockoutStage(preview: QualifierPreview, tournament: Record<string, unknown> = {}): World {
  const world = newWorld(
    "WAM",
    { status: "IN_PROGRESS", rounds: 3, koBracketFormat: "SINGLE_ELIMINATION", ...tournament },
    { status: "COMPLETED", rounds: 3 },
  );
  addPlayers(world, 8, (i) => ({ group: i < 4 ? "A" : "B" }));
  playedGroupRound(world, 1, [["p1", "p2"], ["p3", "p4"], ["p5", "p6"], ["p7", "p8"]]);
  playedGroupRound(world, 2, [["p1", "p3"], ["p2", "p4"], ["p5", "p7"], ["p6", "p8"]]);
  playedGroupRound(world, 3, [["p1", "p4"], ["p2", "p3"], ["p5", "p8"], ["p6", "p7"]]);
  world.stages.push({
    id: "stage-1",
    tournamentId: "t1",
    index: 1,
    name: "K.-o.",
    pairingSystem: "KNOCKOUT",
    status: "PENDING",
    rounds: 0,
    config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
  });
  world.stages[0].transitionRule = knockoutCutRule({ cutSize: 4, perGroup: 2 });
  preview.nextStageSeeding.forEach((slot) =>
    world.stageSlots.push({
      id: `slot-${slot.seed}`,
      stageId: "stage-1",
      seed: slot.seed,
      entryRank: slot.entryRank,
      playerId: slot.playerId ?? null,
      teamId: null,
      groupId: null,
    }),
  );
  return world;
}

const KO = { stageIndex: 1, isMultiStage: true, nextStageId: null } as const;

/** The games of round `n`: `white-black` pairs in board order (a bye: `white-`). */
function games(world: World, n: number): string[] {
  const round = world.rounds.find((r) => r.roundNumber === n)!;
  return [...round.pairings]
    .sort((a, b) => a.boardNumber - b.boardNumber)
    .map((p) => `${p.whitePlayerId}-${p.blackPlayerId ?? ""}`);
}

/** The pair of a game, order-free (colours are the generator's business). */
const pairOf = (game: string) => game.split("-").filter(Boolean).sort().join("–");

/** Generate the knockout stage's rounds until the bracket is decided; the recorded answers. */
async function playOut(world: World, rule?: ResultRule, max = 10) {
  const answers: { round: number; status: number | "threw"; body: unknown }[] = [];
  for (let i = 0; i < max; i++) {
    const next = Math.max(...world.rounds.map((r) => r.roundNumber)) + 1;
    const recorded = await generate(world, { nextRoundNumber: next, ...KO });
    answers.push({ round: next, status: recorded.status, body: recorded.body });
    if (recorded.status !== 201) break;
    playOpenRounds(world, rule);
  }
  return answers;
}

describe("the cut: the best two of each group, crossed", () => {
  test("A1–B2 / B1–A2 although B1 outscored A1 and A2 outscored B2", () => {
    const preview = cut(wamRanking());
    expect(preview.qualified.map((q) => q.entrantId).sort()).toEqual(["p1", "p2", "p5", "p6"]);
    // Seeds: the group winners first, by group (A1, B1), then the seconds (A2, B2).
    expect(preview.nextStageSeeding.map((s) => [s.seed, s.playerId, s.entryRank])).toEqual([
      [1, "p1", 1],
      [2, "p5", 1],
      [3, "p2", 2],
      [4, "p6", 2],
    ]);
    expect(preview.eliminated.map((q) => q.entrantId)).toEqual(["p3", "p4", "p7", "p8"]);
  });

  test("a withdrawn group player is skipped: the next of the same group takes the seat", () => {
    const preview = cut(wamRanking({ p6: { withdrawn: true } }));
    expect(preview.withdrawnSkipped).toEqual(["p6"]);
    expect(preview.nextStageSeeding.map((s) => s.playerId)).toEqual(["p1", "p5", "p2", "p7"]);
  });

  test("a tie at the cut inside a group: the policy (TIEBREAK) decides by the WAM tiebreaks", () => {
    // p2 and p3 share group A's score 1.5; the WAM table put p2 second on its
    // higher Sonneborn-Berger (the calculator ranks by the tiebreaks).
    const SB = "SONNEBORN_BERGER" as StageRanking[number]["tiebreaks"][number]["type"];
    const preview = cut(
      wamRanking({
        p2: { rank: 2, groupRank: 2, score: 1.5, tiebreaks: [{ type: SB, value: 3 }] },
        p3: { rank: 3, groupRank: 3, score: 1.5, tiebreaks: [{ type: SB, value: 2 }] },
      }),
    );
    expect(preview.tiesAtCut).toEqual([
      expect.objectContaining({ groupLabel: "A", qualifiedEntrantIds: ["p2"], eliminatedEntrantIds: ["p3"], decidedBy: SB }),
    ]);
    expect(preview.nextStageSeeding.map((s) => s.playerId)).toEqual(["p1", "p5", "p2", "p6"]);
  });

  test("a tie no tiebreak separates: the arbiter must resolve it (the close stays open)", () => {
    expect(() =>
      cut(
        wamRanking({
          p2: { rank: 2, groupRank: 2, score: 1.5 },
          p3: { rank: 2, groupRank: 2, score: 1.5 },
        }),
      ),
    ).toThrow(expect.objectContaining({ code: "ARBITER_MUST_RESOLVE" }));
  });
});

describe("the knockout stage's rounds: the existing knockout generators", () => {
  test("single elimination: semi-finals A1–B2 / B1–A2 in the stage, then the final, then decided", async () => {
    const world = wamWithKnockoutStage(cut(wamRanking()));
    const first = await generate(world, { nextRoundNumber: 4, ...KO });
    expect(first.status).toBe(201);
    const round4 = world.rounds.find((r) => r.roundNumber === 4)!;
    expect(round4).toMatchObject({ stageId: "stage-1", koBracketType: "WINNER" });
    expect(games(world, 4).map(pairOf)).toEqual(["p1–p6", "p2–p5"]);
    // The group rounds stay as they were stored.
    expect(world.rounds.filter((r) => r.roundNumber <= 3).every((r) => r.wamPhase === "GROUP")).toBe(true);

    playOpenRounds(world);
    const rest = await playOut(world);
    expect(rest.map((a) => a.status)).toEqual([201, 200]);
    expect(games(world, 5).map(pairOf)).toHaveLength(1);
  });

  test.each(["SINGLE_FINAL", "BRACKET_RESET"] as const)(
    "double elimination (%s): the winner bracket opens A1–B2 / B1–A2, the bracket runs to its decision",
    async (mode) => {
      const world = wamWithKnockoutStage(cut(wamRanking()), {
        koBracketFormat: "DOUBLE_ELIMINATION",
        koGrandFinalMode: mode,
      });
      const first = await generate(world, { nextRoundNumber: 4, ...KO });
      expect(first.status).toBe(201);
      expect(games(world, 4).map(pairOf)).toEqual(["p1–p6", "p2–p5"]);
      playOpenRounds(world, lbChampionWinsGrandFinal(world));
      const rest = await playOut(world, lbChampionWinsGrandFinal(world));
      expect(rest.at(-1)!.status).toBe(200);
      const bracketTypes = world.rounds.filter((r) => r.stageId === "stage-1").map((r) => r.koBracketType);
      expect(bracketTypes).toContain("LOSER");
      expect(bracketTypes).toContain("GRAND_FINAL");
      expect(bracketTypes.includes("GRAND_FINAL_RESET")).toBe(mode === "BRACKET_RESET");
    },
  );

  test("the withdrawn group player's replacement is seeded and paired", async () => {
    const world = wamWithKnockoutStage(cut(wamRanking({ p6: { withdrawn: true } })));
    world.players.find((p) => p.id === "p6")!.active = false;
    expect((await generate(world, { nextRoundNumber: 4, ...KO })).status).toBe(201);
    expect(games(world, 4).map(pairOf)).toEqual(["p1–p7", "p2–p5"]);
  });
});

describe("stepping back: the knockout's rounds deleted, the WAM stage reopened", () => {
  test("the knockout's first round is generated again from the same slots", async () => {
    const world = wamWithKnockoutStage(cut(wamRanking()));
    expect((await generate(world, { nextRoundNumber: 4, ...KO })).status).toBe(201);
    const before = games(world, 4);
    // Round deletion of the stage's only round (the policy deletes the latest
    // round; the slots stay: the stage is not reverted).
    world.rounds = world.rounds.filter((r) => r.roundNumber !== 4);
    world.stages[1].status = "ACTIVE";
    expect((await generate(world, { nextRoundNumber: 4, ...KO })).status).toBe(201);
    expect(games(world, 4)).toEqual(before);
  });

  test("the WAM stage reopened (transition reverted): the group results can be corrected, no group round is added", async () => {
    const world = wamWithKnockoutStage(cut(wamRanking()));
    // revertTransition: the next stage's slots deleted, it is PENDING again,
    // the WAM stage ACTIVE. A WAM writes its group schedule in one go, so a
    // generation in the reopened stage dispatches to the WAM generator and
    // refuses (the rounds exist). Reopening is for result corrections; the
    // stage is then closed again and the cut re-run.
    world.stageSlots = [];
    world.stages[1].status = "PENDING";
    world.stages[0].status = "ACTIVE";
    const recorded = await generate(world, { nextRoundNumber: 4, stageIndex: 0, isMultiStage: true, nextStageId: "stage-1" });
    expect(recorded.stageSystem).toBe("WAM");
    expect([recorded.status, (recorded.body as { code: string }).code]).toEqual([409, "ROUND_ALREADY_CREATED"]);
    expect(world.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });
});

/**
 * The loser-bracket champion wins every grand final (so BRACKET_RESET plays
 * its reset); every other game is a white win — as the double-elimination
 * variants of variants.ts.
 */
function lbChampionWinsGrandFinal(world: World): ResultRule {
  return (round, game) => {
    if (round.koBracketType !== "GRAND_FINAL" && round.koBracketType !== "GRAND_FINAL_RESET") return "WHITE_WIN";
    const winnerRounds = world.rounds
      .filter((r) => r.koBracketType === "WINNER" && r.status === "COMPLETED")
      .sort((a, b) => b.roundNumber - a.roundNumber);
    const wbChampion = winnerRounds[0].pairings.find((p) => p.blackPlayerId !== null)!.whitePlayerId;
    return game.whitePlayerId === wbChampion ? "BLACK_WIN" : "WHITE_WIN";
  };
}
