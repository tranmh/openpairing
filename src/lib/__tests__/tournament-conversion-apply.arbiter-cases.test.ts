/**
 * Arbiter cases of the conversion writers and their helpers
 * (tournament-conversion-apply.ts, tournament-settings/convert-after-rounds.ts,
 * tournament-settings/convert-before-rounds.ts) against an in-memory `tx`:
 * which rounds go, which stay and how they are stamped, the status the
 * tournament lands on, the appended knockout stage, the adopt of a stage's
 * system, the re-checks under the lock. Plans come from the real planner.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/stages/ensure-stage", () => ({
  syncImplicitStageToType: vi.fn(async () => ({ id: "s0" })),
  syncSingleStageRounds: vi.fn(async () => {}),
}));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRounds: vi.fn(async () => {}) }));

import type { TournamentType } from "@/generated/prisma/client";
import { syncImplicitStageToType, syncSingleStageRounds } from "@/lib/stages/ensure-stage";
import { lockTournamentRounds } from "@/lib/rounds/lock";
import { planTypeConversion, type ConversionPlan } from "@/lib/tournament-conversion";
import {
  applyAdoptStageConversion,
  applyAppendStageConversion,
  applyInPlaceConversion,
  collapseToFirstStage,
  conversionFingerprint,
  knockoutCutRule,
  toConversionRounds,
} from "@/lib/tournament-conversion-apply";
import {
  applyConversionPlan,
  applyRecommendedTiebreakConfig,
  conversionContextFor,
  conversionPlanChanged,
  conversionRoundsUnchanged,
  conversionSource,
  conversionSummary,
  type ConversionTournament,
} from "@/lib/tournament-settings/convert-after-rounds";
import { convertBeforeRoundsTx } from "@/lib/tournament-settings/convert-before-rounds";

type Accepted = Extract<ConversionPlan, { ok: true }>;

interface Round {
  roundNumber: number;
  status: string;
  pairingSystem: string | null;
}

interface Stage {
  id: string;
  index: number;
  status: string;
  rounds?: number;
  transitionRule?: unknown;
  isPlayoff?: boolean;
  [k: string]: unknown;
}

/** An in-memory transaction client: rounds, one tournament row, stages, tiebreaks. */
function fakeTx(init: { rounds?: Round[]; tournament?: Record<string, unknown>; stages?: Stage[] }) {
  const rounds: Round[] = (init.rounds ?? []).map((r) => ({ ...r }));
  const tournament: Record<string, unknown> = { id: "t1", ...(init.tournament ?? {}) };
  const stages: Stage[] = (init.stages ?? [{ id: "s0", index: 0, status: "ACTIVE" }]).map((s) => ({ ...s }));
  const created: Stage[] = [];
  const tiebreaks: unknown[] = [];
  const matches = (r: Round, where: Record<string, unknown>) => {
    const rn = where.roundNumber as { in?: number[] } | undefined;
    if (rn?.in && !rn.in.includes(r.roundNumber)) return false;
    const st = where.status as string | { not?: string } | undefined;
    if (typeof st === "string" && r.status !== st) return false;
    if (st && typeof st === "object" && st.not !== undefined && r.status === st.not) return false;
    if ("pairingSystem" in where && r.pairingSystem !== where.pairingSystem) return false;
    return true;
  };
  const tx = {
    round: {
      deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const before = rounds.length;
        for (let i = rounds.length - 1; i >= 0; i--) if (matches(rounds[i], where)) rounds.splice(i, 1);
        return { count: before - rounds.length };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Round> }) => {
        let count = 0;
        for (const r of rounds) {
          if (!matches(r, where)) continue;
          Object.assign(r, data);
          count++;
        }
        return { count };
      }),
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        rounds.filter((r) => matches(r, where)).sort((a, b) => a.roundNumber - b.roundNumber).map((r) => ({ ...r })),
      ),
      count: vi.fn(async ({ where }: { where: Record<string, unknown> }) => rounds.filter((r) => matches(r, where)).length),
    },
    tournament: {
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => Object.assign(tournament, data) && { ...tournament }),
      findUnique: vi.fn(async () => ({ ...tournament })),
    },
    stage: {
      findMany: vi.fn(async () => [...stages].sort((a, b) => a.index - b.index).map((s) => ({ ...s }))),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = stages.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const s = { id: `s${stages.length}`, ...data } as Stage;
        stages.push(s);
        created.push(s);
        return s;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { id: { not: string } } }) => {
        const before = stages.length;
        for (let i = stages.length - 1; i >= 0; i--) if (stages[i].id !== where.id.not) stages.splice(i, 1);
        return { count: before - stages.length };
      }),
    },
    tiebreakConfig: {
      deleteMany: vi.fn(async () => ({ count: 3 })),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => (tiebreaks.push(...data), { count: data.length })),
    },
  };
  return { tx, rounds, tournament, stages, created, tiebreaks };
}

