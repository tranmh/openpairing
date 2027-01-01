import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement, ReactNode } from "react";

/**
 * The root landing page (`src/app/page.tsx`) hands the shared loader
 * `loadPublicTournamentList` (`src/lib/landing/load-tournament-list.ts`) the
 * filter of the address and its result to `LandingExplorer`. We
 * call the page's default export directly (an async function, no jsdom
 * needed since we never render — the return value is just a plain React
 * element tree we can walk) with a mocked `@/lib/db` and inspect both the
 * Prisma call args and the mapped `initial` prop handed to `LandingExplorer`.
 */

const mockFindMany = vi.fn();
const mockCount = vi.fn();
const mockGroupBy = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      count: (...a: unknown[]) => mockCount(...a),
      groupBy: (...a: unknown[]) => mockGroupBy(...a),
    },
  },
}));

// Navbar transitively imports @/lib/auth (NextAuth setup) — stub it out the
// same way help/__tests__/locale-dispatch.test.tsx does, since we never
// render it and only need the module graph to resolve.
vi.mock("@/components/nav/navbar", () => ({
  Navbar: () => null,
}));

vi.mock("@/lib/landing/loaders", () => ({
  loadLandingStats: vi.fn(async () => ({ totalTournaments: 0 })),
  loadLandingActivity: vi.fn(async () => []),
  loadLandingHighlights: vi.fn(async () => []),
  loadLiveStandings: vi.fn(async () => []),
  loadTournamentTimeseries: vi.fn(async () => []),
}));

// What is live has its own tests (src/lib/public/__tests__/load-live.pglite.test.ts).
vi.mock("@/lib/public/load-live", () => ({ loadLiveTournamentIds: async () => new Set() }));

import { wholeStatusWhere } from "@/lib/main-tournament/where";
import HomePage from "../page";
import { LandingExplorer } from "@/components/landing/landing-explorer";

function findByType(node: unknown, type: unknown): ReactElement | undefined {
  if (!node || typeof node !== "object") return undefined;
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (el.type === type) return el;
  const children = el.props?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findByType(child, type);
      if (found) return found;
    }
    return undefined;
  }
  if (children) return findByType(children, type);
  return undefined;
}

async function renderHome(searchParams: Record<string, string | string[] | undefined> = {}) {
  const el = (await HomePage({
    searchParams: Promise.resolve(searchParams),
  })) as ReactElement;
  const explorer = findByType(el, LandingExplorer);
  expect(explorer, "LandingExplorer not found in the page's element tree").toBeDefined();
  return explorer!.props as { initial: Record<string, unknown> };
}

const emptyRow = {
  id: "t1",
  name: "Test Open",
  type: "SWISS",
  status: "IN_PROGRESS",
  location: "Berlin",
  latitude: null,
  longitude: null,
  dateFrom: null,
  dateTo: null,
  rounds: 7,
  publicSlug: "test-open",
  registrationOpen: true,
  registrationDeadline: null,
  timeControlType: "STANDARD",
  federation: "GER",
  organizer: "Club X",
  heroImageUrl: null,
  _count: { players: 42 },
  event: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
  mockGroupBy.mockResolvedValue([]);
});

