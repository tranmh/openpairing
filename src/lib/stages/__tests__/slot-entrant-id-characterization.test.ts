import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Characterization of "slot (or ranking entry) → entrant id" at the sites that
 * do NOT go through a stage scope (docs/plans/entropy-refactoring-round-2.md,
 * Issue 5, step 0). The scope copies are pinned in
 * `stage-scope-characterization.test.ts` ("slot → entrant id on the scope
 * surfaces"): they read by the stage's kind and drop a missing id.
 *
 * Two families disagree on the two shapes no constraint forbids — an empty
 * slot / entry and one with BOTH ids set:
 *
 *  - kind-directed (`kind === "team" ? x.teamId : x.playerId`), then either
 *    dropped (`filter(Boolean)`, `?? null` + skip) or kept as `""`;
 *  - coalescing (`x.playerId ?? x.teamId ?? ""`): the player id wins, an empty
 *    one becomes `""`; `loadBracketRanks` coalesces the other way round
 *    (`teamId ?? playerId`) and keeps an `undefined` key.
 *
 * Each shape: player `p1`, team `t1`, empty, both (`p2` / `t2`).
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
const rankStage = vi.fn();
const isComplete = vi.fn();
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: vi.fn(() => ({ rankStage, isComplete })),
}));

import { db } from "@/lib/db";
import type { Stage, Tournament } from "@/generated/prisma/client";
import { applySeedOverrides } from "@/lib/stages/qualifier-overrides";
import { computePreviewHash, type SeedAssignment } from "@/lib/stages/transition";
import { computeFinalRanking } from "@/lib/stages/final-ranking";
import { loadStageStandings } from "@/lib/stages/standings";
import { loadBracketRanks } from "@/lib/standings/bracket-ranks";
import { bracketPairsFromSeeding } from "@/components/tournament/stage-transition-model";
import type { StageRanking } from "@/lib/stages/types";
import { PLAYERS, TEAMS, installPipeline, stage } from "./helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];

const SEEDING: SeedAssignment[] = [
  { seed: 1, entryRank: 1, playerId: "p1" },
  { seed: 2, entryRank: 2, teamId: "t1" },
  { seed: 3, entryRank: 3 },
  { seed: 4, entryRank: 4, playerId: "p2", teamId: "t2" },
];

const RANKING: StageRanking = [
  { rank: 1, playerId: "p1", score: 3, tiebreaks: [] },
  { rank: 2, teamId: "t1", score: 2, tiebreaks: [] },
  { rank: 3, score: 1, tiebreaks: [] },
  { rank: 4, playerId: "p2", teamId: "t2", score: 0, tiebreaks: [] },
];

beforeEach(() => {
  vi.clearAllMocks();
  installPipeline(db as unknown as Stub, {
    tournament: { id: "t1", type: "SWISS", rounds: 4 },
    stages: [
      stage({ id: "s0", index: 0, status: "COMPLETED" }),
      stage({ id: "s1", index: 1, pairingSystem: "PLACEMENT_BRACKET", status: "ACTIVE" }),
    ],
    rounds: [],
    slots: [],
    groups: [],
    players: PLAYERS,
    teams: TEAMS,
  });
  rankStage.mockResolvedValue(RANKING);
  isComplete.mockResolvedValue(false);
});

