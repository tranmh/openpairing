import { describe, it, expect } from "vitest";
import {
  formatRoundList,
  planTypeConversion,
  type ConversionContext,
  type ConversionRound,
} from "@/lib/tournament-conversion";
import { knockoutCutRule } from "@/lib/tournament-conversion-apply";
import { BLOCKS } from "@/lib/blocks/definitions";
import { tournamentFormSchema, tournamentDefaults, type TournamentFormValues } from "@/lib/validations/tournament";

/**
 * Mid-tournament type conversion (docs/plans/arbiter-flexibility.md, Phase 3).
 *
 * Every ordered pair of one family × rounds played 0, 1, 2 × (a round in
 * progress, rounds made by hand, FIDE mode active, a multi-stage pipeline).
 * Played rounds (COMPLETED) are kept, rounds without results after them are
 * deleted, the next round is paired by the new system:
 *
 * - RR → Swiss (and team), WAM → Swiss / RR, Swiss → RR (and team): in place
 * - Swiss / RR / WAM → knockout (and team): an appended knockout stage (a WAM's
 *   cut is taken per group)
 * - knockout → anything, anything → WAM: explained, not convertible
 */

const INDIVIDUAL = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const;
const TEAM = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
type Type = (typeof INDIVIDUAL)[number] | (typeof TEAM)[number];

function pairs(): Array<[Type, Type]> {
  const out: Array<[Type, Type]> = [];
  for (const family of [INDIVIDUAL, TEAM] as const) {
    for (const from of family) for (const to of family) if (from !== to) out.push([from, to]);
  }
  return out;
}

const isKo = (t: Type) => t === "KNOCKOUT" || t === "KNOCKOUT_TEAM";

/** `played` completed rounds, then one round paired but without results. */
function rounds(played: number, opts: { inProgress?: boolean; handMade?: number[]; wamPhase?: string } = {}) {
  const list: ConversionRound[] = [];
  for (let n = 1; n <= played; n++) {
    list.push({
      roundNumber: n,
      status: "COMPLETED",
      handMade: opts.handMade?.includes(n) ?? false,
      wamPhase: opts.wamPhase ?? null,
    });
  }
  list.push({ roundNumber: played + 1, status: opts.inProgress ? "IN_PROGRESS" : "PAIRED", wamPhase: opts.wamPhase ?? null });
  return list;
}

function ctx(played: number, extra: Partial<ConversionContext> & { inProgress?: boolean; handMade?: number[] } = {}): ConversionContext {
  const { inProgress, handMade, ...rest } = extra;
  return {
    activePlayerCount: 8,
    fideMode: "NONE",
    currentRounds: 7,
    stageCount: 1,
    cutSize: 4,
    rounds: rounds(played, { inProgress, handMade }),
    ...rest,
  };
}

/** What the Phase 3 table says happens for a pair once `played` rounds are played. */
function expected(from: Type, to: Type, played: number): string {
  if (played === 0) return "in-place";
  if (isKo(from)) return "CONVERT_FROM_KNOCKOUT";
  if (to === "WAM") return "CONVERT_TO_WAM";
  if (isKo(to)) return "append-stage";
  return "in-place";
}

function outcome(plan: ReturnType<typeof planTypeConversion>): string {
  if (plan.ok) return plan.mode;
  if (plan.reason === "BLOCKED") return plan.blocks.map((b) => b.code).join("+");
  return plan.reason;
}