const r = (roundNumber: number, status: string, pairingSystem: string | null = null): Round => ({ roundNumber, status, pairingSystem });

function plan(from: TournamentType, to: TournamentType, ctx: Parameters<typeof planTypeConversion>[2]): Accepted {
  const p = planTypeConversion(from, to, ctx);
  if (!p.ok) throw new Error(`planner refused: ${JSON.stringify(p)}`);
  return p;
}

beforeEach(() => vi.clearAllMocks());

// ─────────────────────────────────────────────────────────────────────────
describe("toConversionRounds: hand-made rounds", () => {
  it.each([
    ["every pairing placed by hand", { pairings: [{ isManual: true }, { isManual: true }] }, true],
    ["one engine pairing", { pairings: [{ isManual: true }, { isManual: false }] }, false],
    ["no pairings at all (empty round made by hand)", { pairings: [] }, true],
    ["team matches by hand", { pairings: [], teamPairings: [{ isManual: true }] }, true],
    ["team matches from the engine", { pairings: [], teamPairings: [{ isManual: false }] }, false],
    ["pairings not read", {}, false],
  ] as const)("%s -> %s", (_label, rel, handMade) => {
    const [row] = toConversionRounds([{ roundNumber: 1, status: "COMPLETED", ...rel } as never]);
    expect(row.handMade).toBe(handMade);
  });

  it("a missing wamPhase becomes null", () => {
    expect(toConversionRounds([{ roundNumber: 2, status: "PAIRED" }])[0]).toEqual({
      roundNumber: 2,
      status: "PAIRED",
      wamPhase: null,
      handMade: false,
    });
  });
});

describe("conversionFingerprint", () => {
  it("refusals by reason", () => {
    expect(conversionFingerprint({ ok: false, reason: "SAME_TYPE" })).toBe("refused:SAME_TYPE");
    expect(conversionFingerprint({ ok: false, reason: "BLOCKED", blocks: [] })).toBe("refused:BLOCKED");
  });

  it("an accepted plan by mode, kept and deleted rounds", () => {
    const p = plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 8, fideMode: "NONE", rounds: [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }] });
    expect(conversionFingerprint(p)).toBe("in-place:1:2");
  });

  it("a result entered meanwhile changes the fingerprint", () => {
    const ctx = { activePlayerCount: 8, fideMode: "NONE" as const };
    const a = planTypeConversion("SWISS", "ROUND_ROBIN", { ...ctx, rounds: [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }] });
    const b = planTypeConversion("SWISS", "ROUND_ROBIN", { ...ctx, rounds: [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "COMPLETED" }] });
    expect(conversionFingerprint(a)).not.toBe(conversionFingerprint(b));
  });
});

