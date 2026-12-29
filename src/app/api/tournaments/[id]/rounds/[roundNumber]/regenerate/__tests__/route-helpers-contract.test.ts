/**
 * POST /rounds/[roundNumber]/regenerate after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure still
 * answers 500 common.internalServerError, now with an admin alert keyed by
 * the route label. (The optional body keeps its own malformed-JSON 400 and
 * already sent the issues array as `details`.)
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const tournamentFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
});

describe("POST regenerate — route helper contract", () => {
  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    tournamentFindUnique.mockRejectedValue(new Error("db down"));
    const { POST } = await import("../route");
    const res = (await POST(
      new Request("http://x/api/tournaments/t1/rounds/1/regenerate", { method: "POST" }),
      { params: Promise.resolve({ id: "t1", roundNumber: "1" }) },
    )) as unknown as { body: unknown; status: number };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: {
        route: "POST /api/tournaments/[id]/rounds/[roundNumber]/regenerate",
        status: 500,
      },
    });
  });
});
