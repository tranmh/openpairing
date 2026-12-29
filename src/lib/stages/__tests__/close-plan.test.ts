import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `planStageClose` — the pre-transaction decision of POST .../stages/[stageId]/close
 * (docs/plans/maintainability-refactoring.md, Issue 4, D6).
 *
 * Pure: it must decide without the database and without translating. The
 * "purity" block pins that structurally (no import chain to `@/lib/db`), so no
 * db mock is needed. `computeQualifiers` runs for real unless a test replaces
 * it to raise a specific error or return a specific preview.
 *
 * Route-level exits (guards, stale preview hash, the transaction) are pinned by
 * close-qualifiers-characterization.test.ts and transition-routes.test.ts.
 */

const computeQualifiersOverride = vi.fn();
vi.mock("../transition", async (importOriginal) => {
  const real = await importOriginal<typeof import("../transition")>();
  return {
    ...real,
    computeQualifiers: (...a: Parameters<typeof real.computeQualifiers>) =>
      computeQualifiersOverride.getMockImplementation()
        ? computeQualifiersOverride(...a)
        : real.computeQualifiers(...a),
  };
});

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  isArbiterResolvableStageError,
  planStageClose,
  type StageClosePlan,
  type StageClosePlanAccepted,
  type StageClosePlanInput,
  type StageCloseRefusal,
} from "../close-plan";
import { computeQualifiers, type QualifierPreview } from "../transition";
import { StageError, type StageRanking } from "../types";
import type { TransitionRule } from "@/lib/validations/stage";

// ─── Fixtures ──────────────────────────────────────────────────────────────

type Policy = TransitionRule["tieAtCut"];
const POLICIES: Policy[] = ["TIEBREAK", "PLAYOFF", "ALL_ADVANCE"];

const topK = (tieAtCut: Policy, extra: Partial<TransitionRule> = {}): TransitionRule => ({
  kind: "TOP_K",
  k: 4,
  seeding: "PRESERVE_RANK",
  tieAtCut,
  ...extra,
});
const perGroup = (tieAtCut: Policy): TransitionRule => ({
  kind: "TOP_K_PER_GROUP",
  k: 2,
  seeding: "PRESERVE_RANK",
  tieAtCut,
});
const allRule = (tieAtCut: Policy): TransitionRule => ({ kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut });

/** p1..p8, distinct ranks — every cut is decided. */
function clean(): StageRanking {
  return Array.from({ length: 8 }, (_, i) => ({
    playerId: `p${i + 1}`,
    rank: i + 1,
    score: 8 - i,
    tiebreaks: [{ type: "BUCHHOLZ" as const, value: 50 - i }],
  }));
}

/** p4/p5 share rank 4 → the k=4 cut is undecidable. */
function tied(): StageRanking {
  const r = clean();
  r[4] = { ...r[4], rank: r[3].rank, score: r[3].score, tiebreaks: r[3].tiebreaks };
  return r;
}

/**
 * Two groups of four (A: a1..a4, B: b1..b4), ranked per group. `tieIn` lists
 * the groups whose 2nd and 3rd place share rank 2 (a cut of k=2 undecidable there).
 */
function grouped(tieIn: ("A" | "B")[] = []): StageRanking {
  return (["A", "B"] as const).flatMap((label, g) =>
    Array.from({ length: 4 }, (_, i) => {
      const rank = tieIn.includes(label) && i === 2 ? 2 : i + 1;
      return {
        playerId: `${label.toLowerCase()}${i + 1}`,
        rank,
        score: tieIn.includes(label) && i === 2 ? 3 : 4 - i,
        tiebreaks: [],
        groupIndex: g,
        groupLabel: label,
      };
    }),
  );
}

/** Teams t1..t6; t2, t3, t4 share rank 2 → a k=2 cut over three tied teams. */
function tiedTeams(): StageRanking {
  return Array.from({ length: 6 }, (_, i) => ({
    teamId: `t${i + 1}`,
    rank: i >= 1 && i <= 3 ? 2 : i + 1,
    score: i >= 1 && i <= 3 ? 5 : 6 - i,
    tiebreaks: [],
  }));
}

function input(over: Partial<StageClosePlanInput> & Pick<StageClosePlanInput, "rule" | "ranking">): StageClosePlanInput {
  return { stageId: "stage-0", nextStageId: "stage-1", kind: "individual", ...over };
}

/** The real preview for an input (what the planner starts from). */
function previewOf(i: StageClosePlanInput): QualifierPreview {
  return computeQualifiers({
    stageId: i.stageId,
    nextStageId: i.nextStageId,
    kind: i.kind,
    rule: i.rule,
    ranking: i.ranking,
  });
}

