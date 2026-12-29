import { describe, test, expect, vi } from "vitest";

/**
 * Closing a stage, as the arbiter does it (docs/plans/multi-stage-pipeline.md
 * §Transition, §Cut-tie semantics): `planStageClose` decides what the close
 * materializes, or which 4xx the dialog shows. Every expected value below is
 * worked out by hand from the rule (top k of the ACTIVE entrants, ties = same
 * rank, withdrawn never qualify, per-group quota k per group, a playoff decides
 * only the disputed seats).
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  planStageClose,
  isArbiterResolvableStageError,
  STAGE_CLOSE_MESSAGE_KEYS,
  type StageClosePlan,
  type StageClosePlanAccepted,
  type StageClosePlanInput,
  type StageCloseRefusal,
} from "../close-plan";
import { StageError, type StageRanking, type StageRankingEntry } from "../types";
import type { TransitionRule } from "@/lib/validations/stage";

// ─── Builders ──────────────────────────────────────────────────────────────

type Policy = TransitionRule["tieAtCut"];

function rule(over: Partial<TransitionRule> = {}): TransitionRule {
  return { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK", ...over } as TransitionRule;
}

function perGroupRule(k: number, tieAtCut: Policy = "TIEBREAK", over: Partial<TransitionRule> = {}): TransitionRule {
  return { kind: "TOP_K_PER_GROUP", k, seeding: "CROSS_GROUP_SNAKE", tieAtCut, ...over } as TransitionRule;
}

/** Individual row; distinct Buchholz unless given. */
function p(id: string, rank: number, score: number, extra: Partial<StageRankingEntry> = {}): StageRankingEntry {
  return { playerId: id, rank, score, tiebreaks: [{ type: "BUCHHOLZ", value: 100 - rank }], ...extra };
}

/** Team row. */
function tm(id: string, rank: number, score: number, extra: Partial<StageRankingEntry> = {}): StageRankingEntry {
  return { teamId: id, rank, score, tiebreaks: [], ...extra };
}

/** p1..pn, ranks 1..n, scores n..1 — every cut decided. */
function clean(n = 8): StageRanking {
  return Array.from({ length: n }, (_, i) => p(`p${i + 1}`, i + 1, n - i));
}

/** Two groups A (index 0) and B (index 1) with the given rows per group. */
function groupRows(label: string, index: number, rows: Array<[string, number, number, Partial<StageRankingEntry>?]>): StageRanking {
  return rows.map(([id, rank, score, extra]) =>
    p(id, rank, score, { groupIndex: index, groupLabel: label, group: `g-${label}`, tiebreaks: [], ...(extra ?? {}) }),
  );
}

function plan(over: Partial<StageClosePlanInput> = {}): StageClosePlan {
  return planStageClose({
    stageId: "s0",
    nextStageId: "s1",
    kind: "individual",
    rule: rule(),
    ranking: clean(),
    ...over,
  });
}

function accepted(result: StageClosePlan): StageClosePlanAccepted {
  if (!result.ok) throw new Error(`expected acceptance, got ${result.code} / ${result.messageKey}`);
  return result;
}

function refused(result: StageClosePlan): StageCloseRefusal {
  if (result.ok) throw new Error("expected a refusal, got an accepted plan");
  return result;
}

const ids = (rows: { entrantId: string }[]) => rows.map((r) => r.entrantId);
const seedIds = (rows: { playerId?: string; teamId?: string }[]) => rows.map((r) => r.playerId ?? r.teamId);

// ─── Decided cuts, no arbiter input ───────────────────────────────────────

