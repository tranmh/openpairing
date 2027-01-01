/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

// getTournamentMeta / getEventMeta / tournamentContexts had NO test coverage
// before this suite.

const mockTournamentFindFirst = vi.fn();
const mockEventFindFirst = vi.fn();
const mockTournamentFindUnique = vi.fn();
const mockAccess = vi.fn();
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: (id: string) => mockAccess(id) }));
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      findFirst: (...a: unknown[]) => mockTournamentFindFirst(...a),
      findUnique: (...a: unknown[]) => mockTournamentFindUnique(...a),
    },
    event: { findFirst: (...a: unknown[]) => mockEventFindFirst(...a) },
  },
}));

// react's `cache()` requires a request-scoped render in the real runtime;
// pass it through as an identity function so the wrapped loaders are directly
// callable in a plain vitest module (no React tree involved).
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T,>(fn: T): T => fn };
});

import { getTournamentMeta } from "../dashboard-meta";
import { getPublicTournamentMeta, getEventMeta, tournamentContexts } from "../tournament-meta";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPublicTournamentMeta (Phase 6)", () => {
  it("names only a publicly visible tournament: never a DRAFT, never a test copy", async () => {
    mockTournamentFindFirst.mockResolvedValue(null);
    await getPublicTournamentMeta("spring-open");
    expect(mockTournamentFindFirst.mock.calls[0][0].where).toEqual({
      OR: [{ publicSlug: "spring-open" }, { id: "spring-open" }, { followUpOf: { is: { formerSlug: "spring-open" } } }],
      visibility: "PUBLISHED",
      isTestCopy: false,
    });
  });
});

describe("getTournamentMeta", () => {
  it("names the tournament to a visitor who may open it in the dashboard", async () => {
    mockAccess.mockResolvedValue({ access: "READ_ONLY" });
    const row = { id: "t1", name: "Spring Open", event: null, categoryConfigs: [] };
    mockTournamentFindUnique.mockResolvedValue(row);
    expect(await getTournamentMeta("t1")).toBe(row);
    expect(mockTournamentFindUnique.mock.calls[0][0].where).toEqual({ id: "t1" });
  });

  it("names nothing, and reads nothing, for a visitor without access", async () => {
    mockAccess.mockResolvedValue(null);
    expect(await getTournamentMeta("t1")).toBeNull();
    expect(mockTournamentFindUnique).not.toHaveBeenCalled();
  });
});

describe("getEventMeta", () => {
  it("queries by id OR publicSlug and selects only id/name", async () => {
    mockEventFindFirst.mockResolvedValue(null);
    await getEventMeta("summer-series");
    const args = mockEventFindFirst.mock.calls[0][0];
    expect(args.where).toEqual({ OR: [{ id: "summer-series" }, { publicSlug: "summer-series" }] });
    expect(args.select).toEqual({ id: true, name: true });
  });

  it("returns null when nothing matches", async () => {
    mockEventFindFirst.mockResolvedValue(null);
    expect(await getEventMeta("missing")).toBeNull();
  });
});

describe("tournamentContexts", () => {
  it("returns just the tournament name for a standalone tournament", () => {
    expect(
      tournamentContexts({ id: "t1", name: "Spring Open", event: null, categoryConfigs: [] }),
    ).toEqual(["Spring Open"]);
  });

  it("returns [tournamentName, eventName] in that order for an event-linked tournament", () => {
    expect(
      tournamentContexts({
        id: "t1",
        name: "Spring Open",
        event: { name: "Summer Series", publicSlug: "summer-series" },
        categoryConfigs: [],
      }),
    ).toEqual(["Spring Open", "Summer Series"]);
  });
});
