// src/app/(dashboard)/tournaments/[id]/standings/__tests__/standings-page-characterization.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";
import { isKnockoutTournament } from "@/lib/tournament-types";

/**
 * Characterization of the DASHBOARD standings page before the standings dispatch
 * and the category filter move into shared loaders
 * (docs/plans/maintainability-refactoring.md, Issue 3, steps C0/C2/C3).
 * Test-only: pins what the page renders today.
 *
 * Rendered for real with `prerender` against the fake db + deterministic
 * calculators of `src/test/report-page-harness.tsx` (TournamentHero stubbed to a
 * props dump). Per case: sha256 of the markup + the ordered db/calculator call
 * log. Full markup per tournament type (and for the category-filtered table) is
 * kept as file snapshots.
 *
 * Matrix: 7 tournament types × {no round, ?round=1} × {no category, ?category=
 * c-u18 (AGE), ?category=c-w2000 (RATING + gender F), ?category=unknown}, plus no
 * completed round and a multi-stage pipeline (first stage only).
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
vi.mock("@/lib/tiebreak/team-calculator", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  // Looked up per call: the struck-matches case below swaps it for one render.
  return { calculateTeamStandings: (...args: unknown[]) => fakeCalculators.calculateTeamStandings(...args) };
});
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

type Search = { round?: string; category?: string };

async function render(fixture: Fixture, search: Search) {
  loadFixture(fixture);
  const element = await StandingsPage({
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

  test("full markup (no round, no category)", async () => {
    const { html } = await render(buildFixture(tournamentType), {});
    await expect(pretty(html)).toMatchFileSnapshot(
      `./__snapshots__/standings-page/${tournamentType}.html`,
    );
  });
});

test.each(TOURNAMENT_TYPES.filter(isKnockoutTournament))("%s has no table: the page leads to the pairings", async (type) => {
  await expect(render(buildFixture(type), {})).rejects.toThrow("NEXT_REDIRECT /tournaments/t1/pairings");
});

test("full markup: SWISS filtered by the AGE category", async () => {
  const { html } = await render(buildFixture("SWISS"), { category: "c-u18" });
  await expect(pretty(html)).toMatchFileSnapshot(
    "./__snapshots__/standings-page/SWISS.category-c-u18.html",
  );
});

// Phase 3 (docs/plans/arbiter-flexibility.md): a pipeline — e.g. a knockout stage a
// conversion appended — shows the first stage's score table: its rounds only, so the
// bracket's games never fold into the qualifier's tiebreaks.
describe("multi-stage pipeline (the dashboard standings page shows the first stage)", () => {
  test.each([undefined, "3"])("round=%s", async (round) => {
    expect(
      await pin(buildFixture("SWISS", "pipeline"), round ? { round } : {}),
    ).toMatchSnapshot();
  });
});

// Final review: the board performance leaves out the matches the table strikes
// (`struckTeamIds` of the team table) — every match struck: no board row.
test("RR_TEAM: struck matches are no board performance", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  const fixture = buildFixture("RR_TEAM");
  const plain = await render(fixture, {});
  const original = fakeCalculators.calculateTeamStandings;
  const teamIds = fixture.teams.map((t) => t.id);
  fakeCalculators.calculateTeamStandings = async (...args: unknown[]) => ({ ...(await original(...args)), struckTeamIds: teamIds });
  try {
    const struck = await render(fixture, {});
    // The player rows below the "board performance" heading (a board's header row has another class).
    const boardRows = (html: string) => (html.split(/<h2[^>]*>/).at(-1) ?? "").match(/<tr class="border-b">/g)?.length ?? 0;
    expect(boardRows(plain.html)).toBeGreaterThan(0);
    expect(boardRows(struck.html)).toBe(0);
  } finally {
    fakeCalculators.calculateTeamStandings = original;
  }
});