describe("decided cut without a qualifier list", () => {
  test("top 4 of 8: p1..p4 qualify, seeds 1..4 carry their stage ranks", () => {
    const result = accepted(plan());
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(result.seeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 2, playerId: "p2" },
      { seed: 3, entryRank: 3, playerId: "p3" },
      { seed: 4, entryRank: 4, playerId: "p4" },
    ]);
    expect(result.resolvedByArbiter).toBe(false);
    expect(result.playoffPlan).toBeNull();
    expect(result.tiesAtCut).toEqual([]);
  });

  test("k equal to the whole field: everybody advances", () => {
    const result = accepted(plan({ rule: rule({ k: 8 }) }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"]);
  });

  test("k equal to the field even when the whole field is tied: no tie analysis, all advance", () => {
    const ranking = ["a", "b", "c"].map((id) => p(id, 1, 2, { tiebreaks: [] }));
    const result = accepted(plan({ rule: rule({ k: 3 }), ranking }));
    expect(ids(result.qualified)).toEqual(["a", "b", "c"]);
  });

  test("a withdrawn player in the top 4 is skipped; rank 5 takes the last seat with entryRank 5", () => {
    const ranking = clean();
    ranking[1] = { ...ranking[1], withdrawn: true };
    const result = accepted(plan({ ranking }));
    expect(ids(result.qualified)).toEqual(["p1", "p3", "p4", "p5"]);
    expect(result.seeding[3]).toEqual({ seed: 4, entryRank: 5, playerId: "p5" });
  });

  test("k = 1 of 3 picks the winner alone", () => {
    const result = accepted(plan({ rule: rule({ k: 1 }), ranking: clean(3) }));
    expect(ids(result.qualified)).toEqual(["p1"]);
  });

  test("a score tie at the cut separated by Buchholz is reported with the deciding tiebreak", () => {
    const ranking: StageRanking = [
      p("p1", 1, 5),
      p("p2", 2, 4),
      p("p3", 3, 3, { tiebreaks: [{ type: "BUCHHOLZ", value: 12 }] }),
      p("p4", 4, 3, { tiebreaks: [{ type: "BUCHHOLZ", value: 10 }] }),
    ];
    const result = accepted(plan({ rule: rule({ k: 3 }), ranking }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3"]);
    expect(result.tiesAtCut).toEqual([
      { score: 3, entrantIds: ["p3", "p4"], qualifiedEntrantIds: ["p3"], eliminatedEntrantIds: ["p4"], decidedBy: "BUCHHOLZ" },
    ]);
  });
});

// ─── Refusals of the cut itself ───────────────────────────────────────────

describe("refusals the dialog shows instead of a cut", () => {
  test("more qualifiers than active players: 409 K_EXCEEDS_ROSTER, its own wording, no details key", () => {
    const ranking = clean();
    ranking[7] = { ...ranking[7], withdrawn: true };
    const result = refused(plan({ rule: rule({ k: 8 }), ranking }));
    expect(result.status).toBe(409);
    expect(result.code).toBe("STAGE_K_EXCEEDS_ROSTER");
    expect(result.messageKey).toBe("kExceedsRoster");
    expect("details" in result).toBe(false);
  });

  test("an empty stage table is K_EXCEEDS_ROSTER, never an empty next stage", () => {
    const result = refused(plan({ ranking: [] }));
    expect(result.code).toBe("STAGE_K_EXCEEDS_ROSTER");
  });

  test("everybody withdrawn: no active player can qualify", () => {
    const ranking = clean(4).map((row) => ({ ...row, withdrawn: true }));
    const result = refused(plan({ rule: rule({ k: 2 }), ranking }));
    expect(result.code).toBe("STAGE_K_EXCEEDS_ROSTER");
  });

  test('kind "ALL" is 409 NOT_IMPLEMENTED with its own key', () => {
    const result = refused(plan({ rule: { kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } }));
    expect(result).toMatchObject({ status: 409, code: "STAGE_NOT_IMPLEMENTED", messageKey: "notImplementedTransition" });
  });

  test("a whole-field TOP_K over a grouped round robin: 409 PER_GROUP_CUT_REQUIRED with the K the list needs", () => {
    const ranking = [
      ...groupRows("A", 0, [["a1", 1, 3], ["a2", 2, 2]]),
      ...groupRows("B", 1, [["b1", 1, 3], ["b2", 2, 2]]),
    ];
    const result = refused(plan({ rule: rule({ k: 2 }), ranking }));
    expect(result.code).toBe("STAGE_PER_GROUP_CUT_REQUIRED");
    expect(result.messageKey).toBe("perGroupCutRequiredAtClose");
    expect((result.details as { expectedQualifierCount: number }).expectedQualifierCount).toBe(2);
  });

  test("…which a list of K ids resolves (an arbiter-resolvable refusal)", () => {
    const ranking = [
      ...groupRows("A", 0, [["a1", 1, 3], ["a2", 2, 2]]),
      ...groupRows("B", 1, [["b1", 1, 3], ["b2", 2, 2]]),
    ];
    const result = accepted(plan({ rule: rule({ k: 2 }), ranking, confirmedQualifierIds: ["b1", "a1"] }));
    expect(ids(result.qualified)).toEqual(["a1", "b1"]);
    expect(result.resolvedByArbiter).toBe(true);
  });

  test("a per-group cut over an ungrouped Swiss table: 409 GROUPS_REQUIRED", () => {
    const result = refused(plan({ rule: perGroupRule(2) }));
    expect(result).toMatchObject({ code: "STAGE_GROUPS_REQUIRED", messageKey: "groupsRequired" });
  });

  test("cross-group seeding over an ungrouped table: 409 GROUPS_REQUIRED", () => {
    const result = refused(plan({ rule: rule({ seeding: "CROSS_GROUP_SNAKE" }) }));
    expect(result.code).toBe("STAGE_GROUPS_REQUIRED");
  });

  test("a seeding map for 3 of 4 qualifiers: 409 SEEDING_MAP_INVALID", () => {
    const result = refused(
      plan({ rule: rule({ seeding: "SEEDING_MAP", seedingMap: [[1, 1], [2, 2], [3, 3]] }) }),
    );
    expect(result).toMatchObject({ code: "STAGE_SEEDING_MAP_INVALID", messageKey: "seedingMapIncomplete" });
  });

  test("a seeding map with a duplicated target seed: 409 SEEDING_MAP_INVALID", () => {
    const result = refused(
      plan({ rule: rule({ seeding: "SEEDING_MAP", seedingMap: [[1, 1], [2, 1], [3, 3], [4, 4]] }) }),
    );
    expect(result.code).toBe("STAGE_SEEDING_MAP_INVALID");
  });

  test("a ranking row of the wrong kind (a team id in an individual stage) is refused, never seeded", () => {
    const result = refused(plan({ ranking: [tm("t1", 1, 2), tm("t2", 2, 1)], rule: rule({ k: 1 }) }));
    expect(result.code).toBe("STAGE_INVALID_OVERRIDES");
  });
});

// ─── Seeding rules ────────────────────────────────────────────────────────

describe("seeding of the next stage", () => {
  test("SEEDING_MAP reversing four qualifiers puts rank 4 on seed 1", () => {
    const result = accepted(
      plan({ rule: rule({ seeding: "SEEDING_MAP", seedingMap: [[1, 4], [2, 3], [3, 2], [4, 1]] }) }),
    );
    expect(seedIds(result.seeding)).toEqual(["p4", "p3", "p2", "p1"]);
    expect(result.seeding.map((s) => s.entryRank)).toEqual([4, 3, 2, 1]);
  });

  test("MANUAL without overrides starts from rank order", () => {
    const result = accepted(plan({ rule: rule({ seeding: "MANUAL" }) }));
    expect(seedIds(result.seeding)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("MANUAL with a full permutation reseeds and keeps entryRank as provenance", () => {
    const result = accepted(
      plan({
        rule: rule({ seeding: "MANUAL" }),
        manualSeedOverrides: [
          { entrantId: "p3", seed: 1 },
          { entrantId: "p1", seed: 2 },
          { entrantId: "p4", seed: 3 },
          { entrantId: "p2", seed: 4 },
        ],
      }),
    );
    expect(result.seeding).toEqual([
      { seed: 1, entryRank: 3, playerId: "p3" },
      { seed: 2, entryRank: 1, playerId: "p1" },
      { seed: 3, entryRank: 4, playerId: "p4" },
      { seed: 4, entryRank: 2, playerId: "p2" },
    ]);
  });

  test.each([
    ["a seed of 0", [{ entrantId: "p1", seed: 0 }, { entrantId: "p2", seed: 2 }, { entrantId: "p3", seed: 3 }, { entrantId: "p4", seed: 4 }]],
    ["a seed beyond k", [{ entrantId: "p1", seed: 5 }, { entrantId: "p2", seed: 2 }, { entrantId: "p3", seed: 3 }, { entrantId: "p4", seed: 4 }]],
    ["an eliminated player", [{ entrantId: "p5", seed: 1 }, { entrantId: "p2", seed: 2 }, { entrantId: "p3", seed: 3 }, { entrantId: "p4", seed: 4 }]],
    ["three of four qualifiers", [{ entrantId: "p1", seed: 1 }, { entrantId: "p2", seed: 2 }, { entrantId: "p3", seed: 3 }]],
    ["one player twice", [{ entrantId: "p1", seed: 1 }, { entrantId: "p1", seed: 2 }, { entrantId: "p3", seed: 3 }, { entrantId: "p4", seed: 4 }]],
  ])("manual seeds with %s are a 400 invalidOverrides", (_label, overrides) => {
    const result = refused(plan({ manualSeedOverrides: overrides }));
    expect(result).toMatchObject({ status: 400, code: "STAGE_INVALID_OVERRIDES", messageKey: "invalidOverrides" });
  });
});

// ─── Arbiter-must-resolve and the arbiter's list ──────────────────────────

/** p4 and p5 share rank 4 with nothing to separate them. */
function tiedAtFour(): StageRanking {
  const r = clean();
  r[4] = { ...r[4], rank: 4, score: r[3].score, tiebreaks: r[3].tiebreaks };
  return r;
}

describe("a cut the tiebreaks could not decide (tieAtCut TIEBREAK)", () => {
  test("no list: 409 ARBITER_MUST_RESOLVE naming both tied players and the 4 seats", () => {
    const result = refused(plan({ ranking: tiedAtFour() }));
    expect(result.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
    expect(result.messageKey).toBe("arbiterMustResolve");
    expect(result.details).toMatchObject({ tiedEntrantIds: ["p4", "p5"], cutRank: 4, expectedQualifierCount: 4 });
  });

  test("the arbiter picks p5: accepted, resolved by the arbiter, p5 enters with entryRank 4", () => {
    const result = accepted(plan({ ranking: tiedAtFour(), confirmedQualifierIds: ["p5", "p1", "p2", "p3"] }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p5"]);
    expect(result.seeding[3]).toEqual({ seed: 4, entryRank: 4, playerId: "p5" });
    expect(result.resolvedByArbiter).toBe(true);
    expect(result.tiesAtCut).toEqual([]);
  });

  test.each([
    ["three ids", ["p1", "p2", "p3"]],
    ["five ids", ["p1", "p2", "p3", "p4", "p5"]],
    ["a duplicate", ["p1", "p2", "p3", "p3"]],
    ["a player of another stage", ["p1", "p2", "p3", "x9"]],
  ])("a list with %s keeps the 409 (the dialog stays in override mode)", (_label, list) => {
    const result = refused(plan({ ranking: tiedAtFour(), confirmedQualifierIds: list }));
    expect(result.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
  });

  test("a three-way tie for two seats (ranks 3,3,3, k=4): the list must still carry 4 ids", () => {
    const ranking = clean(6);
    ranking[3] = { ...ranking[3], rank: 3, score: ranking[2].score, tiebreaks: ranking[2].tiebreaks };
    ranking[4] = { ...ranking[4], rank: 3, score: ranking[2].score, tiebreaks: ranking[2].tiebreaks };
    const blocked = refused(plan({ ranking }));
    expect(blocked.details).toMatchObject({ tiedEntrantIds: ["p3", "p4", "p5"], expectedQualifierCount: 4 });
    const result = accepted(plan({ ranking, confirmedQualifierIds: ["p1", "p2", "p5", "p3"] }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p5"]);
  });

  test("the arbiter may take a withdrawn player back in (a warning in the dialog, never a block)", () => {
    const ranking = tiedAtFour();
    ranking[6] = { ...ranking[6], withdrawn: true };
    const result = accepted(plan({ ranking, confirmedQualifierIds: ["p1", "p2", "p3", "p7"] }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p7"]);
  });

  test("a valid list with a partial seed list: 400 invalidOverrides", () => {
    const result = refused(
      plan({
        ranking: tiedAtFour(),
        confirmedQualifierIds: ["p1", "p2", "p3", "p4"],
        manualSeedOverrides: [{ entrantId: "p1", seed: 1 }],
      }),
    );
    expect(result).toMatchObject({ status: 400, messageKey: "invalidOverrides" });
  });

  test("a knockout table (score 0, no tiebreaks) cut between two quarter-final losers needs the arbiter", () => {
    const ko: StageRanking = [
      { playerId: "w", rank: 1, score: 0, tiebreaks: [] },
      { playerId: "f", rank: 2, score: 0, tiebreaks: [] },
      { playerId: "s1", rank: 3, score: 0, tiebreaks: [] },
      { playerId: "s2", rank: 3, score: 0, tiebreaks: [] },
    ];
    expect(refused(plan({ ranking: ko, rule: rule({ k: 3 }) })).code).toBe("STAGE_ARBITER_MUST_RESOLVE");
    expect(ids(accepted(plan({ ranking: ko, rule: rule({ k: 2 }) })).qualified)).toEqual(["w", "f"]);
  });
});

// ─── A list for an already decided cut ────────────────────────────────────

describe("a qualifier list sent for a cut that was already decided", () => {
  test("the computed list in another order is not an arbiter decision", () => {
    const result = accepted(plan({ confirmedQualifierIds: ["p4", "p3", "p2", "p1"] }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(result.resolvedByArbiter).toBe(false);
  });

  test("swapping p4 for p6 is an arbiter decision, p6 seeded fourth with entryRank 6", () => {
    const result = accepted(plan({ confirmedQualifierIds: ["p1", "p2", "p3", "p6"] }));
    expect(result.resolvedByArbiter).toBe(true);
    expect(result.seeding[3]).toEqual({ seed: 4, entryRank: 6, playerId: "p6" });
  });

  test("a list of the wrong size is a 400 (not the cut's 409, the cut was decided)", () => {
    const result = refused(plan({ confirmedQualifierIds: ["p1", "p2", "p3"] }));
    expect(result).toMatchObject({ status: 400, code: "STAGE_INVALID_OVERRIDES" });
  });
});

// ─── PLAYOFF ──────────────────────────────────────────────────────────────

function threeWayAtThree(): StageRanking {
  const r = clean(6);
  for (const i of [3, 4]) r[i] = { ...r[i], rank: 3, score: r[2].score, tiebreaks: r[2].tiebreaks };
  return r;
}

describe("tieAtCut PLAYOFF", () => {
  test("three tied for two seats: a single-cycle round-robin Stichkampf, the two seats above are definite", () => {
    const result = accepted(plan({ rule: rule({ tieAtCut: "PLAYOFF" }), ranking: threeWayAtThree() }));
    expect(result.playoffPlan).toMatchObject({
      tiedEntrantIds: ["p3", "p4", "p5"],
      disputedSeats: 2,
      definiteQualifierIds: ["p1", "p2"],
      expectedQualifierCount: 4,
      pairingSystem: "ROUND_ROBIN",
      cutRank: 3,
    });
    expect(ids(result.qualified)).toEqual(["p1", "p2"]);
    expect(result.seeding).toHaveLength(2);
  });

  test("two tied for the last seat: a knockout match", () => {
    const result = accepted(plan({ rule: rule({ tieAtCut: "PLAYOFF" }), ranking: tiedAtFour() }));
    expect(result.playoffPlan).toMatchObject({ pairingSystem: "KNOCKOUT", disputedSeats: 1, tiedEntrantIds: ["p4", "p5"] });
  });

  test("the whole cut tied (k=2, ranks 1,1,1): no definite qualifier, two disputed seats", () => {
    const ranking = ["a", "b", "c", "d"].map((id, i) => p(id, i < 3 ? 1 : 4, i < 3 ? 2 : 0, { tiebreaks: [] }));
    const result = accepted(plan({ rule: rule({ k: 2, tieAtCut: "PLAYOFF" }), ranking }));
    expect(result.playoffPlan).toMatchObject({ definiteQualifierIds: [], disputedSeats: 2, tiedEntrantIds: ["a", "b", "c"] });
    expect(result.seeding).toEqual([]);
  });

  test("the arbiter skips the Stichkampf with a full list of 4", () => {
    const result = accepted(
      plan({ rule: rule({ tieAtCut: "PLAYOFF" }), ranking: threeWayAtThree(), confirmedQualifierIds: ["p1", "p2", "p5", "p4"] }),
    );
    expect(result.playoffPlan).toBeNull();
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p4", "p5"]);
    expect(result.resolvedByArbiter).toBe(true);
  });

  test("a list of only the definite qualifiers does not skip it: 400", () => {
    const result = refused(
      plan({ rule: rule({ tieAtCut: "PLAYOFF" }), ranking: threeWayAtThree(), confirmedQualifierIds: ["p1", "p2"] }),
    );
    expect(result).toMatchObject({ status: 400, messageKey: "invalidOverrides" });
  });

  test("seed overrides with a playoff pending cover the definite qualifiers only", () => {
    const result = accepted(
      plan({
        rule: rule({ tieAtCut: "PLAYOFF" }),
        ranking: threeWayAtThree(),
        manualSeedOverrides: [
          { entrantId: "p2", seed: 1 },
          { entrantId: "p1", seed: 2 },
        ],
      }),
    );
    expect(seedIds(result.seeding)).toEqual(["p2", "p1"]);
    expect(result.playoffPlan).not.toBeNull();
  });

  test("seed overrides sized for the full cut while a playoff is pending: 400", () => {
    const result = refused(
      plan({
        rule: rule({ tieAtCut: "PLAYOFF" }),
        ranking: threeWayAtThree(),
        manualSeedOverrides: [1, 2, 3, 4].map((seed) => ({ entrantId: `p${seed}`, seed })),
      }),
    );
    expect(result.status).toBe(400);
  });

  test("a clean cut under PLAYOFF needs no Stichkampf", () => {
    const result = accepted(plan({ rule: rule({ tieAtCut: "PLAYOFF" }) }));
    expect(result.playoffPlan).toBeNull();
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("a withdrawn player sharing the cut rank does not enter the Stichkampf", () => {
    const ranking = threeWayAtThree();
    ranking[4] = { ...ranking[4], withdrawn: true };
    // p3/p4 (active, rank 3) for the remaining 2 seats with p6 below → clean: p1..p4.
    const result = accepted(plan({ rule: rule({ tieAtCut: "PLAYOFF" }), ranking }));
    expect(result.playoffPlan).toBeNull();
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  test("two tied teams play a KNOCKOUT_TEAM match", () => {
    const ranking = [tm("t1", 1, 6), tm("t2", 2, 4), tm("t3", 2, 4), tm("t4", 4, 0)];
    const result = accepted(plan({ kind: "team", rule: rule({ k: 2, tieAtCut: "PLAYOFF" }), ranking }));
    expect(result.playoffPlan).toMatchObject({ pairingSystem: "KNOCKOUT_TEAM", tiedEntrantIds: ["t2", "t3"] });
    expect(result.seeding).toEqual([{ seed: 1, entryRank: 1, teamId: "t1" }]);
  });

  test("three tied teams: 409 TEAM_PLAYOFF_UNSUPPORTED, resolvable with a list of 2 team ids", () => {
    const ranking = [tm("t1", 1, 6), tm("t2", 2, 4), tm("t3", 2, 4), tm("t4", 2, 4)];
    const blocked = refused(plan({ kind: "team", rule: rule({ k: 2, tieAtCut: "PLAYOFF" }), ranking }));
    expect(blocked).toMatchObject({ code: "STAGE_TEAM_PLAYOFF_UNSUPPORTED", messageKey: "teamPlayoffNotSupported" });
    const result = accepted(
      plan({ kind: "team", rule: rule({ k: 2, tieAtCut: "PLAYOFF" }), ranking, confirmedQualifierIds: ["t4", "t1"] }),
    );
    expect(result.seeding).toEqual([
      { seed: 1, entryRank: 1, teamId: "t1" },
      { seed: 2, entryRank: 2, teamId: "t4" },
    ]);
  });
});

// ─── ALL_ADVANCE ──────────────────────────────────────────────────────────

describe("tieAtCut ALL_ADVANCE", () => {
  test("the tied pair both advance: 5 qualifiers seeded 1..5", () => {
    const result = accepted(plan({ rule: rule({ tieAtCut: "ALL_ADVANCE" }), ranking: tiedAtFour() }));
    expect(ids(result.qualified)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(result.seeding.map((s) => s.seed)).toEqual([1, 2, 3, 4, 5]);
    expect(result.tiesAtCut).toEqual([
      { score: 5, entrantIds: ["p4", "p5"], qualifiedEntrantIds: ["p4", "p5"], eliminatedEntrantIds: [], decidedBy: null },
    ]);
  });

  test("a list of the configured 4 for a widened cut of 5 is a 400", () => {
    const result = refused(
      plan({ rule: rule({ tieAtCut: "ALL_ADVANCE" }), ranking: tiedAtFour(), confirmedQualifierIds: ["p1", "p2", "p3", "p4"] }),
    );
    expect(result.status).toBe(400);
  });
});

// ─── Per-group cuts ───────────────────────────────────────────────────────

/** A: a1..a4, B: b1..b4, every rank distinct. */
function twoGroups(): StageRanking {
  return [
    ...groupRows("A", 0, [["a1", 1, 3], ["a2", 2, 2], ["a3", 3, 1], ["a4", 4, 0]]),
    ...groupRows("B", 1, [["b1", 1, 3], ["b2", 2, 2], ["b3", 3, 1], ["b4", 4, 0]]),
  ];
}

/** Group A's 2nd and 3rd share rank 2. */
function twoGroupsTiedInA(): StageRanking {
  return [
    ...groupRows("A", 0, [["a1", 1, 3], ["a2", 2, 1.5], ["a3", 2, 1.5], ["a4", 4, 0]]),
    ...groupRows("B", 1, [["b1", 1, 3], ["b2", 2, 2], ["b3", 3, 1], ["b4", 4, 0]]),
  ];
}

describe("TOP_K_PER_GROUP closes", () => {
  test("top 2 of each group, seeded A1, B1, A2, B2", () => {
    const result = accepted(plan({ rule: perGroupRule(2), ranking: twoGroups() }));
    expect(seedIds(result.seeding)).toEqual(["a1", "b1", "a2", "b2"]);
    expect(result.seeding.map((s) => s.entryRank)).toEqual([1, 1, 2, 2]);
  });

  test("uneven groups (A of 3, B of 5): still 2 from each", () => {
    const ranking = [
      ...groupRows("A", 0, [["a1", 1, 2], ["a2", 2, 1], ["a3", 3, 0]]),
      ...groupRows("B", 1, [["b1", 1, 4], ["b2", 2, 3], ["b3", 3, 2], ["b4", 4, 1], ["b5", 5, 0]]),
    ];
    const result = accepted(plan({ rule: perGroupRule(2), ranking }));
    expect(seedIds(result.seeding)).toEqual(["a1", "b1", "a2", "b2"]);
  });

  test("a group of 1 cannot send 2: 409 K_EXCEEDS_ROSTER", () => {
    const ranking = [...groupRows("A", 0, [["a1", 1, 0]]), ...groupRows("B", 1, [["b1", 1, 1], ["b2", 2, 0]])];
    expect(refused(plan({ rule: perGroupRule(2), ranking })).code).toBe("STAGE_K_EXCEEDS_ROSTER");
  });

  test("a withdrawn group winner is replaced by the group's 3rd, seeded in the second tier", () => {
    const ranking = twoGroups();
    ranking[0] = { ...ranking[0], withdrawn: true };
    const result = accepted(plan({ rule: perGroupRule(2), ranking }));
    expect(seedIds(result.seeding)).toEqual(["a2", "b1", "a3", "b2"]);
  });

  test("tie at A's cut, no list: 409 naming group A, and the list must carry 4 ids", () => {
    const result = refused(plan({ rule: perGroupRule(2), ranking: twoGroupsTiedInA() }));
    expect(result.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
    expect(result.details).toMatchObject({ groupIndex: 0, groupLabel: "A", expectedQualifierCount: 4, tiedEntrantIds: ["a2", "a3"] });
  });

  test("tie at A's cut resolved with a3: seeded A1, B1, a3, B2", () => {
    const result = accepted(
      plan({ rule: perGroupRule(2), ranking: twoGroupsTiedInA(), confirmedQualifierIds: ["a1", "a3", "b1", "b2"] }),
    );
    expect(seedIds(result.seeding)).toEqual(["a1", "b1", "a3", "b2"]);
  });

  test("a list of 3 from A and 1 from B: 400 naming both groups", () => {
    const result = refused(
      plan({ rule: perGroupRule(2), ranking: twoGroupsTiedInA(), confirmedQualifierIds: ["a1", "a2", "a3", "b1"] }),
    );
    expect(result).toMatchObject({ status: 400, messageKey: "invalidOverrideGroupQuota", messageParams: { groups: "A, B" } });
  });

  test("groups without labels are named by their 1-based number", () => {
    const ranking = twoGroups().map((row) => ({ ...row, groupLabel: null }));
    const result = refused(plan({ rule: perGroupRule(2), ranking, confirmedQualifierIds: ["a1", "a2", "a3", "b1"] }));
    expect(result.messageParams).toEqual({ groups: "1, 2" });
  });

  test("PLAYOFF tie in both groups: 409 MULTIPLE_PLAYOFFS_REQUIRED, a well-shaped list of 4 resolves it", () => {
    const ranking = [
      ...groupRows("A", 0, [["a1", 1, 3], ["a2", 2, 1.5], ["a3", 2, 1.5], ["a4", 4, 0]]),
      ...groupRows("B", 1, [["b1", 1, 3], ["b2", 2, 1.5], ["b3", 2, 1.5], ["b4", 4, 0]]),
    ];
    expect(refused(plan({ rule: perGroupRule(2, "PLAYOFF"), ranking })).code).toBe("STAGE_MULTIPLE_PLAYOFFS_REQUIRED");
    const result = accepted(
      plan({ rule: perGroupRule(2, "PLAYOFF"), ranking, confirmedQualifierIds: ["a1", "a3", "b1", "b2"] }),
    );
    expect(seedIds(result.seeding)).toEqual(["a1", "b1", "a3", "b2"]);
  });

  test("PLAYOFF tie in A only: the Stichkampf is named for A, B's two and A's winner are definite", () => {
    const result = accepted(plan({ rule: perGroupRule(2, "PLAYOFF"), ranking: twoGroupsTiedInA() }));
    expect(result.playoffPlan).toMatchObject({
      groupIndex: 0,
      groupLabel: "A",
      tiedEntrantIds: ["a2", "a3"],
      disputedSeats: 1,
      expectedQualifierCount: 4,
      definiteQualifierIds: ["a1", "b1", "b2"],
    });
  });

  test("ALL_ADVANCE widening group A: the computed cut sent back as the list is accepted", () => {
    const computed = accepted(plan({ rule: perGroupRule(2, "ALL_ADVANCE"), ranking: twoGroupsTiedInA() }));
    expect(ids(computed.qualified)).toEqual(["a1", "a2", "a3", "b1", "b2"]);
    const result = accepted(
      plan({
        rule: perGroupRule(2, "ALL_ADVANCE"),
        ranking: twoGroupsTiedInA(),
        confirmedQualifierIds: ["a1", "a2", "a3", "b1", "b2"],
      }),
    );
    expect(ids(result.qualified)).toEqual(["a1", "a2", "a3", "b1", "b2"]);
    expect(result.resolvedByArbiter).toBe(false);
  });

  test("ALL_ADVANCE widening group A: swapping B's runner-up keeps the widened shape and is accepted", () => {
    const result = accepted(
      plan({
        rule: perGroupRule(2, "ALL_ADVANCE"),
        ranking: twoGroupsTiedInA(),
        confirmedQualifierIds: ["a1", "a2", "a3", "b1", "b3"],
      }),
    );
    expect(result.resolvedByArbiter).toBe(true);
    expect(ids(result.qualified)).toEqual(["a1", "a2", "a3", "b1", "b3"]);
  });

  test("ALL_ADVANCE widening group A: 5 ids with 2 from A and 3 from B break the group shape (400)", () => {
    const result = refused(
      plan({
        rule: perGroupRule(2, "ALL_ADVANCE"),
        ranking: twoGroupsTiedInA(),
        confirmedQualifierIds: ["a1", "a2", "b1", "b2", "b3"],
      }),
    );
    expect(result).toMatchObject({ status: 400, messageKey: "invalidOverrideGroupQuota" });
  });
});

// ─── WAM stage ────────────────────────────────────────────────────────────

describe("a WAM stage", () => {
  /** WAM groups A and B cut; group C (all withdrawn) and an ungrouped player are outside every group. */
  function wamRanking(): StageRanking {
    return [
      ...groupRows("A", 0, [["a1", 1, 3], ["a2", 2, 1]]),
      ...groupRows("B", 1, [["b1", 1, 3], ["b2", 2, 1]]),
      p("c1", 1, 2, { group: "C", groupIndex: null, groupLabel: "C", withdrawn: true, outsideGroups: true, tiebreaks: [] }),
      p("u1", 3, 0, { group: null, groupIndex: null, groupLabel: null, outsideGroups: true, tiebreaks: [] }),
    ];
  }

  test("the cut never takes a player outside the cut groups", () => {
    const result = accepted(plan({ rule: perGroupRule(1), ranking: wamRanking(), stageSystem: "WAM" }));
    expect(seedIds(result.seeding)).toEqual(["a1", "b1"]);
  });

  test("a list naming a player outside every group in place of group A's winner breaks A's quota", () => {
    const result = refused(
      plan({ rule: perGroupRule(1), ranking: wamRanking(), stageSystem: "WAM", confirmedQualifierIds: ["c1", "b1"] }),
    );
    expect(result).toMatchObject({ status: 400, messageKey: "invalidOverrideGroupQuota", messageParams: { groups: "A" } });
  });

  test("an ungrouped player in place of group A's winner breaks A's quota as well", () => {
    const result = refused(
      plan({ rule: perGroupRule(1), ranking: wamRanking(), stageSystem: "WAM", confirmedQualifierIds: ["u1", "b1"] }),
    );
    expect(result.messageKey).toBe("invalidOverrideGroupQuota");
  });

  test("a WAM drawn as one group cuts a per-group rule as its plain top K, ungrouped players excluded", () => {
    const ranking: StageRanking = [
      p("a1", 1, 3, { group: "A", groupIndex: null, groupLabel: "A" }),
      p("a2", 2, 2, { group: "A", groupIndex: null, groupLabel: "A" }),
      p("a3", 3, 1, { group: "A", groupIndex: null, groupLabel: "A" }),
      p("u1", 4, 0, { group: null, groupIndex: null, groupLabel: null, outsideGroups: true }),
    ];
    const result = accepted(plan({ rule: perGroupRule(3), ranking, stageSystem: "WAM" }));
    expect(seedIds(result.seeding)).toEqual(["a1", "a2", "a3"]);
  });

  test("a WAM of one group with too few group players refuses rather than taking the ungrouped one", () => {
    const ranking: StageRanking = [
      p("a1", 1, 1, { group: "A", groupIndex: null, groupLabel: "A" }),
      p("u1", 2, 0, { group: null, groupIndex: null, groupLabel: null, outsideGroups: true }),
    ];
    expect(refused(plan({ rule: perGroupRule(2), ranking, stageSystem: "WAM" })).code).toBe("STAGE_K_EXCEEDS_ROSTER");
  });
});

// ─── Small surfaces ───────────────────────────────────────────────────────

describe("isArbiterResolvableStageError and the message keys", () => {
  test.each([
    ["ARBITER_MUST_RESOLVE", true],
    ["MULTIPLE_PLAYOFFS_REQUIRED", true],
    ["TEAM_PLAYOFF_UNSUPPORTED", true],
    ["PER_GROUP_CUT_REQUIRED", true],
    ["K_EXCEEDS_ROSTER", false],
    ["GROUPS_REQUIRED", false],
    ["STALE_PREVIEW", false],
  ] as const)("%s → %s", (code, expected) => {
    expect(isArbiterResolvableStageError(new StageError(code, "x"))).toBe(expected);
  });

  test("a plain object with a matching code is not a StageError", () => {
    expect(isArbiterResolvableStageError({ code: "ARBITER_MUST_RESOLVE" })).toBe(false);
  });

  test("the planner's own keys are the three it can return besides the stage-error keys", () => {
    expect([...STAGE_CLOSE_MESSAGE_KEYS].sort()).toEqual(["invalidOverrideGroupQuota", "invalidOverrides", "notImplementedTransition"]);
  });
});