/** The StageError the real computeQualifiers raises for an input. */
function errorOf(i: StageClosePlanInput): StageError {
  try {
    previewOf(i);
  } catch (err) {
    if (err instanceof StageError) return err;
    throw err;
  }
  throw new Error("expected computeQualifiers to throw");
}

function accepted(plan: StageClosePlan): StageClosePlanAccepted {
  if (!plan.ok) throw new Error(`expected an accepted plan, got ${JSON.stringify(plan)}`);
  return plan;
}

const INVALID_OVERRIDES: StageCloseRefusal = {
  ok: false,
  status: 400,
  code: "STAGE_INVALID_OVERRIDES",
  messageKey: "invalidOverrides",
};

const ids = (plan: StageClosePlanAccepted) => plan.qualified.map((q) => q.entrantId);
const seeded = (plan: StageClosePlanAccepted) => plan.seeding.map((s) => s.playerId ?? s.teamId);

beforeEach(() => {
  computeQualifiersOverride.mockReset();
});

// ─── Tests ─────────────────────────────────────────────────────────────────

describe("purity", () => {
  test("the module imports neither the db, nor Next, nor next-intl", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/stages/close-plan.ts"), "utf8");
    expect(src).not.toMatch(/from "@\/lib\/db"/);
    expect(src).not.toMatch(/from "next\//);
    expect(src).not.toMatch(/from "next-intl/);
    expect(src).not.toMatch(/NextResponse/);
  });

  /**
   * Walks the runtime imports (type-only imports are erased) from `entry`,
   * descending into every file under src/lib/stages reached by a relative or an
   * `@/` specifier. Returns the import chains that end at `@/lib/db`, and the
   * files visited.
   */
  function dbImportChains(entry: string): { chains: string[]; visited: string[] } {
    const root = process.cwd();
    const stagesDir = join(root, "src/lib/stages");
    const dbModule = join(root, "src/lib/db");
    const specifiers = /^\s*(?:import|export)\s+(type\s+)?(?:[^;]*?\s+from\s+)?["']([^"']+)["']/gm;
    const resolveFile = (base: string) =>
      [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((candidate) => existsSync(candidate));
    const rel = (file: string) => file.slice(root.length + 1);

    const chains: string[] = [];
    const visited = new Set<string>();
    const queue: [string, string[]][] = [[join(root, entry), []]];
    while (queue.length > 0) {
      const [file, chain] = queue.shift()!;
      if (visited.has(file)) continue;
      visited.add(file);
      const path = [...chain, rel(file)];
      for (const [, typeOnly, spec] of readFileSync(file, "utf8").matchAll(specifiers)) {
        if (typeOnly) continue;
        let target: string;
        if (spec.startsWith(".")) target = resolve(dirname(file), spec);
        else if (spec.startsWith("@/")) target = join(root, "src", spec.slice(2));
        else continue;
        if (target === dbModule) chains.push([...path, "@/lib/db"].join(" -> "));
        if (!target.startsWith(`${stagesDir}/`)) continue;
        const next = resolveFile(target);
        if (next) queue.push([next, path]);
      }
    }
    return { chains, visited: [...visited].map(rel) };
  }

  test("the walker finds a db import where there is one (control)", () => {
    expect(dbImportChains("src/lib/stages/active-stage.ts").chains).not.toEqual([]);
  });

  test("close-plan.ts reaches @/lib/db through no import chain within src/lib/stages", () => {
    const { chains, visited } = dbImportChains("src/lib/stages/close-plan.ts");
    // Not vacuous: the walk really follows close-plan's own imports.
    expect(visited).toEqual(
      expect.arrayContaining(["src/lib/stages/transition.ts", "src/lib/stages/types.ts"]),
    );
    expect(chains).toEqual([]);
  });

  test("planning is synchronous", () => {
    const plan = planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean() }));
    expect(plan).not.toBeInstanceOf(Promise);
    expect(plan.ok).toBe(true);
  });
});

/**
 * M6: under `TOP_K_PER_GROUP` an arbiter-confirmed list must respect the cut's
 * SHAPE, not just its size. Each of the three branches that adopt confirmed ids
 * (the already-decided cut, the playoff skip, the arbiter-must-decide trio)
 * must refuse a right-sized list that ignores the groups with the quota 400 —
 * a refusal, so no roster is produced. Each list below passes the count check
 * (four distinct entrants of the stage), so only the quota gate can refuse it.
 */
