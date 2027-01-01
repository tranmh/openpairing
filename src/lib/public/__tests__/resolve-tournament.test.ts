/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

// resolvePublicTournament had NO test coverage before this suite.

const mockFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } },
}));

import { resolvePublicTournament } from "../resolve-tournament";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolvePublicTournament", () => {
  it("queries by publicSlug OR id", async () => {
    mockFindFirst.mockResolvedValue({ id: "t1" });
    await resolvePublicTournament("spring-open");
    expect(mockFindFirst.mock.calls[0][0].where).toEqual({
      visibility: "PUBLISHED",
      isTestCopy: false,
      OR: [{ publicSlug: "spring-open" }, { id: "spring-open" }, { followUpOf: { is: { formerSlug: "spring-open" } } }],
    });
  });

  it("returns the tournament row when found", async () => {
    const row = { id: "t1", name: "Spring Open" };
    mockFindFirst.mockResolvedValue(row);
    const result = await resolvePublicTournament("spring-open");
    expect(result).toBe(row);
  });

  it("throws the Next.js not-found signal when no tournament matches", async () => {
    mockFindFirst.mockResolvedValue(null);
    // next/navigation's notFound() throws a real Error whose `digest` the
    // framework's error boundary inspects to render the 404 UI (see the
    // project-memory note: the HTTP status still comes back 200 — a
    // streaming quirk — but the framework recognizes this exact digest).
    await expect(resolvePublicTournament("missing")).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });
});
