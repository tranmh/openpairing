// src/app/public/tournaments/[slugOrId]/__tests__/stage-tab-links.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

/**
 * The links of the public stage tab strip and category chips (M4 + M8), on the
 * rendered pages of a multi-stage pipeline:
 *
 * - standings: a stage tab carries `?view=description` and the category the
 *   visitor is reading over to the new stage (so the tabs are built after the
 *   category is resolved: an unknown category is dropped), never the round; a
 *   category chip keeps the selected stage.
 * - pairings: a stage tab carries nothing but the stage (round numbers are
 *   pipeline-global).
 * - crosstable: a stage tab keeps the `?view=progress` toggle.
 *
 * Rendered for real with `prerender` against the fake db + deterministic
 * calculators of `src/test/report-page-harness.tsx`, the same set-up as the
 * public standings / crosstable characterization tests.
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
vi.mock("@/lib/reports/progress-data", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    loadProgressTable: fakeCalculators.loadProgressTable,
    loadTeamProgressTable: fakeCalculators.loadTeamProgressTable,
  };
});
vi.mock("@/lib/public/chrome-data", async () => ({
  loadChromeData: (await import("@/test/report-page-harness")).fakeCalculators.loadChromeData,
}));
vi.mock("@/components/public/public-tournament-chrome", async () => ({
  PublicTournamentChrome: (await import("@/test/report-page-harness")).propsStub("public-chrome"),
}));

import PublicStandingsPage from "../page";
import PublicPairingsPage from "../pairings/page";
import PublicCrosstablePage from "../crosstable/page";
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

const BASE = "/public/tournaments/char-open";
type Search = Record<string, string>;
type Page = (props: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<Search>;
}) => Promise<React.ReactNode>;

async function render(page: Page, search: Search) {
  loadFixture(buildFixture("SWISS", "pipeline"));
  return renderPage(
    await page({ params: Promise.resolve({ slugOrId: "char-open" }), searchParams: Promise.resolve(search) }),
  );
}

/** The link targets inside the `<nav data-testid="…">` of the markup (every such nav). */
function navHrefs(html: string, testId: string): string[] {
  const navs = [...html.matchAll(/<nav\b[^>]*>[\s\S]*?<\/nav>/g)]
    .map((m) => m[0])
    .filter((nav) => nav.slice(0, nav.indexOf(">")).includes(`data-testid="${testId}"`));
  expect(navs.length, `no <nav data-testid="${testId}">`).toBeGreaterThan(0);
  return navs.flatMap((nav) => [...nav.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&")));
}

describe("standings page: stage tabs carry view and category, never the round", () => {
  test("?stage=s1&category=c-u18&round=3: every tab keeps the category", async () => {
    const html = await render(PublicStandingsPage as Page, { stage: "s1", category: "c-u18", round: "3" });
    expect(navHrefs(html, "stage-standings-tabs")).toEqual([
      `${BASE}?stage=s0&category=c-u18`,
      `${BASE}?stage=s1&category=c-u18`,
      `${BASE}?stage=s2&category=c-u18`,
    ]);
  });

  test("?view=description&category=c-u18: the tabs keep both", async () => {
    const html = await render(PublicStandingsPage as Page, { view: "description", category: "c-u18" });
    expect(navHrefs(html, "stage-standings-tabs")).toEqual([
      `${BASE}?stage=s0&view=description&category=c-u18`,
      `${BASE}?stage=s1&view=description&category=c-u18`,
      `${BASE}?stage=s2&view=description&category=c-u18`,
    ]);
  });

  test("an unknown category is resolved away before the tabs are built", async () => {
    const html = await render(PublicStandingsPage as Page, { stage: "s1", category: "nope" });
    expect(navHrefs(html, "stage-standings-tabs")).toEqual([
      `${BASE}?stage=s0`,
      `${BASE}?stage=s1`,
      `${BASE}?stage=s2`,
    ]);
  });

  test("the category chips (overall included) keep the selected stage", async () => {
    const html = await render(PublicStandingsPage as Page, { stage: "s1", round: "3" });
    expect(navHrefs(html, "category-selector")).toEqual([
      `${BASE}?round=3&stage=s1`,
      `${BASE}?round=3&category=c-w2000&stage=s1`,
      `${BASE}?round=3&category=c-u18&stage=s1`,
    ]);
  });
});

describe("pairings page: stage tabs carry only the stage", () => {
  test("?stage=s1&round=3", async () => {
    const path = `${BASE}/pairings`;
    const html = await render(PublicPairingsPage as Page, { stage: "s1", round: "3" });
    expect([...new Set(navHrefs(html, "stage-pairings-tabs"))]).toEqual([
      `${path}?stage=s0`,
      `${path}?stage=s1`,
      `${path}?stage=s2`,
    ]);
  });
});

describe("crosstable page: stage tabs keep the progress toggle", () => {
  const path = `${BASE}/crosstable`;

  test("?view=progress", async () => {
    const html = await render(PublicCrosstablePage as Page, { stage: "s1", view: "progress" });
    expect(navHrefs(html, "stage-crosstable-tabs")).toEqual([
      `${path}?stage=s0&view=progress`,
      `${path}?stage=s1&view=progress`,
      `${path}?stage=s2&view=progress`,
    ]);
  });

  test("without it", async () => {
    const html = await render(PublicCrosstablePage as Page, { stage: "s1" });
    expect(navHrefs(html, "stage-crosstable-tabs")).toEqual([
      `${path}?stage=s0`,
      `${path}?stage=s1`,
      `${path}?stage=s2`,
    ]);
  });
});