describe("knockoutCutRule", () => {
  it("one cut over the standings keeps the rank order", () => {
    expect(knockoutCutRule({ cutSize: 8, perGroup: null })).toEqual({ kind: "TOP_K", k: 8, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" });
  });

  it("a cut per WAM group snakes across the groups", () => {
    expect(knockoutCutRule({ cutSize: 6, perGroup: 2 })).toEqual({ kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" });
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe("applyInPlaceConversion", () => {
  it("Swiss -> round robin after 2 rounds: round 3 deleted, 1-2 stamped SWISS, IN_PROGRESS, stage ACTIVE", async () => {
    const { tx, rounds, tournament } = fakeTx({
      rounds: [r(1, "COMPLETED"), r(2, "COMPLETED"), r(3, "PAIRED"), r(4, "PENDING")],
      tournament: { status: "IN_PROGRESS", type: "SWISS" },
    });
    const p = plan("SWISS", "ROUND_ROBIN", {
      activePlayerCount: 6,
      fideMode: "NONE",
      rounds: rounds.map((x) => ({ ...x })),
    });
    await applyInPlaceConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p });
    // A non-Swiss target discards the PENDING placeholder too.
    expect(rounds).toEqual([r(1, "COMPLETED", "SWISS"), r(2, "COMPLETED", "SWISS")]);
    expect(tournament).toMatchObject({ type: "ROUND_ROBIN", status: "IN_PROGRESS", completedAt: null, rrMode: "manual", rounds: 5 });
    expect(syncImplicitStageToType).toHaveBeenCalledTimes(1);
    expect(tx.stage.update).toHaveBeenCalledWith({ where: { id: "s0" }, data: { status: "ACTIVE" } });
  });

  it("a round already stamped by its own system keeps that stamp", async () => {
    const { tx, rounds } = fakeTx({ rounds: [r(1, "COMPLETED", "ROUND_ROBIN"), r(2, "COMPLETED")] });
    const p = plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 6, fideMode: "NONE", rounds: rounds.map((x) => ({ ...x })) });
    await applyInPlaceConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p });
    expect(rounds.map((x) => x.pairingSystem)).toEqual(["ROUND_ROBIN", "SWISS"]);
  });

  it("into Swiss the PENDING placeholders survive", async () => {
    const { tx, rounds } = fakeTx({ rounds: [r(1, "COMPLETED"), r(2, "COMPLETED"), r(5, "PENDING")] });
    const p = plan("ROUND_ROBIN", "SWISS", { activePlayerCount: 6, fideMode: "NONE", currentRounds: 7, rounds: rounds.map((x) => ({ ...x })) });
    await applyInPlaceConversion(tx as never, { tournamentId: "t1", from: "ROUND_ROBIN", plan: p });
    expect(rounds.map((x) => x.roundNumber)).toEqual([1, 2, 5]);
    expect(rounds[0].pairingSystem).toBe("ROUND_ROBIN");
  });

  it("a finished tournament converted goes back to IN_PROGRESS and loses its completion clock", async () => {
    const { tx, rounds, tournament } = fakeTx({
      rounds: [r(1, "COMPLETED"), r(2, "COMPLETED")],
      tournament: { status: "COMPLETED", completedAt: new Date("2026-01-01") },
    });
    const p = plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 4, fideMode: "NONE", rounds: rounds.map((x) => ({ ...x })) });
    await applyInPlaceConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p });
    expect(tournament).toMatchObject({ status: "IN_PROGRESS", completedAt: null });
  });

  it("nothing played (restart): every paired round deleted, back to SETUP, stage PENDING", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: [r(1, "PAIRED")], tournament: { status: "IN_PROGRESS" } });
    const p = plan("KNOCKOUT", "SWISS", { activePlayerCount: 8, fideMode: "NONE", rounds: rounds.map((x) => ({ ...x })) });
    await applyInPlaceConversion(tx as never, { tournamentId: "t1", from: "KNOCKOUT", plan: p });
    expect(rounds).toEqual([]);
    expect(tournament).toMatchObject({ status: "SETUP", type: "SWISS", koTotalRounds: null });
    expect(tx.stage.update).toHaveBeenCalledWith({ where: { id: "s0" }, data: { status: "PENDING" } });
    // Nothing kept: no stamp written.
    expect(tx.round.updateMany).not.toHaveBeenCalled();
  });

  it("no stage row to sync: the tournament is still written", async () => {
    vi.mocked(syncImplicitStageToType).mockResolvedValueOnce(null as never);
    const { tx, tournament, rounds } = fakeTx({ rounds: [r(1, "COMPLETED")] });
    const p = plan("SWISS_TEAM", "RR_TEAM", { activePlayerCount: 4, fideMode: "NONE", rounds: rounds.map((x) => ({ ...x })) });
    await applyInPlaceConversion(tx as never, { tournamentId: "t1", from: "SWISS_TEAM", plan: p });
    expect(tournament.type).toBe("RR_TEAM");
    expect(tx.stage.update).not.toHaveBeenCalled();
  });
});

