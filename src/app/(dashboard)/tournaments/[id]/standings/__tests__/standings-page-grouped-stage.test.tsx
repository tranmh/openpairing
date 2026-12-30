// src/app/(dashboard)/tournaments/[id]/standings/__tests__/standings-page-grouped-stage.test.tsx
import { describe, test, expect, vi } from "vitest";

/**
 * The arbiter's standings page of a GROUPED round-robin stage (open issues
 * A12, review finding 1): one table per StageGroup, in StageGroup.index order,
 * each under a heading with the group's name that names its table, ranked
 * within the group — the groups `GET /standings?stageId=` and the public page
 * rank (scoped to the group's entrants on the stage's rounds).
 *
 * Fixture: src/test/report-page-harness.tsx "groups" (GROUPS_TO_KO in its
 * group phase; groups stored B before A).
 */
vi.mock("@/lib/db", async () => ({
  db: (await import("@/test/report-page-harness")).fakeDb,
}));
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
  usePathname: () => "/tournaments/t1/standings",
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
vi.mock("@/lib/wam/wam-calculator", async () => ({
  calculateWamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateWamStandings,
}));
vi.mock("@/lib/knockout/ko-calculator", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    calculateKoStandings: fakeCalculators.calculateKoStandings,
    calculateTeamKoStandings: fakeCalculators.calculateTeamKoStandings,
  };
});
vi.mock("@/components/tournament/tournament-hero", async () => ({
  TournamentHero: (await import("@/test/report-page-harness")).propsStub("tournament-hero"),
}));

import StandingsPage from "../page";
import { buildFixture, harness, loadFixture, renderPage, type Fixture } from "@/test/report-page-harness";

async function render(fixture: Fixture, search: { round?: string; category?: string } = {}) {
  loadFixture(fixture);
  const element = await StandingsPage({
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

/** Group sections: heading text, whether it names the table, and the names inside. */
function groups(html: string, names: string[]) {
  return html
    .split('data-testid="standings-group"')
    .slice(1)
    .map((chunk) => {
      const heading = /<h3[^>]*id="([^"]+)"[^>]*>([^<]+)<\/h3>/.exec(chunk);
      const table = /<table[^>]*aria-labelledby="([^"]+)"/.exec(chunk);
      return {
        heading: heading?.[2],
        named: Boolean(heading) && heading?.[1] === table?.[1],
        names: names.filter((n) => chunk.includes(n)),
      };
    });
}

const PLAYERS = ["Alpha, Anna", "Beta, Bernd", "Gamma, Gerd", "Delta, Dora", "Epsilon, Emil", "Zeta, Zoe"];
const TEAMS = ["SK Nord", "SV Ost", "TSV Sued", "SC West"];
const calledWith = (calls: string[], fn: string) => calls.filter((c) => c.startsWith(`${fn}(`));

describe("dashboard standings of a grouped stage", () => {
  test("individual: one table per group, the group's players, scoped per group", async () => {
    const { html, calls } = await render(buildFixture("ROUND_ROBIN", "groups"));
    expect(calledWith(calls, "calculateStandings")).toEqual([
      `calculateStandings("t1", 2, ${A})`,
      `calculateStandings("t1", 2, ${B})`,
    ]);
    expect(groups(html, PLAYERS)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Alpha, Anna", "Gamma, Gerd", "Epsilon, Emil"] },
      { heading: "Gruppe B", named: true, names: ["Beta, Bernd", "Delta, Dora", "Zeta, Zoe"] },
    ]);
  });

  test("team (RR_TEAM): one table per group", async () => {
    const { html, calls } = await render(buildFixture("RR_TEAM", "groups"));
    expect(calledWith(calls, "calculateTeamStandings")).toEqual([
      `calculateTeamStandings("t1", 2, ${TA})`,
      `calculateTeamStandings("t1", 2, ${TB})`,
    ]);
    expect(groups(html, TEAMS).map(({ heading, named }) => ({ heading, named }))).toEqual([
      { heading: "Gruppe A", named: true },
      { heading: "Gruppe B", named: true },
    ]);
  });

  test("an earlier round: each group as of that round", async () => {
    const { calls } = await render(buildFixture("ROUND_ROBIN", "groups"), { round: "1" });
    expect(calledWith(calls, "calculateStandings")).toEqual([
      `calculateStandings("t1", 1, ${A})`,
      `calculateStandings("t1", 1, ${B})`,
    ]);
  });
});

describe("dashboard standings of a single-stage grouped round robin (review finding 2)", () => {
  test.each([
    ["ROUND_ROBIN", "calculateStandings", A, B],
    ["RR_TEAM", "calculateTeamStandings", TA, TB],
  ] as const)("%s: one table per group, no first-stage note", async (type, fn, a, b) => {
    const { html, calls } = await render(buildFixture(type, "groups-single"));
    expect(calledWith(calls, fn)).toEqual([`${fn}("t1", 2, ${a})`, `${fn}("t1", 2, ${b})`]);
    expect(groups(html, []).map((g) => g.heading)).toEqual(["Gruppe A", "Gruppe B"]);
    expect(html).not.toContain('data-testid="standings-first-stage-only"');
  });
});