describe("the per-group quota gate on every branch that adopts confirmed ids", () => {
  const groupIgnoring = ["a1", "a2", "a3", "b1"];
  const branches: [string, StageClosePlanInput][] = [
    ["already-decided cut", input({ rule: perGroup("TIEBREAK"), ranking: grouped() })],
    ["playoff skip", input({ rule: perGroup("PLAYOFF"), ranking: grouped(["A"]) })],
    ["ARBITER_MUST_RESOLVE", input({ rule: perGroup("TIEBREAK"), ranking: grouped(["A"]) })],
    ["MULTIPLE_PLAYOFFS_REQUIRED", input({ rule: perGroup("PLAYOFF"), ranking: grouped(["A", "B"]) })],
  ];

  test.each(branches)("%s: the branch is the one named", (label, base) => {
    if (label === "already-decided cut") expect(previewOf(base).playoff).toBeFalsy();
    else if (label === "playoff skip") expect(previewOf(base).playoff).toBeTruthy();
    else expect(errorOf(base).code).toBe(label);
  });

  test.each(branches)("%s: a group-ignoring list is refused with the quota 400 and no roster", (_label, base) => {
    expect(planStageClose({ ...base, confirmedQualifierIds: groupIgnoring })).toEqual({
      ok: false,
      status: 400,
      code: "STAGE_INVALID_OVERRIDES",
      messageKey: "invalidOverrideGroupQuota",
      messageParams: { groups: "A, B" },
      details: {
        invalidOverrides: [
          { groupIndex: 0, groupLabel: "A", selected: 3, expected: 2 },
          { groupIndex: 1, groupLabel: "B", selected: 1, expected: 2 },
        ],
      },
    });
  });

  test("the close route never builds a qualifier roster itself", () => {
    // It must leave the confirmed-id handling to planStageClose, which is the
    // only place the gate runs.
    const route = readFileSync(
      join(process.cwd(), "src/app/api/tournaments/[id]/stages/[stageId]/close/route.ts"),
      "utf8",
    );
    expect(route).toContain("planStageClose(");
    expect(route).not.toContain("pickQualified(");
    expect(route).not.toContain("resolveConfirmedQualifiers(");
  });
});

describe("decided cut, no arbiter input — the preview is taken as computed", () => {
  const cases: [string, TransitionRule, () => StageRanking][] = [
    ...POLICIES.map((p): [string, TransitionRule, () => StageRanking] => [`TOP_K / ${p}`, topK(p), clean]),
    ...POLICIES.map((p): [string, TransitionRule, () => StageRanking] => [`TOP_K_PER_GROUP / ${p}`, perGroup(p), () => grouped()]),
  ];
  test.each(cases)("%s", (_label, rule, ranking) => {
    const i = input({ rule, ranking: ranking() });
    const preview = previewOf(i);
    expect(planStageClose(i)).toEqual({
      ok: true,
      qualified: preview.qualified,
      seeding: preview.nextStageSeeding,
      tiesAtCut: preview.tiesAtCut,
      resolvedByArbiter: false,
      playoffPlan: null,
    });
  });

  test("team stages pick by teamId", () => {
    const ranking = tiedTeams().map((r, i) => ({ ...r, rank: i + 1, score: 6 - i }));
    const plan = accepted(planStageClose(input({ kind: "team", rule: topK("TIEBREAK", { k: 2 }), ranking })));
    expect(ids(plan)).toEqual(["t1", "t2"]);
    expect(plan.seeding).toEqual([
      { seed: 1, entryRank: 1, teamId: "t1" },
      { seed: 2, entryRank: 2, teamId: "t2" },
    ]);
  });
});