describe("applyAppendStageConversion", () => {
  it("Swiss -> knockout of 8 after 5 rounds: stage 0 ends with TOP_K 8, a PENDING single-elimination stage of 3 rounds follows", async () => {
    const { tx, rounds, tournament, stages, created } = fakeTx({
      rounds: [1, 2, 3, 4, 5].map((n) => r(n, "COMPLETED")).concat([r(6, "PAIRED")]),
      tournament: { status: "IN_PROGRESS", type: "SWISS" },
      stages: [{ id: "s0", index: 0, status: "ACTIVE", rounds: 9 }],
    });
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 20, fideMode: "NONE", cutSize: 8, rounds: rounds.map((x) => ({ ...x })) });
    const out = await applyAppendStageConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "K.-o.-Phase" });
    expect(out.stageId).toBe("s0");
    expect(out.nextStageId).toBe(created[0].id);
    expect(rounds.map((x) => x.roundNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(rounds.every((x) => x.pairingSystem === "SWISS")).toBe(true);
    expect(tournament).toMatchObject({ type: "SWISS", rounds: 8, status: "IN_PROGRESS", completedAt: null });
    expect(stages[0]).toMatchObject({ rounds: 5, status: "ACTIVE", transitionRule: { kind: "TOP_K", k: 8 } });
    expect(created[0]).toMatchObject({
      index: 1,
      name: "K.-o.-Phase",
      pairingSystem: "KNOCKOUT",
      status: "PENDING",
      rounds: 3,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      isPlayoff: false,
    });
  });

  it("WAM of 3 groups -> knockout: the cut per group", async () => {
    const { tx, rounds, stages, created } = fakeTx({ rounds: [r(1, "COMPLETED"), r(2, "COMPLETED"), r(3, "COMPLETED")] });
    const p = plan("WAM", "KNOCKOUT", { activePlayerCount: 12, fideMode: "NONE", cutSize: 6, wamCutGroups: [4, 4, 4], rounds: rounds.map((x) => ({ ...x })) });
    await applyAppendStageConversion(tx as never, { tournamentId: "t1", from: "WAM", plan: p, stageName: "KO" });
    expect(stages[0].transitionRule).toEqual({ kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" });
    expect(created[0].rounds).toBe(3);
    expect(rounds.every((x) => x.pairingSystem === "WAM")).toBe(true);
  });

  it("Swiss team -> knockout team: a KNOCKOUT_TEAM stage", async () => {
    const { tx, rounds, created } = fakeTx({ rounds: [r(1, "COMPLETED")] });
    const p = plan("SWISS_TEAM", "KNOCKOUT_TEAM", { activePlayerCount: 5, fideMode: "NONE", cutSize: 4, rounds: rounds.map((x) => ({ ...x })) });
    await applyAppendStageConversion(tx as never, { tournamentId: "t1", from: "SWISS_TEAM", plan: p, stageName: "KO" });
    expect(created[0]).toMatchObject({ pairingSystem: "KNOCKOUT_TEAM", rounds: 2 });
  });

  it("the appended stage follows the LAST index ordering: it takes index of stage 0 + 1", async () => {
    const { tx, rounds, created } = fakeTx({ rounds: [r(1, "COMPLETED")], stages: [{ id: "a", index: 3, status: "ACTIVE" }] });
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 4, fideMode: "NONE", cutSize: 4, rounds: rounds.map((x) => ({ ...x })) });
    await applyAppendStageConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "KO" });
    expect(created[0].index).toBe(4);
  });

  it("refuses a plan without a stage", async () => {
    const { tx } = fakeTx({ rounds: [r(1, "COMPLETED")] });
    const p = plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 4, fideMode: "NONE", rounds: [{ roundNumber: 1, status: "COMPLETED" }] });
    await expect(applyAppendStageConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "KO" })).rejects.toThrow(
      "needs an append-stage plan",
    );
    expect(tx.round.deleteMany).not.toHaveBeenCalled();
  });

  it("no stage to append to is an error", async () => {
    const { tx } = fakeTx({ rounds: [r(1, "COMPLETED")], stages: [] });
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 4, fideMode: "NONE", cutSize: 2, rounds: [{ roundNumber: 1, status: "COMPLETED" }] });
    await expect(applyAppendStageConversion(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "KO" })).rejects.toThrow(
      "has no stage to append to",
    );
  });
});

