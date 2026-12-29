/**
 * A leftover PENDING placeholder of a round number a generator plans
 * (docs/plans/entropy-refactoring-round-2.md, Issue 2, "Differences to
 * verify").
 *
 * Where it comes from: a player's bye request for a round not paired yet
 * (`POST /api/public/tournaments/[slugOrId]/byes` upserts a PENDING round of
 * the number) — in a pipeline whose Swiss stage closed before
 * `tournament.rounds` the next stage then plans that number; and a restored
 * backup that carried PENDING rounds. Only Swiss and the round made by hand
 * reuse such a round, Swiss team discards it; every other generator inserted
 * its round on top and met the unique `(tournamentId, roundNumber)`: 409
 * ROUND_ALREADY_CREATED on every attempt, for good.
 *
 * No generator ever creates a PENDING round itself (`createPlannedRound`
 * writes PAIRED or COMPLETED, a reused placeholder becomes PAIRED), so a
 * PENDING round of a planned number is never the generator's own: it is
 * discarded as the transaction's first statement, its ExcludedRound rows
 * with it (cascade) — as Swiss team and the type conversion
 * (`discardPendingRounds`) do. A started round of the number still answers
 * ROUND_ALREADY_CREATED.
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

import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { planRoundGeneration, persistRoundGeneration } from "@/lib/pairing/round-generation/dispatch";
import { computePreviewHash, encodePreviewToken, generationInputsDigest } from "@/lib/pairing/round-generation/preview-hash";
import { verifiedPreviewPlan, type RoundPreview } from "@/lib/pairing/round-generation/preview";
import {
  addPlayers,
  addTeams,
  generate,
  makeCtx,
  newWorld,
  playOpenRounds,
  type GenerationOptions,
  type Recording,
} from "./harness";
import { installWorld, pairingRow, roundRow, type World } from "./world";

const BEGIN = "db.$transaction:begin";

/** A PENDING round `n` carrying an approved bye request of `playerId`. */
function leaveBehind(world: World, n: number, playerId: string): void {
  world.rounds.push(roundRow({ id: "round-leftover", roundNumber: n, status: "PENDING", stageId: null }));
  world.excludedRounds.push({ id: "ex-leftover", roundId: "round-leftover", playerId, status: "APPROVED" });
}

/** Completed Swiss rounds 1…`rounds` of `ids` (1–2, 3–4, …). */
function playedSwiss(world: World, ids: string[], rounds: number): void {
  for (let n = 1; n <= rounds; n++) {
    const round = roundRow({ id: `round-${n}`, roundNumber: n, status: "COMPLETED", pairingSystem: "SWISS" });
    for (let i = 0; i + 1 < ids.length; i += 2) {
      round.pairings.push(
        pairingRow(round.id, { boardNumber: i / 2 + 1, whitePlayerId: ids[i], blackPlayerId: ids[i + 1], result: "WHITE_WIN" }),
      );
    }
    world.rounds.push(round);
  }
}

/**
 * A Swiss qualification of 4 players announced for 7 rounds, closed after 3,
 * followed by a stage of `system` whose roster the transition wrote: the
 * pipeline in which a bye request for round 4 is left behind.
 */
function swissPipeline(system: "KNOCKOUT" | "ROUND_ROBIN" | "PLACEMENT_BRACKET", playoff = false): World {
  const world = newWorld("SWISS", { status: "IN_PROGRESS", rounds: 7 }, { status: "COMPLETED", rounds: 3 });
  const ids = addPlayers(world, 4);
  playedSwiss(world, ids, 3);
  world.stages.push({
    id: "stage-1",
    tournamentId: "t1",
    index: 1,
    name: "Final stage",
    pairingSystem: system,
    status: "PENDING",
    rounds: 0,
    config: {},
    transitionRule: null,
    isPlayoff: playoff,
    parentStageId: null,
  });
  (playoff ? ids.slice(0, 3) : ids).forEach((playerId, i) =>
    world.stageSlots.push({ id: `slot-${i + 1}`, stageId: "stage-1", seed: i + 1, entryRank: i + 1, playerId, teamId: null, groupId: null }),
  );
  return world;
}

const STAGE_1: Omit<GenerationOptions, "nextRoundNumber"> = { stageIndex: 1, isMultiStage: true };

interface Scenario {
  name: string;
  /** The world with the leftover placeholder, and the generation that meets it. */
  setup: () => Promise<{ world: World; opts: GenerationOptions }>;
  /** The round numbers the generation plans (= the placeholder numbers it discards). */
  planned: number[];
}