describe("decided cut + confirmedQualifierIds (the already-decided branch)", () => {
  test("the computed list itself → accepted, resolvedByArbiter false", () => {
    const plan = accepted(
      planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean(), confirmedQualifierIds: ["p4", "p3", "p2", "p1"] })),
    );
    expect(ids(plan)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(plan.resolvedByArbiter).toBe(false);
  });

  test("a different list of the right size → accepted in ranking order, resolvedByArbiter true", () => {
    const i = input({ rule: topK("TIEBREAK"), ranking: clean(), confirmedQualifierIds: ["p6", "p1", "p2", "p3"] });
    const plan = accepted(planStageClose(i));
    expect(ids(plan)).toEqual(["p1", "p2", "p3", "p6"]);
    expect(plan.qualified.map((q) => q.rank)).toEqual([1, 2, 3, 6]);
    expect(plan.seeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 2, playerId: "p2" },
      { seed: 3, entryRank: 3, playerId: "p3" },
      { seed: 4, entryRank: 6, playerId: "p6" },
    ]);
    expect(plan.resolvedByArbiter).toBe(true);
    // The preview's tie blocks still travel to the audit entry.
    expect(plan.tiesAtCut).toEqual(previewOf(i).tiesAtCut);
    expect(plan.playoffPlan).toBeNull();
  });

  test.each([
    ["too few", ["p1", "p2", "p3"]],
    ["too many", ["p1", "p2", "p3", "p4", "p5"]],
    ["duplicates", ["p1", "p2", "p3", "p3"]],
    ["a stranger", ["p1", "p2", "p3", "x"]],
  ])("%s → 400 invalidOverrides", (_label, list) => {
    expect(planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean(), confirmedQualifierIds: list }))).toEqual(
      INVALID_OVERRIDES,
    );
  });

  test("ALL_ADVANCE widens k: the list must match the widened count", () => {
    const base = { rule: topK("ALL_ADVANCE"), ranking: tied() };
    expect(accepted(planStageClose(input(base))).qualified).toHaveLength(5);
    const five = accepted(planStageClose(input({ ...base, confirmedQualifierIds: ["p1", "p2", "p3", "p4", "p6"] })));
    expect(ids(five)).toEqual(["p1", "p2", "p3", "p4", "p6"]);
    expect(five.resolvedByArbiter).toBe(true);
    expect(planStageClose(input({ ...base, confirmedQualifierIds: ["p1", "p2", "p3", "p4"] }))).toEqual(INVALID_OVERRIDES);
  });

  test("TOP_K_PER_GROUP: a well-shaped alternative list → accepted", () => {
    const plan = accepted(
      planStageClose(input({ rule: perGroup("TIEBREAK"), ranking: grouped(), confirmedQualifierIds: ["a1", "a3", "b2", "b4"] })),
    );
    expect(ids(plan)).toEqual(["a1", "a3", "b2", "b4"]);
    expect(plan.resolvedByArbiter).toBe(true);
    // Group provenance travels with the picked rows.
    expect(plan.qualified.map((q) => q.groupLabel)).toEqual(["A", "A", "B", "B"]);
  });

  test("TOP_K_PER_GROUP: the right count from one group → 400 naming the groups, with details", () => {
    expect(
      planStageClose(input({ rule: perGroup("TIEBREAK"), ranking: grouped(), confirmedQualifierIds: ["a1", "a2", "a3", "a4"] })),
    ).toEqual({
      ok: false,
      status: 400,
      code: "STAGE_INVALID_OVERRIDES",
      messageKey: "invalidOverrideGroupQuota",
      messageParams: { groups: "A, B" },
      details: {
        invalidOverrides: [
          { groupIndex: 0, groupLabel: "A", selected: 4, expected: 2 },
          { groupIndex: 1, groupLabel: "B", selected: 0, expected: 2 },
        ],
      },
    });
  });

  test("a group without a label is named by its 1-based index", () => {
    const ranking = grouped().map((r) => ({ ...r, groupLabel: null }));
    const plan = planStageClose(input({ rule: perGroup("TIEBREAK"), ranking, confirmedQualifierIds: ["a1", "a2", "a3", "b1"] }));
    expect(plan).toMatchObject({ ok: false, messageParams: { groups: "1, 2" } });
  });

  test("the count check runs before the quota: a short list is the generic 400", () => {
    expect(
      planStageClose(input({ rule: perGroup("TIEBREAK"), ranking: grouped(), confirmedQualifierIds: ["a1", "a2", "a3"] })),
    ).toEqual(INVALID_OVERRIDES);
  });

  test("non-per-group rules never run the quota (a list from the top of one table is fine)", () => {
    const plan = planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean(), confirmedQualifierIds: ["p5", "p6", "p7", "p8"] }));
    expect(accepted(plan).resolvedByArbiter).toBe(true);
  });

  test("a StageError while seeding the override is answered as a cut failure (it runs inside the cut's catch)", () => {
    // A decided 3-qualifier preview under a SEEDING_MAP sized for four: the
    // preview's own seeding is taken as given, re-seeding the override throws.
    computeQualifiersOverride.mockImplementation(() => ({
      qualified: [],
      nextStageSeeding: [],
      tiesAtCut: [],
      k: 3,
    }));
    const rule = topK("TIEBREAK", { k: 3, seeding: "SEEDING_MAP", seedingMap: [[1, 1], [2, 2], [3, 3], [4, 4]] });
    expect(planStageClose(input({ rule, ranking: clean(), confirmedQualifierIds: ["p1", "p2", "p3"] }))).toEqual({
      ok: false,
      status: 409,
      code: "STAGE_SEEDING_MAP_INVALID",
      messageKey: "seedingMapIncomplete",
    });
  });
});

