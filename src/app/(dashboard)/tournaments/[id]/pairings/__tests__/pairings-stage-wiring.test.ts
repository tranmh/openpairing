import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { loadStagePipelineSummary } from "@/lib/stages/manage-surface";
import { PairingsView } from "@/components/pairing/pairings-view";
import { TeamPairingsView } from "@/components/pairing/team-pairings-view";
import { KnockoutView } from "@/components/pairing/knockout-view";
import { SeedingEditor } from "@/components/pairing/seeding-editor";
import { StageStepper } from "@/components/tournament/stage-stepper";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { READ_ONLY_ACCESS, dashboardAccess, findElements, rendered, runPage } from "@/test/server-page";
import PairingsPage from "../page";

/**
 * The pairings page is the only place that knows the stage on show from the
 * stage rounds go into (M3): it suppresses generation on a foreign stage's
 * tab, passes the viewed stage's planned rounds as the round budget, and
 * threads readOnly into the seeding editor and the stage stepper too (the
 * three views: pairings-role-gate.test.ts).
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));
vi.mock("@/lib/stages/manage-surface", () => ({ loadStagePipelineSummary: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const tournament = (type: string, extra: Record<string, unknown> = {}) => ({
  id: "t1",
  name: "Open",
  type,
  status: "IN_PROGRESS",
  publicSlug: null,
  rounds: 12,
  chess960: false,
  isTestCopy: false,
  sortingDisplay: "NATIONAL_RATING",
  koSeedingMethod: "BY_RATING",
  roundsList: [],
  players: [],
  roundSchedules: [],
  _count: { players: 0, teams: 0 },
  ...extra,
});

const CLASSIC = { multiStage: false, stages: [], activeStageId: null, transitionReady: null, entrantNames: {} };

const stage = (id: string, index: number, pairingSystem: string, rounds: number, status = "PENDING") => ({
  id,
  index,
  name: `Stage ${index + 1}`,
  pairingSystem,
  status,
  isPlayoff: false,
  roundCount: 0,
  rounds,
});

/** A two-stage pipeline (`first` → `second`) whose active stage is `active`. */
function pipeline(first: [string, number], second: [string, number], active: "s0" | "s1") {
  return {
    multiStage: true,
    stages: [
      stage("s0", 0, first[0], first[1], active === "s0" ? "ACTIVE" : "COMPLETED"),
      stage("s1", 1, second[0], second[1], active === "s1" ? "ACTIVE" : "PENDING"),
    ],
    activeStageId: active,
    transitionReady: null,
    entrantNames: {},
  };
}

type ViewProps = { generationSuppressed?: boolean; stageRoundBudget?: number; readOnly: boolean };

async function render(type: string, opts: { stage?: string; extra?: Record<string, unknown> } = {}) {
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament(type, opts.extra) as never);
  const searchParams = Promise.resolve(opts.stage ? { stage: opts.stage } : {});
  return rendered(await runPage(() => PairingsPage({ params, searchParams })));
}

/** [view name, props] of every pairing view rendered, nested ones included. */
function views(page: unknown): [string, ViewProps][] {
  return [PairingsView, TeamPairingsView, KnockoutView].flatMap((view) =>
    findElements<ViewProps>(page, view).map((el): [string, ViewProps] => [view.name, el.props]),
  );
}
const pick = (page: unknown, key: "generationSuppressed" | "stageRoundBudget") =>
  views(page).map(([name, props]) => [name, props[key]]);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
  vi.mocked(loadStagePipelineSummary).mockResolvedValue(CLASSIC as never);
});

