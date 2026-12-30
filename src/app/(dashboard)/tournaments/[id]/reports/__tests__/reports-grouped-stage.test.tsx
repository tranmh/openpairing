// src/app/(dashboard)/tournaments/[id]/reports/__tests__/reports-grouped-stage.test.tsx
import { describe, test, expect, vi } from "vitest";

/**
 * The reports of a GROUPED round-robin stage (docs/plans/open-issues-after-
 * refactoring.md A12): every report that prints a stage table — standings,
 * two-column standings, crosstable, progress table — prints one table per
 * `StageGroup`, in `StageGroup.index` order, each headed "<tournament> —
 * <stage> — <group>" and scoped to the group's entrants on the stage's rounds:
 * the groups `loadStageStandings` and the public pages rank.
 *
 * Fixture (src/test/report-page-harness.tsx, "groups"): GROUPS_TO_KO in its
 * group phase — the grouped stage 0 holds every round so far, so the rounds
 * span ONE stage (the case the classic reading used to take).
 */


vi.mock("@/lib/db", async () => ({
  db: (await import("@/test/report-page-harness")).fakeDb,
}));
// The viewer is no SUPER_ADMIN (its DB role; the DWZ engine test stays refused).
vi.mock("@/lib/reports/viewer", () => ({ viewerIsSuperAdmin: async () => false }));
vi.mock("@/lib/tournament-access", async () => ({ getTournamentAccess: async () => (await import("@/test/server-page")).dashboardAccess() }));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1", role: "ARBITER" } })),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/tournaments/t1/reports",
}));
vi.mock("next/link", async () => ({
  default: (await import("@/test/report-page-harness")).LinkStub,
}));
vi.mock("next-intl/server", async () => {
  const { translator } = await import("@/test/report-page-harness");
  return {
    getTranslations: async (arg?: string | { namespace?: string }) =>
      translator(typeof arg === "string" ? arg : arg?.namespace),
    getLocale: async () => "en",
  };
});
vi.mock("next-intl", async () => {
  const { translator } = await import("@/test/report-page-harness");
  return {
    useTranslations: (ns?: string) => translator(ns),
    useLocale: () => "en",
    NextIntlClientProvider: ({ children }: { children: unknown }) => children,
  };
});
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateTeamStandings,
}));
vi.mock("@/lib/reports/progress-data", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    loadProgressTable: fakeCalculators.loadProgressTable,
    loadTeamProgressTable: fakeCalculators.loadTeamProgressTable,
  };
});
vi.mock("@/lib/stages/final-ranking", async () => ({
  loadFinalRanking: (await import("@/test/report-page-harness")).fakeCalculators.loadFinalRanking,
}));
vi.mock("@/components/tournament/tournament-hero", async () => ({
  TournamentHero: (await import("@/test/report-page-harness")).propsStub("tournament-hero"),
}));
vi.mock("@/components/reports/report-toolbar", async () => ({
  ReportToolbar: (await import("@/test/report-page-harness")).propsStub("report-toolbar"),
}));


import ReportsPage from "../page";
import { buildFixture, harness, loadFixture, renderPage, type Fixture } from "@/test/report-page-harness";

async function render(fixture: Fixture, search: Record<string, string>) {
  loadFixture(fixture);
  const element = await ReportsPage({
    params: Promise.resolve({ id: "t1" }),
    searchParams: Promise.resolve(search),
  });
  const html = await renderPage(element);
  return { html, calls: [...harness.calls] };
}

const A = '{"entrantIds":["p1","p3","p5"],"stageId":"s0"}';
const B = '{"entrantIds":["p2","p4","p6"],"stageId":"s0"}';
const TA = '{"entrantIds":["T1","T3"],"stageId":"s0"}';
const TB = '{"entrantIds":["T2","T4"],"stageId":"s0"}';
const HEADER = "Characterization Open — Gruppenphase — ";

/** The printed tables by their header: group label → the entrant names printed under it. */
function tablesByGroup(html: string, names: string[]) {
  return html
    .split(HEADER)
    .slice(1)
    .map((chunk) => ({
      group: /^Gruppe [AB]/.exec(chunk)?.[0],
      names: names.filter((n) => chunk.includes(n)),
    }));
}

const PLAYERS = ["Alpha, Anna", "Beta, Bernd", "Gamma, Gerd", "Delta, Dora", "Epsilon, Emil", "Zeta, Zoe"];
const TEAMS = ["SK Nord", "SV Ost", "TSV Sued", "SC West"];
const GROUP_A = ["Alpha, Anna", "Gamma, Gerd", "Epsilon, Emil"];
const GROUP_B = ["Beta, Bernd", "Delta, Dora", "Zeta, Zoe"];

const calledWith = (calls: string[], fn: string) => calls.filter((c) => c.startsWith(`${fn}(`));

