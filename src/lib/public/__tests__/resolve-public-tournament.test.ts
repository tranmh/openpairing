/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

// resolvePublicTournamentForApi had NO test coverage before this suite.
// Unlike resolve-tournament.ts's resolvePublicTournament, this variant is for
// API routes and must return null instead of calling notFound().

const mockFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } },
}));

import { resolvePublicTournamentForApi } from "../resolve-public-tournament";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolvePublicTournamentForApi", () => {
  it("queries by publicSlug OR id", async () => {
    mockFindFirst.mockResolvedValue(null);
    await resolvePublicTournamentForApi("spring-open");
    expect(mockFindFirst.mock.calls[0][0].where).toEqual({
      visibility: "PUBLISHED",
      isTestCopy: false,
      OR: [{ publicSlug: "spring-open" }, { id: "spring-open" }, { followUpOf: { is: { formerSlug: "spring-open" } } }],
    });
  });

  it("returns the tournament row when found", async () => {
    const row = { id: "t1", name: "Spring Open" };
    mockFindFirst.mockResolvedValue(row);
    const result = await resolvePublicTournamentForApi("spring-open");
    expect(result).toBe(row);
  });

  it("returns null (not a thrown notFound) when nothing matches", async () => {
    mockFindFirst.mockResolvedValue(null);
    const result = await resolvePublicTournamentForApi("missing");
    expect(result).toBeNull();
  });
});