describe("planTypeConversion — every pair × rounds played 0, 1, 2", () => {
  for (const [from, to] of pairs()) {
    for (const played of [0, 1, 2]) {
      it(`${from} → ${to}, ${played} played`, () => {
        const plan = planTypeConversion(from, to, ctx(played));
        expect(outcome(plan)).toBe(expected(from, to, played));
        if (!plan.ok) {
          // Never a dead end: a class-ii block names its ways out.
          for (const b of (plan as { blocks: { code: keyof typeof BLOCKS }[] }).blocks) {
            expect(BLOCKS[b.code].workarounds.length, b.code).toBeGreaterThan(0);
          }
          return;
        }
        expect(plan.keptRounds).toEqual(Array.from({ length: played }, (_, i) => i + 1));
        expect(plan.deletedRounds).toEqual([played + 1]);
        // Rounds exist: the arbiter accepts what is kept and deleted first.
        expect(plan.blocks.map((b) => b.code)).toContain("CONVERT_AFTER_ROUNDS");
        const after = plan.blocks.find((b) => b.code === "CONVERT_AFTER_ROUNDS")!;
        expect(BLOCKS.CONVERT_AFTER_ROUNDS.overridable).toBe(true);
        expect(after.params).toMatchObject({ keptCount: played, deletedCount: 1 });
      });

      it(`${from} → ${to}, ${played} played, a round in progress: explained, finish / force-complete / delete it`, () => {
        const plan = planTypeConversion(from, to, ctx(played, { inProgress: true }));
        expect(plan.ok).toBe(false);
        if (plan.ok || plan.reason !== "BLOCKED") throw new Error("expected a block");
        const inProgress = plan.blocks.find((b) => b.code === "CONVERT_ROUND_IN_PROGRESS");
        expect(inProgress?.params).toMatchObject({ roundNumber: played + 1 });
        expect(BLOCKS.CONVERT_ROUND_IN_PROGRESS.overridable).toBe(false);
      });

      it(`${from} → ${to}, ${played} played, rounds made by hand: same outcome, listed as kept`, () => {
        const handMade = played > 0 ? [played] : [];
        const plan = planTypeConversion(from, to, ctx(played, { handMade }));
        expect(outcome(plan)).toBe(expected(from, to, played));
        if (plan.ok) expect(plan.handMadeKept).toEqual(handMade);
      });

      it(`${from} → ${to}, ${played} played, a multi-stage pipeline: explained`, () => {
        const plan = planTypeConversion(from, to, ctx(played, { stageCount: 2 }));
        expect(plan.ok).toBe(false);
        if (plan.ok || plan.reason !== "BLOCKED") throw new Error("expected a block");
        expect(plan.blocks.map((b) => b.code)).toContain("CONVERT_MULTI_STAGE");
      });
    }
  }

  // Final review, finding 10: leaving Swiss in FIDE mode is the FIDE
  // break-glass (class i, ack FIDE_MODE_LOCKED) — accepting revokes it.
  for (const to of ["ROUND_ROBIN", "KNOCKOUT"] as const) {
    for (const played of [0, 1, 2]) {
      it(`SWISS → ${to}, ${played} played, FIDE mode active: the FIDE break-glass to accept`, () => {
        const plan = planTypeConversion("SWISS", to, ctx(played, { fideMode: "ACTIVE", cutSize: 4 }));
        expect(plan.ok).toBe(true);
        if (!plan.ok) throw new Error("expected a plan");
        expect(plan.blocks.map((b) => b.code)).toContain("CONVERT_FIDE_MODE");
        expect(BLOCKS.CONVERT_FIDE_MODE).toMatchObject({ overridable: true, ack: "FIDE_MODE_LOCKED" });
      });
    }
  }
  it("SWISS → WAM after a played round in FIDE mode: CONVERT_TO_WAM still answers (nothing to accept)", () => {
    const plan = planTypeConversion("SWISS", "WAM", ctx(1, { fideMode: "ACTIVE" }));
    expect(plan).toMatchObject({ ok: false, reason: "BLOCKED" });
    if (plan.ok || plan.reason !== "BLOCKED") throw new Error("expected a block");
    expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_TO_WAM"]);
  });
});

describe("planTypeConversion — before any round: exactly as before", () => {
  for (const [from, to] of pairs()) {
    it(`${from} → ${to}: no rounds, no acknowledgement, the creation-default plan`, () => {
      const noRounds = planTypeConversion(from, to, { activePlayerCount: 8, fideMode: "NONE" });
      const empty = planTypeConversion(from, to, { activePlayerCount: 8, fideMode: "NONE", rounds: [] });
      const placeholders = planTypeConversion(from, to, {
        activePlayerCount: 8,
        fideMode: "NONE",
        rounds: [{ roundNumber: 1, status: "PENDING" }],
      });
      for (const plan of [noRounds, empty, placeholders]) {
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.mode).toBe("in-place");
        expect(plan.blocks).toEqual([]);
        expect(plan.keptRounds).toEqual([]);
        expect(plan.deletedRounds).toEqual([]);
        expect(plan.data.type).toBe(to);
      }
    });
  }

  it("FIDE mode active before round 1: the FIDE break-glass to accept, no bare refusal", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", { activePlayerCount: 8, fideMode: "ACTIVE" });
    expect(plan).toMatchObject({ ok: true, data: { type: "ROUND_ROBIN" } });
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_FIDE_MODE"]);
  });
});