describe("reports of a grouped stage (individual)", () => {
  test("crosstable: one per group, the group's own players", async () => {
    const { html, calls } = await render(buildFixture("ROUND_ROBIN", "groups"), { type: "crosstable" });
    expect(calledWith(calls, "calculateStandings")).toEqual([
      `calculateStandings("t1", 2, ${A})`,
      `calculateStandings("t1", 2, ${B})`,
    ]);
    expect(tablesByGroup(html, PLAYERS)).toEqual([
      { group: "Gruppe A", names: GROUP_A },
      { group: "Gruppe B", names: GROUP_B },
    ]);
  });

  test("progress: one per group", async () => {
    const { html, calls } = await render(buildFixture("ROUND_ROBIN", "groups"), { type: "progress" });
    expect(calledWith(calls, "loadProgressTable")).toEqual([
      `loadProgressTable("t1", {"scope":${A},"upToRound":2})`,
      `loadProgressTable("t1", {"scope":${B},"upToRound":2})`,
    ]);
    expect(tablesByGroup(html, PLAYERS).map((t) => t.group)).toEqual(["Gruppe A", "Gruppe B"]);
  });

  test.each(["standings", "standings-2col"])("%s: one per group, as of the stage's last round", async (type) => {
    const { html, calls } = await render(buildFixture("ROUND_ROBIN", "groups"), { type, round: "3" });
    expect(calledWith(calls, "calculateStandings")).toEqual([
      `calculateStandings("t1", 2, ${A})`,
      `calculateStandings("t1", 2, ${B})`,
    ]);
    expect(tablesByGroup(html, PLAYERS)).toEqual([
      { group: "Gruppe A", names: GROUP_A },
      { group: "Gruppe B", names: GROUP_B },
    ]);
  });

  test("bulk print: the same group tables", async () => {
    const { calls } = await render(buildFixture("ROUND_ROBIN", "groups"), {
      bulk: "true",
      reports: "standings:2,crosstable,progress",
    });
    expect(calledWith(calls, "calculateStandings")).toEqual([
      `calculateStandings("t1", 2, ${A})`,
      `calculateStandings("t1", 2, ${B})`,
      `calculateStandings("t1", 2, ${A})`,
      `calculateStandings("t1", 2, ${B})`,
    ]);
    expect(calledWith(calls, "loadProgressTable")).toHaveLength(2);
  });
});

describe("reports of a grouped stage (team, RR_TEAM)", () => {
  test("crosstable: one per group", async () => {
    const { html, calls } = await render(buildFixture("RR_TEAM", "groups"), { type: "crosstable" });
    expect(calledWith(calls, "calculateTeamStandings")).toEqual([
      `calculateTeamStandings("t1", 2, ${TA})`,
      `calculateTeamStandings("t1", 2, ${TB})`,
    ]);
    expect(tablesByGroup(html, TEAMS)).toEqual([
      { group: "Gruppe A", names: ["SK Nord", "TSV Sued"] },
      { group: "Gruppe B", names: ["SV Ost", "SC West"] },
    ]);
  });

  test("progress: one per group", async () => {
    const { calls } = await render(buildFixture("RR_TEAM", "groups"), { type: "progress" });
    expect(calledWith(calls, "loadTeamProgressTable")).toEqual([
      `loadTeamProgressTable("t1", {"scope":${TA},"upToRound":2})`,
      `loadTeamProgressTable("t1", {"scope":${TB},"upToRound":2})`,
    ]);
  });

  test("standings: one per group", async () => {
    const { html, calls } = await render(buildFixture("RR_TEAM", "groups"), { type: "standings", round: "2" });
    expect(calledWith(calls, "calculateTeamStandings")).toEqual([
      `calculateTeamStandings("t1", 2, ${TA})`,
      `calculateTeamStandings("t1", 2, ${TB})`,
    ]);
    expect(tablesByGroup(html, TEAMS).map((t) => t.group)).toEqual(["Gruppe A", "Gruppe B"]);
  });
});

describe("a classic round robin (one stage, no groups) prints one table as before", () => {
  test.each(["crosstable", "progress", "standings"])("%s", async (type) => {
    const { html, calls } = await render(buildFixture("ROUND_ROBIN"), { type });
    expect(html).not.toContain(HEADER);
    expect(calls.some((c) => /^(calculateStandings|loadProgressTable)\("t1"[,)]/.test(c) && !c.includes("entrantIds"))).toBe(true);
  });
});

/**
 * The prize list while a grouped stage is the current ranking (open issues
 * A12): rank-based prizes cannot be awarded across groups that never met, so
 * no prize is awarded — the list shows each group's preliminary ranking under
 * the group's name, and the note says the prizes follow the final ranking.
 */
