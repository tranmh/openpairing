import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * The public crosstable page of a GROUPED round-robin stage (docs/plans/open-
 * issues-after-refactoring.md A12): one crosstable — and, with
 * `?view=progress`, one progress table — per `StageGroup`, in
 * `StageGroup.index` order, each headed by the group's label and scoped to the
 * group's entrants on the stage's rounds, exactly the groups the public
 * standings page and `loadStageStandings` rank.
 *
 * Rendered for real (`prerender`, async sub-views awaited) on the in-memory
 * pipeline of `src/lib/stages/__tests__/helpers/pipeline-fixture.ts`; the
 * score calculators are its recording fakes (rows = the field in pool order).
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateTeamStandings,
}));
const loadChromeData = vi.fn();
vi.mock("@/lib/public/chrome-data", () => ({
  loadChromeData: (...a: unknown[]) => loadChromeData(...a),
}));
vi.mock("@/components/public/public-tournament-chrome", () => ({
  PublicTournamentChrome: () => null,
}));

import { db } from "@/lib/db";
import { renderPage } from "@/test/report-page-harness";
import PublicCrosstablePage from "@/app/public/tournaments/[slugOrId]/crosstable/page";
import {
  PLAYERS,
  TEAMS,
  installPipeline,
  recorder,
  stage,
  type FakeSlot,
  type PipelineFixture,
} from "@/lib/stages/__tests__/helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;

const TOURNAMENT = {
  id: "t1",
  name: "Group Open",
  slug: "group-open",
  rounds: 5,
  sortingDisplay: "NATIONAL_RATING",
  ratedFide: false,
  fideRatingType: "STANDARD",
};

function slots(stageId: string, entries: [string, string][], team: boolean): FakeSlot[] {
  return entries.map(([id, groupId], i) => ({
    stageId,
    seed: i + 1,
    playerId: team ? null : id,
    teamId: team ? id : null,
    groupId,
  }));
}

/** GROUPS_TO_KO: grouped round robin at stage 0 (groups stored out of index order). */
function groupsToKo(team: boolean): PipelineFixture {
  return {
    tournament: { ...TOURNAMENT, type: team ? "RR_TEAM" : "ROUND_ROBIN" },
    stages: [
      stage({ id: "s0", index: 0, name: "Gruppenphase", pairingSystem: team ? "RR_TEAM" : "ROUND_ROBIN", status: "ACTIVE" }),
      stage({ id: "s1", index: 1, name: "Finale", pairingSystem: team ? "KNOCKOUT_TEAM" : "KNOCKOUT", status: "PENDING" }),
    ],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
    ],
    slots: team
      ? slots("s0", [["t1", "gA"], ["t2", "gB"], ["t3", "gA"]], true)
      : slots("s0", [["p1", "gA"], ["p2", "gB"], ["p3", "gB"], ["p4", "gA"]], false),
    groups: [
      { id: "gB", stageId: "s0", index: 1, label: "Gruppe B" },
      { id: "gA", stageId: "s0", index: 0, label: "Gruppe A" },
    ],
    players: PLAYERS,
    teams: TEAMS,
  };
}

async function render(f: PipelineFixture, searchParams: Record<string, string> = {}) {
  installPipeline(stub, f);
  loadChromeData.mockResolvedValue({
    tournament: { ...f.tournament },
    basePath: "/public/tournaments/group-open",
    currentRound: null,
    roundsPlayed: 2,
    event: null,
    editHref: null,
    playerCount: 4,
    hasBroadcastGames: false,
  });
  const element = await PublicCrosstablePage({
    params: Promise.resolve({ slugOrId: "group-open" }),
    searchParams: Promise.resolve(searchParams),
  });
  return renderPage(element);
}

/** The group sections of the page: heading, whether its table is named by it, row names. */
function groupSections(html: string) {
  return html
    .split('data-testid="crosstable-group"')
    .slice(1)
    .map((section) => {
      const heading = /<h3[^>]*id="([^"]+)"[^>]*>([^<]*)/.exec(section);
      const labelledBy = /<table[^>]*aria-labelledby="([^"]+)"/.exec(section);
      const names = [...section.matchAll(/<(?:td|th) (?:scope="row" )?style="font-weight:500;white-space:nowrap[^"]*">([^<]+)</g)].map(
        (m) => m[1],
      );
      return {
        heading: heading?.[2].trim(),
        named: Boolean(heading?.[1]) && heading?.[1] === labelledBy?.[1],
        names,
      };
    });
}

/** The scopes the score calculators were called with, in call order. */
function scopes() {
  return recorder.calls.map((c) => c.scope);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("public crosstable page of a grouped stage", () => {
  test("crosstable (individual, stage 0): one per group, in StageGroup.index order, each group's own entrants", async () => {
    const html = await render(groupsToKo(false));
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Anna", "Dora"] },
      { heading: "Gruppe B", named: true, names: ["Bert", "Cleo"] },
    ]);
    expect(scopes()).toEqual([
      { stageId: "s0", entrantIds: ["p1", "p4"] },
      { stageId: "s0", entrantIds: ["p2", "p3"] },
    ]);
  });

  test("each group is named once: the table by its heading, the section not again (review finding 8)", async () => {
    for (const search of [{}, { view: "progress" }] as Record<string, string>[]) {
      const html = await render(groupsToKo(false), search);
      const tags = [...html.matchAll(/<section[^>]*data-testid="crosstable-group"[^>]*>/g)].map((m) => m[0]);
      expect(tags).toHaveLength(2);
      for (const tag of tags) expect(tag).not.toContain("aria-labelledby");
    }
  });

  test("progress view: one progress table per group", async () => {
    const html = await render(groupsToKo(false), { view: "progress" });
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Anna", "Dora"] },
      { heading: "Gruppe B", named: true, names: ["Bert", "Cleo"] },
    ]);
    expect(html.match(/data-testid="progress-table"/g)).toHaveLength(2);
  });

  test("team (RR_TEAM): one team crosstable per group", async () => {
    const html = await render(groupsToKo(true));
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Rooks", "Bishops"] },
      { heading: "Gruppe B", named: true, names: ["Knights"] },
    ]);
  });

  test("team progress view: one progress table per group", async () => {
    const html = await render(groupsToKo(true), { view: "progress" });
    expect(groupSections(html).map((g) => [g.heading, g.names])).toEqual([
      ["Gruppe A", ["Rooks", "Bishops"]],
      ["Gruppe B", ["Knights"]],
    ]);
  });
});