describe("HomePage — loadTournaments where-building", () => {
  it("no filters ⇒ where restricted to published tournaments", async () => {
    await renderHome();
    const args = mockFindMany.mock.calls[0]![0]!;
    // The public home page only lists PUBLISHED tournaments (publishing-hub
    // visibility gate via PUBLISHED_TOURNAMENT_WHERE); with no user filters the
    // where clause is exactly that base restriction.
    expect(args.where).toEqual({ visibility: "PUBLISHED", isTestCopy: false, followUpOf: { is: null } });
  });

  it("q filter ⇒ case-insensitive OR across name/location/organizer", async () => {
    await renderHome({ q: "berlin" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.OR).toEqual([
      { name: { contains: "berlin", mode: "insensitive" } },
      { location: { contains: "berlin", mode: "insensitive" } },
      { organizer: { contains: "berlin", mode: "insensitive" } },
    ]);
  });

  it("type filter ⇒ where.type = { in: [...] }", async () => {
    await renderHome({ type: "SWISS,KNOCKOUT" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.type).toEqual({ in: ["SWISS", "KNOCKOUT"] });
  });

  it("status filter ⇒ where.status = { in: [...] }", async () => {
    await renderHome({ status: "COMPLETED" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.AND).toEqual(wholeStatusWhere(["COMPLETED"]));
  });

  it("invalid type/status tokens are dropped, not passed through raw (parseFilter's job, re-confirmed at the query boundary)", async () => {
    await renderHome({ type: "NOT_A_TYPE", status: "NOT_A_STATUS" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.type).toBeUndefined();
    expect(args.where.status).toBeUndefined();
  });
});

describe("HomePage — loadTournaments sort branches", () => {
  it("default (no sort param) ⇒ dateFrom desc, nulls last", async () => {
    await renderHome();
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toEqual({ dateFrom: { sort: "desc", nulls: "last" } });
  });

  it("sort=date_asc ⇒ dateFrom asc, nulls last", async () => {
    await renderHome({ sort: "date_asc" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toEqual({ dateFrom: { sort: "asc", nulls: "last" } });
  });

  it("sort=name_asc ⇒ name asc", async () => {
    await renderHome({ sort: "name_asc" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toEqual({ name: "asc" });
  });

  it("sort=size_desc ⇒ player count desc", async () => {
    await renderHome({ sort: "size_desc" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toEqual({ players: { _count: "desc" } });
  });

  it("sort=date_desc (explicit) ⇒ same as default", async () => {
    await renderHome({ sort: "date_desc" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toEqual({ dateFrom: { sort: "desc", nulls: "last" } });
  });

  it("an invalid sort value falls back to the default branch (parseFilter narrows to a SortKey first)", async () => {
    await renderHome({ sort: "not_a_sort" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toEqual({ dateFrom: { sort: "desc", nulls: "last" } });
  });
});

describe("HomePage — loadTournaments pagination", () => {
  it("page 1 (default) ⇒ skip 0", async () => {
    await renderHome();
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.skip).toBe(0);
  });

  it("page=3 ⇒ skip = 2 * PAGE_SIZE", async () => {
    await renderHome({ page: "3" });
    const args = mockFindMany.mock.calls[0]![0]!;
    const { PAGE_SIZE } = await import("@/lib/landing/explorer-state");
    expect(args.skip).toBe(2 * PAGE_SIZE);
    expect(args.take).toBe(PAGE_SIZE);
  });

  it("issues findMany, count, and both groupBy calls in parallel via Promise.all", async () => {
    let findManyResolved = false;
    let countStartedBeforeFindManyResolved = false;
    mockFindMany.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            findManyResolved = true;
            resolve([]);
          }, 10);
        }),
    );
    mockCount.mockImplementation(() => {
      if (!findManyResolved) countStartedBeforeFindManyResolved = true;
      return Promise.resolve(0);
    });
    await renderHome();
    expect(countStartedBeforeFindManyResolved).toBe(true);
  });
});

describe("HomePage — loadTournaments row mapping", () => {
  it("maps a full row into a PublicTournament, converting Date fields to ISO strings", async () => {
    const dateFrom = new Date("2026-08-01T00:00:00.000Z");
    const dateTo = new Date("2026-08-03T00:00:00.000Z");
    const registrationDeadline = new Date("2026-07-25T00:00:00.000Z");
    mockFindMany.mockResolvedValue([
      { ...emptyRow, dateFrom, dateTo, registrationDeadline },
    ]);
    mockCount.mockResolvedValue(1);
    const { initial } = await renderHome();
    const item = (initial.items as Array<Record<string, unknown>>)[0]!;
    expect(item.dateFrom).toBe(dateFrom.toISOString());
    expect(item.dateTo).toBe(dateTo.toISOString());
    expect(item.registrationDeadline).toBe(registrationDeadline.toISOString());
    expect(item.playerCount).toBe(42);
  });

  it("null date fields stay null rather than throwing on .toISOString()", async () => {
    mockFindMany.mockResolvedValue([emptyRow]);
    mockCount.mockResolvedValue(1);
    const { initial } = await renderHome();
    const item = (initial.items as Array<Record<string, unknown>>)[0]!;
    expect(item.dateFrom).toBeNull();
    expect(item.dateTo).toBeNull();
    expect(item.registrationDeadline).toBeNull();
  });

  it("passes total/page/pageSize through onto the initial list payload", async () => {
    mockFindMany.mockResolvedValue([emptyRow]);
    mockCount.mockResolvedValue(57);
    const { initial } = await renderHome({ page: "2" });
    expect(initial.total).toBe(57);
    expect(initial.page).toBe(2);
    const { PAGE_SIZE } = await import("@/lib/landing/explorer-state");
    expect(initial.pageSize).toBe(PAGE_SIZE);
  });
});

describe("HomePage — facet aggregation", () => {
  it("builds byType/byStatus facets each ignoring its own filter dimension", async () => {
    mockGroupBy
      .mockResolvedValueOnce([
        { type: "SWISS", _count: { _all: 10 } },
        { type: "KNOCKOUT", _count: { _all: 3 } },
      ]);
    // The states are those of the whole tournament: counted one by one, after the total.
    for (const n of [13, 0, 8, 5]) mockCount.mockResolvedValueOnce(n);
    const { initial } = await renderHome({ type: "SWISS", status: "COMPLETED" });
    const facets = initial.facets as { byType: Record<string, number>; byStatus: Record<string, number> };
    expect(facets.byType).toEqual({ SWISS: 10, KNOCKOUT: 3 });
    expect(facets.byStatus).toEqual({ IN_PROGRESS: 8, COMPLETED: 5 });

    // The type-facet groupBy must not itself be filtered by `type` (else the
    // sidebar/filter-bar counts would only ever show the already-selected
    // type), and likewise status-facet vs. `status`.
    const typeGroupByArgs = mockGroupBy.mock.calls[0]![0]!;
    expect(typeGroupByArgs.by).toEqual(["type"]);
    expect(typeGroupByArgs.where.type).toBeUndefined();

    const [base] = (mockCount.mock.calls[1]![0]! as { where: { AND: Record<string, unknown>[] } }).where.AND;
    expect(base.AND).toBeUndefined();
    expect(base.type).toEqual({ in: ["SWISS"] });
  });
});