describe("prize list of a pipeline in its grouped stage", () => {
  /** The group sections of the prize list: heading → names in rank order, and the cells of each row. */
  function prizeGroups(html: string, names: string[]) {
    return html
      .split('data-testid="prize-list-group"')
      .slice(1)
      .map((chunk) => {
        const heading = /<h3[^>]*id="([^"]+)"[^>]*>([^<]+)<\/h3>/.exec(chunk);
        const table = /<table[^>]*aria-labelledby="([^"]+)"/.exec(chunk);
        const order = names
          .map((n) => ({ n, at: chunk.indexOf(n) }))
          .filter((x) => x.at >= 0)
          .sort((a, b) => a.at - b.at)
          .map((x) => x.n);
        return { heading: heading?.[2], named: heading?.[1] === table?.[1], names: order };
      });
  }

  test.each([
    ["ROUND_ROBIN", PLAYERS, "calculateStandings", [A, B], [GROUP_A, GROUP_B]],
    ["RR_TEAM", TEAMS, "calculateTeamStandings", [TA, TB], [["SK Nord", "TSV Sued"], ["SV Ost", "SC West"]]],
  ] as const)("%s: one preliminary ranking per group, no prize awarded", async (type, names, fn, scopes, members) => {
    const { html, calls } = await render(buildFixture(type, "groups"), { type: "prize-list" });
    expect(calledWith(calls, fn)).toEqual([`${fn}("t1", 2, ${scopes[0]})`, `${fn}("t1", 2, ${scopes[1]})`]);
    const groups = prizeGroups(html, [...names]);
    expect(groups.map((g) => g.heading)).toEqual(["Gruppe A", "Gruppe B"]);
    expect(groups.every((g) => g.named)).toBe(true);
    expect(groups.map((g) => [...g.names].sort())).toEqual(members.map((m) => [...m].sort()));
    // No amount anywhere: the configured prizes (100, 50 EUR) are not handed out.
    expect(html).not.toContain("100.00 EUR");
    expect(html).not.toContain("50.00 EUR");
    expect(html).toContain("prizeListReport.preliminaryGrouped");
  });

  test("each group is named once: the table by its heading, the section not again (review finding 8)", async () => {
    const { html } = await render(buildFixture("ROUND_ROBIN", "groups"), { type: "prize-list" });
    const tags = [...html.matchAll(/<section[^>]*data-testid="prize-list-group"[^>]*>/g)].map((m) => m[0]);
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(tag).not.toContain("aria-labelledby");
  });

  test("a decided pipeline still awards from its final ranking", async () => {
    const { calls } = await render(buildFixture("SWISS", "pipeline-final"), { type: "prize-list" });
    expect(calls).toContain('loadFinalRanking("t1")');
  });
});

/**
 * A SINGLE-stage round robin with groups (review finding 2): the reports print
 * one table per group as well, headed "<tournament> — <group>" (the implicit
 * stage's name adds nothing).
 */
describe("reports of a single-stage grouped round robin", () => {
  const SINGLE = "Characterization Open — ";
  test.each([
    ["ROUND_ROBIN", "calculateStandings", A, B],
    ["RR_TEAM", "calculateTeamStandings", TA, TB],
  ] as const)("%s crosstable and standings: one per group", async (type, fn, a, b) => {
    for (const report of ["crosstable", "standings"]) {
      const { html, calls } = await render(buildFixture(type, "groups-single"), { type: report, round: "2" });
      expect(calledWith(calls, fn), report).toEqual([`${fn}("t1", 2, ${a})`, `${fn}("t1", 2, ${b})`]);
      expect(html, report).toContain(`${SINGLE}Gruppe A`);
      expect(html, report).toContain(`${SINGLE}Gruppe B`);
      expect(html, report).not.toContain("Hauptturnier");
    }
  });

  test("progress: one per group", async () => {
    const { calls } = await render(buildFixture("ROUND_ROBIN", "groups-single"), { type: "progress" });
    expect(calledWith(calls, "loadProgressTable")).toEqual([
      `loadProgressTable("t1", {"scope":${A},"upToRound":2})`,
      `loadProgressTable("t1", {"scope":${B},"upToRound":2})`,
    ]);
  });
});

/**
 * The prize list of a single-stage grouped round robin (review finding 3):
 * no later stage ever decides between the groups, so no place prize is
 * awarded automatically, now or after completion; the note says the
 * organiser assigns them (not "the last stage decides").
 */
describe("prize list of a single-stage grouped round robin", () => {
  test.each([
    ["ROUND_ROBIN", "calculateStandings", A, B],
    ["RR_TEAM", "calculateTeamStandings", TA, TB],
  ] as const)("%s: per-group rankings, no prize, the organiser note", async (type, fn, a, b) => {
    const { html, calls } = await render(buildFixture(type, "groups-single"), { type: "prize-list" });
    expect(calledWith(calls, fn)).toEqual([`${fn}("t1", 2, ${a})`, `${fn}("t1", 2, ${b})`]);
    expect(html).not.toContain("100.00 EUR");
    expect(html).toContain("prizeListReport.groupsPreliminary");
    expect(html).not.toContain("prizeListReport.preliminaryGrouped");
  });
});
