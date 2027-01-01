// src/app/public/tournaments/[slugOrId]/crosstable/__tests__/public-crosstable-characterization.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

/**
 * Characterization of the PUBLIC crosstable / progress page before the crosstable
 * loading sequence moves into a shared loader
 * (docs/plans/maintainability-refactoring.md, Issue 3, steps C0/C4).
 * Test-only: pins what the page renders today, oddities included.
 *
 * Rendered for real with `prerender` against the fake db + deterministic
 * calculators of `src/test/report-page-harness.tsx`; `loadChromeData` and the
 * chrome component are stubbed, `loadPublicStagePipeline` runs on the fake db.
 *
 * Matrix: 7 tournament types × {crosstable, ?view=progress}, the empty state, and
 * a multi-stage pipeline (default bracket stage, each stage, progress on a scoped
 * stage).
 */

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
  usePathname: () => "/public/tournaments/char-open/crosstable",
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
vi.mock("@/lib/wam/wam-calculator", async () => ({
  calculateWamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateWamStandings,
}));
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateStandings,
}));
// Struck matches (team leagues): no division option set here; the loader is
// its own module (its query is not part of this page's characterization).
vi.mock("@/lib/tiebreak/struck-teams", () => ({ loadStruckTeamIds: vi.fn(async () => new Set<string>()) }));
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
vi.mock("@/lib/public/chrome-data", async () => ({
  loadChromeData: (await import("@/test/report-page-harness")).fakeCalculators.loadChromeData,
}));
vi.mock("@/components/public/public-tournament-chrome", async () => ({
  PublicTournamentChrome: (await import("@/test/report-page-harness")).propsStub("public-chrome"),
}));

import PublicCrosstablePage from "../page";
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

type Search = { stage?: string; view?: string };

async function render(fixture: Fixture, search: Search) {
  loadFixture(fixture);
  const element = await PublicCrosstablePage({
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

describe.each(TOURNAMENT_TYPES)("%s", (tournamentType) => {
  test("crosstable", async () => {
    expect(await pin(buildFixture(tournamentType), {})).toMatchSnapshot();
  });

  test("?view=progress", async () => {
    expect(await pin(buildFixture(tournamentType), { view: "progress" })).toMatchSnapshot();
  });

  test("no completed round: empty state", async () => {
    const fixture = buildFixture(tournamentType);
    for (const r of fixture.rounds) r.status = "PAIRED";
    expect(await pin(fixture, {})).toMatchSnapshot();
  });

  test("full markup: crosstable", async () => {
    const { html } = await render(buildFixture(tournamentType), {});
    await expect(pretty(html)).toMatchFileSnapshot(
      `./__snapshots__/public-crosstable/${tournamentType}.crosstable.html`,
    );
  });

  test("full markup: progress", async () => {
    const { html } = await render(buildFixture(tournamentType), { view: "progress" });
    await expect(pretty(html)).toMatchFileSnapshot(
      `./__snapshots__/public-crosstable/${tournamentType}.progress.html`,
    );
  });
});

describe("multi-stage pipeline", () => {
  const cases: [string, Search][] = [
    ["default (active bracket stage)", {}],
    ["?stage=s0 (index 0, unscoped)", { stage: "s0" }],
    ["?stage=s1 (index 1, scoped roster)", { stage: "s1" }],
    ["?stage=s1&view=progress", { stage: "s1", view: "progress" }],
    ["?stage=s2 (bracket)", { stage: "s2" }],
    ["?stage=s2&view=progress (bracket)", { stage: "s2", view: "progress" }],
    ["?stage=final is not a crosstable tab", { stage: "final" }],
  ];
  test.each(cases)("%s", async (_label, search) => {
    expect(await pin(buildFixture("SWISS", "pipeline"), search)).toMatchSnapshot();
  });

  test("full markup: ?stage=s1", async () => {
    const { html } = await render(buildFixture("SWISS", "pipeline"), { stage: "s1" });
    await expect(pretty(html)).toMatchFileSnapshot(
      "./__snapshots__/public-crosstable/pipeline.stage-s1.html",
    );
  });
});
