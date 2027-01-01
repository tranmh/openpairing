import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T): T => fn,
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

const mockTournamentFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findMany: (...a: unknown[]) => mockTournamentFindMany(...a) },
  },
}));

const mockSnapshot = vi.fn();
vi.mock("@/lib/kiosk/snapshots", () => ({
  getStandingsSnapshot: (...a: unknown[]) => mockSnapshot(...a),
}));

// What is live has its own tests (src/lib/public/__tests__/load-live.pglite.test.ts).
vi.mock("@/lib/public/load-live", () => ({ loadLiveTournamentIds: async () => new Set(["live"]) }));

import { GET } from "../live-standings/route";

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindMany.mockResolvedValue([]);
});

describe("GET /api/public/live-standings", () => {
  it("returns the live standings array", async () => {
    mockTournamentFindMany.mockResolvedValue([
      { id: "t1", name: "Spring Open", publicSlug: "spring-open" },
    ]);
    mockSnapshot.mockResolvedValue({
      variant: "individual",
      round: 3,
      rows: [
        { rank: 1, name: "Alice", score: 3 },
        { rank: 2, name: "Bob", score: 2 },
      ],
    });
    const res = await GET(new Request("http://localhost/api/public/live-standings"));
    const body = await res.json();
    expect(body).toEqual([
      {
        tournamentName: "Spring Open",
        publicSlug: "spring-open",
        currentRound: 3,
        variant: "individual",
        top3: [
          { rank: 1, name: "Alice", score: 3 },
          { rank: 2, name: "Bob", score: 2 },
        ],
      },
    ]);
  });

  it("sets Cache-Control: no-store", async () => {
    const res = await GET(new Request("http://localhost/api/public/live-standings"));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns [] when no tournaments are in progress", async () => {
    const res = await GET(new Request("http://localhost/api/public/live-standings"));
    const body = await res.json();
    expect(body).toEqual([]);
  });
});
