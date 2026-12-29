/**
 * PUT /rounds/[roundNumber]/starting-position after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): a malformed JSON body is a
 * 400 (was a 500), Zod `details` is the issues array (was `flatten()`), and
 * an unexpected failure answers 500 with an admin alert keyed by the route
 * label.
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
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const tournamentFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: { findUnique: vi.fn(), update: vi.fn() },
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

function callPutRaw(raw: string) {
  return import("../route").then(({ PUT }) =>
    PUT(
      new Request("http://x/api/tournaments/t1/rounds/1/starting-position", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: raw,
      }),
      { params: Promise.resolve({ id: "t1", roundNumber: "1" }) },
    ) as unknown as Promise<{ body: { error: string; details?: unknown }; status: number }>,
  );
}

describe("PUT starting-position — route helper contract", () => {
  test("malformed JSON body → 400 invalidJson, tournament never loaded", async () => {
    const res = await callPutRaw("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(tournamentFindUnique).not.toHaveBeenCalled();
  });

  test("Zod-invalid body → 400 validationFailed, details is the issues array", async () => {
    const res = await callPutRaw(JSON.stringify({}));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    tournamentFindUnique.mockRejectedValue(new Error("db down"));
    const res = await callPutRaw(JSON.stringify({ sp: 518 }));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: {
        route: "PUT /api/tournaments/[id]/rounds/[roundNumber]/starting-position",
        status: 500,
      },
    });
  });
});