const SCENARIOS: Scenario[] = [
  {
    name: "Swiss → knockout pipeline: the bracket's first round meets a bye request for round 4",
    planned: [4],
    setup: async () => {
      const world = swissPipeline("KNOCKOUT");
      leaveBehind(world, 4, "p2");
      return { world, opts: { nextRoundNumber: 4, ...STAGE_1 } };
    },
  },
  {
    name: "Swiss → grouped round robin pipeline: the schedule (rounds 4–6) meets a bye request for round 5",
    planned: [4, 5, 6],
    setup: async () => {
      const world = swissPipeline("ROUND_ROBIN");
      // A pipeline's round-robin stage numbers its rounds on from the
      // qualification through its group(s); a grouped stage seeds its own
      // roster (no transition-written entry ranks).
      world.stageGroups.push({ id: "group-a", stageId: "stage-1", index: 0, name: "A" });
      for (const slot of world.stageSlots) slot.entryRank = null;
      leaveBehind(world, 5, "p2");
      return { world, opts: { nextRoundNumber: 4, ...STAGE_1 } };
    },
  },
  {
    name: "Swiss → placement pipeline: the first placement round meets a bye request for round 4",
    planned: [4],
    setup: async () => {
      const world = swissPipeline("PLACEMENT_BRACKET");
      leaveBehind(world, 4, "p1");
      return { world, opts: { nextRoundNumber: 4, ...STAGE_1 } };
    },
  },
  {
    name: "Swiss → playoff round robin: the playoff (rounds 4–6) meets a bye request for round 6",
    planned: [4, 5, 6],
    setup: async () => {
      const world = swissPipeline("ROUND_ROBIN", true);
      leaveBehind(world, 6, "p1");
      return { world, opts: { nextRoundNumber: 4, ...STAGE_1 } };
    },
  },
  {
    name: "round robin restored with a PENDING round 2: the whole schedule",
    planned: [1, 2, 3],
    setup: async () => {
      const world = newWorld("ROUND_ROBIN");
      addPlayers(world, 3);
      leaveBehind(world, 2, "p1");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
  {
    name: "round robin in manual mode, PENDING round 1",
    planned: [1],
    setup: async () => {
      const world = newWorld("ROUND_ROBIN", { rrMode: "manual" });
      addPlayers(world, 4);
      leaveBehind(world, 1, "p1");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
  {
    name: "team round robin, PENDING round 3: the whole schedule",
    planned: [1, 2, 3],
    setup: async () => {
      const world = newWorld("RR_TEAM");
      addTeams(world, 3);
      leaveBehind(world, 3, "t1.1");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
  {
    name: "team round robin in manual mode, PENDING round 1",
    planned: [1],
    setup: async () => {
      const world = newWorld("RR_TEAM", { rrMode: "manual" });
      addTeams(world, 4);
      leaveBehind(world, 1, "t1.1");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
  {
    name: "WAM group phase, PENDING round 2",
    planned: [1, 2, 3],
    setup: async () => {
      const world = newWorld("WAM");
      addPlayers(world, 5, (i) => ({ group: i < 3 ? "A" : "B" }));
      leaveBehind(world, 2, "p1");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
  {
    name: "knockout first round, PENDING round 1",
    planned: [1],
    setup: async () => {
      const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
      addPlayers(world, 4);
      leaveBehind(world, 1, "p4");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
  {
    name: "knockout advance to the final and the third-place match, PENDING round 3 (the third-place number)",
    planned: [2, 3],
    setup: async () => {
      const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", koThirdPlaceMatch: true }, { rounds: 0 });
      addPlayers(world, 4);
      await generate(world, { nextRoundNumber: 1 });
      playOpenRounds(world);
      leaveBehind(world, 3, "p1");
      return { world, opts: { nextRoundNumber: 2 } };
    },
  },
  {
    name: "double elimination, generation 2 (winner and loser bracket), PENDING round 3",
    planned: [2, 3],
    setup: async () => {
      const world = newWorld("KNOCKOUT", { koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "SINGLE_FINAL" }, { rounds: 0 });
      addPlayers(world, 4);
      await generate(world, { nextRoundNumber: 1 });
      playOpenRounds(world);
      leaveBehind(world, 3, "p1");
      return { world, opts: { nextRoundNumber: 2 } };
    },
  },
  {
    name: "team knockout first round, PENDING round 1",
    planned: [1],
    setup: async () => {
      const world = newWorld("KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
      addTeams(world, 3);
      leaveBehind(world, 1, "t3.1");
      return { world, opts: { nextRoundNumber: 1 } };
    },
  },
];

/** The discard statement: one planned number, or all of them. */
function discardLine(planned: number[]): string {
  const roundNumber = planned.length === 1 ? planned[0] : { in: planned };
  return `tx.round.deleteMany ${JSON.stringify({ where: { roundNumber, status: "PENDING", tournamentId: "t1" } })}`;
}

describe("a leftover PENDING placeholder of a planned round number", () => {
  test.each(SCENARIOS.map((s) => [s.name, s] as const))("%s: discarded first, the round created", async (_name, s) => {
    const { world, opts } = await s.setup();
    const rec: Recording = await generate(world, opts);
    expect(rec.body).not.toMatchObject({ code: "ROUND_ALREADY_CREATED" });
    expect(rec.status).toBe(201);
    // The transaction's first statement (global lock order, src/lib/CLAUDE.md).
    expect(rec.log[rec.log.indexOf(BEGIN) + 1]).toBe(discardLine(s.planned));
    // The placeholder and its bye request are gone; the generator's rounds stand.
    expect(world.rounds.some((r) => r.id === "round-leftover")).toBe(false);
    expect(world.excludedRounds.some((e) => e.roundId === "round-leftover")).toBe(false);
    for (const n of s.planned) {
      expect(world.rounds.filter((r) => r.roundNumber === n).map((r) => r.status)).toEqual([
        expect.stringMatching(/^(PAIRED|COMPLETED)$/),
      ]);
    }
  });

  test("only PENDING is discarded: a paired round of the number still answers ROUND_ALREADY_CREATED", async () => {
    const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
    addPlayers(world, 4);
    // A concurrent generation created round 1 after this one's prelude.
    world.rounds.push(
      roundRow({ id: "round-concurrent", roundNumber: 1, status: "PAIRED", pairings: [pairingRow("round-concurrent", { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" })] }),
    );
    const rec = await generate(world, { nextRoundNumber: 1 });
    expect(rec.status).toBe(409);
    expect(rec.body).toMatchObject({ code: "ROUND_ALREADY_CREATED" });
    expect(rec.log).toContain("db.$transaction:rollback");
    expect(world.rounds.map((r) => [r.id, r.status, r.pairings.length])).toEqual([["round-concurrent", "PAIRED", 1]]);
  });

  test("a PENDING round of a number the generation does not plan stays, with its bye request", async () => {
    const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
    addPlayers(world, 4);
    leaveBehind(world, 3, "p2");
    const rec = await generate(world, { nextRoundNumber: 1 });
    expect(rec.status).toBe(201);
    expect(world.rounds.find((r) => r.id === "round-leftover")?.status).toBe("PENDING");
    expect(world.excludedRounds.map((e) => e.id)).toEqual(["ex-leftover"]);
  });

  // Swiss and the round made by hand reuse the placeholder they read (its
  // bye requests are honoured): unchanged, pinned in invariants.test.ts.

  test("a previewed plan commits over a leftover placeholder (the plan does not name it; the digest is unchanged)", async () => {
    const world = swissPipeline("KNOCKOUT");
    leaveBehind(world, 4, "p2");
    recorder.reset();
    installWorld(world);
    const ctx = await makeCtx(world, { nextRoundNumber: 4, ...STAGE_1 });
    // The digest over the world's rows, at the preview and (unchanged) at the commit.
    const digest = () =>
      generationInputsDigest({
        tournament: world.tournament,
        stages: world.stages,
        stageSlots: world.stageSlots,
        players: world.players,
        rounds: world.rounds.map(({ pairings: _p, teamPairings: _t, ...round }) => round),
        excludedRounds: world.excludedRounds,
      });
    const options = { manual: false, bracket: null, engine: null, acknowledge: [] };
    const planned = await planRoundGeneration(ctx);
    if (!planned.ok) throw new Error("the plan was refused");
    expect(JSON.stringify(planned.plan)).not.toContain("round-leftover");
    const previewHash = computePreviewHash({ tournamentId: "t1", options, inputsDigest: digest(), plan: planned.plan });
    const preview: Pick<RoundPreview, "previewHash" | "previewToken"> = {
      previewHash,
      previewToken: encodePreviewToken(planned.plan, previewHash),
    };
    const plan = verifiedPreviewPlan({
      id: "t1",
      commit: { previewHash: preview.previewHash!, previewToken: preview.previewToken! },
      options,
      inputsDigest: digest(),
    });
    expect(plan).not.toBeNull();
    const response = (await persistRoundGeneration(ctx, plan!)) as unknown as { status: number };
    expect(response.status).toBe(201);
    expect(world.rounds.some((r) => r.id === "round-leftover")).toBe(false);
    expect(world.rounds.find((r) => r.roundNumber === 4)?.status).toBe("PAIRED");
  });
});
