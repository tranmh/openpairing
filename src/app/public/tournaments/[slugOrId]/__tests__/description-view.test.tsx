import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The `?view=description` sub-view of the public standings page, driven
 * through the page (docs/plans/entropy-refactoring-round-2.md, Issue 5, step 0
 * — replaces the source-text tests `render-sanitize.test.ts` and the page half
 * of `src/components/public/__tests__/chrome-description-tab.test.tsx`, because
 * the page's stage-scope code is about to move).
 *
 *  - Every HTML description reaches the page through `sanitize()` at the render
 *    boundary (defense-in-depth: legacy rows, restored backups and direct
 *    Prisma writes bypass the write-side sanitizer) — on the empty-state branch
 *    (no completed round) and on the standings branch.
 *  - The chrome's tab row carries "description" for `?view=description`,
 *    "standings" otherwise; the separate StandingsSubTabs strip is gone.
 */

vi.mock("@/components/survey/survey-card", () => ({ SurveyCard: () => null }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
const loadChromeData = vi.fn();
vi.mock("@/lib/public/chrome-data", () => ({
  loadChromeData: (...a: unknown[]) => loadChromeData(...a),
}));

import type { ReactElement } from "react";
import { db } from "@/lib/db";
import { findAll, type Element } from "@/test/element-tree";
import { findElement, rendered, runPage } from "@/test/server-page";
import { sanitize } from "@/lib/description/sanitize";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import PublicStandingsPage from "../page";

type Stub = Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const stub = db as unknown as Stub;

const HOSTILE = '<p>Welcome</p><img src="x" onerror="alert(1)"><script>alert(2)</script>';

function tournament(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    type: "SWISS",
    rounds: 5,
    sortingDisplay: "NATIONAL_RATING",
    descriptionDe: null,
    descriptionEn: HOSTILE,
    organizer: null,
    chiefArbiter: null,
    director: null,
    federation: null,
    location: null,
    timeControl: null,
    timeControlType: "STANDARD",
    ratedFide: false,
    ratedNational: false,
    remarks: null,
    ...over,
  };
}

async function page(search: { view?: string }, over: Record<string, unknown> = {}) {
  loadChromeData.mockResolvedValue({
    tournament: tournament(over),
    basePath: "/public/tournaments/t1",
    currentRound: null,
    roundsPlayed: 0,
    event: null,
    editHref: null,
    playerCount: 0,
    hasBroadcastGames: false,
  });
  return rendered(
    await runPage(() =>
      PublicStandingsPage({
        params: Promise.resolve({ slugOrId: "t1" }),
        searchParams: Promise.resolve(search),
      }),
    ),
  );
}

const byName = (name: string) => (el: Element) =>
  typeof el.type === "function" && el.type.name === name;

/** Call the page's (non-exported) TournamentDescription element and read its HTML. */
async function descriptionHtml(tree: unknown): Promise<string | null> {
  const [el] = findAll(tree, byName("TournamentDescription"));
  if (!el) return null;
  const section = (await (el.type as (p: unknown) => Promise<ReactElement | null>)(el.props)) as ReactElement<{
    dangerouslySetInnerHTML?: { __html: string };
  }> | null;
  return section?.props.dangerouslySetInnerHTML?.__html ?? null;
}

beforeEach(() => {
  vi.clearAllMocks();
  stub.round.findMany.mockResolvedValue([]);
});

describe("the description is sanitized at the render boundary", () => {
  it("empty-state branch (no completed round): sanitize(body), no script or handler", async () => {
    const html = await descriptionHtml(await page({ view: "description" }));
    expect(html).toBe(sanitize(HOSTILE));
    expect(html).toContain("<p>Welcome</p>");
    expect(html).not.toMatch(/onerror|<script/);
  });

  it("standings branch (a completed round): sanitize(body) as well", async () => {
    stub.round.findMany.mockResolvedValue([{ roundNumber: 1 }]);
    const html = await descriptionHtml(await page({ view: "description" }));
    expect(html).toBe(sanitize(HOSTILE));
    expect(html).not.toMatch(/onerror|<script/);
  });

  it("the German body is the fallback when the English one is empty", async () => {
    const html = await descriptionHtml(
      await page({ view: "description" }, { descriptionEn: "  ", descriptionDe: '<p>Hallo</p><script>x</script>' }),
    );
    expect(html).toBe(sanitize("<p>Hallo</p><script>x</script>"));
  });
});

describe("the chrome's active tab and the single nav strip", () => {
  it.each([
    [{ view: "description" }, "description"],
    [{}, "standings"],
    [{ view: "other" }, "standings"],
  ] as const)("search %j → activeTab %s", async (search, tab) => {
    const tree = await page(search);
    expect(findElement<{ activeTab: string }>(tree, PublicTournamentChrome).props.activeTab).toBe(tab);
  });

  it("no StandingsSubTabs element is rendered on any branch", async () => {
    expect(findAll(await page({ view: "description" }), byName("StandingsSubTabs"))).toEqual([]);
    stub.round.findMany.mockResolvedValue([{ roundNumber: 1 }]);
    expect(findAll(await page({}), byName("StandingsSubTabs"))).toEqual([]);
  });
});
