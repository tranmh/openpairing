// src/app/public/tournaments/[slugOrId]/__tests__/public-standings-grouped-category.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

/**
 * The public standings page of a GROUPED round-robin stage with ?category=
 * (review finding 5 of A12): each group table keeps the rows of the selected
 * category, re-ranked within the group, as the ungrouped table does; a group
 * with no member of the category is left out. Fixture: the harness'
 * GROUPS_TO_KO group phase (gA: Anna, Gerd, Emil; gB: Bernd, Dora, Zoe).
 * Damen U2000: Dora and Zoe — gB only (Dora ranks 2nd in gB unfiltered, 1st
 * filtered). The harness' "U18" is AGE with maxValue 18, a birth year: every
 * entrant fits it.
 */

vi.mock("@/components/survey/survey-card", () => ({ SurveyCard: () => null }));
vi.mock("@/lib/db", async () => ({
  db: (await import("@/test/report-page-harness")).fakeDb,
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
  usePathname: () => "/public/tournaments/char-open",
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
vi.mock("@/lib/stages/standings", async () => ({
  loadStageStandings: (await import("@/test/report-page-harness")).fakeCalculators.loadStageStandings,
}));
vi.mock("@/lib/stages/final-ranking", async () => ({
  loadFinalRanking: (await import("@/test/report-page-harness")).fakeCalculators.loadFinalRanking,
}));
vi.mock("@/lib/public/chrome-data", async () => ({
  loadChromeData: (await import("@/test/report-page-harness")).fakeCalculators.loadChromeData,
}));
vi.mock("@/components/public/public-tournament-chrome", async () => ({
  PublicTournamentChrome: (await import("@/test/report-page-harness")).propsStub("public-chrome"),
}));

import PublicStandingsPage from "../page";
import { buildFixture, loadFixture, pinLocaleDates, renderPage } from "@/test/report-page-harness";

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

const NAMES = ["Alpha, Anna", "Beta, Bernd", "Gamma, Gerd", "Delta, Dora", "Epsilon, Emil", "Zeta, Zoe"];

async function groupTables(search: { category?: string }) {
  loadFixture(buildFixture("ROUND_ROBIN", "groups"));
  const html = await renderPage(
    await PublicStandingsPage({
      params: Promise.resolve({ slugOrId: "char-open" }),
      searchParams: Promise.resolve(search),
    }),
  );
  // One block per group: its h3, then the rows (rank, name) of its table.
  return html
    .split('<h3 class="bg-h3"')
    .slice(1)
    .map((chunk) => {
      const heading = />([^<]+)<\/h3>/.exec(chunk)?.[1];
      const rows = [...chunk.matchAll(/<span class="rank">(\d+)<\/span>[\s\S]*?<a [^>]*>([^<]+)<\/a>/g)]
        .map((m) => [Number(m[1]), m[2]])
        .filter(([, name]) => NAMES.includes(name as string));
      return { heading, rows };
    });
}

describe("public standings of a grouped stage with ?category=", () => {
  test("no category: every entrant of each group", async () => {
    const tables = await groupTables({});
    expect(tables.map((t) => [t.heading, t.rows.length])).toEqual([
      ["Gruppe A", 3],
      ["Gruppe B", 3],
    ]);
  });

  test("a category every entrant fits: every group whole", async () => {
    const tables = await groupTables({ category: "c-u18" });
    expect(tables.map((t) => [t.heading, t.rows.length])).toEqual([
      ["Gruppe A", 3],
      ["Gruppe B", 3],
    ]);
  });

  test("the rows of the category, re-ranked within the group; a group without a member is left out", async () => {
    expect(await groupTables({ category: "c-w2000" })).toEqual([
      { heading: "Gruppe B", rows: [[1, "Delta, Dora"], [2, "Zeta, Zoe"]] },
    ]);
  });

  test("an unknown category leaves every group whole", async () => {
    const tables = await groupTables({ category: "unknown" });
    expect(tables.map((t) => [t.heading, t.rows.length])).toEqual([
      ["Gruppe A", 3],
      ["Gruppe B", 3],
    ]);
  });
});
