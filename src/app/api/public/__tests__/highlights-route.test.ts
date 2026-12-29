import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T): T => fn,
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

const mockHighlightFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    highlight: { findMany: (...a: unknown[]) => mockHighlightFindMany(...a) },
  },
}));

import { GET } from "../highlights/route";

beforeEach(() => {
  vi.clearAllMocks();
  mockHighlightFindMany.mockResolvedValue([]);
});

describe("GET /api/public/highlights", () => {
  it("returns the flattened highlight array", async () => {
    mockHighlightFindMany.mockResolvedValue([
      {
        id: "h1",
        type: "STREAK_5",
        payload: { length: 5 },
        createdAt: new Date("2026-06-10T08:00:00Z"),
        player: {
          name: "Bob",
          tournament: { name: "Summer Cup", publicSlug: "summer-cup" },
        },
      },
    ]);
    const res = await GET(new Request("http://localhost/api/public/highlights"));
    const body = await res.json();
    expect(body).toEqual([
      {
        id: "h1",
        type: "STREAK_5",
        payload: { length: 5 },
        playerName: "Bob",
        tournamentName: "Summer Cup",
        publicSlug: "summer-cup",
        at: "2026-06-10T08:00:00.000Z",
      },
    ]);
  });

  it("sets Cache-Control: no-store", async () => {
    const res = await GET(new Request("http://localhost/api/public/highlights"));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns [] when there are no highlights", async () => {
    const res = await GET(new Request("http://localhost/api/public/highlights"));
    const body = await res.json();
    expect(body).toEqual([]);
  });
});