describe("coalescing sites (playerId ?? teamId ?? \"\")", () => {
  test("applySeedOverrides (qualifier-overrides.ts): the override key of each slot", () => {
    // The both-set slot answers to its player id only; the empty slot to "".
    const byKeys = (keys: string[]) =>
      applySeedOverrides(SEEDING, keys.map((entrantId, i) => ({ entrantId, seed: 4 - i })));
    expect(byKeys(["p1", "t1", "", "p2"])?.map((s) => [s.seed, s.playerId ?? null, s.teamId ?? null])).toEqual([
      [1, "p2", "t2"],
      [2, null, null],
      [3, null, "t1"],
      [4, "p1", null],
    ]);
    expect(byKeys(["p1", "t1", "", "t2"])).toBeNull();
  });

  test("bracketPairsFromSeeding (stage-transition-model.ts): entrant ids of the preview pairs", () => {
    expect(bracketPairsFromSeeding(SEEDING)).toEqual([
      { seedA: 1, seedB: 4, entrantA: "p1", entrantB: "p2" },
      { seedA: 2, seedB: 3, entrantA: "t1", entrantB: "" },
    ]);
  });

  test("computePreviewHash (transition.ts): a both-set entry hashes as its player id", () => {
    const hash = (ranking: StageRanking) =>
      computePreviewHash({
        stageId: "s0",
        nextStageId: "s1",
        rule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "STRICT" } as never,
        ranking,
      } as never);
    const both = hash([{ rank: 1, playerId: "p2", teamId: "t2", score: 0, tiebreaks: [] }]);
    expect(both).toBe(hash([{ rank: 1, playerId: "p2", score: 0, tiebreaks: [] }]));
    expect(both).not.toBe(hash([{ rank: 1, teamId: "t2", score: 0, tiebreaks: [] }]));
  });

  test("loadBracketRanks of a placement stage (bracket-ranks.ts): teamId ?? playerId, an empty entry keyed undefined", async () => {
    // PIN (difference to verify: slot → entrant id). The REVERSE precedence of
    // the coalescing sites: a both-set entry is keyed by its TEAM id.
    const ranks = await loadBracketRanks("t1", "PLACEMENT_BRACKET", { stageId: "s1" });
    expect([...ranks!.entries()]).toEqual([
      ["p1", 1],
      ["t1", 2],
      [undefined, 3],
      ["t2", 4],
    ]);
  });
});

describe("kind-directed sites", () => {
  const STAGE_ROW = {
    tournamentId: "t1",
    id: "s1",
    index: 1,
    name: "Placement",
    pairingSystem: "PLACEMENT_BRACKET",
    status: "ACTIVE",
    isPlayoff: false,
    rounds: 0,
  } as unknown as Stage;

  test("loadStageStandings bracket rows (standings.ts): the kind's id, a missing one kept as \"\" (not dropped)", async () => {
    // PIN (difference to verify: slot → entrant id). Unlike the scope copies,
    // a row whose id is missing for the kind stays in the table as "".
    const out = await loadStageStandings({ id: "t1" } as Tournament, STAGE_ROW, { client: db as never });
    expect(out.variant === "bracket" ? out.rows : null).toEqual([
      { rank: 1, entrantId: "p1", playerId: "p1", name: "Anna" },
      { rank: 2, entrantId: "", playerId: "", name: "" },
      { rank: 3, entrantId: "", playerId: "", name: "" },
      { rank: 4, entrantId: "p2", playerId: "p2", name: "Bert" },
    ]);
  });

  test("loadStageStandings bracket rows of a team stage: team ids", async () => {
    const teamStage = { ...STAGE_ROW, pairingSystem: "KNOCKOUT_TEAM" } as Stage;
    const out = await loadStageStandings({ id: "t1" } as Tournament, teamStage, { client: db as never });
    expect(out.variant === "bracket" ? out.rows.map((r) => r.entrantId) : null).toEqual(["", "t1", "", "t2"]);
  });

  test.each([
    ["individual", ["p1", "p2"]],
    ["team", ["t1", "t2"]],
  ] as const)("computeFinalRanking of one stage (final-ranking.ts), %s: a missing id is skipped", (kind, ids) => {
    const final = computeFinalRanking({
      kind,
      stages: [
        {
          id: "s0",
          index: 0,
          name: "Only",
          pairingSystem: kind === "team" ? "SWISS_TEAM" : "SWISS",
          status: "COMPLETED",
          isPlayoff: false,
          parentStageId: null,
          ranking: RANKING,
        },
      ],
    });
    expect(final.entries.map((e) => e.entrantId)).toEqual(ids);
  });
});
