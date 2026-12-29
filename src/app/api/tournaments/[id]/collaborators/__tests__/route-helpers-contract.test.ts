/**
 * POST /collaborators after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): a malformed JSON body is a
 * 400 (was a 500) and an unexpected failure answers 500 with an admin alert
 * keyed by the route label.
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
  requireOwnerPermission: vi.fn(async () => null),
  canManageTournaments: vi.fn(() => true),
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

const userFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    tournamentCollaborator: { findUnique: vi.fn() },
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
    tournament: { id: "t1", createdById: "u1" },
  } as never);
});

function callPostRaw(raw: string) {
  return import("../route").then(({ POST }) =>
    POST(
      new Request("http://x/api/tournaments/t1/collaborators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: raw,
      }),
      { params: Promise.resolve({ id: "t1" }) },
    ) as unknown as Promise<{ body: { error: string; details?: unknown }; status: number }>,
  );
}

describe("POST collaborators — route helper contract", () => {
  test("malformed JSON body → 400 invalidJson, user never loaded", async () => {
    const res = await callPostRaw("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    userFindUnique.mockRejectedValue(new Error("db down"));
    const res = await callPostRaw(JSON.stringify({ userId: "u2", permission: "FULL" }));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/collaborators", status: 500 },
    });
  });
});
