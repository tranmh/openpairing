// src/app/(dashboard)/tournaments/[id]/reports/__tests__/reports-pipeline-stage-scope.test.tsx
import { describe, test, expect, vi } from "vitest";

/**
 * The crosstable and progress reports of a multi-stage pipeline are scoped per
 * stage, like the public crosstable page: one table per score stage (its own
 * rounds; a stage past index 0 also its own roster), no crosstable for a
 * bracket stage, which gets its bracket's progress table instead (F-C3).
 *
 * Phase 3 (docs/plans/arbiter-flexibility.md): a conversion to knockout mid-event
 * appends a knockout stage and keeps `tournament.type` (stage 0's system), so the
 * unscoped reports folded the bracket's games into the qualifier's crosstable and
 * progress table — the same reason the dashboard standings were limited to the
 * first stage (commit 5c1df028).
 *
 * The standings reports (standings, standings 2-col) follow the dashboard
 * standings page: the first stage's table, as of its last completed round
 * (round numbers are continuous, so capping the round scopes the table),
 * headed with the stage's name. The prize list follows the pipeline's final
 * ranking once the last stage is decided, and before that the current score
 * stage's table with a "preliminary" note (final review finding 17).
 *
 * Fixture (src/test/report-page-harness.tsx, "pipeline-final"): SWISS s0 "Vorrunde"
 * (rounds 1–2, all six players) → ROUND_ROBIN s1 "Zwischenrunde" (round 3, p1–p4)
 * → KNOCKOUT s2 "Finale" (round 4, p1 beat p3).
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

const S1_SCOPE = '{"entrantIds":["p1","p2","p3","p4"],"stageId":"s1"}';

describe("crosstable report of a pipeline", () => {
  test("one crosstable per score stage, never the bracket's games", async () => {
    const { html, calls } = await render(buildFixture("SWISS", "pipeline-final"), {
      type: "crosstable",
    });

    // Standings per score stage: stage 0 up to its last round, stage 1 scoped.
    expect(calls.filter((c) => c.startsWith("calculateStandings("))).toEqual([
      'calculateStandings("t1", 2)',
      `calculateStandings("t1", 3, ${S1_SCOPE})`,
    ]);
    // The matrix rounds are read per stage; the knockout stage's never.
    const roundReads = calls.filter((c) => c.startsWith("db.round.findMany("));
    expect(roundReads).toHaveLength(2);
    expect(roundReads[0]).toContain('"stageId":"s0"');
    expect(roundReads[1]).toContain('"stageId":"s1"');
    for (const read of roundReads) expect(read).not.toContain('"s2"');

    // Each table names its stage; the bracket stage has none.
    expect(html).toContain("Vorrunde");
    expect(html).toContain("Zwischenrunde");
    expect(html).not.toContain("Finale");
  });

  test("bulk print scopes the same way", async () => {
    const { calls } = await render(buildFixture("SWISS", "pipeline-final"), {
      bulk: "true",
      reports: "crosstable,progress",
    });
    expect(calls).not.toContain('calculateStandings("t1")');
    expect(calls).not.toContain('loadProgressTable("t1")');
  });
});

describe("progress report of a pipeline", () => {
  test("one progress table per score stage, never the bracket's rounds; the bracket stage its own (F-C3)", async () => {
    const { html, calls } = await render(buildFixture("SWISS", "pipeline-final"), {
      type: "progress",
    });
    expect(calls.filter((c) => c.startsWith("loadProgressTable("))).toEqual([
      'loadProgressTable("t1", {"upToRound":2})',
      `loadProgressTable("t1", {"scope":${S1_SCOPE},"upToRound":3})`,
    ]);
    expect(html).toContain("Vorrunde");
    expect(html).toContain("Zwischenrunde");
    // The knockout stage: its bracket's table, its own round only (p1 beat p3 in round 4).
    expect(html).toContain("Finale");
    const bracket = html.slice(html.indexOf('data-testid="knockout-progress-table"'));
    expect(html.match(/data-testid="knockout-progress-table"/g)).toHaveLength(1);
    expect(calls.some((c) => c.startsWith('db.round.findMany({"roundNumber":{"lte":4},"stageId":"s2","status":"COMPLETED"'))).toBe(true);
    expect((bracket.match(/<tr/g) ?? []).length).toBe(3); // header + p1 + p3
  });
});

describe("a single-stage tournament is unchanged", () => {
  test.each(["crosstable", "progress"])("%s: no stage query, the whole tournament", async (type) => {
    const { calls } = await render(buildFixture("SWISS"), { type });
    expect(calls.some((c) => c.startsWith("db.stage."))).toBe(false);
    expect(calls).toContain(
      type === "crosstable" ? 'calculateStandings("t1")' : 'loadProgressTable("t1")',
    );
  });
});

describe("standings-type reports of a pipeline: the first stage's table", () => {
  const standingsCalls = (calls: string[]) => calls.filter((c) => c.startsWith("calculateStandings("));

  test.each(["standings", "standings-2col"])("%s: stage 0 as of its last round, named", async (type) => {
    const { html, calls } = await render(buildFixture("SWISS", "pipeline-final"), { type });
    expect(standingsCalls(calls)).toEqual(['calculateStandings("t1", 2)']);
    expect(html).toContain("Vorrunde");
    expect(html).not.toContain("Finale");
  });

  test.each(["standings", "standings-2col"])("%s: a later stage's round asked for still shows stage 0", async (type) => {
    const { calls } = await render(buildFixture("SWISS", "pipeline-final"), { type, round: "4" });
    expect(standingsCalls(calls)).toEqual(['calculateStandings("t1", 2)']);
  });

  test("bulk print scopes the same way", async () => {
    const { calls } = await render(buildFixture("SWISS", "pipeline-final"), {
      bulk: "true",
      reports: "standings:4,standings-2col:3,prize-list",
    });
    expect(standingsCalls(calls)).toEqual([
      'calculateStandings("t1", 2)',
      'calculateStandings("t1", 2)',
    ]);
    // The prize list of a decided pipeline: the final ranking.
    expect(calls).toContain('loadFinalRanking("t1")');
  });
});

describe("prize list of a pipeline", () => {
  const standingsCalls = (calls: string[]) => calls.filter((c) => c.startsWith("calculateStandings("));

  test("last stage decided: the prizes follow the final ranking, not stage 0's table", async () => {
    const { html, calls } = await render(buildFixture("SWISS", "pipeline-final"), { type: "prize-list" });
    expect(calls).toContain('loadFinalRanking("t1")');
    expect(standingsCalls(calls)).toEqual([]);
    // Final ranking (harness): p1, p2, … — the second prize goes to p2, whom
    // stage 0's table does not rank second.
    expect(html).toContain("Alpha, Anna");
    expect(html).toContain("Beta, Bernd");
    expect(html).not.toContain("Gamma, Gerd");
    expect(html).toContain("prizeListReport.finalRanking");
  });

  test("last stage not decided: the current score stage's table, marked preliminary", async () => {
    const { html, calls } = await render(buildFixture("SWISS", "pipeline"), { type: "prize-list" });
    expect(standingsCalls(calls)).toEqual([`calculateStandings("t1", 3, ${S1_SCOPE})`]);
    expect(html).toContain("Zwischenrunde");
    expect(html).toContain("prizeListReport.preliminary");
    expect(html).toContain("Finale");
  });
});

describe("standings-type reports of a single-stage tournament are unchanged", () => {
  test.each(["standings", "standings-2col", "prize-list"])("%s: no stage query", async (type) => {
    const { calls } = await render(buildFixture("SWISS"), { type });
    expect(calls.some((c) => c.startsWith("db.stage."))).toBe(false);
    expect(calls.some((c) => c.startsWith("calculateStandings("))).toBe(true);
  });
});
