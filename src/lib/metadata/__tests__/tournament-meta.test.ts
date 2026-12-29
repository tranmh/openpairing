/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

// getTournamentMeta / getEventMeta / tournamentContexts had NO test coverage
// before this suite.

const mockTournamentFindFirst = vi.fn();
const mockEventFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findFirst: (...a: unknown[]) => mockTournamentFindFirst(...a) },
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

import { getTournamentMeta, getPublicTournamentMeta, getEventMeta, tournamentContexts } from "../tournament-meta";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPublicTournamentMeta (Phase 6)", () => {
  it("names only a publicly visible tournament: never a DRAFT, never a test copy", async () => {
    mockTournamentFindFirst.mockResolvedValue(null);
    await getPublicTournamentMeta("spring-open");
    expect(mockTournamentFindFirst.mock.calls[0][0].where).toEqual({
      OR: [{ id: "spring-open" }, { publicSlug: "spring-open" }],
      visibility: "PUBLISHED",
      isTestCopy: false,
    });
  });
});

describe("getTournamentMeta", () => {
  it("queries by id OR publicSlug and selects only the metadata fields", async () => {
    mockTournamentFindFirst.mockResolvedValue(null);
    await getTournamentMeta("spring-open");
    const args = mockTournamentFindFirst.mock.calls[0][0];
    expect(args.where).toEqual({ OR: [{ id: "spring-open" }, { publicSlug: "spring-open" }] });
    expect(args.select).toEqual({
      id: true,
      name: true,
      event: { select: { name: true, publicSlug: true } },
      categoryConfigs: { select: { id: true, name: true } },
    });
  });

  it("returns null when nothing matches", async () => {
    mockTournamentFindFirst.mockResolvedValue(null);
    expect(await getTournamentMeta("missing")).toBeNull();
  });

  it("returns the row (event may be null for a standalone tournament)", async () => {
    const row = { id: "t1", name: "Spring Open", event: null, categoryConfigs: [] };
    mockTournamentFindFirst.mockResolvedValue(row);
    expect(await getTournamentMeta("spring-open")).toEqual(row);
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