describe("planTypeConversion — Saturday: round robin → Swiss after two rounds", () => {
  it("keeps rounds 1–2, deletes the unplayed rest of the schedule, asks for the total, pairs Swiss", () => {
    const schedule: ConversionRound[] = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      roundNumber: n,
      status: n <= 2 ? "COMPLETED" : "PAIRED",
    }));
    const plan = planTypeConversion("ROUND_ROBIN", "SWISS", {
      activePlayerCount: 8,
      fideMode: "NONE",
      currentRounds: 7,
      stageCount: 1,
      rounds: schedule,
      totalRounds: 5,
    });
    expect(plan).toMatchObject({
      ok: true,
      mode: "in-place",
      keptRounds: [1, 2],
      deletedRounds: [3, 4, 5, 6, 7],
      totalRounds: 5,
      stage: null,
    });
    if (!plan.ok) return;
    expect(plan.data).toMatchObject({ type: "SWISS", rounds: 5, rrMode: "standard" });
    expect(plan.blocks[0]).toMatchObject({
      code: "CONVERT_AFTER_ROUNDS",
      params: { keptList: "1–2", deletedList: "3–7", mode: "swiss", total: 5 },
    });
  });

  it("without a total the Swiss keeps the planned rounds, at least one more than played", () => {
    const base = { activePlayerCount: 8, fideMode: "NONE" as const, stageCount: 1 };
    const a = planTypeConversion("ROUND_ROBIN", "SWISS", { ...base, currentRounds: 7, rounds: rounds(2) });
    expect(a.ok && a.totalRounds).toBe(7);
    const b = planTypeConversion("ROUND_ROBIN", "SWISS", { ...base, currentRounds: 2, rounds: rounds(2) });
    expect(b.ok && b.totalRounds).toBe(3);
  });

  it("a total that leaves no round to play is refused with the minimum", () => {
    const plan = planTypeConversion("ROUND_ROBIN", "SWISS", { ...ctx(2), totalRounds: 2 });
    expect(plan).toEqual({ ok: false, reason: "TOTAL_ROUNDS_TOO_SMALL", params: { min: 3 } });
    expect(planTypeConversion("ROUND_ROBIN", "SWISS", { ...ctx(2), totalRounds: 100 })).toMatchObject({
      ok: false,
      reason: "TOTAL_ROUNDS_TOO_SMALL",
    });
  });

  it("a whole schedule played (tournament completed) still converts: every round kept, nothing deleted", () => {
    const all: ConversionRound[] = [1, 2, 3].map((n) => ({ roundNumber: n, status: "COMPLETED" }));
    const plan = planTypeConversion("ROUND_ROBIN", "SWISS", { ...ctx(0), rounds: all, activePlayerCount: 4, currentRounds: 3, totalRounds: 5 });
    expect(plan).toMatchObject({ ok: true, keptRounds: [1, 2, 3], deletedRounds: [], totalRounds: 5 });
  });
});

describe("planTypeConversion — Swiss → round robin: by hand, never a full Berger schedule", () => {
  it("forces the manual mode and plans the remaining round-robin length", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx(2, { activePlayerCount: 6 }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data).toMatchObject({ type: "ROUND_ROBIN", rrMode: "manual", rounds: 5 });
    expect(plan.blocks[0].params).toMatchObject({ mode: "roundRobin" });
  });

  it("an odd field plans n rounds (one bye each)", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx(1, { activePlayerCount: 7 }));
    expect(plan.ok && plan.data.rounds).toBe(7);
  });

  it("SWISS_TEAM → RR_TEAM likewise", () => {
    const plan = planTypeConversion("SWISS_TEAM", "RR_TEAM", ctx(2, { activePlayerCount: 4 }));
    expect(plan.ok && plan.data).toMatchObject({ type: "RR_TEAM", rrMode: "manual", rounds: 3 });
  });

  it("an arbiter's total wins when it leaves a round to play", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx(2, { activePlayerCount: 6, totalRounds: 4 }));
    expect(plan.ok && plan.data.rounds).toBe(4);
  });

  it("before round 1 (nothing played) the full Berger schedule stays available", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx(0, { activePlayerCount: 6 }));
    expect(plan.ok && plan.data.rrMode).toBeUndefined();
  });
});