describe("tieAtCut PLAYOFF on an undecidable cut (insertion vs the playoff-skip branch)", () => {
  const base = { rule: topK("PLAYOFF"), ranking: tied() };

  test("no list → playoff plan, only the definite qualifiers are seeded", () => {
    const i = input(base);
    const preview = previewOf(i);
    const plan = accepted(planStageClose(i));
    expect(plan.playoffPlan).toEqual(preview.playoff);
    expect(plan.playoffPlan).toMatchObject({ tiedEntrantIds: ["p4", "p5"], disputedSeats: 1, expectedQualifierCount: 4 });
    expect(ids(plan)).toEqual(["p1", "p2", "p3"]);
    expect(seeded(plan)).toEqual(["p1", "p2", "p3"]);
    expect(plan.tiesAtCut).toEqual(preview.tiesAtCut);
    expect(plan.resolvedByArbiter).toBe(false);
  });

  test("a full list (expectedQualifierCount ids) skips the playoff", () => {
    const i = input({ ...base, confirmedQualifierIds: ["p5", "p1", "p2", "p3"] });
    const plan = accepted(planStageClose(i));
    expect(plan.playoffPlan).toBeNull();
    expect(ids(plan)).toEqual(["p1", "p2", "p3", "p5"]);
    expect(seeded(plan)).toEqual(["p1", "p2", "p3", "p5"]);
    expect(plan.resolvedByArbiter).toBe(true);
    // Assigned from the preview before the branch: still the preview's blocks.
    expect(plan.tiesAtCut).toEqual(previewOf(i).tiesAtCut);
  });

  test.each([
    ["the definite count only", ["p1", "p2", "p3"]],
    ["a stranger", ["p1", "x"]],
    ["duplicates", ["p1", "p2", "p3", "p3"]],
  ])("an invalid list (%s) → 400 invalidOverrides, never a playoff", (_label, list) => {
    expect(planStageClose(input({ ...base, confirmedQualifierIds: list }))).toEqual(INVALID_OVERRIDES);
  });

  test("TOP_K_PER_GROUP, tie in one group: a list that ignores the groups → the quota 400", () => {
    const i = input({ rule: perGroup("PLAYOFF"), ranking: grouped(["A"]), confirmedQualifierIds: ["a1", "a2", "a3", "a4"] });
    expect(previewOf({ ...i, confirmedQualifierIds: undefined }).playoff).toBeDefined();
    expect(planStageClose(i)).toMatchObject({
      ok: false,
      status: 400,
      code: "STAGE_INVALID_OVERRIDES",
      messageKey: "invalidOverrideGroupQuota",
      messageParams: { groups: "A, B" },
    });
  });

  test("TOP_K_PER_GROUP, tie in one group: a well-shaped full list skips the playoff", () => {
    const plan = accepted(
      planStageClose(input({ rule: perGroup("PLAYOFF"), ranking: grouped(["A"]), confirmedQualifierIds: ["a1", "a3", "b1", "b2"] })),
    );
    expect(plan.playoffPlan).toBeNull();
    expect(ids(plan)).toEqual(["a1", "a3", "b1", "b2"]);
    expect(plan.resolvedByArbiter).toBe(true);
  });

  test("TOP_K_PER_GROUP, tie in one group, no list: definite qualifiers span both groups", () => {
    const plan = accepted(planStageClose(input({ rule: perGroup("PLAYOFF"), ranking: grouped(["A"]) })));
    expect(ids(plan)).toEqual(["a1", "b1", "b2"]);
    expect(plan.playoffPlan).toMatchObject({ tiedEntrantIds: ["a2", "a3"], definiteQualifierIds: ["a1", "b1", "b2"] });
  });
});