describe("applyAdoptStageConversion", () => {
  const roundsMismatch = () => [r(1, "COMPLETED"), r(2, "COMPLETED"), r(3, "IN_PROGRESS")];

  it("type SWISS paired as KNOCKOUT: every round stays, stamped KNOCKOUT; bracket defaults filled when unset", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: roundsMismatch(), tournament: { type: "SWISS", koBracketFormat: null, koSeedingMethod: null } });
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 8, fideMode: "NONE", pairedAs: "KNOCKOUT", currentRounds: 2, rounds: rounds.map((x) => ({ ...x })) });
    await applyAdoptStageConversion(tx as never, { tournamentId: "t1", plan: p });
    expect(rounds.map((x) => [x.roundNumber, x.pairingSystem])).toEqual([[1, "KNOCKOUT"], [2, "KNOCKOUT"], [3, "KNOCKOUT"]]);
    expect(tournament).toMatchObject({ type: "KNOCKOUT", rounds: 3, koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" });
    expect(syncSingleStageRounds).toHaveBeenCalledWith(tx, "t1", 3);
    expect(tx.round.deleteMany).not.toHaveBeenCalled();
  });

  it("a stored bracket format is kept for an individual knockout", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: roundsMismatch(), tournament: { koBracketFormat: "DOUBLE_ELIMINATION", koSeedingMethod: "RANDOM" } });
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 8, fideMode: "NONE", pairedAs: "KNOCKOUT", rounds: rounds.map((x) => ({ ...x })) });
    await applyAdoptStageConversion(tx as never, { tournamentId: "t1", plan: p });
    expect(tournament).toMatchObject({ koBracketFormat: "DOUBLE_ELIMINATION", koSeedingMethod: "RANDOM" });
  });

  it("KNOCKOUT_TEAM adopted: a stored double elimination becomes single (no double elimination for teams)", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: roundsMismatch(), tournament: { koBracketFormat: "DOUBLE_ELIMINATION", koSeedingMethod: "BY_RATING" } });
    const p = plan("SWISS_TEAM", "KNOCKOUT_TEAM", { activePlayerCount: 8, fideMode: "NONE", pairedAs: "KNOCKOUT_TEAM", rounds: rounds.map((x) => ({ ...x })) });
    await applyAdoptStageConversion(tx as never, { tournamentId: "t1", plan: p });
    expect(tournament).toMatchObject({ type: "KNOCKOUT_TEAM", koBracketFormat: "SINGLE_ELIMINATION" });
  });

  it("RR_TEAM adopted: a stored Scheveningen mode becomes the standard schedule", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: roundsMismatch(), tournament: { rrMode: "scheveningen" } });
    const p = plan("SWISS_TEAM", "RR_TEAM", { activePlayerCount: 6, fideMode: "NONE", pairedAs: "RR_TEAM", rounds: rounds.map((x) => ({ ...x })) });
    await applyAdoptStageConversion(tx as never, { tournamentId: "t1", plan: p });
    expect(tournament).toMatchObject({ type: "RR_TEAM", rrMode: "standard" });
  });

  it("RR_TEAM adopted: a manual round robin stays manual", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: roundsMismatch(), tournament: { rrMode: "manual" } });
    const p = plan("SWISS_TEAM", "RR_TEAM", { activePlayerCount: 6, fideMode: "NONE", pairedAs: "RR_TEAM", rounds: rounds.map((x) => ({ ...x })) });
    await applyAdoptStageConversion(tx as never, { tournamentId: "t1", plan: p });
    expect(tournament.rrMode).toBe("manual");
  });
});

describe("collapseToFirstStage", () => {
  it.each([0, 1])("%i stage(s): nothing to collapse", async (n) => {
    const { tx } = fakeTx({ stages: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, index: i, status: "PENDING" })) });
    expect(await collapseToFirstStage(tx as never, "t1")).toBe(0);
    expect(tx.stage.deleteMany).not.toHaveBeenCalled();
  });

  it("a 3-stage plan keeps the first (by index), terminal and no playoff", async () => {
    const { tx, stages } = fakeTx({
      stages: [
        { id: "late", index: 2, status: "PENDING" },
        { id: "first", index: 0, status: "PENDING", transitionRule: { kind: "TOP_K", k: 8 }, isPlayoff: true },
        { id: "mid", index: 1, status: "PENDING" },
      ],
    });
    expect(await collapseToFirstStage(tx as never, "t1")).toBe(2);
    expect(stages.map((s) => s.id)).toEqual(["first"]);
    expect(stages[0].isPlayoff).toBe(false);
    expect(stages[0].transitionRule).not.toEqual({ kind: "TOP_K", k: 8 });
  });
});

// ─────────────────────────────────────────────────────────────────────────
function conversionTournament(over: Partial<ConversionTournament> = {}): ConversionTournament {
  return {
    type: "SWISS",
    rounds: 7,
    fideMode: "NONE",
    roundsList: [],
    players: [
      { active: true, group: null },
      { active: true, group: null },
      { active: false, group: null },
    ],
    teams: [{ active: true }, { active: false }, { active: false }, { active: true }, { active: true }],
    stages: [{ pairingSystem: "SWISS", isPlayoff: false, config: {} }],
    _count: { stages: 1 },
    ...over,
  };
}

