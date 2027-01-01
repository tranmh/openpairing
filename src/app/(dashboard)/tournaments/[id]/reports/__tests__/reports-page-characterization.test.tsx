// src/app/(dashboard)/tournaments/[id]/reports/__tests__/reports-page-characterization.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

/**
 * Characterization of the dashboard reports page (HTML print views) before its
 * sub-views move into a registry (docs/plans/maintainability-refactoring.md,
 * Issue 3, steps C0/C5). Test-only: it pins what the page renders TODAY,
 * oddities included, so the move can be proven output-identical.
 *
 * The page default export is awaited and rendered for real with `prerender`
 * (react-dom/static awaits the nested async sub-views) against the in-memory
 * fake db and the deterministic calculator stand-ins of
 * `src/test/report-page-harness.tsx`. Page chrome (TournamentHero,
 * ReportToolbar) is stubbed to a JSON dump of its props.
 *
 * Per case the snapshot holds a sha256 of the static markup plus the ordered
 * list of db queries (model.method(where) #hash-of-full-args) and calculator
 * calls (full arguments). Full markup is kept as file snapshots for one
 * representative tournament type per report type (SWISS; RR_TEAM for the
 * team-only match protocols).
 *
 * Matrix: 19 report types × 7 tournament types × {single, bulk `type[:round]`},
 * plus an all-reports bulk per type, bulk round-specific entries WITHOUT a round,
 * single with an explicit/missing round, and a multi-stage pipeline.
 */

// The league regulation option (struck matches) is off in these fixtures.
vi.mock("@/lib/tiebreak/struck-teams", () => ({ loadStruckTeamIds: vi.fn(async () => new Set<string>()) }));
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
// A WAM's group tables (final review, finding 2: the reports print a WAM
// with group labels one table per group, from the WAM calculator).
vi.mock("@/lib/wam/wam-calculator", async () => ({
  calculateWamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateWamStandings,
}));
vi.mock("@/lib/reports/progress-data", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    loadProgressTable: fakeCalculators.loadProgressTable,
    loadTeamProgressTable: fakeCalculators.loadTeamProgressTable,
  };
});
vi.mock("@/components/tournament/tournament-hero", async () => ({
  TournamentHero: (await import("@/test/report-page-harness")).propsStub("tournament-hero"),
}));
vi.mock("@/components/reports/report-toolbar", async () => ({
  ReportToolbar: (await import("@/test/report-page-harness")).propsStub("report-toolbar"),
}));

import ReportsPage from "../page";
import { REPORT_TYPES } from "@/lib/reports/format";
import {
  TOURNAMENT_TYPES,
  buildFixture,
  harness,
  pinLocaleDates,
  pretty,
  renderPage,
  sha256,
  loadFixture,
  type Fixture,
} from "@/test/report-page-harness";

let unpinDates: () => void;
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));
  unpinDates = pinLocaleDates();
});
afterAll(() => {
  unpinDates();
  vi.useRealTimers();
});

type Search = { type?: string; round?: string; bulk?: string; reports?: string };

async function render(fixture: Fixture, search: Search) {
  loadFixture(fixture);
  const element = await ReportsPage({
    params: Promise.resolve({ id: "t1" }),
    searchParams: Promise.resolve(search),
  });
  const html = await renderPage(element);
  return { html, calls: [...harness.calls] };
}

async function pin(fixture: Fixture, search: Search) {
  const { html, calls } = await render(fixture, search);
  return { sha256: sha256(html), bytes: html.length, calls };
}

const REPORT_KEYS = REPORT_TYPES.map((r) => r.key);
const ROUND_SPECIFIC = new Set<string>(REPORT_TYPES.filter((r) => r.roundSpecific).map((r) => r.key));
const bulkEntry = (key: string, round = 2) => (ROUND_SPECIFIC.has(key) ? `${key}:${round}` : key);