describe("the arbiter-must-decide trio", () => {
  const trio: [string, StageClosePlanInput, string, string[], string[]][] = [
    // label, input without a list, messageKey, a valid list, a group-ignoring list (or [] if n/a)
    ["ARBITER_MUST_RESOLVE", input({ rule: topK("TIEBREAK"), ranking: tied() }), "arbiterMustResolve", ["p1", "p2", "p3", "p5"], []],
    [
      "ARBITER_MUST_RESOLVE (per group)",
      input({ rule: perGroup("TIEBREAK"), ranking: grouped(["A"]) }),
      "arbiterMustResolve",
      ["a1", "a3", "b1", "b2"],
      ["a1", "a2", "a3", "b1"],
    ],
    [
      "MULTIPLE_PLAYOFFS_REQUIRED",
      input({ rule: perGroup("PLAYOFF"), ranking: grouped(["A", "B"]) }),
      "multiplePlayoffsRequired",
      ["a1", "a3", "b1", "b3"],
      ["a1", "a2", "a3", "b1"],
    ],
    [
      "TEAM_PLAYOFF_UNSUPPORTED",
      input({ kind: "team", rule: topK("PLAYOFF", { k: 2 }), ranking: tiedTeams() }),
      "teamPlayoffNotSupported",
      ["t3", "t1"],
      [],
    ],
  ];

  describe.each(trio)("%s", (label, base, messageKey, validList, groupIgnoringList) => {
    const code = label.split(" ")[0];
    const err = () => errorOf(base);

    test("the real preview raises it, with the expected count in its details", () => {
      expect(err().code).toBe(code);
      expect(err().details?.expectedQualifierCount).toBe(validList.length);
      expect(isArbiterResolvableStageError(err())).toBe(true);
    });

    test("no list → 409 with code, key and the error's details", () => {
      expect(planStageClose(base)).toEqual({
        ok: false,
        status: 409,
        code: `STAGE_${code}`,
        messageKey,
        details: err().details,
      });
    });

    test("MARKED PIN: an invalid list answers the same 409, not 400 invalidOverrides", () => {
      expect(planStageClose({ ...base, confirmedQualifierIds: validList.slice(1) })).toEqual(planStageClose(base));
    });

    test("no list + bad manualSeedOverrides → the cut's 409 wins", () => {
      const plan = planStageClose({ ...base, manualSeedOverrides: [{ entrantId: validList[0], seed: 9 }] });
      expect(plan).toMatchObject({ ok: false, status: 409, code: `STAGE_${code}` });
    });

    test("a valid list → accepted, resolvedByArbiter true, tiesAtCut empty, no playoff", () => {
      const plan = accepted(planStageClose({ ...base, confirmedQualifierIds: validList }));
      expect([...ids(plan)].sort()).toEqual([...validList].sort());
      expect(plan.seeding.map((s) => s.seed)).toEqual(validList.map((_, i) => i + 1));
      expect(plan.resolvedByArbiter).toBe(true);
      expect(plan.tiesAtCut).toEqual([]);
      expect(plan.playoffPlan).toBeNull();
    });

    test("a valid list + a full seed permutation → reseeded", () => {
      const plan = accepted(planStageClose({ ...base, confirmedQualifierIds: validList }));
      const reversed = plan.seeding.map((s, i) => ({ entrantId: (s.playerId ?? s.teamId)!, seed: plan.seeding.length - i }));
      const reseeded = accepted(planStageClose({ ...base, confirmedQualifierIds: validList, manualSeedOverrides: reversed }));
      expect(seeded(reseeded)).toEqual([...seeded(plan)].reverse());
      expect(reseeded.qualified).toEqual(plan.qualified);
    });

    test("a valid list + a partial seed list → 400 invalidOverrides (seed check runs after the cut)", () => {
      expect(
        planStageClose({ ...base, confirmedQualifierIds: validList, manualSeedOverrides: [{ entrantId: validList[0], seed: 1 }] }),
      ).toEqual(INVALID_OVERRIDES);
    });

    if (groupIgnoringList.length > 0) {
      test("a right-sized list that ignores the groups → the quota 400 (gate on this branch too)", () => {
        expect(planStageClose({ ...base, confirmedQualifierIds: groupIgnoringList })).toMatchObject({
          ok: false,
          status: 400,
          code: "STAGE_INVALID_OVERRIDES",
          messageKey: "invalidOverrideGroupQuota",
          details: { invalidOverrides: expect.any(Array) },
        });
      });

      test("the quota 400 wins over bad manualSeedOverrides", () => {
        expect(
          planStageClose({
            ...base,
            confirmedQualifierIds: groupIgnoringList,
            manualSeedOverrides: [{ entrantId: groupIgnoringList[0], seed: 1 }],
          }),
        ).toMatchObject({ messageKey: "invalidOverrideGroupQuota" });
      });
    }
  });

  test("the expected count comes from details.expectedQualifierCount, not rule.k", () => {
    computeQualifiersOverride.mockImplementation(() => {
      throw new StageError("ARBITER_MUST_RESOLVE", "x", { details: { expectedQualifierCount: 3 } });
    });
    const base = input({ rule: topK("TIEBREAK"), ranking: clean() });
    expect(ids(accepted(planStageClose({ ...base, confirmedQualifierIds: ["p1", "p2", "p5"] })))).toEqual(["p1", "p2", "p5"]);
    expect(planStageClose({ ...base, confirmedQualifierIds: ["p1", "p2", "p3", "p5"] })).toMatchObject({ status: 409 });
  });

  test("without expectedQualifierCount the count falls back to rule.k", () => {
    computeQualifiersOverride.mockImplementation(() => {
      throw new StageError("MULTIPLE_PLAYOFFS_REQUIRED", "x", { details: { tiedEntrantIds: [] } });
    });
    const base = input({ rule: topK("PLAYOFF"), ranking: clean() });
    expect(accepted(planStageClose({ ...base, confirmedQualifierIds: ["p1", "p2", "p3", "p5"] })).qualified).toHaveLength(4);
  });

  test("an error without details still answers with a `details` key (undefined), as the body did", () => {
    computeQualifiersOverride.mockImplementation(() => {
      throw new StageError("TEAM_PLAYOFF_UNSUPPORTED", "x");
    });
    const plan = planStageClose(input({ rule: topK("PLAYOFF"), ranking: clean() }));
    expect(plan).toEqual({ ok: false, status: 409, code: "STAGE_TEAM_PLAYOFF_UNSUPPORTED", messageKey: "teamPlayoffNotSupported" });
    expect("details" in plan).toBe(true);
  });

  test("a StageError while seeding the override escapes the planner (it runs outside the cut's catch)", () => {
    // SEEDING_MAP sized for three under a k=4 cut: the preview never seeds
    // (ARBITER_MUST_RESOLVE is raised first), the override's seeding throws.
    const rule = topK("TIEBREAK", { seeding: "SEEDING_MAP", seedingMap: [[1, 1], [2, 2], [3, 3]] });
    const i = input({ rule, ranking: tied(), confirmedQualifierIds: ["p1", "p2", "p3", "p4"] });
    expect(errorOf({ ...i, confirmedQualifierIds: undefined }).code).toBe("ARBITER_MUST_RESOLVE");
    expect(() => planStageClose(i)).toThrow(expect.objectContaining({ code: "SEEDING_MAP_INVALID" }));
  });
});