describe("conversionSource", () => {
  it("individual type: active players counted, no mismatch", () => {
    expect(conversionSource(conversionTournament())).toEqual({ mismatch: null, pairedAs: null, from: "SWISS", activeEntrants: 2 });
  });

  it("team type: active teams counted", () => {
    const s = conversionSource(conversionTournament({ type: "SWISS_TEAM", stages: [{ pairingSystem: "SWISS_TEAM", isPlayoff: false, config: {} }] }));
    expect(s.activeEntrants).toBe(3);
  });

  it("an individual type whose implicit stage paired a team system counts the teams", () => {
    const s = conversionSource(conversionTournament({ type: "SWISS", stages: [{ pairingSystem: "SWISS_TEAM", isPlayoff: false, config: {} }] }));
    expect(s).toEqual({ mismatch: "SWISS_TEAM", pairedAs: "SWISS_TEAM", from: "SWISS_TEAM", activeEntrants: 3 });
  });

  it("a placement-bracket stage is a mismatch but no tournament type to plan from", () => {
    const s = conversionSource(conversionTournament({ type: "KNOCKOUT", stages: [{ pairingSystem: "PLACEMENT_BRACKET", isPlayoff: false, config: {} }] }));
    expect(s).toMatchObject({ mismatch: "PLACEMENT_BRACKET", pairedAs: null, from: "KNOCKOUT" });
  });

  it.each([
    ["an authored stage (config set)", [{ pairingSystem: "ROUND_ROBIN", isPlayoff: false, config: { groupCount: 2 } }]],
    ["a playoff stage", [{ pairingSystem: "ROUND_ROBIN", isPlayoff: true, config: {} }]],
    ["two stages", [{ pairingSystem: "ROUND_ROBIN", isPlayoff: false, config: {} }, { pairingSystem: "KNOCKOUT", isPlayoff: false, config: {} }]],
    ["no stage", []],
    ["stages not loaded", undefined],
  ])("%s is no mismatch", (_label, stages) => {
    expect(conversionSource(conversionTournament({ stages })).mismatch).toBeNull();
  });
});

describe("conversionContextFor / conversionSummary", () => {
  it("passes the request options and the tournament's facts to the planner", () => {
    const t = conversionTournament({ fideMode: "ACTIVE", _count: { stages: 2 } });
    const make = conversionContextFor(t, conversionSource(t), { totalRounds: 9, cutSize: 4 }, [4, 4], [3, 3]);
    expect(make([{ roundNumber: 1, status: "COMPLETED", pairings: [{ isManual: false }] }])).toEqual({
      activePlayerCount: 2,
      fideMode: "ACTIVE",
      rounds: [{ roundNumber: 1, status: "COMPLETED", wamPhase: null, handMade: false }],
      stageCount: 2,
      currentRounds: 7,
      totalRounds: 9,
      cutSize: 4,
      wamGroupSizes: [4, 4],
      wamCutGroups: [3, 3],
      pairedAs: null,
    });
  });

  it("without WAM cut groups the key is absent (the cut is over the active field)", () => {
    const t = conversionTournament();
    expect(conversionContextFor(t, conversionSource(t), {}, [])([])).not.toHaveProperty("wamCutGroups");
  });

  it("the summary names mode, target, kept, deleted, total and stage", () => {
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 8, fideMode: "NONE", cutSize: 4, rounds: [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }] });
    expect(conversionSummary(p, "KNOCKOUT")).toEqual({
      mode: "append-stage",
      targetType: "KNOCKOUT",
      keptRounds: [1],
      deletedRounds: [2],
      totalRounds: 3,
      stage: { pairingSystem: "KNOCKOUT", cutSize: 4, perGroup: null, rounds: 2 },
    });
  });
});

