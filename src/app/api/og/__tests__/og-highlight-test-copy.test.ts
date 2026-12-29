import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/og/highlight/[id] renders a share image of a highlight. A
 * highlight of a test copy (docs/plans/arbiter-flexibility.md, Phase 6) is as
 * invisible as a missing one: 404.
 */

const mockHighlightFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { highlight: { findUnique: (...a: unknown[]) => mockHighlightFindUnique(...a) } },
}));

import { GET } from "../highlight/[id]/route";

beforeEach(() => vi.clearAllMocks());

describe("GET /api/og/highlight/[id] — test copy", () => {
  it("answers 404 for a highlight of a test copy", async () => {
    mockHighlightFindUnique.mockResolvedValue({
      type: "STREAK_5",
      player: {
        id: "p1",
        name: "Bob",
        club: null,
        ratingNational: 1900,
        tournament: { name: "Summer Cup (Test)", isTestCopy: true },
      },
    });
    const res = await GET(new Request("http://test/api/og/highlight/h1"), {
      params: Promise.resolve({ id: "h1" }),
    });
    expect(res.status).toBe(404);
  });

  it("reads the tournament flag", async () => {
    mockHighlightFindUnique.mockResolvedValue(null);
    await GET(new Request("http://test/api/og/highlight/h1"), {
      params: Promise.resolve({ id: "h1" }),
    });
    const select = mockHighlightFindUnique.mock.calls[0][0].include.player.select;
    expect(select.tournament.select).toMatchObject({ isTestCopy: true });
  });
});