describe("other StageErrors of the cut", () => {
  test.each(POLICIES)("kind ALL / %s → 409 NOT_IMPLEMENTED with details, whatever the arbiter sent", (policy) => {
    const expected = {
      ok: false,
      status: 409,
      code: "STAGE_NOT_IMPLEMENTED",
      messageKey: "notImplementedTransition",
      details: { unsupported: 'kind "ALL"' },
    };
    expect(planStageClose(input({ rule: allRule(policy), ranking: clean() }))).toEqual(expected);
    expect(
      planStageClose(
        input({
          rule: allRule(policy),
          ranking: clean(),
          confirmedQualifierIds: ["p1"],
          manualSeedOverrides: [{ entrantId: "p1", seed: 7 }],
        }),
      ),
    ).toEqual(expected);
  });

  test.each([
    // PER_GROUP_CUT_REQUIRED left this list (review finding 2(b), WAM knockout
    // on stages): it is arbiter-resolvable now, a qualifier list of K adopts it
    // (close-plan-dead-ends.test.ts).
    ["GROUPS_REQUIRED", "groupsRequired", input({ rule: perGroup("TIEBREAK"), ranking: clean() })],
    // MARKED PIN: a ranking of the wrong entrant kind is a StageError
    // INVALID_OVERRIDES out of computeQualifiers, so it answers 409 with the
    // generic "pipeline is invalid" copy — not the 400 of a bad override list.
    ["INVALID_OVERRIDES", "pipelineInvalid", input({ kind: "team", rule: topK("TIEBREAK"), ranking: clean() })],
  ])("%s → 409 STAGE_<code> with its key and NO details", (code, messageKey, i) => {
    expect(errorOf(i).code).toBe(code);
    const plan = planStageClose({ ...i, confirmedQualifierIds: ["p1", "p2", "p3", "p4"] });
    expect(plan).toEqual({ ok: false, status: 409, code: `STAGE_${code}`, messageKey });
    expect("details" in plan).toBe(false);
  });

  test("a plain Error out of computeQualifiers is rethrown (the route answers 500)", () => {
    const boom = new Error("boom");
    computeQualifiersOverride.mockImplementation(() => {
      throw boom;
    });
    expect(() => planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean() }))).toThrow(boom);
  });

  test("isArbiterResolvableStageError is false for every other code and for plain errors", () => {
    expect(isArbiterResolvableStageError(new StageError("NOT_IMPLEMENTED", "x"))).toBe(false);
    expect(isArbiterResolvableStageError(new StageError("GROUPS_REQUIRED", "x"))).toBe(false);
    expect(isArbiterResolvableStageError(new Error("ARBITER_MUST_RESOLVE"))).toBe(false);
  });
});