describe("planTypeConversion — WAM → Swiss / round robin", () => {
  it("in place while no WAM knockout round exists", () => {
    expect(outcome(planTypeConversion("WAM", "SWISS", ctx(2)))).toBe("in-place");
    expect(outcome(planTypeConversion("WAM", "ROUND_ROBIN", ctx(2)))).toBe("in-place");
  });

  it("refused (explained) once a WAM knockout round exists", () => {
    const withKo = { ...ctx(2), rounds: [...rounds(2, { wamPhase: "GROUP" }).slice(0, 2), { roundNumber: 3, status: "COMPLETED", wamPhase: "KO" }] };
    const plan = planTypeConversion("WAM", "SWISS", withKo);
    expect(outcome(plan)).toBe("CONVERT_WAM_KNOCKOUT_STARTED");
  });

  it("groups of different sizes: the arbiter accepts that the smaller groups played fewer games", () => {
    const plan = planTypeConversion("WAM", "SWISS", ctx(2, { wamGroupSizes: [4, 4, 3] }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_WAM_GROUPS_UNEVEN"]);
    expect(BLOCKS.CONVERT_WAM_GROUPS_UNEVEN.overridable).toBe(true);
    const even = planTypeConversion("WAM", "SWISS", ctx(2, { wamGroupSizes: [4, 4] }));
    expect(even.ok && even.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
  });
});

describe("planTypeConversion — Swiss / round robin → knockout: an appended stage", () => {
  for (const [from, to] of [
    ["SWISS", "KNOCKOUT"],
    ["ROUND_ROBIN", "KNOCKOUT"],
    ["SWISS_TEAM", "KNOCKOUT_TEAM"],
    ["RR_TEAM", "KNOCKOUT_TEAM"],
  ] as const) {
    it(`${from} → ${to}: the type stays (stage 0), a ${to} stage seeded by the cut follows`, () => {
      const plan = planTypeConversion(from, to, ctx(2, { cutSize: 6 }));
      expect(plan).toMatchObject({
        ok: true,
        mode: "append-stage",
        keptRounds: [1, 2],
        deletedRounds: [3],
        stage: { pairingSystem: to, cutSize: 6, rounds: 3 },
        totalRounds: 5,
      });
      if (!plan.ok) return;
      expect(plan.data.type).toBe(from);
      expect(plan.data.rounds).toBe(5);
      expect(plan.data.koTotalRounds).toBeNull();
      if (to === "KNOCKOUT_TEAM") expect(plan.data.koBracketFormat).toBe("SINGLE_ELIMINATION");
      expect(plan.blocks[0].params).toMatchObject({ mode: "knockout", cut: 6 });
    });
  }

  it("the cut size is required, between 2 and the active field", () => {
    expect(planTypeConversion("SWISS", "KNOCKOUT", { ...ctx(2), cutSize: undefined })).toEqual({
      ok: false,
      reason: "CUT_SIZE_REQUIRED",
    });
    expect(planTypeConversion("SWISS", "KNOCKOUT", ctx(2, { cutSize: 1 }))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 8 },
    });
    expect(planTypeConversion("SWISS", "KNOCKOUT", ctx(2, { cutSize: 9 }))).toMatchObject({ reason: "CUT_SIZE_INVALID" });
    expect(planTypeConversion("SWISS", "KNOCKOUT", ctx(2, { cutSize: 8 })).ok).toBe(true);
  });

  it("a cut of 2 is one final", () => {
    const plan = planTypeConversion("SWISS", "KNOCKOUT", ctx(1, { cutSize: 2 }));
    expect(plan.ok && plan.stage).toMatchObject({ rounds: 1 });
  });
});

describe("planTypeConversion — an earlier round without results below a played one", () => {
  it("is explained like a round in progress (the schedule must stay continuous)", () => {
    const gap: ConversionRound[] = [
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "PAIRED" },
      { roundNumber: 3, status: "COMPLETED" },
    ];
    const plan = planTypeConversion("ROUND_ROBIN", "SWISS", { ...ctx(0), rounds: gap });
    expect(plan).toMatchObject({ ok: false, reason: "BLOCKED" });
    if (plan.ok || plan.reason !== "BLOCKED") return;
    expect(plan.blocks[0]).toMatchObject({ code: "CONVERT_ROUND_IN_PROGRESS", params: { roundNumber: 2 } });
  });
});

