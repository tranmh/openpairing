/**
 * POST /rounds/[roundNumber]/pairings/swap-colors after the route-helper
 * sweep (docs/plans/api-route-helpers-sweep-guide.md): Zod `details` is the
 * issues array, and an unexpected failure answers 500 with an admin alert
 * keyed by the route label. (An empty/absent body stays accepted and is
 * validated as `{}`, so there is no malformed-JSON 400 here.)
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
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const roundFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    tournament: {
      findUnique: vi.fn(async () => ({ id: "t1", type: "SWISS", fideMode: "NONE" })),
    },
    $transaction: vi.fn(),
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
  roundFindUnique.mockResolvedValue({ id: "r1", roundNumber: 1, status: "PAIRED", pairings: [] });
});

function callPost(body: unknown) {
  return import("../route").then(({ POST }) =>
    POST({ json: () => Promise.resolve(body) } as Request, {
      params: Promise.resolve({ id: "t1", roundNumber: "1" }),
    }) as unknown as Promise<{ body: { error: string; details?: unknown }; status: number }>,
  );
}

describe("POST swap-colors — route helper contract", () => {
  test("Zod-invalid body → 400 validationFailed, details is the issues array", async () => {
    const res = await callPost({ pairingIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    roundFindUnique.mockRejectedValue(new Error("db down"));
    const res = await callPost({ pairingIds: ["p1"] });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: {
        route: "POST /api/tournaments/[id]/rounds/[roundNumber]/pairings/swap-colors",
        status: 500,
      },
    });
  });
});
