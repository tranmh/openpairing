// src/app/public/tournaments/[slugOrId]/__tests__/public-standings-characterization.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";
import { isKnockoutTournament } from "@/lib/tournament-types";

/**
 * Characterization of the PUBLIC standings page (the public tournament landing)
 * before the standings dispatch and the category filter move into shared loaders
 * (docs/plans/maintainability-refactoring.md, Issue 3, steps C0/C2/C3).
 * Test-only: pins what the page renders today, oddities included.
 *
 * Rendered for real with `prerender` against the fake db + deterministic
 * calculators of `src/test/report-page-harness.tsx`. `loadChromeData` and the
 * chrome component are stubbed (the chrome is outside this characterization); the
 * stage read model (`loadPublicStagePipeline`) runs for real on the fake db.
 *
 * Matrix: 7 tournament types × {no round, ?round=1} × {no category, AGE, RATING+F,
 * unknown}, the empty state, `?view=description` without a description, and a
 * multi-stage pipeline (default / each stage / scoped stage / final tab).
 */

vi.mock("@/components/survey/survey-card", () => ({ SurveyCard: () => null }));
vi.mock("@/lib/db", async () => ({
  db: (await import("@/test/report-page-harness")).fakeDb,
}));
// The registration has its own tests.
vi.mock("@/components/public/registration-section", () => ({ RegistrationSection: () => null }));
vi.mock("@/components/public/public-bracket-section", () => ({ PublicBracketSection: () => <p>the bracket</p> }));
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

type Search = { round?: string; view?: string; category?: string; stage?: string };

async function render(fixture: Fixture, search: Search) {
  loadFixture(fixture);
  const element = await PublicStandingsPage({
    params: Promise.resolve({ slugOrId: "char-open" }),
    searchParams: Promise.resolve(search),
  });
  const html = await renderPage(element);
  return { html, calls: [...harness.calls] };
}

async function pin(fixture: Fixture, search: Search) {
  const { html, calls } = await render(fixture, search);
  return { sha256: sha256(html), bytes: html.length, calls };
}

const ROUNDS: (string | undefined)[] = [undefined, "1"];
const CATEGORIES: (string | undefined)[] = [undefined, "c-u18", "c-w2000", "unknown"];

describe.each(TOURNAMENT_TYPES.filter((t) => !isKnockoutTournament(t)))("%s", (tournamentType) => {
  for (const round of ROUNDS) {
    for (const category of CATEGORIES) {
      test(`round=${round ?? "-"} category=${category ?? "-"}`, async () => {
        const search: Search = {
          ...(round ? { round } : {}),
          ...(category ? { category } : {}),
        };
        expect(await pin(buildFixture(tournamentType), search)).toMatchSnapshot();
      });
    }
  }

  test("no completed round: empty state", async () => {
    const fixture = buildFixture(tournamentType);
    for (const r of fixture.rounds) r.status = "PAIRED";
    expect(await pin(fixture, {})).toMatchSnapshot();
  });

  test("?view=description without a description falls back to standings", async () => {
    const withView = await pin(buildFixture(tournamentType), { view: "description" });
    const plain = await pin(buildFixture(tournamentType), {});
    expect(withView.sha256 === plain.sha256).toMatchSnapshot();
    expect(withView).toMatchSnapshot();
  });

  test("full markup (no round, no category)", async () => {
    const { html } = await render(buildFixture(tournamentType), {});
    await expect(pretty(html)).toMatchFileSnapshot(
      `./__snapshots__/public-standings/${tournamentType}.html`,
    );
  });
});

test.each(TOURNAMENT_TYPES.filter(isKnockoutTournament))("%s: the address shows the bracket, no table", async (type) => {
  const { html } = await render(buildFixture(type), {});
  expect(html).toContain("the bracket");
  expect(html).not.toContain("<table");
});

test("full markup: SWISS filtered by the AGE category", async () => {
  const { html } = await render(buildFixture("SWISS"), { category: "c-u18" });
  await expect(pretty(html)).toMatchFileSnapshot(
    "./__snapshots__/public-standings/SWISS.category-c-u18.html",
  );
});

describe("multi-stage pipeline", () => {
  const cases: [string, Search][] = [
    ["default (active bracket stage)", {}],
    ["?stage=s0 (index 0, unscoped)", { stage: "s0" }],
    ["?stage=s1 (index 1, scoped roster)", { stage: "s1" }],
    ["?stage=s1&round=3", { stage: "s1", round: "3" }],
    ["?stage=s1&category=c-u18", { stage: "s1", category: "c-u18" }],
    ["?stage=s2 (bracket)", { stage: "s2" }],
    ["?stage=final before the Endstand exists", { stage: "final" }],
    ["?stage=unknown", { stage: "unknown" }],
  ];
  test.each(cases)("%s", async (_label, search) => {
    expect(await pin(buildFixture("SWISS", "pipeline"), search)).toMatchSnapshot();
  });

  test.each([
    ["default", {}],
    ["?stage=final", { stage: "final" }],
  ] as [string, Search][])("completed pipeline: %s", async (_label, search) => {
    expect(await pin(buildFixture("SWISS", "pipeline-final"), search)).toMatchSnapshot();
  });

  test("full markup: ?stage=s1", async () => {
    const { html } = await render(buildFixture("SWISS", "pipeline"), { stage: "s1" });
    await expect(pretty(html)).toMatchFileSnapshot(
      "./__snapshots__/public-standings/pipeline.stage-s1.html",
    );
  });
});