describe("planTypeConversion — the converted tournament still passes the settings form", () => {
  /** The edit page's DB-row → form-values mapping (NULL → undefined, derived columns dropped). */
  const formOf = (type: string, data: Record<string, unknown>): TournamentFormValues => {
    const values: Record<string, unknown> = { ...tournamentDefaults, name: "Converted", type, ...data };
    for (const field of ["koBracketFormat", "koGrandFinalMode", "koSeedingMethod", "rrHostPlayerId"]) {
      if (values[field] == null) values[field] = undefined;
    }
    delete values.koTotalRounds;
    for (const key of Object.keys(values)) if (key.startsWith("wamKo")) delete values[key];
    return values as TournamentFormValues;
  };
  for (const [from, to] of pairs()) {
    it(`${from} → ${to} after 2 rounds`, () => {
      const plan = planTypeConversion(from, to, ctx(2));
      if (!plan.ok) return;
      const parsed = tournamentFormSchema.safeParse(formOf(plan.data.type, plan.data as Record<string, unknown>));
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    });
  }
});

describe("formatRoundList", () => {
  it.each([
    [[], ""],
    [[1], "1"],
    [[1, 2], "1–2"],
    [[1, 2, 3, 5, 7, 8], "1–3, 5, 7–8"],
  ])("%j → %s", (list, text) => {
    expect(formatRoundList(list)).toBe(text);
  });
});