describe("pairings page — stage wiring", () => {
  it.each(TOURNAMENT_TYPES)("%s (single stage): generation is never suppressed, the budget is the tournament's", async (type) => {
    const page = await render(type);
    for (const [, props] of views(page)) {
      expect(props.generationSuppressed).toBe(false);
      expect(props.stageRoundBudget).toBeUndefined();
    }
  });

  it("Swiss → knockout, the Swiss stage active: its tab generates with its own budget, the bracket's tab is a read surface", async () => {
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["SWISS", 5], ["KNOCKOUT", 0], "s0") as never);
    expect(pick(await render("SWISS"), "generationSuppressed")).toEqual([["PairingsView", false]]);
    expect(pick(await render("SWISS"), "stageRoundBudget")).toEqual([["PairingsView", 5]]);
    expect(pick(await render("SWISS", { stage: "s1" }), "generationSuppressed")).toEqual([["KnockoutView", true]]);
  });

  it("Swiss → knockout, the bracket active: the Swiss tab is suppressed, the bracket's is not", async () => {
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["SWISS", 5], ["KNOCKOUT", 0], "s1") as never);
    expect(pick(await render("SWISS", { stage: "s0" }), "generationSuppressed")).toEqual([["PairingsView", true]]);
    expect(pick(await render("SWISS", { stage: "s1" }), "generationSuppressed")).toEqual([["KnockoutView", false]]);
  });

  it("team Swiss → team knockout: the bracket and its nested team result entry are both suppressed on a foreign tab; the team stage's budget is its own", async () => {
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["SWISS_TEAM", 4], ["KNOCKOUT_TEAM", 0], "s0") as never);
    expect(pick(await render("SWISS_TEAM", { stage: "s1" }), "generationSuppressed")).toEqual([
      ["TeamPairingsView", true],
      ["KnockoutView", true],
    ]);
    expect(pick(await render("SWISS_TEAM"), "stageRoundBudget")).toEqual([["TeamPairingsView", 4]]);
    expect(pick(await render("SWISS_TEAM"), "generationSuppressed")).toEqual([["TeamPairingsView", false]]);
  });

  // Review F1/F4: the team view keys generation, its ways out and the
  // lottery on the system in effect for what it shows — the stage's (the
  // converted-pipeline composition: SWISS_TEAM with an appended
  // KNOCKOUT_TEAM stage), else the tournament type.
  it("the team views get the system in effect: the stage's, else the type", async () => {
    const systems = (page: unknown) =>
      findElements<{ pairingSystem?: string }>(page, TeamPairingsView).map((el) => el.props.pairingSystem);
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["SWISS_TEAM", 4], ["KNOCKOUT_TEAM", 0], "s1") as never);
    expect(systems(await render("SWISS_TEAM", { stage: "s1" }))).toEqual(["KNOCKOUT_TEAM"]);
    expect(systems(await render("SWISS_TEAM", { stage: "s0" }))).toEqual(["SWISS_TEAM"]);
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["RR_TEAM", 3], ["SWISS_TEAM", 4], "s1") as never);
    expect(systems(await render("RR_TEAM", { stage: "s1" }))).toEqual(["SWISS_TEAM"]);
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(CLASSIC as never);
    for (const type of ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]) expect(systems(await render(type))).toEqual([type]);
  });

  // Final review, finding 9: a single stage — a lone authored stage or a
  // mismatched implicit one — passes its own system, not the type.
  it("a single stage that pairs another team system than the type: the stage's system", async () => {
    const systems = (page: unknown) =>
      findElements<{ pairingSystem?: string }>(page, TeamPairingsView).map((el) => el.props.pairingSystem);
    vi.mocked(loadStagePipelineSummary).mockResolvedValue({ ...CLASSIC, loneStageSystem: "RR_TEAM" } as never);
    expect(systems(await render("SWISS_TEAM"))).toEqual(["RR_TEAM"]);
    vi.mocked(loadStagePipelineSummary).mockResolvedValue({ ...CLASSIC, loneStageSystem: "SWISS_TEAM" } as never);
    expect(systems(await render("RR_TEAM"))).toEqual(["SWISS_TEAM"]);
    vi.mocked(loadStagePipelineSummary).mockResolvedValue({ ...CLASSIC, loneStageSystem: "KNOCKOUT_TEAM" } as never);
    expect(systems(await render("KNOCKOUT_TEAM"))).toEqual(["KNOCKOUT_TEAM"]);
  });

  it("a stage that plans 0 rounds passes no budget (never 0)", async () => {
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["ROUND_ROBIN", 0], ["KNOCKOUT", 0], "s0") as never);
    expect(pick(await render("ROUND_ROBIN"), "stageRoundBudget")).toEqual([["PairingsView", undefined]]);
  });
});

describe("pairings page — readOnly beyond the three views", () => {
  it("the manual knockout seeding editor (before round 1) gets readOnly from the access", async () => {
    const extra = { koSeedingMethod: "MANUAL" };
    expect(findElements(await render("KNOCKOUT", { extra }), SeedingEditor).map((el) => el.props.readOnly)).toEqual([false]);
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(findElements(await render("KNOCKOUT", { extra }), SeedingEditor).map((el) => el.props.readOnly)).toEqual([true]);
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(findElements(await render("KNOCKOUT", { extra }), SeedingEditor).map((el) => el.props.readOnly)).toEqual([true]);
  });

  it("the stage stepper of a pipeline gets readOnly from the access", async () => {
    vi.mocked(loadStagePipelineSummary).mockResolvedValue(pipeline(["SWISS", 5], ["KNOCKOUT", 0], "s0") as never);
    expect(findElements(await render("SWISS"), StageStepper).map((el) => el.props.readOnly)).toEqual([false]);
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(findElements(await render("SWISS"), StageStepper).map((el) => el.props.readOnly)).toEqual([true]);
  });
});