describe("manualSeedOverrides", () => {
  const reverse = [
    { entrantId: "p1", seed: 4 },
    { entrantId: "p2", seed: 3 },
    { entrantId: "p3", seed: 2 },
    { entrantId: "p4", seed: 1 },
  ];

  test("a full permutation reorders the seeding; qualifiers, entryRank and the arbiter flag are untouched", () => {
    const plan = accepted(planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean(), manualSeedOverrides: reverse })));
    expect(plan.seeding).toEqual([
      { seed: 1, entryRank: 4, playerId: "p4" },
      { seed: 2, entryRank: 3, playerId: "p3" },
      { seed: 3, entryRank: 2, playerId: "p2" },
      { seed: 4, entryRank: 1, playerId: "p1" },
    ]);
    expect(ids(plan)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(plan.resolvedByArbiter).toBe(false);
  });

  test("applied to the arbiter's list on the already-decided branch", () => {
    const plan = accepted(
      planStageClose(
        input({
          rule: topK("TIEBREAK"),
          ranking: clean(),
          confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
          manualSeedOverrides: [
            { entrantId: "p5", seed: 1 },
            { entrantId: "p1", seed: 2 },
            { entrantId: "p2", seed: 3 },
            { entrantId: "p3", seed: 4 },
          ],
        }),
      ),
    );
    expect(seeded(plan)).toEqual(["p5", "p1", "p2", "p3"]);
  });

  test.each([
    ["partial", [{ entrantId: "p1", seed: 1 }]],
    ["duplicate seed", reverse.map((o) => ({ ...o, seed: o.entrantId === "p1" ? 1 : o.seed }))],
    ["seed out of range", reverse.map((o) => ({ ...o, seed: o.entrantId === "p1" ? 9 : o.seed }))],
    ["a non-qualifier", reverse.map((o) => ({ ...o, entrantId: o.entrantId === "p1" ? "p8" : o.entrantId }))],
  ])("%s → 400 invalidOverrides", (_label, overrides) => {
    expect(planStageClose(input({ rule: topK("TIEBREAK"), ranking: clean(), manualSeedOverrides: overrides }))).toEqual(
      INVALID_OVERRIDES,
    );
  });

  test("with a playoff being inserted they cover the DEFINITE qualifiers only", () => {
    const base = { rule: topK("PLAYOFF"), ranking: tied() };
    const definite = accepted(
      planStageClose(
        input({
          ...base,
          manualSeedOverrides: [
            { entrantId: "p3", seed: 1 },
            { entrantId: "p2", seed: 2 },
            { entrantId: "p1", seed: 3 },
          ],
        }),
      ),
    );
    expect(seeded(definite)).toEqual(["p3", "p2", "p1"]);
    expect(definite.playoffPlan).not.toBeNull();
    expect(planStageClose(input({ ...base, manualSeedOverrides: reverse }))).toEqual(INVALID_OVERRIDES);
  });

  test("an invalid list wins over bad seeds (both 400 invalidOverrides, the list is checked first)", () => {
    expect(
      planStageClose(
        input({ rule: topK("TIEBREAK"), ranking: clean(), confirmedQualifierIds: ["p1"], manualSeedOverrides: [{ entrantId: "x", seed: 1 }] }),
      ),
    ).toEqual(INVALID_OVERRIDES);
  });

  test("the quota 400 wins over bad seeds on the already-decided branch", () => {
    expect(
      planStageClose(
        input({
          rule: perGroup("TIEBREAK"),
          ranking: grouped(),
          confirmedQualifierIds: ["a1", "a2", "a3", "a4"],
          manualSeedOverrides: [{ entrantId: "a1", seed: 1 }],
        }),
      ),
    ).toMatchObject({ messageKey: "invalidOverrideGroupQuota" });
  });
});

describe("a team stage whose ranking entries carry both ids", () => {
  // Issue 5 fix round (docs/plans/entropy-refactoring-round-2.md): the confirmed
  // list is matched against the KIND-DIRECTED ids of the ranking (team ids on a
  // team stage). A coalescing reading would take the player ids and refuse
  // every team id as a stranger.
  const ranking: StageRanking = Array.from({ length: 4 }, (_, i) => ({
    playerId: `p${i + 1}`,
    teamId: `t${i + 1}`,
    rank: i + 1,
    score: 6 - i,
    tiebreaks: [],
  }));

  test("a confirmed list of team ids is accepted and seeds the teams", () => {
    const plan = accepted(
      planStageClose(
        input({ kind: "team", rule: topK("TIEBREAK", { k: 2 }), ranking, confirmedQualifierIds: ["t3", "t1"] }),
      ),
    );
    expect(ids(plan)).toEqual(["t1", "t3"]);
    expect(plan.resolvedByArbiter).toBe(true);
  });

  test("a confirmed list of their player ids is a stranger list: 400", () => {
    expect(
      planStageClose(
        input({ kind: "team", rule: topK("TIEBREAK", { k: 2 }), ranking, confirmedQualifierIds: ["p3", "p1"] }),
      ),
    ).toEqual(INVALID_OVERRIDES);
  });
});
