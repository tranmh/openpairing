/**
 * GET/PATCH/DELETE /api/tournaments/[id]/rounds/[roundNumber] after the
 * route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md): Zod
 * `details` is the issues array, and an unexpected failure answers 500
 * common.internalServerError with an admin alert keyed by the route label.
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
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => null),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    $transaction: vi.fn(),
  },
}));

import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";

const LABEL = "/api/tournaments/[id]/rounds/[roundNumber]";
const params = () => ({ params: Promise.resolve({ id: "t1", roundNumber: "1" }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const ok = { permission: "OWNER", session: { user: { id: "u1" } } } as never;
  vi.mocked(requireTournamentAccess).mockResolvedValue(ok);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue(ok);
  tournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: null });
  roundFindUnique.mockResolvedValue({
    id: "round-1",
    roundNumber: 1,
    status: "IN_PROGRESS",
    koTiebreakStage: null,
    pairings: [],
  });
});

function patchRequest(body: unknown) {
  return new Request("http://x/api/tournaments/t1/rounds/1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function expectAlert(method: string) {
  expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
    context: { route: `${method} ${LABEL}`, status: 500 },
  });
}

describe("round route — route helper contract", () => {
  test("PATCH: a Zod-invalid result body → 400 validationFailed, details is the issues array", async () => {
    const { PATCH } = await import("../route");
    const res = (await PATCH(patchRequest({ results: "nope" }), params())) as unknown as {
      body: { error: string; details: unknown };
      status: number;
    };
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("GET: an unexpected failure → 500 internalServerError with an admin alert", async () => {
    tournamentFindUnique.mockRejectedValue(new Error("db down"));
    const { GET } = await import("../route");
    const res = (await GET(new Request("http://x"), params())) as unknown as {
      body: unknown;
      status: number;
    };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expectAlert("GET");
  });

  test("PATCH: an unexpected failure → 500 internalServerError with an admin alert", async () => {
    roundFindUnique.mockRejectedValue(new Error("db down"));
    const { PATCH } = await import("../route");
    const res = (await PATCH(patchRequest({ results: [] }), params())) as unknown as {
      body: unknown;
      status: number;
    };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expectAlert("PATCH");
  });

  test("DELETE: an unexpected failure → 500 internalServerError with an admin alert", async () => {
    roundFindUnique.mockRejectedValue(new Error("db down"));
    const { DELETE } = await import("../route");
    const res = (await DELETE(
      new Request("http://x/api/tournaments/t1/rounds/1", { method: "DELETE" }),
      params(),
    )) as unknown as { body: unknown; status: number };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expectAlert("DELETE");
  });
});