describe("re-checks under the lock", () => {
  const ctx = { activePlayerCount: 8, fideMode: "NONE" as const };
  const replan = (rows: readonly { roundNumber: number; status: string }[]) => planTypeConversion("SWISS", "ROUND_ROBIN", { ...ctx, rounds: [...rows] });

  it("conversionPlanChanged: same rounds -> unchanged", async () => {
    const { tx } = fakeTx({ rounds: [r(1, "COMPLETED"), r(2, "PAIRED")] });
    const accepted = replan([{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }]) as Accepted;
    expect(await conversionPlanChanged(tx as never, { tournamentId: "t1", plan: accepted, replan })).toBe(false);
  });

  it("conversionPlanChanged: round 2 completed meanwhile -> changed (409)", async () => {
    const { tx } = fakeTx({ rounds: [r(1, "COMPLETED"), r(2, "COMPLETED")] });
    const accepted = replan([{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }]) as Accepted;
    expect(await conversionPlanChanged(tx as never, { tournamentId: "t1", plan: accepted, replan })).toBe(true);
  });

  it("conversionPlanChanged: a result entered into round 2 meanwhile (IN_PROGRESS) -> changed", async () => {
    const { tx } = fakeTx({ rounds: [r(1, "COMPLETED"), r(2, "IN_PROGRESS")] });
    const accepted = replan([{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }]) as Accepted;
    expect(await conversionPlanChanged(tx as never, { tournamentId: "t1", plan: accepted, replan })).toBe(true);
  });

  it("conversionPlanChanged ignores PENDING placeholders that appeared", async () => {
    const { tx } = fakeTx({ rounds: [r(1, "COMPLETED"), r(2, "PAIRED"), r(3, "PENDING")] });
    const accepted = replan([{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }]) as Accepted;
    expect(await conversionPlanChanged(tx as never, { tournamentId: "t1", plan: accepted, replan })).toBe(false);
  });

  it.each([
    ["exactly the kept rounds, all completed", [r(1, "COMPLETED"), r(2, "COMPLETED")], "in-place", true],
    ["a new round generated meanwhile", [r(1, "COMPLETED"), r(2, "COMPLETED"), r(3, "PAIRED")], "in-place", false],
    ["a kept round no longer completed", [r(1, "COMPLETED"), r(2, "IN_PROGRESS")], "in-place", false],
    ["a kept round deleted meanwhile", [r(1, "COMPLETED")], "in-place", false],
    ["PENDING placeholders do not count", [r(1, "COMPLETED"), r(2, "COMPLETED"), r(4, "PENDING")], "in-place", true],
    ["adopting keeps open rounds", [r(1, "COMPLETED"), r(2, "IN_PROGRESS")], "adopt-stage", true],
  ] as const)("conversionRoundsUnchanged: %s -> %s", async (_label, after, mode, expected) => {
    const { tx } = fakeTx({ rounds: [...after] });
    const p = { mode, keptRounds: [1, 2] } as unknown as Accepted;
    expect(await conversionRoundsUnchanged(tx as never, { tournamentId: "t1", plan: p })).toBe(expected);
  });
});

describe("applyConversionPlan dispatches by mode", () => {
  it("append-stage returns both stage ids", async () => {
    const { tx, rounds } = fakeTx({ rounds: [r(1, "COMPLETED")] });
    const p = plan("SWISS", "KNOCKOUT", { activePlayerCount: 4, fideMode: "NONE", cutSize: 4, rounds: rounds.map((x) => ({ ...x })) });
    const out = await applyConversionPlan(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "KO" });
    expect(out.stages).toEqual({ stageId: "s0", nextStageId: "s1" });
  });

  it("in-place returns no stages", async () => {
    const { tx, rounds } = fakeTx({ rounds: [r(1, "COMPLETED")] });
    const p = plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 4, fideMode: "NONE", rounds: rounds.map((x) => ({ ...x })) });
    const out = await applyConversionPlan(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "KO" });
    expect(out.stages).toBeNull();
    expect(out.t.type).toBe("ROUND_ROBIN");
  });

  it("adopt-stage writes only the type and the rounds", async () => {
    const { tx, rounds } = fakeTx({ rounds: [r(1, "COMPLETED")], tournament: { rrMode: "standard" } });
    const p = plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 4, fideMode: "NONE", pairedAs: "ROUND_ROBIN", rounds: rounds.map((x) => ({ ...x })) });
    const out = await applyConversionPlan(tx as never, { tournamentId: "t1", from: "SWISS", plan: p, stageName: "KO" });
    expect(out.stages).toBeNull();
    expect(tx.tournament.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { type: "ROUND_ROBIN", rounds: 1 } });
  });
});