// A9 (WAM knockout on stages, 2026-12-13): a WAM whose group rounds are
// played gets an appended knockout stage. The cut is taken per group
// (TOP_K_PER_GROUP, cross-group seeding A1–B2 / B1–A2); `cutSize` stays the
// number of players in the bracket, so it is a multiple of the group count
// and leaves at most the smallest group's active players per group
// (`wamCutGroups`, the cut groups of src/lib/wam/cut-groups.ts; here every
// player is active, so they equal the group sizes).
describe("planTypeConversion — WAM → knockout: an appended stage, the cut per group", () => {
  it("two groups of four, cut 4: the best two of each group, the type stays WAM", () => {
    const plan = planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 4, wamGroupSizes: [4, 4], wamCutGroups: [4, 4] }));
    expect(plan).toMatchObject({
      ok: true,
      mode: "append-stage",
      keptRounds: [1, 2, 3],
      deletedRounds: [4],
      stage: { pairingSystem: "KNOCKOUT", cutSize: 4, perGroup: 2, rounds: 2 },
      totalRounds: 5,
    });
    if (!plan.ok) return;
    expect(plan.data.type).toBe("WAM");
    expect(plan.data.koBracketFormat).toBe("SINGLE_ELIMINATION");
    expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
    expect(plan.blocks[0].params).toMatchObject({ mode: "knockout", cut: 4 });
  });

  it("groups of different sizes: at most the smallest group's size per group, no 'fewer games' block", () => {
    const plan = planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 6, wamGroupSizes: [4, 4, 3], wamCutGroups: [4, 4, 3] }));
    expect(plan.ok && plan.stage).toMatchObject({ cutSize: 6, perGroup: 2, rounds: 3 });
    expect(plan.ok && plan.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
    expect(planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 9, wamGroupSizes: [4, 4, 3], wamCutGroups: [4, 4, 3] })).ok).toBe(true);
    expect(planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 12, wamGroupSizes: [4, 4, 3], wamCutGroups: [4, 4, 3] }))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 9, groups: 3 },
    });
  });

  it("a cut that is no multiple of the group count is invalid (the groups would not send the same number)", () => {
    expect(planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 4, wamGroupSizes: [4, 4, 4], wamCutGroups: [4, 4, 4] }))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 12, groups: 3 },
    });
  });

  it("one group of each: cut 2 (the two group winners) is the final", () => {
    const plan = planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 2, wamGroupSizes: [4, 4], wamCutGroups: [4, 4] }));
    expect(plan.ok && plan.stage).toMatchObject({ perGroup: 1, rounds: 1 });
  });

  it("a single group is one table: a whole-field cut, bounded by the active field", () => {
    const plan = planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 4, wamGroupSizes: [6], wamCutGroups: [6] }));
    expect(plan.ok && plan.stage).toMatchObject({ cutSize: 4, perGroup: null, rounds: 2 });
  });

  it("the cut groups, not the played-or-active sizes, bound the cut (review finding 1)", () => {
    // Two groups of four, one player of the first withdrawn after playing:
    // it still counts for the games played (4, 4), but the group can send 3.
    expect(planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 8, wamGroupSizes: [4, 4], wamCutGroups: [3, 4] }))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 6, groups: 2 },
    });
    expect(planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 6, wamGroupSizes: [4, 4], wamCutGroups: [3, 4] })).ok).toBe(true);
  });

  it("a single cut group: one table, at most its active players", () => {
    expect(planTypeConversion("WAM", "KNOCKOUT", ctx(3, { cutSize: 8, wamGroupSizes: [6], wamCutGroups: [6] }))).toEqual({
      ok: false,
      reason: "CUT_SIZE_INVALID",
      params: { max: 6 },
    });
  });

  it("the cut size is still required", () => {
    expect(planTypeConversion("WAM", "KNOCKOUT", { ...ctx(3, { wamGroupSizes: [4, 4], wamCutGroups: [4, 4] }), cutSize: undefined })).toEqual({
      ok: false,
      reason: "CUT_SIZE_REQUIRED",
    });
  });

  it("a legacy WAM knockout round still refuses (CONVERT_WAM_KNOCKOUT_STARTED)", () => {
    const withKo = {
      ...ctx(2, { wamGroupSizes: [4, 4], wamCutGroups: [4, 4] }),
      rounds: [...rounds(2, { wamPhase: "GROUP" }).slice(0, 2), { roundNumber: 3, status: "COMPLETED", wamPhase: "KO" }],
    };
    expect(outcome(planTypeConversion("WAM", "KNOCKOUT", withKo))).toBe("CONVERT_WAM_KNOCKOUT_STARTED");
  });

  it("before round 1 a WAM → KNOCKOUT stays the plain type change", () => {
    const plan = planTypeConversion("WAM", "KNOCKOUT", ctx(0, { wamGroupSizes: [4, 4], wamCutGroups: [4, 4], rounds: [] }));
    expect(plan).toMatchObject({ ok: true, mode: "in-place", stage: null, data: { type: "KNOCKOUT" } });
  });

  it("never into a team knockout (across the families)", () => {
    expect(outcome(planTypeConversion("WAM", "KNOCKOUT_TEAM", ctx(3, { wamGroupSizes: [4, 4], wamCutGroups: [4, 4] })))).toBe("CROSS_FAMILY");
  });
});

describe("knockoutCutRule — the transition rule of the stage before the appended knockout", () => {
  it("a whole-field cut keeps the standings order", () => {
    expect(knockoutCutRule({ cutSize: 6, perGroup: null })).toEqual({
      kind: "TOP_K",
      k: 6,
      seeding: "PRESERVE_RANK",
      tieAtCut: "TIEBREAK",
    });
  });

  it("a per-group cut (WAM groups) crosses the groups: A1, B1, …, A2, B2, …", () => {
    expect(knockoutCutRule({ cutSize: 4, perGroup: 2 })).toEqual({
      kind: "TOP_K_PER_GROUP",
      k: 2,
      seeding: "CROSS_GROUP_SNAKE",
      tieAtCut: "TIEBREAK",
    });
  });
});
