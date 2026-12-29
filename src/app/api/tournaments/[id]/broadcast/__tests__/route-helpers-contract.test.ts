/**
 * POST /broadcast/sources after the route-helper sweep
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

const transaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    round: { findFirst: vi.fn() },
    $transaction: (...a: unknown[]) => transaction(...a),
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

function callPostRaw(raw: string) {
  return import("../sources/route").then(({ POST }) =>
    POST(
      new Request("http://x/api/tournaments/t1/broadcast/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: raw,
      }),
      { params: Promise.resolve({ id: "t1" }) },
    ) as unknown as Promise<{ body: { error: string; details?: unknown }; status: number }>,
  );
}

describe("POST broadcast/sources — route helper contract", () => {
  test("malformed JSON body → 400 invalidJson, nothing written", async () => {
    const res = await callPostRaw("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(transaction).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    transaction.mockRejectedValue(new Error("db down"));
    const res = await callPostRaw(
      JSON.stringify({ kind: "PGN_URL", url: "https://example.com/games.pgn" }),
    );
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/broadcast/sources", status: 500 },
    });
  });
});