describe("applyRecommendedTiebreakConfig", () => {
  it.each([
    ["SWISS", ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"]],
    ["ROUND_ROBIN", ["POINTS", "DIRECT_ENCOUNTER", "SONNEBORN_BERGER", "GREATER_NUMBER_OF_VICTORIES"]],
    ["KNOCKOUT", ["POINTS"]],
    ["RR_TEAM", ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER", "TEAM_SONNEBORN_BERGER"]],
  ] as const)("%s: the configured tiebreaks are replaced, priorities 1..n", async (to, expected) => {
    const { tx, tiebreaks } = fakeTx({});
    expect(await applyRecommendedTiebreakConfig(tx as never, { id: "t1", to })).toEqual(expected);
    expect(tx.tiebreakConfig.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(tiebreaks).toEqual(expected.map((tiebreakType, i) => ({ tournamentId: "t1", tiebreakType, priority: i + 1 })));
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe("convertBeforeRoundsTx", () => {
  const data = { type: "ROUND_ROBIN" as const, rounds: 5 };

  it("writes the data, discards placeholders, syncs the stage, locks the rounds first", async () => {
    const { tx, rounds, tournament } = fakeTx({ rounds: [r(1, "PENDING"), r(2, "PENDING")] });
    const out = await convertBeforeRoundsTx(tx as never, { tournamentId: "t1", data, discardPendingRounds: true, replacesStagePlan: false });
    expect(out).toMatchObject({ ok: true, stagesRemoved: 0 });
    expect(rounds).toEqual([]);
    expect(tournament).toMatchObject({ type: "ROUND_ROBIN", rounds: 5 });
    expect(lockTournamentRounds).toHaveBeenCalledWith(tx, "t1");
    expect(vi.mocked(lockTournamentRounds).mock.invocationCallOrder[0]).toBeLessThan(tx.tournament.update.mock.invocationCallOrder[0]);
    expect(syncImplicitStageToType).toHaveBeenCalledTimes(1);
  });

  it("into Swiss the placeholders stay", async () => {
    const { tx, rounds } = fakeTx({ rounds: [r(1, "PENDING")] });
    await convertBeforeRoundsTx(tx as never, { tournamentId: "t1", data: { type: "SWISS" }, discardPendingRounds: false, replacesStagePlan: false });
    expect(rounds).toHaveLength(1);
  });

  it.each(["PAIRED", "IN_PROGRESS", "COMPLETED"])("a %s round under the lock: ROUND_STARTED, nothing written", async (status) => {
    const { tx } = fakeTx({ rounds: [r(1, status)] });
    expect(await convertBeforeRoundsTx(tx as never, { tournamentId: "t1", data, discardPendingRounds: true, replacesStagePlan: false })).toEqual({
      ok: false,
      reason: "ROUND_STARTED",
    });
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  it("a stage added while the request waited: MULTI_STAGE with the count", async () => {
    const { tx } = fakeTx({ stages: [{ id: "a", index: 0, status: "PENDING" }, { id: "b", index: 1, status: "PENDING" }] });
    expect(await convertBeforeRoundsTx(tx as never, { tournamentId: "t1", data, discardPendingRounds: true, replacesStagePlan: false })).toEqual({
      ok: false,
      reason: "MULTI_STAGE",
      stageCount: 2,
    });
    expect(syncImplicitStageToType).not.toHaveBeenCalled();
  });

  it("an accepted stage plan collapses to its first stage", async () => {
    const { tx, stages } = fakeTx({
      stages: [{ id: "a", index: 0, status: "PENDING" }, { id: "b", index: 1, status: "PENDING" }, { id: "c", index: 2, status: "PENDING" }],
    });
    const out = await convertBeforeRoundsTx(tx as never, { tournamentId: "t1", data, discardPendingRounds: true, replacesStagePlan: true });
    expect(out).toMatchObject({ ok: true, stagesRemoved: 2 });
    expect(stages.map((s) => s.id)).toEqual(["a"]);
  });

  it("a round 1 generated during the writes is caught by the second check", async () => {
    const { tx, rounds } = fakeTx({});
    vi.mocked(syncImplicitStageToType).mockImplementationOnce(async () => {
      rounds.push(r(1, "PAIRED"));
      return { id: "s0" } as never;
    });
    expect(await convertBeforeRoundsTx(tx as never, { tournamentId: "t1", data, discardPendingRounds: true, replacesStagePlan: false })).toEqual({
      ok: false,
      reason: "ROUND_STARTED",
    });
  });
});