describe.each(TOURNAMENT_TYPES)("%s", (tournamentType) => {
  test.each(REPORT_KEYS)("single ?type=%s", async (key) => {
    expect(await pin(buildFixture(tournamentType), { type: key })).toMatchSnapshot();
  });

  test.each(REPORT_KEYS)("bulk ?reports=%s[:2]", async (key) => {
    expect(
      await pin(buildFixture(tournamentType), { bulk: "true", reports: bulkEntry(key) }),
    ).toMatchSnapshot();
  });

  test("bulk with every report type in REPORT_TYPES order", async () => {
    expect(
      await pin(buildFixture(tournamentType), {
        bulk: "true",
        reports: REPORT_KEYS.map((k) => bulkEntry(k)).join(","),
      }),
    ).toMatchSnapshot();
  });

  test("no ?type= defaults to the starting-rank list", async () => {
    const implicit = await pin(buildFixture(tournamentType), {});
    const explicit = await pin(buildFixture(tournamentType), { type: "starting-rank" });
    expect(implicit).toEqual(explicit);
  });
});

describe("round selection", () => {
  test.each(["SWISS", "RR_TEAM"] as const)(
    "%s: explicit ?round=1 vs a round that does not exist (?round=9)",
    async (tournamentType) => {
      const out: Record<string, unknown> = {};
      for (const key of ["pairings", "results", "standings", "standings-2col", "game-protocols", "match-protocols"]) {
        out[`${key}@1`] = await pin(buildFixture(tournamentType), { type: key, round: "1" });
        out[`${key}@9`] = await pin(buildFixture(tournamentType), { type: key, round: "9" });
      }
      expect(out).toMatchSnapshot();
    },
  );

  test.each(["SWISS", "RR_TEAM"] as const)(
    "%s: bulk round-specific entries WITHOUT a round render only an empty page-break wrapper (Excel bulk defaults standings to the last completed round)",
    async (tournamentType) => {
      const empty = await pin(buildFixture(tournamentType), { bulk: "true", reports: "starting-rank" });
      const out: Record<string, unknown> = {};
      for (const key of ROUND_SPECIFIC) {
        const r = await pin(buildFixture(tournamentType), {
          bulk: "true",
          reports: `starting-rank,${key}`,
        });
        out[key] = { ...r, sameAsStartingRankAlone: r.sha256 === empty.sha256 };
      }
      expect(out).toMatchSnapshot();
    },
  );

  test("SWISS: bulk entry for a round that does not exist", async () => {
    expect(
      await pin(buildFixture("SWISS"), {
        bulk: "true",
        reports: "pairings:9,results:9,standings:9,standings-2col:9,game-protocols:9",
      }),
    ).toMatchSnapshot();
  });
});

// Phase 3 (docs/plans/arbiter-flexibility.md): the crosstable and progress reports
// print one table per score stage (src/lib/reports/stage-scopes.ts), so a bracket's
// games never fold into the qualifier's matrix; standings, standings 2-col and
// the prize list read the first stage's table (as the dashboard standings page);
// the other reports are not stage-aware (reports-pipeline-stage-scope.test.tsx
// pins the scoping).
describe("multi-stage pipeline (crosstable / progress per score stage, standings the first stage, prize list the final ranking or the current stage)", () => {
  test.each(["standings", "standings-2col", "crosstable", "progress", "pairings", "prize-list"])(
    "single ?type=%s",
    async (key) => {
      expect(await pin(buildFixture("SWISS", "pipeline"), { type: key })).toMatchSnapshot();
    },
  );

  test("bulk standings:3, crosstable, progress", async () => {
    expect(
      await pin(buildFixture("SWISS", "pipeline"), {
        bulk: "true",
        reports: "standings:3,crosstable,progress",
      }),
    ).toMatchSnapshot();
  });
});

describe("full markup, one representative tournament type per report type", () => {
  test.each(REPORT_KEYS)("%s", async (key) => {
    const tournamentType = key === "match-protocols" ? "RR_TEAM" : "SWISS";
    const { html } = await render(buildFixture(tournamentType), { type: key });
    await expect(pretty(html)).toMatchFileSnapshot(
      `./__snapshots__/reports-page/${tournamentType}.${key}.html`,
    );
  });
});
